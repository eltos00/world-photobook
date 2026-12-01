// V6 短測：AI 交叉檢查（景別、服裝、場景、人數）與資料優先序（手動修正 ＞ 公開資料）。只用合成資料。
import assert from 'node:assert/strict'
const m = new Map<string, string>(); (globalThis as any).localStorage = { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => m.set(k, v), removeItem: (k: string) => m.delete(k) }
const { crossCheck } = await import('../src/image-analysis/consistency')
const { browsePersona } = await import('../src/image-analysis/browse-persona')
const { setUser } = await import('../src/persona')
const base = { ok: true, ms: 200, people: 1, shot: '全身', facing: '正面', pose: '站姿', angle: '平視', composition: '置中', clothing: [{ label: '禮服', p: 0.4 }], scene: [{ label: '海灘', p: 0.5 }], quality: { level: '高', w: 1600, h: 2400, sharp: 300, luma: 140 }, tone: '明亮清新' } as any
// 1. 一致時直接採用
let r = crossCheck(base, '')
assert.equal(r.conflicts.length, 0); assert.ok(r.summary.includes('全身') && r.summary.includes('禮服'))
// 2. 描述說半身、骨架說全身 → 改保守判斷並標示
r = crossCheck(base, '照片是上半身特寫，人物穿著白色比基尼在海灘。')
assert.ok(r.conflicts.includes('景別') && r.items.find((x) => x.label === '景別')!.value.startsWith('半身'))
// 3. 服裝：描述（比基尼）與分類（禮服）矛盾 → 採描述並標示；原始網頁文字最優先
assert.ok(r.conflicts.includes('服裝') && r.items.find((x) => x.label === '服裝')!.value === '比基尼')
assert.equal(crossCheck(base, '穿著比基尼', '洋裝').items.find((x) => x.label === '服裝')!.value, '洋裝')
// 4. 描述提到多人、骨架只有一人 → 標示人數不確定；畫質低 → 不可靠
assert.ok(crossCheck(base, '兩位女性在沙灘上').conflicts.includes('人數'))
assert.equal(crossCheck({ ...base, quality: { ...base.quality, level: '低' } }, '').reliable, false)
// 5. 不輸出任何身材評估欄位
const labels = crossCheck(base, '').items.map((x) => x.label).join()
assert.ok(!/身材|體型|肩|腰|臀|胸|腿|比例/.test(labels), labels)
// 6. 優先序：手動修正 ＞ 原始網頁公開資料；AI 不產生尺寸
const photo = { image_url: 'https://example.jp/a.jpg', title: 'グラビアアイドル・大川成美（28） 身長165cm B88(G)・W58・H86', page_url: 'https://example.jp/p' }
let p = browsePersona(photo, base)
assert.equal(p.fields.bust.value, '88 cm'); assert.equal(p.fields.bust.src, 'page'); assert.equal(p.fields.cup.value, 'G')
setUser(photo, { bust: '90', cup: 'F' })
p = browsePersona(photo, base)
assert.equal(p.fields.bust.value, '90 cm'); assert.equal(p.fields.bust.src, 'user'); assert.equal(p.fields.cup.value, 'F'); assert.equal(p.fields.waist.value, '58 cm')
const none = browsePersona({ image_url: 'https://example.com/b.jpg', title: 'beach photo' }, base)
assert.ok(['height', 'bust', 'waist', 'hip', 'cup'].every((k) => none.fields[k].src === 'none'))
console.log('V6 短測通過：交叉檢查 5 項、優先序 3 項、無身材評估欄位')
