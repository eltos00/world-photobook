# 專案架構 — 世界寫真館 World Photobook（V3.3.0）

私人使用的全球成年模特兒公開寫真索引、搜尋與瀏覽網站（PWA）。正式站：https://eltos00.github.io/world-photobook/

## 1. 技術框架

| 層 | 技術 | 位置 |
|---|---|---|
| 前端 | Vue 3.5 + TypeScript 5.6 + Vite 5 + Pinia + vue-router 4，`vite-plugin-pwa` | `web/` |
| 部署 | GitHub Pages（`gh-pages` 分支放 `web/dist` 的建置結果） | — |
| 後端 | Supabase：Postgres（全部資料表啟用 RLS）、Auth、Edge Functions（Deno） | `supabase/` |
| 本機 AI | 全部在使用者瀏覽器內執行（Web Worker），不經伺服器 | `web/src/*.worker.ts` |

## 2. 目錄

```
web/
  src/
    main.ts, App.vue, router.ts, stores/app.ts   主程式、路由、全域狀態
    sb.ts, api.ts                                Supabase 連線與後端呼叫（agentCall/freeCall/gwCall/searchEngine…）
    views/                                       各頁面（Brave.vue=多引擎圖片搜尋、Agent.vue=AI 探索、ApiCenter.vue=API 設定中心、Settings.vue…）
    components/ImmersiveViewer.vue               全螢幕照片檢視器（縮放、拖曳、翻頁、幻燈片、AI 超高清、vivo 編輯）
    components/PersonaPanel.vue                  人物資訊面板（檢視器內，手機底部抽屜／電腦右側）
    persona.ts                                   人物資訊：網頁文字擷取、欄位組合、資料來源標記、使用者輸入、JIS 罩杯換算
    vision.ts / vision.worker.ts                 內建本機影像分析（姿勢、服裝、場景、畫質）
    image-analysis/                              ★ 影像分析擴充模組（Codex 開發範圍）
    ai.ts / ai.worker.ts                         本機文字 AI（Qwen2.5，Transformers.js）
    sr.ts / sr.worker.ts / srstore.ts            AI 超高清（Real-ESRGAN）與成果庫（IndexedDB）
    agent.ts                                     AI 探索流程（多搜尋引擎自動切換、本機備援）
  public/
    mp/                                          MediaPipe Tasks Vision wasm（module 版）
    models/                                      本機模型：pose_landmarker_lite.task、mobilenetv2-12.onnx
  scripts/test-persona.ts                        短測
supabase/
  functions/wp-gw        搜尋閘道：Brave → Serper → SerpApi → Gemini 自動切換、原子化額度預留（wp_quota_reserve）
  functions/wp-free      免費圖庫（Unsplash、Pixabay）＋聯合搜尋＋Google 圖片（經 wp-gw）＋API 設定中心
  functions/wp-search    多引擎搜尋（Openverse、Commons、Internet Archive、Brave 圖片）
  functions/wp-agent     AI 探索工具（網頁搜尋、來源檢查）
  functions/wp-engine    背景探索排程（每分鐘）
  functions/wp-auth      擁有者驗證
  functions/wp-flickr    已停用（回傳 410）
  migrations/            資料庫 schema 與函式（001～008）
```

## 3. 本機 AI 模型

| 用途 | 模型 | 大小 | 執行 | 能力 |
|---|---|---|---|---|
| 文字助手／翻譯 | onnx-community/Qwen2.5-0.5B-Instruct（q4）／1.5B | 約 500 MB／1.2 GB | Transformers.js 4.3.2（jsDelivr），WebGPU 或 WASM | **只有文字**，不能看圖 |
| AI 超高清 | realesr-general-x4v3（fast）、RealESRGAN_x4plus（ultra） | 4.6 MB／64 MB | onnxruntime-web 1.31.1，WebGPU→WASM | 圖片放大修復（不理解內容） |
| 人體姿勢 | MediaPipe Pose Landmarker lite（@mediapipe/tasks-vision 1.2.3） | 5.8 MB（＋wasm 15 MB） | Web Worker，CPU | 33 個骨架點 → 景別、朝向、姿勢、角度傾向、構圖、人數 |
| 服裝／場景 | MobileNetV2（ONNX model zoo，ImageNet 1000 類） | 14 MB | onnxruntime-web WASM（Worker） | 比基尼、泳裝、禮服、和服…；海灘、山景、花園… |
| 畫質 | 直接計算（拉普拉斯變異數、亮度、飽和度） | — | Worker | 清晰度、曝光、色調 |
| 圖片內容理解（選配） | onnx-community/Qwen3.5-0.8B-ONNX-OPT（Apache-2.0） | q4f16 約 645 MB／q4 約 715 MB（Hugging Face 下載後快取） | Transformers.js 4.3.2，WebGPU（無則 WASM），`caption.worker.ts` | 繁體中文描述場景、服裝、姿勢、光線、構圖；設定頁選擇，預設不使用 |

**目前沒有**：圖文嵌入（相似圖片、自然語言搜圖）。候選評估見 `docs/CODEX_HANDOFF.md` 第 6 節。

## 4. 圖片資料流

```
搜尋（Brave.vue / Agent.vue）
  → Edge Function（wp-free / wp-gw / wp-search）回傳 Item[]（標題、page_url、image_url、thumb_url、寬高、授權、display…）
  → 結果格子 → ImmersiveViewer（props.photos = Item[]）
      → 顯示：display=true 用站內大圖；否則瀏覽器直接向原站載入原圖，失敗或不允許外連時退回來源縮圖（不經代理）
      → PersonaPanel（props: photo=目前 Item、src=畫面上的圖片網址、loaded）
          → persona.ts  pageInfo(photo)：從 title/album_title/desc/tags/page_url 擷取姓名、年齡、身高、三圍、罩杯、國籍、服裝、風格
          → vision.ts   analyze(photo, src)：fetch(src, {mode:'cors'}) → createImageBitmap（長邊 512）→ 轉移給 vision.worker.ts
          → image-analysis/registry.ts  cached()/runAll()：擴充模組結果（ExtraField）
          → buildPersona(photo, vision, extra) → 14 個欄位，每欄 {value, src, note}
```

**照片物件（Item）主要欄位**：`id, engine, title, page_url, host, image_url, thumb_url, preview_url, large_url?, width, height, size_known, display, grade, license, author, author_url?, album_key, album_title, source_kind ('stock'|'web'|'social'|…)`。

**本機保存**（只在使用者裝置）：
- `localStorage['wp-persona-user']`：使用者輸入的人物資料（`p:<photoKey>`、`n:<姓名>`）
- `localStorage['wp-persona-vision']`：內建影像分析結果（最多 400 筆）
- `localStorage['wp-ia-results']`：擴充模組結果（最多 600 筆，`<photoKey>|<moduleId>`）
- `localStorage['wp-persona']`：面板啟用（'0' 為停用）；`'wp-persona-open'`：展開狀態
- IndexedDB `wp-sr`：AI 超高清成果
- IndexedDB `wp-search-history`：圖片搜尋歷史（最多 150 次，完整結果；重新打開不消耗額度）
- `localStorage['wp-caption']`：Qwen3.5 圖片描述（最多 300 筆）；`'wp-vlm'`、`'wp-vlm-auto'`：模型選擇與自動描述

## 5. 資料庫（Supabase，schema `public`，前綴 `wp_`）

> 同一個 Supabase 專案裡還有其他專案的資料表（`bs_*`、`players`、`error_report_limits`），**與本網站無關，不得讀寫**。

| 資料表 | 用途（重要欄位） |
|---|---|
| `wp_config` | 擁有者 `owner_id`、`worker_secret`（伺服器間呼叫） |
| `wp_private` | 第三方 API 金鑰（只有 service role 可讀；RLS 無任何政策） |
| `wp_people` | 人物：`name_zh/original/en, aliases, nationality, birth_date, age_status, measurements jsonb, labels, wikidata_id, intro*` |
| `wp_photos` | 照片：`canonical_key, image_url, thumb_url, page_url, width, height, person_id, person_confirmed, identity_basis, display_allowed, quality_score, quality_flags, scene jsonb, categories, themes, age_review, review_*` |
| `wp_albums`, `wp_album_photos`, `wp_album_links`, `wp_album_categories` | 公開相簿 |
| `wp_virtual_albums`, `wp_virtual_album_items` | 系統自動整理的虛擬寫真集 |
| `wp_sources`, `wp_source_logs`, `wp_job_runs` | 來源與排程紀錄 |
| `wp_engines` | 搜尋引擎設定與上限（`config.daily_cap/monthly_cap/total_cap`） |
| `wp_api_usage`, `wp_api_hits`, `wp_api_errors`, `wp_api_cache` | 額度計數、限流、錯誤、快取（Brave 全部計入 `engine='brave_images'`） |
| `wp_search_runs` | 每次搜尋的統計 |
| `wp_favorites`, `wp_folders`, `wp_history`, `wp_reading_progress`, `wp_follows`, `wp_seen`, `wp_photo_views` | 使用者收藏與瀏覽紀錄（**私人資料，不可匯出或提交**） |
| `wp_review_rules`, `wp_photo_review_queue` | 審核規則與佇列 |
| `wp_settings`, `wp_discovery_*` | 設定、全球探索 |

DB 函式：`wp_quota_reserve(engine, n, daily, monthly, total)`（advisory lock 原子化額度預留，只有 service role 可執行）。

人物資訊面板**目前不寫入資料庫**（全部存在使用者裝置）；若日後要寫入 `wp_people.measurements`，由 Opus 設計 migration。

## 6. 開發與建置

```bash
cd web
npm ci
npm run dev          # http://localhost:5173/（預設連正式 Supabase；可用 web/.env.local 覆寫，見 .env.example）
npm run typecheck    # vue-tsc
npm run build        # 產生 web/dist
npm run test:persona # 短測：網頁文字擷取與欄位組合（Node，約 1 秒）
```

登入：網站使用 Supabase Auth，只有擁有者帳號能讀取資料。本機開發若只測影像分析，可直接用 Vite 開一個測試頁
（參考 `docs/CODEX_HANDOFF.md` 第 5 節）而不需登入。

部署（只有 Opus 執行）：`npm run build` → 複製 `web/dist` 到 `gh-pages` 分支並推送；Edge Functions 以 Supabase 部署。
