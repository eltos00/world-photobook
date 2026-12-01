// 只接受 http(s) 網址並移除帳密、片段，避免 javascript: 等連結
export function sourceUrl(value: string): string {
  try {
    const url = new URL(String(value || '').trim())
    if (!/^https?:$/.test(url.protocol) || url.username || url.password) return ''
    url.hash = ''
    return url.href
  } catch { return '' }
}
