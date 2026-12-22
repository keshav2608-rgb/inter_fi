import {handle} from '../bot/index.mjs'

async function telegram(env, method, body) {
  const res = await fetch('https://api.telegram.org/bot'+env.TELEGRAM_BOT_TOKEN+'/'+method, {
    method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify(body),
    signal:AbortSignal.timeout(7000)
  })
  const result = await res.json()
  if (result.error_code===403 && method==='sendMessage') {
    await env.DB.prepare('UPDATE users SET is_active=0 WHERE id=?').bind(body.chat_id).run()
    return
  }
  if (!res.ok || !result.ok) throw new Error('telegram')
}

export default {
  async fetch(request,env) {
    try {
      const path = new URL(request.url).pathname
      const db = env.DB
      if(path==='/health'){
        const row=await db.prepare('SELECT count(*) AS total FROM source_health WHERE status=?').bind('ERROR').first()
        const job=await db.prepare("SELECT max(completed_at) AS last FROM scheduled_jobs WHERE status='done' AND job_type='collect'").first()
        return Response.json({ok:true,failedSources:row.total,lastCollection:job.last})
      }
      if(path!=='/webhook') return new Response(null,{status:404})
      if(request.method!=='POST') return new Response(null,{status:405})
      if(!env.TELEGRAM_WEBHOOK_SECRET || request.headers.get('X-Telegram-Bot-Api-Secret-Token')!==env.TELEGRAM_WEBHOOK_SECRET)
        return new Response(null,{status:403})
      const update=await request.json().catch(()=>null)
      if(!Number.isSafeInteger(update?.update_id)) return new Response(null,{status:400})
      const cb=update.callback_query
      const msg=cb ? cb.message : update.message
      const from=cb ? cb.from : msg?.from
      if(msg?.chat?.type!=='private'||!Number.isSafeInteger(from?.id)||msg.chat.id!==from.id) return new Response('ignored')
      const id=update.update_id
      const now=Math.floor(Date.now()/1000)
      const lock=await db.prepare(`INSERT INTO updates(id,received) VALUES(?,?)
        ON CONFLICT(id) DO UPDATE SET received=excluded.received
        WHERE sent=0 AND received < ? RETURNING response`).bind(id,now,now-45).first()
      if(!lock){
        const prior=await db.prepare('SELECT sent FROM updates WHERE id=?').bind(id).first()
        return new Response('duplicate',{status:prior?.sent?200:503})
      }
      try {
        if(cb) await telegram(env,'answerCallbackQuery',{callback_query_id:cb.id}).catch(()=>{})
        const payload=lock.response ? JSON.parse(lock.response) : await handle(db,update)
        if(payload){
          if(!lock.response) await db.prepare('UPDATE updates SET response=? WHERE id=?').bind(JSON.stringify(payload),id).run()
          await telegram(env,'sendMessage',{...payload,chat_id:from.id})
        }
        await db.prepare('UPDATE updates SET sent=1,response=NULL WHERE id=?').bind(id).run()
        return new Response('ok')
      } catch(error) {
        await db.prepare('UPDATE updates SET received=0 WHERE id=?').bind(id).run()
        throw error
      }
    } catch {
      console.error(JSON.stringify({event:'webhook_failure'}))
      return new Response('retry',{status:503})
    }
  }
}
