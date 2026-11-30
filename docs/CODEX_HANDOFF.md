# Codex 交接說明

## 1. 角色分工
- **Claude Opus（主要開發者）**：網站整體、搜尋引擎與額度管理、AI 助手、資料庫、美術介面、部署、PR 整合驗收。
- **OpenAI Codex**：只開發 `web/src/image-analysis/` 的本機影像分析與「本人同意的尺寸校準估算」模組。

規則全文見根目錄 `AGENTS.md`（必讀）。

## 2. 儲存庫與分支
- 儲存庫：`eltos00/world-photobook`
- `main`：可正常運作的完整原始碼（Opus 維護）
- `gh-pages`：正式站建置結果（只有 Opus 部署，不得修改）
- **`feature/local-image-analysis`：Codex 專用開發分支**
- 流程：在 `feature/local-image-analysis` 開發 → 短測 → 開 PR 到 `main` → Opus 驗收、合併、部署。

## 3. 目前網站版本
V3.3.0（`web/package.json`）。包含：多搜尋引擎自動切換（Brave → Google Serper → SerpApi → Gemini）、原子化額度預留、免費圖庫聯合搜尋、
全螢幕檢視器、AI 超高清、人物資訊面板（網頁文字擷取＋本機姿勢／服裝／場景／畫質分析）。

## 4. 相關檔案

| 功能 | 檔案 |
|---|---|
| 照片檢視器 | `web/src/components/ImmersiveViewer.vue`（禁止修改） |
| 人物資訊面板 | `web/src/components/PersonaPanel.vue`（只能做最小接線） |
| 人物資訊欄位組合 | `web/src/persona.ts`：`pageInfo()`、`buildPersona(photo, vision, extra)`、`ExtraField`、`jpCup()` |
| 內建影像分析 | `web/src/vision.ts`、`web/src/vision.worker.ts`（禁止修改，可參考寫法） |
| **擴充模組（你的範圍）** | `web/src/image-analysis/`：`types.ts`、`registry.ts`、`index.ts`、`modules/` |
| 模型檔 | `web/public/models/`（`pose_landmarker_lite.task` 5.8 MB、`mobilenetv2-12.onnx` 14 MB 已存在，可共用） |
| MediaPipe wasm | `web/public/mp/`（module 版，`FilesetResolver.forVisionTasks(base + 'mp', true)`） |
| 短測 | `web/scripts/test-persona.ts`（`npm run test:persona`） |

## 5. 本機開發

```bash
git clone https://github.com/eltos00/world-photobook.git
cd world-photobook && git checkout feature/local-image-analysis
cd web && npm ci
npm run dev            # http://localhost:5173/
```

只測影像分析時不需要登入：在 `web/public/_t/` 放一個測試頁（**不要提交**）與測試圖片，
在頁面中 `await import('/src/image-analysis/index.ts')` 直接呼叫模組。
onnxruntime-web 預設從 jsDelivr 載入；離線環境可 `npm i --no-save onnxruntime-web@1.31.1`，並在測試頁設定
`globalThis.__WP_ORT_BASE__ = location.origin + '/node_modules/onnxruntime-web/dist/'`（`vision.ts` 支援此覆寫）。

## 6. 視覺模型現況與候選（尚未下載）

| 能力 | 現況 |
|---|---|
| 人體姿勢辨識 | ✅ MediaPipe Pose lite |
| 服裝辨識 | ✅ MobileNetV2（ImageNet 類別，粗略） |
| 攝影風格分類 | ✅ 粗略（場景類別＋亮度色彩） |
| 圖片畫質分析 | ✅ 解析度、清晰度、曝光 |
| 圖片內容理解、自動圖片描述 | ❌ 需視覺語言模型 |
| 相似圖片搜尋、自然語言搜尋照片 | ❌ 需圖文嵌入模型 |

候選（以手機網頁速度、記憶體、下載量為優先）：
- 圖文嵌入：MobileCLIP-S0／CLIP ViT-B/32（約 50～150 MB）→ 相似圖片、自然語言搜圖（中文查詢可先用既有 Qwen2.5 翻譯成英文）。
- 圖片描述：Qwen3.5-0.8B（onnx-community 有 Transformers.js＋WebGPU 版本，中文能力好）、SmolVLM-256M／500M（官方有瀏覽器版，以英文為主）。
- Qwen3-VL 2B：未見瀏覽器可用的官方匯出，且體積過大，不建議用在手機。

導入任何新模型前先在 PR 說明大小、授權與手機實測速度，由 Opus 核准。

## 7. 驗收標準（PR 必須附上）
1. `npm run typecheck`、`npm run build` 通過。
2. 最多 5 組短測：翻頁流暢度（長任務次數、最長畫格間隔）、模型運算時間、面板欄位顯示正確（含資料來源與誤差範圍）。
3. 不使用隨機數值或假資料；未達條件的照片回傳 `value: null`。
4. 不修改「禁止修改」清單內的檔案；不提交任何秘密或私人資料。
