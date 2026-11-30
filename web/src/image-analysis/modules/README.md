# 分析模組放這裡

每個模組一個檔案（必要時一個子目錄），匯出一個符合 `AnalysisModule`（`../types.ts`）的物件，
再到 `../index.ts` 用 `register()` 登錄。

- 模型檔放 `web/public/models/`，並在模組的 `models` 欄位寫明檔名、大小、授權。
- 運算必須在 Web Worker 內進行（可參考 `web/src/vision.worker.ts`）。
- 尺寸估算類模組的 `accepts()` 必須回傳 `measurementAllowed(input)`（見 `../registry.ts`）。

完整規格：`docs/IMAGE_ANALYSIS_API.md`
