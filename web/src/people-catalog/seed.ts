import { normalizeName, personNames, type Person, type Region } from './import'

type Manifest = {schema:1;version:number;files:{file:string;region:Region;count:number}[]}
const dataRoot = new URL(import.meta.env.BASE_URL+'data/persons/',document.baseURI)
async function load(file:string):Promise<unknown> {
  const response=await fetch(new URL(file,dataRoot))
  if (!response.ok) throw new Error('內建人物資料暫時無法讀取')
  return response.json()
}
export async function seedManifest() {
  const parsed=await load('manifest.json') as Manifest
  if (parsed?.schema!==1 || !Number.isSafeInteger(parsed.version) || parsed.version<1 ||
      !Array.isArray(parsed.files) || !parsed.files.length || parsed.files.some(item=>
        !/^[a-z-]+\.json$/.test(item.file) || !/^[A-Z]{2}$/.test(item.region) || !Number.isSafeInteger(item.count) || item.count<1)) {
    throw new Error('內建人物資料版本格式不符')
  }
  return parsed
}
export async function seedPeople(manifest:Manifest) {
  const all=await Promise.all(manifest.files.map(async item=>{
    const rows=await load(item.file) as Person[]
    if (!Array.isArray(rows) || rows.length!==item.count || rows.some(person=>
      !person || typeof person.id!=='string' || !person.id.startsWith('builtin-') || typeof person.name!=='string' ||
      !person.name.trim() || person.region!==item.region || !Array.isArray(person.externalIds) ||
      !person.externalIds.some(key=>key?.region===item.region && typeof key.id==='string' && typeof key.version==='string') ||
      !Array.isArray(person.aliases) || person.aliases.some(name=>typeof name!=='string') ||
      !Array.isArray(person.categories) || !Array.isArray(person.works) || !person.reference || typeof person.updated!=='string')) {
      throw new Error('內建人物資料驗證失敗 '+item.file)
    }
    return rows
  }))
  const rows=all.flat()
  if (new Set(rows.map(person=>person.id)).size!==rows.length) throw new Error('內建人物 ID 重複')
  return rows
}

export const editablePersonFields=['name','original','english','aliases','birth','height'] as const

export function mergeSeedRows(incoming:Person[], existing:Person[]) {
  const byId=new Map(existing.map(person=>[person.id,person]))
  const byExternal=new Map(existing.flatMap(person=>person.externalIds.map(key=>[key.region+'|'+key.id,person] as const)))
  const records:Person[]=[]
  const conflicts:string[]=[]
  for (const seed of incoming) {
    const direct=byId.get(seed.id)
    const external=seed.externalIds[0]
    const matched=direct || byExternal.get(external.region+'|'+external.id)
    if (!matched) {records.push({...seed,seedId:seed.id});continue}
    if (matched.mergedInto) continue
    const previous=matched.seedName || matched.raw?.split('|')[1]?.trim()
    const sameName=[...personNames(matched),previous || ''].some(name=>normalizeName(name)===normalizeName(seed.name))
    if (!sameName) {conflicts.push(seed.id);continue}
    const mappings=new Map([...matched.externalIds,...seed.externalIds].map(key=>[key.region+'|'+key.id+'|'+key.version,key]))
    const works=new Map([...seed.works,...matched.works].map(work=>[work.id,work]))
    const edited=matched.edited || (matched.seedId ? [] : editablePersonFields.filter(key=>JSON.stringify(matched[key])!==JSON.stringify(seed[key])))
    const fixed=Object.fromEntries(edited.filter(key=>editablePersonFields.some(field=>field===key)).map(key=>[key,matched[key as typeof editablePersonFields[number]]]))
    const {name,original,english,aliases,birth,height,categories,verification,reference}=seed
    const provided=matched.locked ? {} : {name,original,english,aliases,birth,height,categories,verification}
    const publicReferences={...reference,...Object.fromEntries(Object.entries(matched.reference).filter(([,value])=>!!value))}
    records.push({...matched,...provided,...fixed,reference:publicReferences,id:matched.id,seedId:seed.id,seedName:seed.name,edited,
      created:matched.created || seed.created,externalIds:[...mappings.values()],works:[...works.values()]})
  }
  return {records,conflicts}
}
