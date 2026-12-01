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
