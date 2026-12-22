import {query,aliases} from './query.mjs'
import {message,button,card,choices,steps,lists,prompt,menu} from './view.mjs'
export {query,card}

const help=`InternPulse · Private internship assistant

/start guided setup · /settings preferences
/filter combine filters and sort
/roles role preferences · /location city
/latest newest · /active verified · /today discovered today
/search keyword · /deadline upcoming dates
/save ID · /saved · /details ID
/status ID applied|interview|offer|rejected|withdrawn
/applied application history
/digest on|off · /stats coverage

Try /filter batches 2027, 2028 or /filter sort stipend. Use /filter reset to clear your search filters. Missing data won't meet a strict filter.`

function parse(key,raw) {
  if(raw.toLowerCase()==='clear') return null
  const canonical=v=>choices[key].find(c=>c.toLowerCase()===v.toLowerCase())
  if(lists.includes(key)) {
    const items=[...new Set(raw.split(',').map(v=>v.trim()).filter(Boolean))]
    if(!items.length||items.length>10||items.some(v=>v.length>48)) throw Error('Send up to ten comma-separated values of 48 characters each.')
    if(key==='batches' && items.some(v=>!/^20\d\d$/.test(v))) throw Error('Use four-digit graduation years.')
    if(key==='work_modes' && items.some(v=>!canonical(v))) throw Error('Choose Remote, Hybrid or On-site.')
    return items.map(v=>canonical(v)??(key==='roles'&&Object.hasOwn(aliases,v.toLowerCase())?aliases[v.toLowerCase()]:v))
  }
  if(key==='minimum_stipend' && /^\d{1,8}$/.test(raw)) return Number(raw)
  if(key==='quiet_hours' && /^(?:[01]\d|2[0-3])-(?:[01]\d|2[0-3])$/.test(raw)) return raw
  if(key==='timezone') {
    try{return new Intl.DateTimeFormat('en',{timeZone:raw}).resolvedOptions().timeZone}
    catch{throw Error('Use a time zone like Asia/Kolkata.')}
  }
  if(canonical(raw)) return canonical(raw)
  throw Error('Invalid option. Use /filter to see the available choices.')
}

export async function handle(db,update) {
  const callback=update.callback_query, msg=callback?.message??update.message
  const person=callback?.from??msg?.from, id=person?.id
  const text=(callback?.data??msg?.text??'').trim()
  if(!Number.isSafeInteger(id)||msg?.chat?.type!=='private'||msg.chat.id!==id||!text) return null
  const reply=(s,keys)=>message(id,s,keys)
  const stmt=(sql,...args)=>db.prepare(sql).bind(...args)
  const one=(sql,...args)=>stmt(sql,...args).first()
  let user=await one('SELECT timezone,state,prefs,is_active FROM users JOIN user_preferences ON user_id=users.id WHERE users.id=?',id)
  if(!user||!user.is_active) {
    await db.batch([
      stmt('INSERT INTO users(id,telegram_user_id,username) VALUES(?,?,?) ON CONFLICT(id) DO UPDATE SET is_active=1,username=excluded.username',id,id,person.username??null),
      stmt('INSERT OR IGNORE INTO user_preferences(user_id) VALUES(?)',id)
    ])
    user=await one('SELECT timezone,state,prefs FROM users JOIN user_preferences ON user_id=users.id WHERE users.id=?',id)
  }
  const p=JSON.parse(user.prefs), state=JSON.parse(user.state||'{}')
  let tz=user.timezone
  const store=(s,edit=false)=>{
    const save=stmt('UPDATE users SET state=?,timezone=? WHERE id=?',Object.keys(s).length?JSON.stringify(s):'',tz,id)
    if(!edit) return save.run()
    return db.batch([save,stmt("UPDATE user_preferences SET prefs=?,updated_at=strftime('%Y-%m-%dT%H:%M:%SZ','now') WHERE user_id=?",JSON.stringify(p),id)])
  }
  let [cmd,...parts]=text.split(/\s+/)
  cmd=cmd.toLowerCase().split('@')[0]
  let arg=parts.join(' ')
  if(!text.startsWith('/')) {
    if(state.key){cmd='/filter'; arg=state.key+' '+text}
    else {cmd='/search';arg=text}
  }
  if(cmd==='/help') return reply(help)
  if(cmd==='/start') {
    await store({step:0,key:steps[0]})
    return prompt(id,steps[0],0,p)
  }
  if(cmd==='/roles'||cmd==='/location'||cmd==='/digest') {
    const field={'/roles':'roles','/location':'locations','/digest':'notification_frequency'}[cmd]
    if(cmd==='/digest') {
      if(arg==='on') arg=['instant','both'].includes(p.notification_frequency)?'both':'digest'
      else if(arg==='off') arg=['instant','both'].includes(p.notification_frequency)?'instant':'off'
    }
    arg=(field+' '+arg).trim()
    cmd='/filter'
  }
  if(cmd==='/filter'||cmd==='/settings'||cmd==='/skip') {
    if(arg==='reset') {
      for(const key of Object.keys(p)) if(!['notification_frequency','quiet_hours'].includes(key)) delete p[key]
      await store({},true)
      return menu(id,p,tz)
    }
    if(!arg&&cmd!=='/skip') {await store({});return menu(id,p,tz)}
    const [key,...rest]=cmd==='/skip'?[state.key]:arg.split(/\s+/)
    if(!Object.hasOwn(choices,key)) return reply('Choose /start or /settings.')
    if(cmd!=='/skip') {
      if(!rest.length) {await store({key}); return prompt(id,key,null,p)}
      let val
      try{val=parse(key,rest.join(' '))}catch(err){return reply(err.message)}
      if(key==='timezone') tz=val??'Asia/Kolkata'
      else if(val===null) delete p[key]
      else p[key]=val
    } else if(state.step==null||(arg&&Number(arg)!==state.step)) return reply('Step already completed.')
    if(state.step!=null&&state.key===key) {
      const step=state.step+1
      if(step<steps.length) {
        await store({step,key:steps[step]},true)
        return prompt(id,steps[step],step,p)
      }
      await store({},true)
      return reply('Preferences saved. Use /settings to change them.',[[button('Show matches','/browse'),button('Latest','/latest')]])
    }
    await store({},true)
    return menu(id,p,tz)
  }
  if(cmd==='/stats') {
    const counts=await one("SELECT count(*) AS n, sum(status='VERIFIED_ACTIVE' AND unixepoch(last_verified_at)>=unixepoch()-43200 AND (deadline IS NULL OR deadline>strftime('%Y-%m-%dT%H:%M:%SZ','now'))) AS active,(SELECT count(*) FROM source_health) AS sources FROM internships")
    return reply('Tracked: '+counts.n+' · Verified active: '+(counts.active||0)+' · Sources checked: '+counts.sources)
  }
  if(['/save','/status','/details'].includes(cmd)) {
    const item=Number(parts[0])
    if(!Number.isSafeInteger(item)) return reply('Include a listing ID. See /help for examples.')
    const row=await one('SELECT * FROM internships WHERE id=?',item)
    if(!row) return reply('Listing not found.')
    if(cmd==='/details') {
      const {sql,params}=query({...p,status:row.status})
      const match=await one('SELECT score FROM ('+sql+') WHERE id=?',...params,item)
      return card({...row,score:match?.score},id,tz,true)
    }
    if(cmd==='/save') {
      await stmt('INSERT OR IGNORE INTO saved_internships(user_id,internship_id) VALUES(?,?)',id,item).run()
      return reply('Saved #'+item+'. View /saved.')
    }
    const status=parts[1]?.toLowerCase()
    if(!['applied','interview','offer','rejected','withdrawn','accepted','shortlisted'].includes(status))
      return reply('Use /status ID applied, interview, offer, rejected, withdrawn, accepted or shortlisted.')
    await stmt("INSERT INTO applications(user_id,internship_id,application_status) VALUES(?,?,?) ON CONFLICT(user_id,internship_id) DO UPDATE SET application_status=excluded.application_status,updated_at=strftime('%Y-%m-%dT%H:%M:%SZ','now')",id,item,status).run()
    return reply('Application #'+item+' · '+status+' · /applied')
  }
  let page=0
  if(cmd==='/page') {
    page=Number(arg)
    if(!state.browse||!Number.isSafeInteger(page)||page<0||page>100000) return reply('Start a new search with /latest.')
    ;({cmd,arg}=state.browse)
  }
  if(cmd==='/search'&&!arg) return reply('Type a company, skill or role. Example: /search Python')
  const modes={
    '/latest':{sort:'newest'},'/active':{status:'VERIFIED_ACTIVE'},'/today':{today:true},
    '/search':{search:arg.slice(0,150)},'/deadline':{sort:'deadline'},'/browse':{},
    '/saved':{savedBy:id},'/applied':{appliedBy:id}
  }
  if(!Object.hasOwn(modes,cmd)) return reply(help)
  const personal=['/saved','/applied'].includes(cmd)
  const {sql,params}=query({...personal?{}:p,...modes[cmd]},new Date().toISOString(),tz)
  const {results}=await stmt(sql+' LIMIT 2 OFFSET ?',...params,page).all()
  if(!results.length) return reply(personal?'Nothing here yet. Browse /latest.':'No matches. Adjust /filter or try /filter reset.')
  await store({browse:{cmd,arg:arg.slice(0,150)}})
  const result=card(results[0],id,tz)
  if(cmd==='/applied') {
    const app=await one('SELECT application_status FROM applications WHERE user_id=? AND internship_id=?',id,results[0].id)
    result.text='Application: '+app.application_status+'\n'+result.text
  }
  const nav=[]
  if(page) nav.push(button('Previous','/page '+(page-1)))
  if(results.length>1) nav.push(button('Next','/page '+(page+1)))
  if(nav.length) result.reply_markup.inline_keyboard.push(nav)
  return result
}
