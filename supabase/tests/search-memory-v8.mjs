import { PGlite } from 'npm:@electric-sql/pglite@0.6.1'
import assert from 'node:assert/strict'
const db=new PGlite()
await db.exec(`
create role anon; create role authenticated;
create schema auth;
grant usage on schema auth to authenticated;
create table auth.users(id uuid primary key);
insert into auth.users values ('00000000-0000-0000-0000-000000000001'),('00000000-0000-0000-0000-000000000002');
create function auth.uid() returns uuid language sql stable as $$select current_setting('v8.owner')::uuid$$;
create function wp_is_owner() returns boolean language sql stable as $$select auth.uid() = '00000000-0000-0000-0000-000000000001'::uuid$$;
create table wp_discovery_jobs(id int primary key,status text);
insert into wp_discovery_jobs values(1,'running'),(2,'done');
create table wp_photos(status text,review_state text,review_reason text,display_allowed boolean,age_review text);
`)
await db.exec(await Deno.readTextFile(new URL('../migrations/011_wp_search_memory.sql',import.meta.url)))
assert.deepEqual((await db.query('select status from wp_discovery_jobs order by id')).rows.map(r=>r.status),['paused','done'])
await db.exec("set role authenticated; set v8.owner='00000000-0000-0000-0000-000000000001'")
const owner='00000000-0000-0000-0000-000000000001'
const write=(id,revision,payload)=>db.query('select wp_write_search_memory($1,$2)',[id,JSON.stringify([{item_key:'photo:test',revision,payload}])])
await write(owner,100,{title:'範例'})
await write(owner,102,null)
await write(owner,101,{title:'較舊的離線記錄'})
const rows=(await db.query('select revision,payload from wp_search_memory')).rows
assert.equal(Number(rows[0].revision),102)
assert.equal(rows[0].payload,null)
await db.exec("set v8.owner='00000000-0000-0000-0000-000000000002'")
assert.equal((await db.query('select * from wp_search_memory')).rows.length,0)
await assert.rejects(write(owner,103,{title:'不符擁有者'}))
console.log('V8 memory: RLS, stale writes, tombstones and legacy pause passed')
await db.close()
