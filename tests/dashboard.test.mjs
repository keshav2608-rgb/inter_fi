import test from 'node:test'
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {database} from './db.mjs'

const source = execFileSync('python',['-c','from scripts.bundle import bundle; import sys; sys.stdout.buffer.write(bundle().encode())'])
const {default:worker} = await import('data:text/javascript;base64,'+source.toString('base64'))
const health = new Request('https://example.test/health')

test('dashboard initializes an empty database once and preserves users',async t=>{
  const DB=database(false)
  t.after(()=>DB.close())
  const batch=t.mock.method(DB,'batch')
  assert.deepEqual(await (await worker.fetch(health,{DB})).json(),{ok:true,failedSources:0,lastCollection:null})
  await DB.prepare('INSERT INTO users(id,telegram_user_id) VALUES (10,10)').run()
  assert.equal((await worker.fetch(health,{DB})).status,200)
  assert.equal(batch.mock.callCount(),1)
  assert.equal(await DB.prepare('SELECT id FROM users').first('id'),10)
})

test('dashboard requires a DB binding',async()=>{
  assert.equal((await worker.fetch(health,{})).status,503)
})
