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

interface AnalysisResult { module: string; version: string; ok: boolean; error?: string; ms: number; fields: Record<string, Measured> }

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
執行：`runAll(input, signal, onResult)` 依序執行所有 `accepts()` 為 true 的模組；成功結果以 `photoKey|moduleId` 存在 `localStorage['wp-ia-results']`，`version` 改變即失效。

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

上傳入口（own_upload 的 UI）目前**尚未實作**，屬於 Codex 範圍：建議在 `web/src/image-analysis/` 內新增獨立元件，
再由 Opus 決定放在哪個頁面。

## 4. 效能要求

- 運算一律在 Web Worker；主執行緒單次工作 < 50 ms（以 `PerformanceObserver('longtask')` 驗證）。
- 模型首次下載後要能被瀏覽器快取（放 `web/public/models/`，由 GitHub Pages 提供）。
- 手機（中階 Android，Chrome）單張分析目標 < 3 秒；模型總下載量新增 < 60 MB。
- 必須尊重 `AbortSignal`：使用者翻頁時立即停止。

## 5. 內建分析（參考實作，不屬於擴充模組）

`web/src/vision.worker.ts`：MediaPipe Pose Landmarker lite ＋ MobileNetV2 ＋ 畫質計算。
在 Chrome（桌機）實測：首張含模型載入約 2.4 秒、之後約 0.2 秒；主執行緒長任務 0 次、最長畫格間隔 17 ms。
