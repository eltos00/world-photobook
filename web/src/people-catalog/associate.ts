import { evidenceText, namesFromPhoto } from '../image-analysis/person-evidence'
import { normalizeName, personNames, type Person } from './import'
import { allowLocalCatalog, eligiblePhoto, listPeople, matchingPeople, savePending } from './store'

export async function indexPersonPhotos(items:Record<string,unknown>[], signal?:AbortSignal) {
  if (sessionStorage.getItem('wp-private')==='1' || !allowLocalCatalog() || signal?.aborted) return
  const eligible=items.flatMap(raw=>{
    const photo=eligiblePhoto(raw)
    return photo ? [{raw,photo}] : []
  })
  if (!eligible.length) return
  const people=(await listPeople()).filter(person=>!person.mergedInto)
  if (!people.length) return
  const byName=new Map<string,Set<Person>>()
  for (const person of people) for (const name of personNames(person).map(normalizeName)) {
    const matches=byName.get(name) || new Set<Person>()
    matches.add(person)
    byName.set(name,matches)
  }
  for (const {raw,photo} of eligible) {
    if (signal?.aborted) return
    const evidence=namesFromPhoto(raw)
    const cloudId=raw.person_confirmed===true ? Number(raw.person_id) : 0
    if (!cloudId && !evidence.candidates.length && !evidence.name) continue
    const direct=byName.get(normalizeName(evidence.name))
    const matches=cloudId ? people.filter(person=>person.cloudId===cloudId) : matchingPeople(people,evidenceText(raw))
    if (matches.length===1 && (cloudId || evidence.association==='image' && direct?.size===1 && direct.has(matches[0]))) {
      await savePending(photo,[matches[0].id],'來源文字相符，待使用者選擇是否加入')
    } else if (matches.length>1 || evidence.association==='ambiguous') {
      await savePending(photo,matches.map(person=>person.id),'來源文字有多人或關聯待確認')
    }
  }
}
