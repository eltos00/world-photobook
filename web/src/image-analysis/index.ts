// 影像分析擴充模組入口。V6 起一般人物資訊不再登錄身形測量模組；外觀分析見 web/src/vision.ts 與 consistency.ts。
export { register, listModules, runAll, measurementAllowed, cached } from './registry'
export type * from './types'
