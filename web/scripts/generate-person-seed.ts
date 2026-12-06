import { createHash } from 'node:crypto'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { occupations, parseCatalog } from '../src/people-catalog/import'

const [taiwan, japan, directory, version, published] = process.argv.slice(2)
if (!taiwan || !japan || !directory || !/^\d+$/.test(version || '') || !published) {
  throw new Error('Usage: generate-person-seed TW.txt JP.txt OUTPUT VERSION YYYY-MM-DD')
}
const date = new Date(published+'T00:00:00.000Z')
mkdirSync(directory,{recursive:true})
const save=(name:string, value:unknown)=>writeFileSync(join(directory,name+'.json'),JSON.stringify(value)+'\n')
const files=[{path:taiwan,name:'taiwan',region:'TW'},{path:japan,name:'japan',region:'JP'}]
const reports=[]
const identities=new Set<string>()
for (const file of files) {
  const input=readFileSync(file.path)
  const sourceVersion=createHash('sha256').update(input).digest('hex').slice(0,16)
  const plan=parseCatalog(new TextDecoder('utf-8',{fatal:true}).decode(input),file.name,sourceVersion,date)
  if (plan.region!==file.region) throw new Error('Wrong source: '+file.path)
  const persons=plan.entries.map(person=>{
    const external=person.externalIds[0]
    const id='builtin-'+external.region.toLowerCase()+'-'+external.id
    if (identities.has(id)) throw new Error('Duplicate ID: '+id)
    identities.add(id)
    const {來源,資料性質,三圍,罩杯}=person.reference
    return {...person,id,created:date.toISOString(),raw:'',seedName:person.name,
      reference:{來源,資料性質,三圍,罩杯},favorite:false,cover:null}
  })
  save(file.name,persons)
  reports.push({region:plan.region,rows:plan.rows,persons:persons.length,works:persons.reduce((n,p)=>n+p.works.length,0),
    duplicateWorks:plan.duplicateWorks,issues:plan.issues.map(({row,externalId,reasons})=>({row,externalId,reasons}))})
}
save('manifest',{schema:1,version:Number(version),published,files:reports.map((report,i)=>({file:files[i].name+'.json',region:report.region,count:report.persons}))})
save('categories',occupations)
save('import-report',reports)
console.log(reports.map(({issues,...report})=>({...report,deferred:issues.length})))
