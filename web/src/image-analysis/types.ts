// 影像分析模組的標準介面（Codex 開發範圍）。詳細規格見 docs/IMAGE_ANALYSIS_API.md。
// 原則：每個數值都獨立記錄「資料來源、估算方式、可信度、誤差範圍」；沒有可靠依據就回傳 null，不得產生隨機或虛構數字。

/** 資料來源（與人物資訊面板的標記一致） */
export type Source = 'official' | 'page' | 'ai' | 'user' | 'none'

/** 單一分析數值 */
export interface Measured<T = string | number> {
  value: T | null            // 沒有可靠結果時為 null（面板顯示「未確認」）
  unit?: string              // 例如 'cm'
  source: Source             // 'ai' = 本機視覺估算；'user' = 使用者／本人提供
  method: string             // 估算方式，例如 'mediapipe-pose-lite@1.2.3 shoulder/hip ratio'
  confidence?: number        // 0～1；模型或方法本身的信心
  range?: [number, number]   // 估算數值的誤差範圍（例如 [84, 90]）；有估算數字時必填
  note?: string              // 給使用者看的補充說明（繁體中文）
}

/** 分析輸入：一律是瀏覽器在本機取得的圖片（不經本站伺服器、不上傳） */
export interface AnalysisInput {
  photoKey: string           // persona.ts 的 photoKey(photo)，用來保存結果
  bitmap: ImageBitmap        // 已縮小（長邊 ≤ 512）的圖片；模組不得自行向原站重新下載
  srcWidth: number           // 原圖寬高（縮小前）
  srcHeight: number
  /** 照片來源：'search' = 搜尋結果或收錄的他人照片；'own_upload' = 使用者自己從裝置上傳 */
  origin: 'search' | 'own_upload'
  /** 本人同意的校準測量模式才會有的資料（皮尺實測）；他人照片一律為 undefined */
  calibration?: Calibration
}

/** 本人同意的校準資料（只在 origin === 'own_upload' 且 consent === true 時有效） */
export interface Calibration {
  consent: true              // 本人明確同意以自己的照片做尺寸估算
  adultConfirmed: true       // 使用者確認照片中的本人已成年
  heightCm: number           // 本人身高（皮尺／身高計）
  underBustCm?: number       // 本人下胸圍（皮尺）
  views?: ('front' | 'side' | 'back')[] // 多角度照片的角度
}

/** 分析結果 */
export interface AnalysisResult {
  module: string             // 模組 id
  version: string            // 模組版本（模型或演算法有變更就要升版，舊快取會失效）
  ok: boolean
  error?: string             // 繁體中文錯誤說明（會顯示在面板）
  outline?: Blob             // 僅限工作階段使用的透明 PNG 輪廓
  ms: number                 // 運算耗時
  fields: Record<string, Measured> // 欄位名稱見 docs/IMAGE_ANALYSIS_API.md 的「欄位對照表」
}

/** 分析模組 */
export interface AnalysisModule {
  id: string                 // 例如 'pose-basic'、'body-measure-calibrated'
  version: string
  label: string              // 面板顯示名稱（繁體中文）
  /** 需要的模型檔（放在 web/public/models/，由本站提供；不得從執行期外部 API 取得） */
  models: { file: string; bytes: number; license: string }[]
  /** 這個模組可以處理哪些照片；尺寸估算模組必須只接受 own_upload + calibration */
  accepts(input: Pick<AnalysisInput, 'origin' | 'calibration'>): boolean
  /** 在 Web Worker 內執行（不得阻塞主執行緒）；收到 signal.aborted 時要盡快停止 */
  run(input: AnalysisInput, signal: AbortSignal): Promise<AnalysisResult>
}
