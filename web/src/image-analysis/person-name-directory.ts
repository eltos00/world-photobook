import { loadConverter } from '../query'
import { findPeople,type Person } from './people-store'
import { normalizedPersonName } from './person-evidence'

export const personAliasesOf=(person:Person)=>[person.name_zh,person.name_original,person.name_en,...(person.aliases || [])].filter(Boolean)
export async function matchingDirectoryPeople(names:string[]) {
  if (!names.length) return []
  const converter=await loadConverter()
  const variants=(name:string)=>{
    const normalized=normalizedPersonName(name)
    return /\p{Script=Han}/u.test(normalized) ? [normalized,converter.s2t(normalized),converter.t2s(normalized)] : [normalized]
  }
  const accepted=new Set(names.slice(0,4).flatMap(variants))
  const rows=await Promise.all([...accepted].slice(0,9).map(name=>findPeople(name).catch(()=>[])))
  return [...new Map(rows.flat().filter(person=>personAliasesOf(person).some(name=>variants(name).some(value=>accepted.has(value))))
    .map(person=>[person.id,person])).values()]
}
