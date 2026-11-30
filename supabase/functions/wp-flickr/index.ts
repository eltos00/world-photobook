// V3.1 起已移除 Flickr 相關功能（Flickr API 金鑰需要付費會員）。此端點只回傳已停用訊息，不再呼叫任何外部 API。
const CORS = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-wp-worker", "Access-Control-Allow-Methods": "POST, OPTIONS" };
Deno.serve((req) => req.method === "OPTIONS" ? new Response("ok", { headers: CORS }) :
  new Response(JSON.stringify({ error: "Flickr 探索已移除（V3.1 改用 Unsplash、Pixabay 等免費圖庫）" }), { status: 410, headers: { ...CORS, "Content-Type": "application/json" } }));
