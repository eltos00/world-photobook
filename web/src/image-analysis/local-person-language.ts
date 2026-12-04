import { aiChat, aiReady } from '../ai'
import { checkedCandidate, evidenceText, type PhotoEvidence } from './person-evidence'

export async function namesFromLocalLanguage(photo:PhotoEvidence, signal:AbortSignal) {
  if (!aiReady() || signal.aborted) return []
  const lines=evidenceText(photo).slice(0,8)
  if (!lines.length) return []
  const output=await aiChat([
    {role:'system',content:'辨識來源文字明示的人名和角色。只回 JSON 字串陣列。列出文章主角或有明確圖說的人物。排除記者、攝影師、配角和稱號。每個人名須逐字出現在原文。沒有證據則回 []。'},
    {role:'user',content:lines.join('\n').slice(0,1800)},
  ],72,{readyOnly:true,signal})
  if (signal.aborted) return []
  try {
    const values:unknown=JSON.parse(output.match(/\[[\s\S]*?\]/)?.[0] || '[]')
    return Array.isArray(values) ? [...new Set(values.filter((value):value is string=>typeof value==='string')
      .map(value=>checkedCandidate(value,lines)).filter(Boolean))].slice(0,4) : []
  } catch { return [] }
}
