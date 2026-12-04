import assert from 'node:assert/strict'
import { readFileSync, writeFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { basename } from 'node:path'
import { parseCatalog } from '../src/people-catalog/import'

const [taiwan, japan, report] = process.argv.slice(2)
assert(taiwan && japan && report, 'Provide Taiwan TXT, Japan TXT and report paths')
const plans = [taiwan, japan].map(path => {
  const buffer = readFileSync(path)
  return parseCatalog(new TextDecoder('utf-8', { fatal: true }).decode(buffer), basename(path),
    createHash('sha256').update(buffer).digest('hex').slice(0,16))
})
assert.deepEqual(plans.map(plan => [plan.region, plan.rows]), [['TW', 367], ['JP', 200]])
for (const plan of plans) {
  assert.equal(plan.rows, plan.issues.length + plan.entries.length)
  assert(plan.entries.length > 0)
  assert(plan.entries.every(person => person.id === '' && person.externalIds[0].region === plan.region && person.verification.includes('待查證')))
  assert.equal(new Set(plan.entries.map(person=>person.externalIds[0].id)).size,plan.entries.length)
  for (const person of plan.entries) assert.equal(new Set(person.works.map(work=>work.id)).size,person.works.length)
}
const summaries = plans.map(plan => ({
  region:plan.region, rows:plan.rows, ready:plan.entries.length, deferred:plan.issues.length, works:plan.entries.reduce((total,person)=>total+person.works.length,0),
  duplicateWorks:plan.duplicateWorks, reasons:Object.fromEntries([...new Set(plan.issues.flatMap(issue=>issue.reasons))].map(reason=>[reason,plan.issues.filter(issue=>issue.reasons.includes(reason)).length])),
}))
writeFileSync(report,JSON.stringify({summaries,issues:plans.map(plan=>({region:plan.region,list:plan.issues.map(({raw,...issue})=>issue)}))},null,2)+'\n')
console.log(JSON.stringify(summaries,null,2))
