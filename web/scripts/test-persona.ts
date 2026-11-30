// 短測：網頁文字擷取與人物資訊欄位（已知姓名／未知姓名／缺乏公開資料／使用者輸入／未成年保護）。執行：npm run test:persona
const m = new Map<string,string>(); (globalThis as any).localStorage = { getItem: (k:string)=>m.get(k)??null, setItem:(k:string,v:string)=>m.set(k,v), removeItem:(k:string)=>m.delete(k) }
import { buildPersona, setUser, jpCup } from '../src/persona'
const cases: any[] = [
  { label: 'A 已知姓名（中文新聞標題）', p: { title: '寫真大戰丨兩大台灣啦啦隊女神合體出寫真　岱縈將親臨書展 女神林岱縈將現身', page_url: 'https://www.hk01.com/x' } },
  { label: 'B 已知姓名＋年齡＋三圍（日文）', p: { title: 'グラビアアイドル・大川成美（28）初の写真集 身長165cm B88(G)・W58・H86 ビーチで水着', page_url: 'https://mdpr.jp/photo/1' } },
  { label: 'C 未知姓名（只有描述）', p: { title: '終於等到😍 限時預購開催，首日抽親簽拍立得', page_url: 'https://www.facebook.com/p/1', thumb_url: 'https://encrypted-tbn0.gstatic.com/images?q=tbn:abc' } },
  { label: 'D 缺乏公開資料（無標題）', p: { title: '', page_url: '' } },
]
const vision = { ok: true, ms: 800, people: 1, shot: '全身', facing: '正面', pose: '站姿', angle: '平視', composition: '置中・主體約佔一半以上', clothing: [{ label: '比基尼', p: 0.62 }], scene: [{ label: '海灘', p: 0.55 }], quality: { level: '中', w: 1080, h: 1350, sharp: 90, luma: 140 }, tone: '' } as any
for (const c of cases) {
  const r = buildPersona(c.p, c.label.startsWith('C') ? vision : null)
  console.log('\n##', c.label, r.minor ? '【疑似未成年】' : '')
  for (const k of ['name','display','nationality','country','age','height','bust','waist','hip','cup','clothing','style','quality','source']) console.log('  ', k.padEnd(11), r.fields[k].value, '｜', r.fields[k].src, r.fields[k].note ? '｜' + r.fields[k].note : '')
}
// 使用者編輯：本人同意的皮尺資料 → 罩杯換算
setUser(cases[2].p, { name: '測試人物', bust: '86', under: '65', height: '163', consent: true })
const u = buildPersona(cases[2].p, vision)
console.log('\n## E 使用者輸入（胸 86／下胸 65）', u.fields.name.value, u.fields.cup.value, u.fields.cup.src, '|', u.fields.cup.note)
console.log('JIS 換算', ['75/65','80/65','90/65','100/65','105/65'].map(s=>{const [b,w]=s.split('/').map(Number);return s+'→'+jpCup(b,w)}).join('  '))
const minor = buildPersona({ title: '女子高生モデル 写真集 B80 W58 H82' }, null); console.log('未成年保護：', minor.minor, minor.fields.bust.value, minor.fields.bust.note)
