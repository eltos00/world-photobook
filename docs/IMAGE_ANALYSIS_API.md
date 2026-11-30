# 影像分析模組標準介面（IMAGE_ANALYSIS_API）

程式碼：`web/src/image-analysis/`（`types.ts`、`registry.ts`、`index.ts`、`modules/`）

## 1. 介面

```ts
interface AnalysisModule {
  id: string; version: string; label: string
  models: { file: string; bytes: number; license: string }[]   // 檔案放 web/public/models/
  accepts(input: { origin: 'search' | 'own_upload'; calibration?: Calibration }): boolean
  run(input: AnalysisInput, signal: AbortSignal): Promise<AnalysisResult>
}

interface AnalysisInput {
  photoKey: string          // persona.ts photoKey(photo)
  bitmap: ImageBitmap       // 長邊 ≤ 512，已由主程式取得；模組不可自行向原站下載
  srcWidth: number; srcHeight: number
  origin: 'search' | 'own_upload'
  calibration?: Calibration // 只有本人同意的校準模式才有
}

interface Calibration { consent: true; adultConfirmed: true; heightCm: number; underBustCm?: number; views?: ('front'|'side'|'back')[] }

interface AnalysisResult { module: string; version: string; ok: boolean; error?: string; ms: number; fields: Record<string, Measured>; outline?: Blob }

interface Measured<T = string | number> {
  value: T | null; unit?: string
  source: 'official' | 'page' | 'ai' | 'user' | 'none'
  method: string            // 例：'mediapipe-pose-lite@1.2.3 + calibration(height)'
  confidence?: number       // 0～1
  range?: [number, number]  // 估算數字必填，否則登錄表自動作廢
  note?: string             // 繁體中文
}
```

登錄：在 `web/src/image-analysis/index.ts` 呼叫 `register(module)`。
執行：`runAll(input, signal, onResult)` 依序執行所有 `accepts()` 為 true 的模組；可快取的搜尋模組成功結果以 `photoKey|moduleId` 存在 `localStorage['wp-ia-results']`，`version` 改變即失效。本人上傳的結果及任何輪廓圖由呼叫端保留在工作階段，略過快取讀寫。

## 2. 欄位對照表（`fields` 的 key）

人物資訊面板會把模組結果當作 `ExtraField`，**只填補「未確認」的欄位**（原始網頁資料與使用者輸入永遠優先）。

| key | 面板欄位 | 允許的 source | 說明 |
|---|---|---|---|
| `height` | 身高 | `user`／`ai`（僅校準模式） | cm |
| `bust` | 胸圍 | `user`／`ai`（僅校準模式） | cm，需 `range` |
| `waist` | 腰圍 | 同上 | cm，需 `range` |
| `hip` | 臀圍 | 同上 | cm，需 `range` |
| `cup` | 日規罩杯 | `user`／`ai`（僅校準模式） | `AA`～`K`、`K 以上`；用 `persona.ts` 的 `jpCup(bust, under)` 換算 |
| `clothing` | 服裝類型 | `ai` | 文字 |
| `style` | 攝影風格 | `ai` | 文字 |
| `quality` | 照片畫質 | `ai` | 文字 |
| `angle`、`pose`、`composition` | AI 細節區 | `ai` | 文字 |

**不得提供的欄位**：`name`、`nationality`、`age`、`visualAge`（不以影像推測身分、國籍、年齡）。

## 3. 尺寸估算（本人同意的校準測量模式）

- `accepts()` 必須是 `measurementAllowed(input)`：`origin === 'own_upload'`、`calibration.consent === true`、`calibration.adultConfirmed === true`、`heightCm > 0`。
- 搜尋結果、收錄的照片、他人照片一律不接受（`origin: 'search'`）。
- 每個估算數字必須附 `range`（誤差範圍）與 `method`；無法估算就 `value: null`。
- 疑似未成年時面板會強制隱藏身形欄位（`persona.ts`）。
- 結果只存在使用者裝置，不上傳、不寫入資料庫。

### 本機輪廓與尺寸評估

入口位於人物資訊面板內。上傳使用者本人的 JPEG、PNG 或 WebP，需確認成年與同意並填寫實測身高。上限為 20 MiB 與 4,000 萬像素，推論輸入長邊最多 512 像素。面板對標示疑似未成年的照片隱藏新模組。收合人物資訊面板或翻頁會取消任務並清除該次的照片、輪廓及圍度紀錄。

- `body-outline` 只接受 `measurementAllowed()` 允許的輸入。單人姿勢與遮罩推論在獨立 Web Worker 上執行。Worker 僅允許同站 GET 且拒絕重新導向，SDK 遙測在送出前即被封鎖。開始下一次分析時重新建立 Worker，可藉由終止 Worker 中止模型載入與推論。模型載入及推論逾時上限 30 秒。
- `outline` 為透明 PNG，輪廓取自人物機率遮罩。 `chestRatio`、`waistRatio`、`hipRatio` 為相對肩線的像素寬度百分比。掃描線依肩、髖關節定位，腰線與胸線採固定相對高度。遮擋、衣料、手臂、裁切、角度及模型漏偵都會影響輸出。訊號不足的欄位為 `null`。直接回傳的 `range` 表示遮罩閾值敏感度，僅描述該圖的量測穩定度。尚無人體實測誤差驗證。
- 實測身高僅用於校準條件檢查。照片功能的輸出是輪廓與二維可見比例。獨立尺寸表單接收本人實測、經授權的公開實測、有方法與誤差的校準估算，空白圍度顯示未知。這些資料由使用者填寫，來源的授權與量測方式由使用者確認。分析模組沒有圖片上傳服務或網路資料擷取流程。
- 日規參考沿用 `persona.ts` 的 `jpCup()`。AA 以 7.5 cm 為中心，A 以 10 cm 為中心，每 2.5 cm 一級，36.25 cm 起顯示「K 以上」。校準估算的胸圍與下胸圍誤差會合併到差值區間。跨級時顯示未知。品牌內衣與服裝獨立依明示區間比對，完整輸入區間必須落入對應尺碼。品牌內衣區間有不同尺碼重疊時不給單一尺碼。
- 使用同站既有 `web/public/models/pose_landmarker_lite.task`（5,777,746 bytes，Apache-2.0），檔案 SHA-256 與 Google 官方文件所連結的 [LiteRT 模型卡](https://huggingface.co/litert-community/MediaPipe-PoseLandmarker-Lite) 權重相符。沿用 @mediapipe/tasks-vision 1.2.3（Apache-2.0）、同站 module loader（336,662 bytes）與 WASM（14,665,738 bytes）。既有 ONNX Runtime Web 的 MobileNetV2 用途為分類，TensorFlow.js 在此會額外引入執行環境。姿勢模型的內建遮罩在此執行版本未能穩定回傳，另使用 [MediaPipe Selfie Segmenter Square](https://huggingface.co/litert-community/MediaPipe-ImageSegmenter-Selfie-Square) 分割。新增 `selfie_segmenter.tflite`（249,537 bytes、Apache-2.0、SHA-256 `191ac9529ae506ee0beefa6b2c945a172dab9d07d1e802a290a4e4038226658b`）及授權副本。新增 WASM 與套件皆為 0。兩個 Task 各自初始化 WASM，網路傳輸量取決於瀏覽器快取。
- 模型與 WASM 不在現有 PWA 預先快取範圍內。資源是否能斷網重用視瀏覽器快取情況而定。首次完全離線、實機手機效能及跨瀏覽器相容性尚未驗證。

#### 指定日本品牌尺寸表

以品牌可授權使用的尺寸表資料自行整理 JSON，再於面板貼上並確認授權。以下只示範資料格式，數字為測試資料。每個區間為含端點的公分值。缺少品類時填空陣列，至少提供一個品類。品牌表可直接使用 `L70` 等 K 以上的尺碼。

```json
{
  "brand": "測試用尺寸表",
  "source": "https://example.invalid/size",
  "bra": [{ "size": "L70", "under": [68, 72], "difference": [36.25, 38.75] }],
  "clothing": [{ "size": "M", "bust": [104, 110], "waist": [68, 72], "hip": [89, 93] }]
}
```

短測指令（`web/`）

```sh
./node_modules/.bin/esbuild scripts/test-body-size.ts --bundle --platform=node --format=esm --outfile=/tmp/wp-test-body-size.mjs --log-level=error
node /tmp/wp-test-body-size.mjs
```

## 4. 效能要求

- 運算一律在 Web Worker；主執行緒單次工作 < 50 ms（以 `PerformanceObserver('longtask')` 驗證）。
- 模型首次下載後要能被瀏覽器快取（放 `web/public/models/`，由 GitHub Pages 提供）。
- 手機（中階 Android，Chrome）單張分析目標 < 3 秒；模型總下載量新增 < 60 MB。
- 必須尊重 `AbortSignal`：使用者翻頁時立即停止。

## 5. 內建分析（參考實作，不屬於擴充模組）

`web/src/vision.worker.ts`：MediaPipe Pose Landmarker lite ＋ MobileNetV2 ＋ 畫質計算。
在 Chrome（桌機）實測：首張含模型載入約 2.4 秒、之後約 0.2 秒；主執行緒長任務 0 次、最長畫格間隔 17 ms。

## 6. V2 瀏覽面板與本機視覺（Opus 整合 PR #2 後的版本）

版面沿用 PR #2：標題顯示人物姓名（未知時顯示自動展示名稱），年齡與身高兩欄、胸圍／腰圍／臀圍／日規罩杯四欄，未知顯示「—」；
「視覺分析細節」「資料來源與完整欄位」「進階尺寸工具」預設收合；「編輯」可手動輸入、儲存、清除全部 15 個欄位（只存在本機）。

- **圖片理解**：使用 `web/src/vision.ts` 的常駐 Worker（Pose Landmarker Lite＋MobileNetV2＋畫質）。翻頁時以 `AbortSignal` 中止：正在運算的那張會直接結束 Worker（下一張自動重建，模型走瀏覽器快取）。結果存在 `localStorage['wp-persona-vision']`，同一張照片不重算。
- **不在一般瀏覽產生輪廓**：搜尋結果與他人照片不做人體分割；輪廓與比例只在「進階尺寸工具」中、本人上傳並同意的照片上執行（PR #2 的 browse-vision 已移除）。
- **圖片描述（選配）**：設定頁選擇 Qwen3.5-0.8B 後，面板出現「圖片描述」，見 `web/src/caption.ts`。
- **公開資料**：讀取照片已帶入的標題、描述及標籤，保留原始來源連結；未新增原始頁擷取或跨站搜尋。
- **尺寸資料**：優先使用可歸屬的公開數值，其次為已勾選「本人同意的皮尺實測」的使用者資料（`browse-persona.ts`）；日規罩杯需有日規來源或本人量測換算。

### 多模態模型評估

現有 MobileNetV2 是固定類別分類器，搭配姿勢、前景遮罩及像素特徵可產生欄位。現行文字助手亦無法看圖。自由描述已由 Opus 另行整合 Qwen3.5-0.8B（選配，見 `web/src/caption.ts`）；以下為 Codex 的候選評估紀錄。本次只查核候選模型的官方資料和公開匯出權重，未整合或下載候選模型。大小為指定量化組合的主要 ONNX 權重加總，未含執行檔、Tokenizer、解碼暫存及 GPU 記憶體。

| 模型 | 權重與授權 | 手機瀏覽器評估 |
|---|---|---|
| [SmolVLM2 500M](https://huggingface.co/HuggingFaceTB/SmolVLM2-500M-Video-Instruct/tree/main/onnx) | q4 約 485 MB，Apache-2.0 | 可做圖像描述、問答，也能處理影片。有 ONNX 匯出，下載與記憶體成本仍高於目前瀏覽管線，手機 WebGPU 未實測。 |
| [Qwen3-VL 2B](https://huggingface.co/Qwen/Qwen3-VL-2B-Instruct) | [社群 WebGPU q4f16 匯出](https://huggingface.co/huggingworld/Qwen3-VL-2B-Instruct-ONNX)約 1.37 GB，兩方模型卡皆標 Apache-2.0 | 支援多語視覺問答與圖片文字理解。此匯出有 Transformers.js WebGPU 用法，權重下載及 GPU 記憶體需求偏高，手機未實測。 |
| [Florence-2-base](https://huggingface.co/onnx-community/Florence-2-base) | q4 約 333 MB（合併解碼器、詞嵌入、編碼器及視覺編碼器），MIT | 有 Transformers.js WebGPU 示範，支援描述、物件及區域任務。是三款中權重較小的描述模型，手機未實測。 |

[手機版面截圖](assets/persona-panel-v2-mobile.webp)取自桌面 Chromium 的 Pixel 7 模擬視窗，使用合成測試照片和人物資料。
