// 影像分析擴充模組入口。新增模組後在這裡 register()；目前沒有登錄任何擴充模組
// （內建的姿勢／服裝／畫質分析在 web/src/vision.ts，屬於網站主體，不經過這裡）。
export { register, listModules, runAll, measurementAllowed, cached } from './registry'
export type * from './types'

// 例：
// import { register } from './registry'
// import { bodyMeasureCalibrated } from './modules/body-measure-calibrated'
// register(bodyMeasureCalibrated)
