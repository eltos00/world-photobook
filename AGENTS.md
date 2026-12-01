# AGENTS.md — 給 AI 開發代理（Codex 等）的規則

本專案《世界寫真館 World Photobook》由 **Claude Opus 主要開發**（網站、搜尋引擎、AI 助手、資料庫、美術介面、部署），
**OpenAI Codex 只負責本機影像分析模組**。開始前請先讀：

1. `docs/CODEX_HANDOFF.md`（你的任務範圍與流程）
2. `docs/IMAGE_ANALYSIS_API.md`（模組標準介面）
3. `docs/PROJECT_ARCHITECTURE.md`（整體架構、資料流、資料表）

## 溝通與程式風格
- 使用者介面文字、註解、文件一律 **繁體中文**；變數與函式名稱用英文。
- TypeScript strict；提交前必須通過 `npm run typecheck` 與 `npm run build`（在 `web/` 目錄）。
- 保留既有黑金美術風格（金色 `#e9c46a`／`#d4af37`、深色背景、`.serif` 標題）。

## 分支與合併
- **不得直接提交或推送到 `main`。** 只在 `feature/local-image-analysis`（或由它分出的分支）開發。
- 完成後開 Pull Request 到 `main`，由 Opus 整合驗收。PR 說明需列出：變更檔案、新增模型（檔名、大小、授權）、短測結果。
- 不得 force push、不得改寫既有 commit 歷史。

## 可以修改
- `web/src/image-analysis/**`（新模組、型別擴充、worker）
- `web/public/models/**`（新增模型檔；單檔 < 100 MB，需註明授權）
- `web/scripts/**`（短測腳本）
- `docs/IMAGE_ANALYSIS_API.md`（補充你新增的欄位與模組）

需要改動以下檔案時，**只能做最小必要的接線**，並在 PR 中逐一說明理由：
- `web/src/components/PersonaPanel.vue`（顯示新欄位）
- `web/src/persona.ts`（`ExtraField` 對應）

## 禁止修改（核心功能，由 Opus 負責）
- 搜尋與額度：`supabase/functions/**`、`web/src/agent.ts`、`web/src/views/Brave.vue`、`web/src/views/Agent.vue`、`web/src/views/ApiCenter.vue`
- 資料庫：`supabase/migrations/**`、任何資料表結構、RLS 政策
- 照片檢視器手勢與載入流程：`web/src/components/ImmersiveViewer.vue`
- 既有本機 AI：`web/src/ai.ts`、`web/src/ai.worker.ts`、`web/src/sr.ts`、`web/src/sr.worker.ts`、`web/src/srstore.ts`、`web/src/vision.ts`、`web/src/vision.worker.ts`
- 部署：`gh-pages` 分支、`web/vite.config.ts`、`web/package.json` 的既有依賴版本（新增依賴需在 PR 說明）

## 安全、隱私與內容規則（不可違反）
- **不得提交任何秘密**：API Key、Supabase service role key、密碼、`.env`、使用者收藏或私人資料。
- **不得做人臉身分辨識**，不得以臉部或外貌推測姓名、國籍、年齡。
- **不得從照片推測或描述人物的身形尺寸與體型**（胸圍、腰圍、臀圍、罩杯、身高、肩寬、腰臀／頭身／腿身比例、胖瘦等）或年齡。V6 起一般人物資訊不提供任何上傳或尺寸估算工具。
  尺寸估算模組只能處理「使用者自己上傳、且本人同意並提供皮尺校準資料、且確認已成年」的照片；
  `accepts()` 必須使用 `measurementAllowed()`（`web/src/image-analysis/registry.ts`）。
- **不得產生隨機數字或假資料**冒充分析結果；沒有可靠結果回傳 `value: null`。
  估算數字必須附誤差範圍 `range`，否則登錄表會自動作廢該欄位。
- 疑似未成年（網頁文字或使用者輸入顯示 < 18 歲）一律不顯示、不計算任何身形資訊。
- 所有運算在使用者裝置上（Web Worker）進行；不得呼叫外部 AI／搜尋 API，不得消耗 Brave／Google／Unsplash 等額度。
- 圖片只能由瀏覽器直接向原站讀取或使用使用者上傳的檔案；不得新增代理、不得繞過 CORS、登入、付費牆或任何存取限制。
- 不得移除浮水印或攝影師署名。

## 測試
- 短測為主，每次最多 5 組、單組不超過數分鐘；不要跑長時間壓力測試。
- 範例：`cd web && npm run typecheck && npm run build && npm run test:persona`
