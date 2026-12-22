import {query} from '../bot/query.mjs'
import {card} from '../bot/view.mjs'

const iso=t=>new Date(t).toISOString().replace(/\.\d+Z$/,'Z')

export async function dispatch(sql,send,time=Date.now()){
  const now=iso(time)
  let sent=0
  const users=await sql(`SELECT u.*,p.prefs FROM users u JOIN user_preferences p ON u.id=p.user_id
    WHERE is_active=1 AND json_extract(p.prefs,'$.notification_frequency') IN ('instant','both','digest')`)
  for(const u of users){
    const p=JSON.parse(u.prefs)
    const local=new Intl.DateTimeFormat('sv-SE',{timeZone:u.timezone,dateStyle:'short',timeStyle:'short'}).format(time)
    const day=local.slice(0,10), hour=Number(local.slice(11,13))
    const [a,b]=(p.quiet_hours||'').split('-').map(Number)
    if(a>b ? hour>=a||hour<b : hour>=a&&hour<b) continue
    const digest=p.notification_frequency!=='instant' && hour>=Number(process.env.DIGEST_HOUR||8)
    const daily=digest && !(await sql("SELECT id FROM scheduled_jobs WHERE job_type='digest' AND execution_key=? AND status='done'",[u.id+'-'+day])).length
    if(!daily && p.notification_frequency==='digest') continue
    if(p.status && p.status!=='VERIFIED_ACTIVE') continue
    const q=query({...p,status:'VERIFIED_ACTIVE',sort:'relevance'},now,u.timezone)
    const version='json_array(application_url,deadline,stipend,title,location,eligible_batches,CASE WHEN deadline<=? THEN 1 ELSE 0 END)'
    const urgentBy=iso(time+72*3600000)
    const rows=await sql(`SELECT m.*, ${version} AS revision FROM (${q.sql}) m
      WHERE last_verified_at>=? AND NOT EXISTS(
        SELECT 1 FROM notification_history h WHERE h.user_id=? AND h.internship_id=m.id
        AND h.version=${version} AND (h.delivery_status='sent' OR h.retry_at>? OR h.attempts>=5))
      LIMIT 5`,[urgentBy,...q.params,iso(time-12*3600000),u.id,urgentBy,now])
    if(!rows.length) continue
    const claimed=[]
    for(const r of rows){
      const urgent=r.deadline && Date.parse(r.deadline)-time<3*86400000
      const type=daily?'digest':urgent?'urgent':'instant'
      const [lock]=await sql(`INSERT INTO notification_history(user_id,internship_id,notification_type,version,delivery_status,retry_at,attempts)
        VALUES(?,?,?,?,'pending',?,1) ON CONFLICT(user_id,internship_id,version) DO UPDATE SET
        attempts=attempts+1,retry_at=excluded.retry_at,notification_type=excluded.notification_type
        WHERE delivery_status!='sent' AND retry_at<=? AND attempts<5 RETURNING id,attempts`,
        [u.id,r.id,type,r.revision,iso(time+600000),now])
      if(!lock) continue
      claimed.push({r,lock,urgent})

    }
    if(!claimed.length) continue
    const first=claimed[0]
    const summary=daily||claimed.length>1
    const body=summary ? {chat_id:u.id,text:'InternPulse · '+day+'\n'+claimed.map(({r,urgent})=>
      (urgent?'Due soon · ':'')+r.company.slice(0,80)+' — '+r.title.slice(0,120)+' · '+r.score+' pts').join('\n'),
      reply_markup:{inline_keyboard:claimed.map(({r})=>[{text:r.company.slice(0,40)+' · Details',callback_data:'/details '+r.id}])}}
      : card(first.r,u.id,u.timezone)
    if(!summary) body.text=(first.urgent?'Due soon':'Newly verified or updated')+'\n'+body.text
    let result
    try{ result=await send(body) }catch{result={ok:false}}
    const delay=Math.max(result.parameters?.retry_after||0,60*2**first.lock.attempts)
    const ids=claimed.map(x=>x.lock.id)
    await sql('UPDATE notification_history SET delivery_status=?,sent_at=?,retry_at=? WHERE id IN ('+ids.map(()=>'?').join(',')+')',
      [result.ok?'sent':'failed',result.ok?now:null,iso(time+delay*1000),...ids])
    if(result.error_code===403) await sql('UPDATE users SET is_active=0 WHERE id=?',[u.id])
    if(result.error_code===429) break
    if(result.ok){
      sent++
      if(daily) await sql("INSERT OR IGNORE INTO scheduled_jobs(job_type,execution_key,status,completed_at) VALUES('digest',?,'done',?)",[u.id+'-'+day,now])
    }
    if(sent>=100) break
    await new Promise(resolve=>setTimeout(resolve,55))
  }
  return sent
}
