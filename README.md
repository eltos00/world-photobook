# 世界寫真館 World Photobook（雲端版）

私人使用的全球成年女星／模特兒公開寫真索引與虛擬寫真集網頁。手機、平板、電腦用瀏覽器打開即可使用，不需要開著電腦。

- 網址：https://eltos00.github.io/world-photobook/
- 前端：Vue 3 + Vite（PWA，可「加入主畫面」），由 GitHub Pages 提供
- 後端：Supabase（資料庫、登入、Edge Function `wp-engine`、每分鐘排程）

## 第一次使用

1. 打開網址，按「建立帳號」，輸入 Email 與密碼。若收到確認信，請先點信中的連結。
2. 登入後按「成為擁有者」。第一個認領的帳號就是唯一擁有者，其他人即使註冊也看不到任何資料。
3. 首頁會顯示背景探索進度。雲端每分鐘自動執行：探索人物與相簿、分析照片畫質與去重、更新虛擬寫真集。

## 主要功能

- 全球自動探索（第 24 章）：不需輸入人名，依國家輪替從 Wikidata／Wikimedia Commons／Internet Archive 探索成年女性公眾人物與公開相簿；可暫停、繼續、停止、重新開始，重新整理頁面後自動接續。
- AI 虛擬寫真集（第 25 章）：只用具展示授權（CC0、公有領域、CC BY 系列）的照片自動編排；標題格式「人物姓名－攝影主題－Vol.01」；支援單頁、雙頁、全螢幕、翻書、瀑布流、幻燈片；保留閱讀進度；新照片通知。
- 搜尋：繁中／簡中／日／韓／英關鍵字互通、國家與類型篩選、只看完整免費。

## 安全與合規

- 只使用合法公開來源與官方 API；遵守 robots.txt；遇到登入、付費牆、CAPTCHA 一律停止，不嘗試繞過。
- 不使用臉部辨識，不依照片外觀猜測姓名或年齡；人物身分只依公開資料（Wikidata 分類、Commons「描繪」標記）判定，無法確認者進入審核佇列。
- 只收錄經公開出生日期確認為成年的人物；年齡無法確認時，泳裝／比基尼／內衣等類別不會自動顯示。
- 不生成或修改真人照片，不移除浮水印或攝影師署名；未授權照片只提供原站連結，不代理圖片。
- 虛擬寫真集一律標示「系統自動整理」，不冒充官方出版品。
- 資料表全部啟用 RLS，只有擁有者可讀寫；API 金鑰存於僅限伺服器讀取的資料表。

## 已知限制

- Openverse API 目前需要 OAuth 存取權杖（回應 401），已自動停用；取得權杖後可在「設定 → 來源」填入並重新啟用。
- Wikidata 查詢服務偶爾回應 429（流量限制），系統會記錄並於下一輪重試。
- Supabase 免費方案在 7 天沒有任何使用時會暫停專案，到 Supabase 主控台按「Restore」即可恢復，資料不會遺失。

## 目錄

- `web/`：前端原始碼（`npm install && npm run build`，輸出於 `web/dist`）
- `supabase/migrations/`：資料庫結構與 RPC
- `supabase/functions/wp-engine/`：雲端引擎（探索、收集、照片分析）
- `gh-pages` 分支：已建置好的網站

## 開發者文件

- `AGENTS.md`：AI 開發代理規則（Codex 必讀）
- `docs/PROJECT_ARCHITECTURE.md`：架構、資料流、資料表、本機 AI 模型
- `docs/CODEX_HANDOFF.md`：Codex 交接（分支 `feature/local-image-analysis`）
- `docs/IMAGE_ANALYSIS_API.md`：影像分析模組標準介面
- `.env.example`：環境變數說明（第三方 API 金鑰不放環境變數，改由網站 API 設定中心輸入）

本機開發：`cd web && npm ci && npm run dev`；建置：`npm run build`；短測：`npm run test:persona`。
