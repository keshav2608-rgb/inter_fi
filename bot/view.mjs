import {roles,sorts} from './query.mjs'

export const button=(text,callback_data)=>({text,callback_data})
export function message(chat_id,text,inline_keyboard=[]) {
  const payload={chat_id,text,link_preview_options:{is_disabled:true}}
  if(inline_keyboard.length) payload.reply_markup={inline_keyboard}
  return payload
}
export const choices={
  roles, batches:['2027','2028','2029','2030'],
  locations:['Remote','Bangalore','Delhi NCR','Mumbai','Hyderabad','Pune','Chennai','Gurgaon','Noida','India','International'],
  work_modes:['Remote','Hybrid','On-site'],minimum_stipend:['0','5000','10000','20000'],
  skills:['Python','Java','SQL','React'],notification_frequency:['instant','digest','both','off'],
  company_preferences:[],company_category:['Startup','Mid-size','Established','Top-tier'],
  duration:['1-3','3-6','6+'],stipend:['paid','unpaid','unknown'],
  posted:['today','3','7','30'],deadline:['today','3','7','30','unknown'],
  status:['VERIFIED_ACTIVE','UNVERIFIED','UNKNOWN','CLOSED','EXPIRED'],
  sort:Object.keys(sorts),timezone:['Asia/Kolkata','UTC'],quiet_hours:['22-07']
}
export const steps=Object.keys(choices).slice(0,7)
export const lists=['roles','batches','locations','work_modes','skills','company_preferences']
export const labels={
  roles:'Roles',batches:'Graduation years',locations:'Locations',work_modes:'Work modes',
  minimum_stipend:'Minimum INR/month',skills:'Skills',notification_frequency:'Notifications',
  company_preferences:'Companies',company_category:'Company category',duration:'Months',
  stipend:'Stipend',posted:'Posted in last N days',deadline:'Due in next N days',
  status:'Listing status',sort:'Sort by',timezone:'Time zone',quiet_hours:'Quiet hours (HH-HH)'
}
function pairs(items) {
  const rows=[]
  for(let i=0;i<items.length;i+=2) rows.push(items.slice(i,i+2))
  return rows
}
export function menu(id,prefs,tz) {
  const lines=Object.entries({...prefs,timezone:tz}).map(([key,val])=>labels[key]+': '+val)
  return message(id,'Filters and settings\n'+lines.join('\n')+
    '\n\nChoose a field or type /filter skills Python, SQL. Use /filter skills clear to remove it. Filters combine across fields. Each list matches any selected value.',
    [...pairs(Object.keys(labels).map(key=>button(labels[key],'/filter '+key))),
     [button('Clear filters','/filter reset'),button('Show matches','/browse')]])
}
export function prompt(id,key,step,prefs) {
  const prefix=step===0?'Welcome to InternPulse! Find internships and track your applications.\n\n':''
  const header=step==null?'':(step+1)+' / '+steps.length+' · '
  const hint=lists.includes(key)?'Choose one or send a comma-separated list.':
    key==='timezone'?'Enter an IANA time zone.':key==='quiet_hours'?'Enter local hours, e.g. 22-07.':
    key==='minimum_stipend'?'Enter rupees per month. Zero allows undisclosed amounts.':'Choose one.'
  return message(id,prefix+header+labels[key]+'\n'+hint+(prefs[key]!=null?'\nCurrent: '+prefs[key]:''),
    [...pairs(choices[key].map(v=>button(v,'/filter '+key+' '+v))),
      step==null?[button('Clear','/filter '+key+' clear'),button('Back','/settings')]:
        [button('Skip','/skip '+step)]])
}

export function card(r,id,tz='Asia/Kolkata',details=false) {
  const fmt=new Intl.DateTimeFormat('en-IN',{timeZone:tz,dateStyle:'medium',timeStyle:'short'})
  const date=v=>!v?null:v.length===10?v:fmt.format(new Date(v))
  const status=r.deadline && Date.parse(r.deadline)<=Date.now()?'EXPIRED':
    r.status==='VERIFIED_ACTIVE'&&(!r.last_verified_at||Date.parse(r.last_verified_at)<Date.now()-43200000)?'UNKNOWN':r.status
  const fields={
    Company:r.company, Role:r.title, Location:r.location,'Work mode':r.work_mode,
    Stipend:r.stipend, Duration:r.duration, 'Eligible batches':r.eligible_batches,
    'Required skills':r.required_skills,'Application deadline':date(r.deadline),
    'Posting date':date(r.posting_date),'First discovered':date(r.first_seen_at),
    'Last verified':date(r.last_verified_at),Status:status,'Relevance score':r.score,
    Source:r.source
  }
  if(details) Object.assign(fields,{Degree:r.degree,Experience:r.experience,
    Evidence:r.evidence,'Last checked':date(r.last_checked_at)})
  const lines=Object.entries(fields).map(([k,v])=>k+': '+String(v==null||v===''?'Not disclosed':v).slice(0,130))
  if(details && r.description) lines.push('\n'+r.description.slice(0,650))
  const actions=[button('Save','/save '+r.id)]
  if(/^https:\/\//i.test(r.application_url) && r.application_url.length<=1000)
    actions.unshift({text:'Apply Now',url:r.application_url})
  const text='#'+r.id+' · '+tz+'\n'+lines.join('\n')+'\nApplication link: '+r.application_url
  return message(id,text.slice(0,3950),[actions,[button('Mark Applied','/status '+r.id+' applied'),button('More Details','/details '+r.id)]])
}
