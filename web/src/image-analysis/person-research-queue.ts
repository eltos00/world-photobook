import { reactive, ref, watch } from 'vue'
import { gwCall } from '../api'
import { sb } from '../sb'
import type { Observation } from './people-store'

export const researchLabels = { birth:'出生日期／年齡', height:'身高', name:'公開別名', background:'公開背景', bust:'上胸圍', under:'下胸圍', waist:'腰圍', hip:'臀圍', cup:'內衣罩杯', braLabel:'內衣尺碼' }
export type ResearchField = keyof typeof researchLabels
export const researchFields = Object.keys(researchLabels) as ResearchField[]
export const measurementFields: readonly ResearchField[] = ['bust','under','waist','hip','cup','braLabel']
export type ResearchTask = ResearchField | 'measurements'
export type TaskState = 'waiting' | 'searching' | 'reading' | 'parsing' | 'found' | 'missing' | 'cached' | 'locked' | 'stopped' | 'api-error' | 'quota'
export const taskLabels: Record<TaskState,string> = { waiting:'尚未查詢', searching:'正在查詢', reading:'正在讀取來源', parsing:'正在整理資料', found:'已取得資料', missing:'查無可靠資料', cached:'已使用快取', locked:'使用者已鎖定', stopped:'已停止', 'api-error':'API 請求失敗',quota:'額度已達上限，等待繼續' }
type TaskResult = { state: TaskState; apiCalls: number; observations?: Observation[]; result?: {
  observations?: Observation[]; checks?: { query:string; provider:string; status:string; hits:number; apiCalls?:number; at?:string; sources?: {url:string;title:string;status?:string;aiCitation?:boolean}[]; shape?:Record<string,number> }[];
  referenceVersion?: number; cupVersion?: number; braSizeChecked?: boolean; reason?: string; reasons?: Record<string,number>; failure?:boolean; quota?:string; articleReads?:{url:string;status:string;fields:string[]}[]
}; reason?:string }
export type ResearchRow = { field:ResearchTask; state:TaskState; attempted:number; result:TaskResult['result'] }
export type ResearchProvider = 'google' | 'brave' | 'dual'
export type ResearchSubject = { personId?:number; name:string; source:string; language:string; provider?:ResearchProvider; targetOnly?:boolean }

const settingsKey = 'wp-person-research-settings'
const defaults = { provider:'google', auto:true, perField:true, maxAttempts:3, concurrency:2, preferHistory:true, readArticles:true, maxCalls:5 }
let restored = {}
try { restored = JSON.parse(localStorage.getItem(settingsKey) || '{}') } catch { /* 使用預設值 */ }
export const researchSettings = reactive({ ...defaults, ...restored })
watch(researchSettings, () => localStorage.setItem(settingsKey, JSON.stringify(researchSettings)))

export async function researchKey(subject: ResearchSubject) {
  if (subject.personId) return 'person:' + subject.personId
  if (!subject.source && !subject.targetOnly) return ''
  const name = subject.name.normalize('NFKC').replace(/[^\p{L}\p{M}\p{N} .・·’'-]/gu, '').trim().slice(0,70)
  const evidence = subject.targetOnly ? '' : new URL(subject.source.slice(0,1200)).href.split('#')[0] + '\n'
  const digest = await crypto.subtle.digest('SHA-256',new TextEncoder().encode(evidence + name.toLowerCase()))
  return (subject.targetOnly ? 'target:' : 'source:') + Array.from(new Uint8Array(digest),x=>x.toString(16).padStart(2,'0')).join('')
}
export async function researchRows(key:string): Promise<ResearchRow[]> {
  if (!key) return []
  const {data,error} = await sb.from('wp_person_research_tasks').select('field,state,attempted,result').eq('subject',key)
  if (error) throw new Error(error.message)
  return data as ResearchRow[]
}
export const observationRows = (rows:ResearchRow[]) => rows.flatMap(row=>row.result?.observations || [])
const bounded = (value:number,max:number) => Math.max(1,Math.min(max,Math.trunc(value) || 1))

/** 面板關閉後不發送新請求。已抵達閘道的工作仍會保存結果。 */
export class PersonResearchQueue {
  readonly states = reactive<Partial<Record<ResearchField,TaskState>>>({})
  readonly status = ref('')
  readonly storage = ref('')
  readonly calls = ref(0)
  readonly running = ref(false)
  readonly quota = ref(false)
  private generation = 0
  private subjectKey = ''

  private paused(): string[] {
    try {
      const saved: unknown = JSON.parse(localStorage.getItem('wp-person-research-paused') || '[]')
      return Array.isArray(saved) ? saved.filter((key):key is string => typeof key === 'string') : []
    } catch { return [] }
  }

  private savePaused(keys: string[]) {
    try { localStorage.setItem('wp-person-research-paused',JSON.stringify(keys.slice(-100))) } catch { /* 本次面板仍可停止 */ }
  }

  pause() {
    if (this.subjectKey) this.savePaused([...new Set([...this.paused(),this.subjectKey])])
    this.stop()
  }

  stop() {
    this.generation++
    if (!this.running.value) return
    this.running.value = false
    for (const field of researchFields) if (['waiting','searching','reading','parsing'].includes(this.states[field] || ''))
      this.states[field] = 'stopped'
    this.status.value = '已停止後續調查，已送出的請求仍可能計入額度'
  }

  async run(subject:ResearchSubject, fields:ResearchField[], options:{
    refresh?:boolean; resume?:boolean; maxCalls?:number; prepare?:()=>Promise<void>; current:(field:ResearchField)=>'found'|'locked'|undefined;
    apply:(observations:Observation[],task:ResearchTask,result:TaskResult)=>void
  }) {
    this.stop()
    const generation = ++this.generation
    for (const field of fields) this.states[field] = options.current(field) || 'waiting'
    const alive = () => generation === this.generation
    this.running.value = true
    this.quota.value = false
    this.calls.value = 0
    this.storage.value = '正在讀取已保存資料'
    this.subjectKey = ''
    this.status.value = '正在載入歷史人物資料'
    try {
      await options.prepare?.()
      if (!alive()) return
      for (const field of fields) this.states[field] = options.current(field) || 'waiting'
      const key = await researchKey(subject)
      if (!alive()) return
      this.subjectKey = key
      const history = await researchRows(key)
      if (!alive()) return
      this.storage.value = history.length ? '已載入保存的人物欄位' : '尚無逐欄位紀錄'
      const limits = { tries:bounded(researchSettings.maxAttempts,3),
        calls:Math.max(0,Math.min(50,Math.trunc(researchSettings.maxCalls) || 0,options.maxCalls ?? 50)), articles:researchSettings.readArticles }
      const repairBirth = fields.includes('birth') && history.some(row=>row.field === 'birth' && row.state === 'missing' && !row.result?.referenceVersion)
      const blockedByQuota=(row:ResearchRow)=>!!row.result?.quota || row.result?.checks?.slice(-1)[0]?.status==='daily_cap'
      for (const row of history) {
        options.apply(row.result?.observations || [],row.field,{state:'cached',apiCalls:0,result:row.result})
        if (!options.refresh && row.field !== 'measurements' && !measurementFields.includes(row.field) &&
            !(repairBirth && row.field === 'birth') && ['found','missing'].includes(row.state))
          this.states[row.field] = options.current(row.field) === 'locked' ? 'locked' :
            (row.state === 'found' || options.current(row.field)==='found') ? (researchSettings.preferHistory ? 'cached' : 'found') : row.state
        if (!options.refresh && (row.result?.failure || blockedByQuota(row)) && row.field!=='measurements' && !options.current(row.field))
          this.states[row.field] = blockedByQuota(row) ? 'quota' : 'api-error'
      }
      for (const field of fields) {
        const current = options.current(field)
        if (this.states[field]==='waiting' && current) this.states[field]=current === 'found' && researchSettings.preferHistory ? 'cached' : current
      }
      const measurementHistory = history.find(row=>row.field==='measurements')
      for (const field of fields.filter(field=>measurementFields.includes(field))) {
        const current = options.current(field)
        if (current) this.states[field] = current === 'found' && researchSettings.preferHistory ? 'cached' : current
        else if (!options.refresh && measurementHistory && ['found','missing'].includes(measurementHistory.state) &&
          (field==='braLabel' ? measurementHistory.result?.braSizeChecked : (measurementHistory.result?.cupVersion || 0) >= 5)) this.states[field] = 'missing'
        else if (!options.refresh && measurementHistory) {
          if (blockedByQuota(measurementHistory)) this.states[field]='quota'
          else if (measurementHistory.result?.failure) this.states[field]='api-error'
        }
      }
      if (!options.refresh && !options.resume && history.some(row=>blockedByQuota(row) && (row.field==='measurements' ? fields.some(field=>measurementFields.includes(field)) : fields.includes(row.field)))) {
        this.quota.value=true
        this.status.value='搜尋額度已達上限，已保留待查欄位'
        return
      }
      const paused = this.paused()
      if (paused.includes(key)) {
        if (options.refresh || options.resume) this.savePaused(paused.filter(saved => saved !== key))
        else if (fields.length) {
          for (const field of fields) if (this.states[field] === 'waiting') this.states[field] = 'stopped'
          this.status.value = '已載入已保存資料，後續調查已暫停'
          return
        }
      }
      let reserved = 0
      const provider = subject.provider || researchSettings.provider
      const needsBraSize = () => fields.includes('braLabel') && ['found','locked'].includes(options.current('cup') || '') &&
        !options.current('braLabel') && (options.refresh || this.states.braLabel!=='missing')
      async function attempt(this:PersonResearchQueue, task:ResearchTask, pass:number, focused=false) {
        const targets = (focused ? ['braLabel' as const] :
          task === 'measurements' ? fields.filter(field=>measurementFields.includes(field)) : [task]).filter(field=>{
          const current = options.current(field)
          if (current === 'locked' || (current === 'found' && (!options.refresh || pass > 0))) {
            this.states[field] = current
            return false
          }
          return true
        })
        if (!targets.length) return
        const set = (state:TaskState) => { for (const field of targets) this.states[field] = state }
        const referenceOnly = repairBirth && task === 'birth' && !options.refresh
        const allowSearch = !referenceOnly && this.calls.value + reserved < limits.calls
        if (!allowSearch && pass > 0) { set('missing'); return }
        if (allowSearch) reserved++
        set(allowSearch ? 'searching' : 'reading')
        this.status.value = allowSearch ? '正在查詢缺少的公開資料並讀取來源' : '正在解析已取得及允許讀取的來源'
        try {
          const result = await gwCall('person_research',{...subject,field:focused ? 'braLabel' : task,attempt:pass,refresh:options.refresh || options.resume || pass>0,readArticles:limits.articles,
            provider,allowSearch,forceSearch:options.refresh && pass===0}) as TaskResult
          if (!alive()) return
          this.calls.value += result.apiCalls || 0
          set('parsing')
          options.apply(result.observations || result.result?.observations || [],task,result)
          if (result.result) this.storage.value = result.state==='cached' ? '已使用保存的人物資料' : '已保存查詢結果及來源'
          for (const field of targets) this.states[field] = options.current(field) || (task === 'measurements' && result.state === 'found'
            ? (field==='braLabel' && !focused && !measurementHistory?.result?.braSizeChecked ? 'waiting' : 'missing') : result.state)
          return result.state
        } catch (error) {
          if (alive()) {
            set('api-error')
            this.storage.value = '未收到查詢的保存確認'
            options.apply([],task,{state:'api-error',apiCalls:0,reason:(error as Error).message || '無法連線人物資料 API'})
          }
        } finally { if (allowSearch) reserved-- }
      }
      const pending = fields.filter(field=>this.states[field] === 'waiting' || (options.resume && ['quota','stopped','api-error'].includes(this.states[field] || '')) || (options.refresh && this.states[field] !== 'locked'))
      const tasks = [...new Set<ResearchTask>(pending.map(field=>measurementFields.includes(field) ? 'measurements' : field))]
      // 核心欄位依序執行，下一項可直接共用先前原頁擷取的數字。
      const order: ResearchTask[] = ['birth','height','measurements','name','background']
      tasks.sort((a,b)=>order.indexOf(a)-order.indexOf(b))
      let providerPass = 0
      for (const task of tasks) {
        if (!alive()) return
        const focused = task==='measurements' && needsBraSize()
        let state=await attempt.call(this,task,providerPass,focused)
        if (state==='quota' && provider==='dual' && providerPass===0 && limits.tries>1) {
          providerPass=1
          state=await attempt.call(this,task,providerPass,focused)
        } else if ((state==='missing' || state==='api-error') && provider==='dual' && providerPass===0 && limits.tries>1 && this.calls.value<limits.calls) {
          state=await attempt.call(this,task,1,focused)
        }
        if (task==='measurements' && !focused && state==='found' && limits.tries>1 &&
          this.calls.value<limits.calls && alive() && needsBraSize()) state=await attempt.call(this,task,providerPass,true)
        if (state==='quota') {
          this.quota.value=true
          this.status.value='搜尋額度已達上限，已保留待查欄位'
          return
        }
      }
      if (alive()) {
        const partial=fields.some(field=>!['found','cached','locked'].includes(this.states[field] || ''))
        this.status.value=partial ? '已更新可用資料，部分欄位仍待查證' : '公開資料調查完成'
      }
    } catch {
      if (alive()) { this.status.value = '人物調查紀錄暫不可用'; this.storage.value = '保存資料讀取失敗' }
    } finally { if (alive()) this.running.value = false }
  }
}
