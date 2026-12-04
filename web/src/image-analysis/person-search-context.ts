import { markRaw, reactive, shallowReactive } from 'vue'
import { parseIntent, possiblePersonMention } from '../exploration/intent'
import { sb } from '../sb'
import { profileFacts } from './profile-fields'
import { findPeople, readProfile, personName, type Observation, type Profile } from './people-store'
import { isSearchPersonName, namesFromPhoto, normalizedPersonName, type PhotoEvidence } from './person-evidence'
import { PersonResearchQueue, researchFields, measurementFields, researchSettings, type ResearchField, type ResearchRow, type ResearchSubject, type ResearchTask, type ResearchProvider } from './person-research-queue'
import { sourceUrl } from './sizes'

export type PersonSearchContext = {
  searchSessionId:string
  originalQuery:string
  targetPersonName:string
  targetPersonId?:number
  personAliases:string[]
  sourceTitle?:string
  sourceUrl?:string
  personAssociationStatus:'target-only'|'source-candidate'|'ambiguous'|'unrelated'
  searchProvider:ResearchProvider
  imageProvider?:string
}

export function searchContext(id:string, query:string, provider:ResearchProvider, person=''):PersonSearchContext {
  const intent = parseIntent(query,{person,brand:'',country:'',language:''},'images')
  const candidate = possiblePersonMention(intent) || query.replace(/\s+(?:4k|1080p|2k|高畫質|高解析|高清)$/iu,'').trim().replace(/^[「『“"]|[」』”"]$/g,'')
  return {searchSessionId:id,originalQuery:query,targetPersonName: intent.person || (isSearchPersonName(candidate) ? candidate : ''),
    personAliases:[],personAssociationStatus:'target-only',searchProvider:provider}
}

function sameName(a:string, b:string) { return normalizedPersonName(a) === normalizedPersonName(b) }

export async function resolveTarget(context:PersonSearchContext) {
  if (!context.targetPersonName || context.targetPersonId) return context
  const exact = (await findPeople(context.targetPersonName)).filter(person=>
    [person.name_zh,person.name_original,person.name_en,...(person.aliases || [])].some(alias=>alias && sameName(alias,context.targetPersonName)))
  if (exact.length !== 1) return context
  const person = exact[0]
  return {...context,targetPersonId:person.id,personAliases:[...new Set([person.name_zh,person.name_original,person.name_en,...(person.aliases || [])].filter(Boolean))]}
}

export function photoSearchContext(photo:PhotoEvidence, target:PersonSearchContext):PersonSearchContext {
  const names = namesFromPhoto(photo,[target.targetPersonName,...target.personAliases].filter(Boolean))
  const match = (name:string) => [target.targetPersonName,...target.personAliases].some(alias=>sameName(name,alias))
  const confirmedText = names.reliable && match(names.name)
  return {...target,sourceTitle:String(photo.article_title || photo.source_title || photo.title || '').slice(0,500),
    sourceUrl:sourceUrl(String(photo.page_url || photo.source_url || '')) || undefined,
    imageProvider:typeof photo.provider==='string' ? photo.provider : typeof photo.engine==='string' ? photo.engine : undefined,
    personAssociationStatus:confirmedText ? 'source-candidate' : names.reliable ? 'unrelated' : names.candidates.length ? 'ambiguous' : 'target-only'}
}

type Run = {
  queue:PersonResearchQueue; observations:Observation[]; records:Partial<Record<ResearchTask,ResearchRow['result']>>;
  profile:Profile|null; subject:ResearchSubject
}
const runs = shallowReactive(new Map<string,Run>())
let owner:string|undefined
sb.auth.onAuthStateChange((_event,session)=>{
  if (owner!==session?.user.id) {
    for (const run of runs.values()) run.queue.stop()
    runs.clear()
    owner=session?.user.id
  }
})
export const searchResearch = (id:string) => runs.get(id)
export const stopSearchResearch = (id:string) => runs.get(id)?.queue.pause()
export function startSearchResearch(target:PersonSearchContext, language:string, photos:PhotoEvidence[] = [], maxCalls?:number) {
  if (!researchSettings.auto || maxCalls === 0 || !target.targetPersonName || runs.has(target.searchSessionId)) return
  const witness = photos.map(photo=>photoSearchContext(photo,target)).find(photo=>photo.personAssociationStatus==='source-candidate' && photo.sourceUrl)
  const subject = {personId:target.targetPersonId,name:target.targetPersonName,source:witness?.sourceUrl || '',language,
    provider:target.searchProvider,targetOnly:!target.targetPersonId}
  // 工作只由使用者此次送出的搜尋建立。恢復歷史時直接查閱已保存的欄位。
  const run = reactive({queue:markRaw(new PersonResearchQueue()),observations:[] as Observation[],
    records:{} as Run['records'],profile:null as Profile|null,subject})
  runs.set(target.searchSessionId,run)
  const fields = researchFields.filter(field=>field!=='name' && field!=='background' && (target.targetPersonId || !measurementFields.includes(field)))
  return run.queue.run(subject,fields,{
    maxCalls,
    current(field:ResearchField) {
      const profile = run.profile
      if (!profile) return run.observations.some(observation=>field==='name' ? observation.fields.aliases :
        field==='background' ? observation.fields.background || observation.fields.nationality : observation.fields[field]) ? 'found' : undefined
      if (profile.overrides.locked==='1' || profile.overrides[field] || (field==='birth' && profile.overrides.age)) return 'locked'
      if (field==='name' && (profile.person.aliases?.length || run.observations.some(observation=>observation.fields.aliases))) return 'found'
      if (field==='background' && run.observations.some(observation=>observation.fields.background || observation.fields.nationality)) return 'found'
      if (field==='birth' && profile.person.birth_date) return 'found'
      return profileFacts({...profile,observations:[...profile.observations,...run.observations]},true)[field] ? 'found' : undefined
    },
    async prepare() {
      if (subject.personId) {
        run.profile = await readProfile(subject.personId)
        run.subject.name = run.profile.overrides.name || personName(run.profile.person)
      }
    },
    apply(observations,task,result) {
      if (result.result || result.reason) run.records[task]=result.result || {reason:result.reason}
      if (observations.length) run.observations.push(...observations)
    },
  })
}
