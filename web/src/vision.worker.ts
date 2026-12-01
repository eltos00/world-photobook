// 本機影像分析（在背景執行緒運算，不影響照片瀏覽）：
// (1) MediaPipe Pose Landmarker lite：人體骨架 → 鏡頭景別、身體朝向、姿勢、拍攝角度傾向、構圖、人數
// (2) MobileNetV2（ImageNet，ONNX）：服裝與場景類別
// (3) 直接計算：清晰度（拉普拉斯變異數）、亮度、色彩
// 不做人臉身分辨識、不估計年齡、不推測身形尺寸。所有模型與執行檔放在本站，不呼叫任何外部 API。
import { FilesetResolver, ImageSegmenter, PoseLandmarker } from '@mediapipe/tasks-vision'
import { appearanceFields } from './image-analysis/modules/appearance-geometry'

const ORT_VER = '1.31.1'
let ORT_BASE = `https://cdn.jsdelivr.net/npm/onnxruntime-web@${ORT_VER}/dist/`
let base = ''
let pose: PoseLandmarker | null = null
let posePromise: Promise<PoseLandmarker> | null = null
let ort: any = null
let cls: any = null
let clsPromise: Promise<any> | null = null
const post = (m: any) => (self as any).postMessage(m)

const assetFetch=self.fetch.bind(self)
self.fetch=(input,init)=>{
  const request=new Request(input,init)
  const url=new URL(request.url)
  if (request.method!=='GET' || (url.origin!==self.location.origin && !request.url.startsWith(ORT_BASE))) {
    return Promise.reject(new Error('視覺工作執行緒只讀取已設定的模型資源'))
  }
  return assetFetch(request)
}
let segmenter:Promise<ImageSegmenter> | undefined
async function getSegmenter() {
  return segmenter ||= (async()=>{
    const fs=await FilesetResolver.forVisionTasks(base+'mp',true)
    return ImageSegmenter.createFromOptions({...fs,wasmLoaderPath:fs.wasmLoaderPath+'#segment'},
      { baseOptions:{modelAssetPath:base+'models/selfie_segmenter.tflite',delegate:'CPU'},
        runningMode:'IMAGE',outputConfidenceMasks:true,outputCategoryMask:false })
  })().catch(error=>{segmenter=undefined;throw error})
}
async function getPose() {
  if (pose) return pose
  posePromise ||= (async () => {
    const fs = await FilesetResolver.forVisionTasks(base + 'mp', true)
    pose = await PoseLandmarker.createFromOptions(fs, { baseOptions: { modelAssetPath: base + 'models/pose_landmarker_lite.task', delegate: 'CPU' }, runningMode: 'IMAGE', numPoses: 4, minPoseDetectionConfidence: 0.4 })
    return pose
  })().catch(error=>{posePromise=null;throw error})
  return posePromise
}
async function getCls() {
  if (cls) return cls
  clsPromise ||= (async () => {
    ort = await import(/* @vite-ignore */ ORT_BASE + 'ort.webgpu.min.mjs')
    ort.env.wasm.wasmPaths = ORT_BASE
    ort.env.wasm.numThreads = 1
    cls = await ort.InferenceSession.create(base + 'models/mobilenetv2-12.onnx', { executionProviders: ['wasm'] })
    return cls
  })().catch(error=>{clsPromise=null;throw error})
  return clsPromise
}

// ImageNet 類別 → 中文（只列與服裝、場景有關的類別；索引為 ImageNet 1000 類編號）
const CLOTH: Record<number, string> = { 445: '比基尼', 638: '泳裝', 639: '泳裝', 842: '泳裝', 459: '內衣', 578: '禮服', 601: '禮服', 689: '禮服', 655: '迷你裙', 614: '和服', 608: '牛仔', 610: 'T 恤', 841: '運動上衣', 474: '針織外套', 869: '風衣', 568: '皮草外套', 834: '西裝', 697: '居家服', 775: '沙龍裙', 735: '斗篷' }
const SCENE: Record<number, string> = { 978: '海灘', 977: '海灘', 975: '水岸', 976: '海岬', 973: '海底', 970: '山景', 979: '山谷', 972: '懸崖', 980: '火山', 985: '花園', 580: '花園溫室', 703: '公園', 706: '露臺', 762: '餐廳', 624: '室內書房', 449: '水岸', 718: '碼頭', 536: '碼頭', 562: '噴泉', 698: '宮殿', 497: '教堂', 831: '室內', 564: '室內' }
const NONPHOTO = new Set([916, 917, 921]) // 網站截圖、書衣、漫畫

function softmax(a: Float32Array) { let m = -Infinity; for (const x of a) m = Math.max(m, x); let s = 0; const o = new Float32Array(a.length); for (let i = 0; i < a.length; i++) { o[i] = Math.exp(a[i] - m); s += o[i] } for (let i = 0; i < a.length; i++) o[i] /= s; return o }
function group(prob: Float32Array, map: Record<number, string>) {
  const acc: Record<string, number> = {}
  for (const [i, l] of Object.entries(map)) acc[l] = (acc[l] || 0) + prob[Number(i)]
  return Object.entries(acc).map(([label, p]) => ({ label, p: Math.round(p * 1000) / 1000 })).filter((x) => x.p >= 0.05).sort((a, b) => b.p - a.p).slice(0, 3)
}

async function classify(bmp: ImageBitmap) {
  const s = await getCls()
  const c = new OffscreenCanvas(224, 224)
  const g = c.getContext('2d')!
  // 置中裁切成正方形
  const side = Math.min(bmp.width, bmp.height)
  g.drawImage(bmp, (bmp.width - side) / 2, (bmp.height - side) / 2, side, side, 0, 0, 224, 224)
  const d = g.getImageData(0, 0, 224, 224).data
  const t = new Float32Array(3 * 224 * 224)
  const mean = [0.485, 0.456, 0.406], std = [0.229, 0.224, 0.225]
  for (let i = 0; i < 224 * 224; i++) for (let ch = 0; ch < 3; ch++) t[ch * 224 * 224 + i] = (d[i * 4 + ch] / 255 - mean[ch]) / std[ch]
  const out = await s.run({ [s.inputNames[0]]: new ort.Tensor('float32', t, [1, 3, 224, 224]) })
  const prob = softmax(out[s.outputNames[0]].data as Float32Array)
  let nonPhoto = 0; for (const i of NONPHOTO) nonPhoto += prob[i]
  return { clothing: group(prob, CLOTH), scene: group(prob, SCENE), nonPhoto: nonPhoto > 0.4 }
}

function quality(bmp: ImageBitmap, srcW: number, srcH: number) {
  const W = 256, H = Math.max(1, Math.round(256 * bmp.height / bmp.width))
  const c = new OffscreenCanvas(W, H); const g = c.getContext('2d')!
  g.drawImage(bmp, 0, 0, W, H)
  const d = g.getImageData(0, 0, W, H).data
  const gray = new Float32Array(W * H)
  let luma = 0, sat = 0
  for (let i = 0; i < W * H; i++) {
    const r = d[i * 4], gg = d[i * 4 + 1], b = d[i * 4 + 2]
    gray[i] = 0.299 * r + 0.587 * gg + 0.114 * b; luma += gray[i]
    const mx = Math.max(r, gg, b), mn = Math.min(r, gg, b); sat += mx ? (mx - mn) / mx : 0
  }
  luma /= W * H; sat /= W * H
  let sum = 0, sum2 = 0, n = 0
  for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++) {
    const i = y * W + x
    const lap = gray[i - W] + gray[i + W] + gray[i - 1] + gray[i + 1] - 4 * gray[i]
    sum += lap; sum2 += lap * lap; n++
  }
  const sharp = Math.round(sum2 / n - (sum / n) ** 2)
  const edge = Math.max(srcW, srcH)
  const level = edge < 200 ? '無法判斷' : edge >= 1000 && sharp >= 150 ? '高' : edge >= 480 && sharp >= 60 ? '中' : '低'
  const tone = luma > 165 ? '明亮清新' : luma < 75 ? '暗調' : sat > 0.45 ? '色彩鮮明' : sat < 0.12 ? '低飽和柔和' : ''
  return { level, w: srcW, h: srcH, sharp, luma: Math.round(luma), tone } as const
}

type L = { x: number; y: number; z: number; visibility?: number }
const vis = (l?: L) => (l?.visibility ?? 0)
const mid = (a: L, b: L) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 })
const dist = (a: { x: number; y: number }, b: { x: number; y: number }, ar: number) => Math.hypot((a.x - b.x) * ar, a.y - b.y)
function readPose(all: L[][], ar: number) {
  const people = all.length
  if (!people) return { people: 0 }
  // 主體：畫面中面積最大的人
  const areaOf = (lm: L[]) => { const xs = lm.filter((l) => vis(l) > 0.3).map((l) => l.x), ys = lm.filter((l) => vis(l) > 0.3).map((l) => l.y); return xs.length ? (Math.max(...xs) - Math.min(...xs)) * (Math.max(...ys) - Math.min(...ys)) : 0 }
  const lm = [...all].sort((a, b) => areaOf(b) - areaOf(a))[0]
  const [nose, , , , , , , earL, earR, , , shL, shR, , , , , , , , , , , hipL, hipR, kneeL, kneeR, ankL, ankR] = lm
  const V = 0.5
  // 部位必須「可見且在畫面內」才算：模型會對畫面外的腳踝給出推測座標，不能據此判定為全身照
  const inFrame = (l?: L) => !!l && vis(l) > V && l.y >= 0 && l.y <= 0.99 && l.x >= 0 && l.x <= 1
  const shot = inFrame(ankL) || inFrame(ankR) ? '全身' : inFrame(kneeL) || inFrame(kneeR) ? '七分身' : inFrame(hipL) || inFrame(hipR) ? '半身' : inFrame(shL) || inFrame(shR) ? '胸上特寫' : '局部'
  const sh = mid(shL, shR), hp = mid(hipL, hipR)
  const shoulderW = dist(shL, shR, ar), torso = dist(sh, hp, ar)
  const ratio = torso > 0.01 ? shoulderW / torso : 0
  const faceVis = Math.max(vis(nose), 0)
  const earsVis = Math.min(vis(earL), vis(earR))
  // 朝向：正面時兩肩寬、鼻子可見；側面肩寬變窄；背面時鼻子不可見
  let facing = ''
  if (vis(shL) > V && vis(shR) > V && torso > 0.02) {
    if (faceVis < 0.3 && earsVis > 0.3) facing = '背面'
    else if (ratio > 0.6) facing = '正面'
    else if (ratio > 0.38) facing = '斜側面'
    else facing = '側面'
  }
  // 姿勢
  let posture = ''
  const hasHip = vis(hipL) > V || vis(hipR) > V, hasKnee = vis(kneeL) > V || vis(kneeR) > V
  if (hasHip && torso > 0.02) {
    const horiz = Math.abs(sh.x - hp.x) * ar > Math.abs(sh.y - hp.y) * 1.2
    if (horiz) posture = '躺臥'
    else if (hasKnee) {
      const kn = mid(kneeL, kneeR)
      const thighDy = Math.abs(kn.y - hp.y), thigh = dist(kn, hp, ar)
      posture = thigh > 0.01 && thighDy / thigh < 0.5 ? '坐姿' : vis(ankL) > V || vis(ankR) > V ? '站姿' : '站姿（推估）'
    } else posture = '站姿或坐姿（下半身不在畫面）'
  }
  // 拍攝角度傾向：腿長相對軀幹明顯偏長 → 仰拍；頭部相對軀幹偏大 → 俯拍（僅為傾向）
  let angle = '平視'
  if (shot === '全身' && torso > 0.02) {
    const an = vis(ankL) > vis(ankR) ? ankL : ankR
    const leg = dist(hp, an, ar)
    if (leg / torso > 1.85) angle = '仰拍傾向'
    else if (leg / torso < 1.15) angle = '俯拍傾向'
  } else if (vis(nose) > V && torso > 0.02 && dist(nose, sh, ar) / torso > 0.75) angle = '俯拍傾向'
  // 構圖：主體中心位置與佔畫面比例
  const pts = lm.filter((l) => vis(l) > 0.3)
  const cx = pts.reduce((a, l) => a + l.x, 0) / Math.max(1, pts.length)
  const hgt = pts.length ? Math.max(...pts.map((l) => l.y)) - Math.min(...pts.map((l) => l.y)) : 0
  const pos = cx < 0.4 ? '偏左（三分法）' : cx > 0.6 ? '偏右（三分法）' : '置中'
  const fill = hgt > 0.8 ? '主體填滿畫面' : hgt > 0.5 ? '主體約佔一半以上' : '主體較小、留白多'
  return { people, shot, facing, pose: posture, angle, composition: `${pos}・${fill}` }
}

self.onmessage = async (e: MessageEvent) => {
  const { id, bmp, srcW, srcH } = e.data
  if (e.data.type === 'init') { base = e.data.base; if (e.data.ortBase) ORT_BASE = e.data.ortBase; return }
  const t0 = performance.now()
  try {
    if (e.data.type==='warm') {
      await getPose()
      if (e.data.classifier) await getCls()
      post({id,result:true})
      return
    }
    if (e.data.type==='outline') {
      const landmarks=(await getPose()).detect(bmp).landmarks
      if (landmarks.length!==1) throw new Error('畫面需有一位清楚可見的人物')
      const model=await getSegmenter()
      let fields={}
      model.segment(bmp,data=>{
        const mask=data.confidenceMasks?.[data.confidenceMasks.length-1]
        if (!mask) return
        const values=mask.getAsFloat32Array()
        if (values.some(value=>value>=.5)) fields=appearanceFields(values,mask.width,mask.height,landmarks[0],e.data.appearance)
      })
      post({id,result:{ok:Object.keys(fields).length>0,fields,module:'appearance',version:'1.0.0',ms:Math.round(performance.now()-t0)}})
      return
    }
    const q = quality(bmp, srcW, srcH)
    const res: any = { ok: true, people: 0, quality: { level: q.level, w: q.w, h: q.h, sharp: q.sharp, luma: q.luma }, tone: q.tone }
    const [pr, cr] = await Promise.allSettled([
      getPose().then((p) => readPose(p.detect(bmp).landmarks as any, bmp.width / bmp.height)),
      e.data.classifier ? classify(bmp) : Promise.resolve({}),
    ])
    if (pr.status === 'fulfilled') Object.assign(res, pr.value)
    else { res.ok = false; res.error = '姿勢模型載入失敗：' + String((pr.reason as Error)?.message || pr.reason).slice(0, 120) }
    if (cr.status === 'fulfilled') Object.assign(res, cr.value)
    else res.clsError = String((cr.reason as Error)?.message || cr.reason).slice(0, 120)
    if (res.ok && !res.people) { res.ok = false; res.error = '畫面中沒有偵測到人物' }
    res.ms = Math.round(performance.now() - t0)
    post({ id, result: res })
  } catch (err) {
    if (e.data.type==='warm' || e.data.type==='outline') { post({id,error:String((err as Error)?.message||err)}); return }
    post({ id, result: { ok: false, error: String((err as Error)?.message || err).slice(0, 160), ms: Math.round(performance.now() - t0), people: 0, quality: { level: '無法判斷', w: srcW, h: srcH, sharp: 0, luma: 0 } } })
  } finally { try { bmp.close() } catch { /* 略過 */ } }
}
