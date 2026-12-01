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

## 7. V3–V5 一次開啟、人物標記與立體驗證

- 人物面板開啟才啟動視覺及公開資料流程。視覺推論使用顯示中的圖片，翻頁或收合停止舊工作，成功輪廓按顯示網址暫存在本次瀏覽。原始網頁與圖片網址保持獨立，詳細來源、手動修正及進階尺寸工具由「編輯」進入。
- A 模式沿用 MediaPipe 與 MobileNetV2。可見完整度採關節可見度與畫框，比例採遮罩掃描線，可信度標示遮罩閾值穩定性。衣料訊號只用可辨識的服裝類別提示可能遮擋，訊號不足時保留未知。一般瀏覽只提供可見外形與相對像素比例，不從照片生成公分、罩杯或年齡。疑似未成年隱藏輪廓及尺寸。
- 日期、發表人物與可公開數值從已帶入的 metadata、可讀取的原始網頁、手動標記及已來源化的人物資料取得。原始網頁受 CORS 限制時保留搜尋或相簿傳入的文字。Metadata 包含 title、alt、Open Graph 與明確指向主角的 JSON-LD，作者欄不作為人物候選。本機文字 AI 就緒時可以補候選，採原文逐字比對。來源不足或同名時由使用者確認，單憑名稱不自動把不同人物合併。
- `wp_people` 保持主檔，`aliases` 沿用既有欄位。新增 `wp_photo_person_tags`、`wp_person_field_overrides`、`wp_person_lookup_cache`。標記與來源都以人物 ID 連結，照片角色以 `canonical_key` 或保留 query 的圖片 URL 識別。解除寫入空人物標記，原始標題仍可顯示。既有同名合併會移轉標記與修正，合併目標的人工值優先。
- `wp-gw` 的 `person_profile` 只在有明確人物 ID 後使用。30 天內由資料庫原子保留同一人物的搜尋資格，一次查詢只走 Brave Web 且沿用共享日／月額度。只保存摘要中的明示事實、來源 URL、時間和差異，不保存摘要原文。未曾實際呼叫搜尋 API 的失敗可稍後再試。正式搜尋驗收需有已設定的 Brave 金鑰及 Supabase 授權環境。
- 日本罩杯參考採 [Wacoal 公開說明](https://www.wacoal.jp/advice/contents/post-15.html) 的上下胸圍差值中心級距，以程式計算中心，不複製品牌尺寸表。J、K 及 K 以上延用既有 2.5 cm 級距作參考。一般版支援有依據的上下胸圍自動換算。品牌服裝尺碼使用指定品牌表，缺表時保留未知。
- 部署時應先由 Opus 套用 `009_wp_person_tags.sql`，再部署新版 `wp-gw` 與前端。三張新表採擁有者 RLS，查詢資格 RPC 限 service role。此 PR 無部署操作。

### B 模式的初步驗證

僅在進階工具開啟時載入，使用本人確認成年且同意、同姿勢、同尺度標定的 4–6 張近正交照片。每張提供原始像素中的人物中心、地面位置、相機角和像素／cm。Worker 依視角相交局部遮罩截面，產出近似軀幹外殼、指定高度的寬度／厚度和周長，可匯出 OBJ。輸入或輪廓不足會降級至第一張可用照片的 A 分析。未能獨立驗證的網格不填寫至人物面板。罩杯仍以獨立本人皮尺值換算。

實際 Blender 合成人偶四視角輸入經 MediaPipe 模型及輪廓 Worker 計算，產出 1,968 頂點及 1,922 面。以下比較對象為獨立已知的人偶軀幹橢球截面，屬幾何驗證，無真人量測精度涵義。

| 部位 | 外殼周長（cm） | 合成軀幹參考（cm） | 有號差（cm） |
|---|---:|---:|---:|
| 上胸 | 158.08 | 113.74 | +44.34 |
| 下胸 | 148.75 | 118.50 | +30.25 |
| 腰 | 124.28 | 117.43 | +6.85 |
| 臀 | 107.74 | 99.47 | +8.27 |

手臂、衣物及交疊遮罩可使橫截面被放大。上述結果支持「外殼原型」定位，尚無法驗收真人尺寸。工具以分割與像素量化變動顯示區間，沒有用此區間宣稱統計可信度。對獨立量測差超過 4 cm 或 10%（取較大值）時顯示研究提示。理想六視角的橢圓截面另測得真值約 88.98 cm、估算 90.89 cm，誤差 +1.91 cm，也不能拿來推論真人誤差。

### 短測與畫面

- [手機版面](assets/persona-v345-overview.webp)及[以測試公開資料填寫後的畫面](assets/persona-v345-profile.webp)均取自桌面 Chromium 的 Pixel 7 模擬，照片與人物資料皆為測試素材。人物面板高約 258／839 px（30.7%）。A 點擊到完成約 4.4–5.6 秒（包含冷載入、開發頁及測試環境），測試有時錄得一次啟動長任務。B 四視角實際 Worker 約 0.23–0.66 秒。vivo X200 Pro、Safari 與真人獨立實測仍待驗收。
- 新增模型及 JS 套件均為零。Pose Landmarker Lite 5,777,746 bytes、Selfie Segmenter 249,537 bytes、既有 MobileNetV2 13,964,571 bytes。


## 8. Opus 整合 PR #3 的調整

- **V3 一般瀏覽的人體輪廓與腰／肩、臀／肩比例已移除**（`browse-outline.ts` 刪除）。與 PR #2 相同原則：搜尋結果與他人照片不做人體分割或身形比例分析；輪廓、比例、立體外殼只在「進階尺寸工具」中、本人同意上傳的照片上執行（`measurementAllowed`）。
- V4 多視角立體工具（HullPanel）保留：只接受本人上傳、成年與同意確認的照片，數字只留在研究工具。
- V5 人物標記、同寫真集批次標記、公開資料查詢（`wp-gw` `person_profile`）保留：只查使用者已確認的人物、每人 30 天一次、只採官方或個人資料頁、已知未成年不查詢。
- 補回使用者要求保留的欄位：展示名稱、國籍、作品來源國家、原始來源網址（顯示與本機修正）。姓名未知時標題顯示展示名稱。

## 8. V6 一般人物面板

面板開啟後才開始。一般版與編輯版均已移除舊有上傳、尺寸校準、來源網址輸入及儲存換算表單。保留人物標記、公開資料搜尋及離開欄位時自動保存的修正功能。已確認標記共用人物 ID；未標記照片的修正存於同一裝置，僅套用到該照片。原有個人尺寸紀錄可讀，瀏覽面板不再由圍度換算罩杯。資料以「公開資料」「手動修正」「AI 粗估」標記。外觀分析失敗、重新分析或翻頁均不觸發額外的公開搜尋。

- 以現有來源資料、原始網頁、既有人物標記及人物資料庫確認人物。只有原文或標記能可靠連結的既有人物才自動補搜，例如明確姓名與相同人物來源，或同時有相同完整出生日期。單憑姓名的同名或新人物保留候選與未知資料供修正。沿用原有 30 日閘道快取及額度。原始網頁拒絕 CORS 時使用已帶入的 metadata。
- 圖片資料讀取自檢視器實際顯示的網址，Pose 與 MobileNetV2 的結果、Selfie 遮罩在 Worker 合成。畫面景別同時要求足夠可見的關節與未裁切分割邊界。肩線及腰線用像素截線相對臀線，腰部曲線須在多個遮罩閾值及鄰近列上一致。頭身、腿身及上下半身比例須通過全身門檻，頭身另需可用頸線。側身、斜視、彎坐、明顯有影響的衣料或模型矛盾會省略比例。衣物遮擋的類別訊號不足時顯示未知。
- 外輪廓包含衣物與頭髮。各比例屬該張照片中的可見像素比例。範圍反映不同閾值和取樣位置，無人體量測精度的涵義。沒有可信的場景尺度輸入，身高欄使用公開或手動資料，其餘保留未知。外觀流程不填入公分、圍度、罩杯或年齡。
- 外觀快取最多 16 張、限本次工作階段。姿勢、服裝及畫質沿用裝置快取，鍵包含實際顯示的圖片網址。收合或翻頁會取消可中止工作並釋放輪廓 URL。「重新分析」只重跑本機流程，人物修正與公開資料維持原有狀態。

### 模型選擇與驗證

V6 新增模型與套件為零。沿用 Pose Landmarker Lite（5.78 MB）、Selfie Segmenter（0.25 MB）與 MobileNetV2（13.96 MB）。照片描述沿用使用者原先選擇自動模式的 Qwen3.5 設定，文字不作為比例或人物資料來源。

| 另評估模型 | 權重檔案中繼資料與用途 | V6 決定 |
|---|---|---|
| [SmolVLM2 500M](https://huggingface.co/HuggingFaceTB/SmolVLM2-500M-Video-Instruct/tree/main/onnx) | q4 主要 ONNX 檔約 485 MB，Apache-2.0，可提供圖像文字描述。 | 需要更充分的語意描述時優先評估。未下載或實測 Android Chrome。 |
| [Qwen3-VL 2B](https://huggingface.co/huggingworld/Qwen3-VL-2B-Instruct-ONNX) | 社群 q4f16 WebGPU 匯出約 1.37 GB，Apache-2.0，可做多語視覺問答。 | 手機下載與運行成本較高。未整合或實測。 |
| [Depth Anything V2 Small](https://huggingface.co/onnx-community/depth-anything-v2-small/tree/main/onnx) | q4f16 約 19.13 MB、q4 約 27.40 MB，Apache-2.0，輸出相對深度。 | 無法提供通用的人體尺度或解決衣物遮擋。未整合或實測。 |

[手機版面](assets/persona-v6-mobile.webp)為桌面 Chromium 的 Pixel 7 模擬，照片及公開資料回應是合成測試素材。Pose 與 Selfie 實際運算。模擬面板高約 378／839 px，初次開啟到輪廓約 4.9 秒。樣本產出肩線／臀線 132–135%、腰線／臀線 84–86%。分割與關節未共同通過全身門檻，因此未顯示頭身及腿身數字。合成遮罩單元測試另覆蓋有合格訊號時的頭身與腿身輸出和不合格案例。公開人物查詢為攔截測試回應，未使用正式 Brave 額度。實機 Android 和 Safari 尚未測試。


### V6 正式整合

以 PR #5 自動保存、人物識別及可見比例為發布基線，吸收 PR #4 的景別邊界檢查、選配圖片描述矛盾檢查、網址防護與舊程式清理。已刪除上傳校準的模組註冊、品牌查表與沒有網站入口的立體工具。上述 V4／V5 的操作指令為歷史紀錄。現行測試指令為 `npm run test:people`、`npm run test:v6` 及 `npm run test:persona`。

人物查詢維持既有的 Brave 30 日快取與授權閘道。本版沒有變更 Edge Function、資料庫結構或金鑰。從「重新分析」清除姿勢、外觀及選配圖片描述的快取，並維持既有公開資料與手動修正。

正式站由 GitHub Pages 的 `gh-pages` 根目錄發布 `web/dist`。發布時從通過審查的 `main` 提交建置，發布提交訊息附上來源 SHA。發布後核對 Pages 回報的提交及 HTTP 資源，舊版仍留在 Git 歷史。需要回滾時在 `gh-pages` 以一般反向提交撤回該次發布，重新核對 Pages 的建置結果與站點資源。
