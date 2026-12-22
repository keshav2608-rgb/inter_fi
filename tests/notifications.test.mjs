import {test} from 'node:test'
import assert from 'node:assert/strict'
import {database} from './db.mjs'
import {dispatch} from '../notifications/send.mjs'

const now=Date.parse('2026-08-01T02:30:00Z')
async function setup(t,mode='instant',quiet_hours=null){
  const db=database()
  t.after(()=>db.close())
  const sql=async (q,p=[])=>(await db.prepare(q).bind(...p).all()).results
  await sql('INSERT INTO users(id,telegram_user_id) VALUES(1,1)')
  await sql('INSERT INTO user_preferences(user_id,prefs) VALUES(1,?)',[JSON.stringify({notification_frequency:mode,quiet_hours})])
  await sql(`INSERT INTO internships(source,source_id,company,title,application_url,last_verified_at,status,deadline)
    VALUES ('fixture','1','Example','Intern','https://example.org','2026-08-01T02:00:00Z','VERIFIED_ACTIVE','2026-08-04T03:00:00Z')`)
  return sql
}
const success=async body=>({ok:body.chat_id===1})
test('instant alerts deduplicate and escalate once when deadline crosses threshold',async t=>{
  const sql=await setup(t)
  assert.equal(await dispatch(sql,success,now),1)
  assert.equal(await dispatch(sql,success,now),0)
  assert.equal(await dispatch(sql,success,now+3600000),1)
  assert.equal(await dispatch(sql,success,now+7200000),0)
  assert.equal((await sql("SELECT count(*) n FROM notification_history WHERE notification_type='urgent'"))[0].n,1)
})
test('local digest and quiet hours',async t=>{
  const sql=await setup(t,'digest','22-09')
  assert.equal(await dispatch(sql,success,now),0)
  assert.equal(await dispatch(sql,success,now+3600000),1)
  await sql("UPDATE internships SET stipend='paid'")
  assert.equal(await dispatch(sql,success,now+7200000),0)
})
test('rate limit backoff and blocked user',async t=>{
  const sql=await setup(t)
  assert.equal(await dispatch(sql,async()=>({ok:false,error_code:429,parameters:{retry_after:500}}),now),0)
  assert.equal(await dispatch(sql,success,now+300000),0)
  await dispatch(sql,async()=>({ok:false,error_code:403}),now+600000)
  assert.equal((await sql('SELECT is_active FROM users'))[0].is_active,0)
})
