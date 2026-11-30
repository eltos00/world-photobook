// 影像分析擴充模組入口。
import { register } from './registry'
import { bodyOutline } from './modules/body-outline'

register(bodyOutline)

export { register, listModules, runAll, measurementAllowed, cached } from './registry'
export type * from './types'
