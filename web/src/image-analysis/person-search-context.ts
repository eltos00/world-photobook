import { matchingDirectoryPeople, personAliasesOf } from './person-name-directory'
import { parseIntent, possiblePersonMention } from '../exploration/intent'
import { isSearchPersonName, namesFromPhoto, normalizedPersonName, type PhotoEvidence } from './person-evidence'
import type { ResearchProvider } from './person-research-queue'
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
  const exact = await matchingDirectoryPeople([context.targetPersonName])
  if (exact.length !== 1) return context
  const person = exact[0]
  return {...context,targetPersonId:person.id,personAliases:[...new Set(personAliasesOf(person))]}
}

export function photoSearchContext(photo:PhotoEvidence, target:PersonSearchContext):PersonSearchContext {
  const names = namesFromPhoto(photo,[target.targetPersonName,...target.personAliases].filter(Boolean),target.targetPersonId ? target.personAliases : [])
  const match = (name:string) => [target.targetPersonName,...target.personAliases].some(alias=>sameName(name,alias))
  const confirmedText = names.reliable && match(names.name)
  return {...target,sourceTitle:String(photo.article_title || photo.source_title || photo.title || target.sourceTitle || '').slice(0,500),
    sourceUrl:sourceUrl(String(photo.page_url || photo.source_url || target.sourceUrl || '')) || undefined,
    imageProvider:typeof photo.provider==='string' ? photo.provider : typeof photo.engine==='string' ? photo.engine : undefined,
    personAssociationStatus:confirmedText ? 'source-candidate' : names.reliable ? 'unrelated' : names.candidates.length ? 'ambiguous' : 'target-only'}
}
