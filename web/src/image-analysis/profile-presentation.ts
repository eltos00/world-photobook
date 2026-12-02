const reasons: Record<string,string> = {
  identity_unconfirmed:'人物關聯不足', source_unconfirmed:'來源或同名關聯待確認', no_matching_facts:'摘要沒有明示欄位',
  article_host_not_enabled:'網域未納入正文擷取', article_no_matching_facts:'正文沒有可歸屬欄位',
  robots_unavailable:'無法確認網站擷取規則', robots_denied:'網站規則禁止擷取', publisher_restricted:'頁面限制擷取或保存',
  redirect_not_allowed:'重新導向超出允許來源', network_or_timeout:'連線失敗或逾時', unsupported_content:'頁面格式不支援',
  unit_unknown:'原始單位不明', size_standard_unknown:'尺碼標準不明，保留原刊', needs_article_verification:'私密尺寸須核對原頁',
  adult_at_source_unverified:'無法確認資料所載時間已成年', out_of_range:'數值超出有效範圍',
  manual_value_preserved:'保留手動欄位', too_large:'頁面超過讀取上限',
}
export const reasonLabel = (reason: string) => reasons[reason] || reason.replace(/^http_(\d{3})$/, 'HTTP $1')
const layers: Record<string,string> = { structured:'結構資料', meta:'網頁摘要', table:'資料表格', article:'文章正文', title:'搜尋標題', snippet:'搜尋摘要', extra_snippet:'額外摘要' }
export const layerLabel = (layer: string) => layers[layer] || layer
const standards: Record<string,string> = { JP:'日規', UK:'英規', US:'美規', EU:'歐規', FR:'法規' }
export const standardLabel = (standard?: string) => standards[standard || ''] || '原刊參考・尺碼標準未註明'

export function compactAppearance(description: string, fields: Record<string,string|undefined>, shot?: string) {
  const text = [description,fields.scene,fields.genre,fields.clothing,fields.lighting].filter(Boolean).join(' ')
  const tags: string[] = []
  if (/室內|indoors?|interior|\broom\b/iu.test(text)) tags.push('室內寫真')
  else if (/戶外|outdoor|garden|park|花園/iu.test(text)) tags.push('戶外寫真')
  else if (/棚拍|studio/iu.test(text)) tags.push('棚拍')
  if (/淺色(?:系|的)?(?:服裝|連身|上衣)|偏米白|奶油色|white (?:dress|shirt|top)|light.colou?red (?:clothing|outfit)/iu.test(text)) tags.push('淺色服裝')
  else if (/深色(?:系|的)?(?:服裝|連身|上衣)|black (?:dress|shirt|top)/iu.test(text)) tags.push('深色服裝')
  if (/柔光|光線柔和|柔和(?:的)?(?:光|色)|soft (?:window )?light/iu.test(text)) tags.push('柔光攝影')
  else if (/自然光|natural light/iu.test(text)) tags.push('自然光')
  if (/近景|近照|特寫|close.up/iu.test((shot||'')+' '+text)) tags.push('近景人像')
  else if (/半身|upper.body/iu.test((shot||'')+' '+text)) tags.push('半身人像')
  else if (/全身|full.length/iu.test((shot||'')+' '+text)) tags.push('全身人像')
  return tags
}
