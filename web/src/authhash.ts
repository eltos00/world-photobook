// 必須最先載入：在路由讀取網址之前，取出 Supabase 信件連結帶回的登入資訊（#access_token=…&type=recovery）
// 並把網址還原成 #/，避免與 hash 路由衝突，也避免權杖留在瀏覽紀錄中
export let authHash: URLSearchParams | null = null

const h = window.location.hash
if (/(^|[#&/])(access_token|error_description|error_code)=/.test(h)) {
  authHash = new URLSearchParams(h.replace(/^#\/?/, ''))
  history.replaceState(null, '', window.location.pathname + window.location.search + '#/')
}
