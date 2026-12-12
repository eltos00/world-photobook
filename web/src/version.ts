import { version } from '../package.json'
declare const __WP_BUILD__: {version:string}
export const appVersion = typeof __WP_BUILD__==='undefined'?version:__WP_BUILD__.version
