export const roles = [
  'Software Development', 'Backend Engineering', 'Frontend Engineering',
  'Full Stack Development', 'Android Development', 'iOS Development',
  'AI/ML', 'Data Science', 'Data Engineering', 'DevOps', 'Cloud Engineering',
  'Cybersecurity', 'Quantitative Finance', 'Product Management', 'UI/UX Design',
  'Business Development', 'Research', 'Other'
]
export const aliases = {sde: roles[0], swe: roles[0], 'full stack':roles[3], ml:roles[6], ai:roles[6], quant:roles[12], product:roles[13]}
export const sorts = {
  newest:'first_seen_at DESC', deadline:'deadline IS NULL,deadline',
  stipend:'stipend_amount DESC', relevance:'score DESC, first_seen_at DESC',
  company:'company COLLATE NOCASE', verified:'last_verified_at DESC'
}
// Maximum points available when all preferences are set and matched.
export const weights = Object.freeze({
  role:20, location:12, workMode:8, batch:15, skills:20,
  recency:10, urgent:5, verified:10
})
const india = ['India','Bangalore','Bengaluru','Delhi','Mumbai','Hyderabad','Pune','Chennai','Gurgaon','Gurugram','Noida','Kolkata','Ahmedabad','Kochi','Indore','Jaipur']
const locations = {
  bangalore:['Bangalore','Bengaluru'], bengaluru:['Bangalore','Bengaluru'],
  gurgaon:['Gurgaon','Gurugram'], 'delhi ncr':['Delhi','Gurgaon','Gurugram','Noida','NCR','Faridabad'],
  india, 'anywhere in india':india
}
const iso = ms => new Date(ms).toISOString().slice(0,19)+'Z'

// Compute local midnight from local calendar fields, correcting for DST transitions.
export function midnight(now, tz, delta=0) {
  const format = new Intl.DateTimeFormat('sv-SE',{timeZone:tz,dateStyle:'short',timeStyle:'medium',hourCycle:'h23'})
  const local = ms => Date.parse(format.format(ms).replace(' ','T')+'Z')
  const target = Math.floor(local(Date.parse(now))/86400000)*86400000 + delta*86400000
  let utc = target
  for(let n=0;n<2;n++) utc += target-local(utc)
  return iso(utc)
}

export function query(p={}, now=new Date().toISOString(), tz='Asia/Kolkata') {
  now=iso(Date.parse(now))
  const where=[], params=[], score=[]
  function bind(value) { params.push(value); return '?' }
  function contains(col, value) {
    return 'instr(lower(coalesce('+col+",'')),lower("+bind(value)+'))>0'
  }
  function any(values, pred) { return '('+values.map(pred).join(' OR ')+')' }
  function match(key, pred, weight=0) {
    if(!p[key]?.length) return
    where.push(any(p[key],pred))
    if(weight) score.push(String(weight))
  }
  match('roles', v=>contains('role_category',Object.hasOwn(aliases,v.toLowerCase())?aliases[v.toLowerCase()]:v),weights.role)
  match('locations', v=>{
    const name=v.toLowerCase()
    if(name==='remote') return "work_mode='Remote'"
    const names=name==='international'?india:Object.hasOwn(locations,name)?locations[name]:[v]
    const inList="EXISTS(SELECT 1 FROM json_each("+bind(JSON.stringify(names))+") WHERE instr(lower(location),lower(value))>0)"
    return name==='international'?"coalesce(location,'')<>'' AND lower(location)<>'remote' AND NOT "+inList:inList
  },weights.location)
  match('work_modes', v=>'lower(work_mode)=lower('+bind(v)+')',weights.workMode)
  match('company_preferences', v=>contains('company',v))
  match('batches', v=>contains('eligible_batches',v),weights.batch)
  if(p.skills?.length) {
    // Prefer broader overlap while requiring at least one requested skill.
    const terms=p.skills.map(v=>"instr(','||lower(replace(required_skills,', ',','))||',',lower("+bind(','+v+',')+'))>0')
    where.push('('+terms.join(' OR ')+')')
    // Use a bound JSON array so parameters stay in WHERE order.
    score.push("("+weights.skills+"*(SELECT count(*) FROM json_each(?) WHERE instr(','||lower(replace(required_skills,', ',','))||',',','||lower(value)||',')>0)/"+terms.length+")")
    params.unshift(JSON.stringify(p.skills))
  }
  if(p.minimum_stipend>0) where.push('stipend_amount>='+bind(p.minimum_stipend))
  if(p.company_category) where.push('lower(company_category)=lower('+bind(p.company_category)+')')
  if(p.stipend==='unknown') where.push('stipend IS NULL AND stipend_amount IS NULL')
  if(p.stipend==='paid') where.push("(stipend_amount>0 OR lower(stipend) IN ('paid','paid internship'))")
  if(p.stipend==='unpaid') where.push("(stipend_amount=0 OR lower(stipend) IN ('unpaid','unpaid internship'))")
  if(p.duration==='1-3') where.push('duration_months BETWEEN 1 AND 3')
  if(p.duration==='3-6') where.push('duration_months BETWEEN 3 AND 6')
  if(p.duration==='6+') where.push('duration_months>=6')
  if(p.status==='CLOSED') where.push("status='CLOSED'")
  else if(!p.savedBy&&!p.appliedBy) {
    const passed='(deadline IS NOT NULL AND deadline<='+bind(now)+')'
    if(p.status==='EXPIRED') where.push("(status='EXPIRED' OR "+passed+')')
    else {
      where.push('NOT '+passed)
      if(p.status==='VERIFIED_ACTIVE') where.push('last_verified_at>='+bind(iso(Date.parse(now)-43200000)))
      where.push(p.status?'status='+bind(p.status):"status NOT IN ('CLOSED','EXPIRED')")
    }
  }
  if(p.posted) where.push('posting_date>='+bind(midnight(now,tz,p.posted==='today'?0:1-Number(p.posted)))+' AND posting_date<='+bind(now))
  if(p.deadline==='unknown') where.push('deadline IS NULL')
  else if(p.deadline) where.push('deadline> '+bind(now)+' AND deadline<'+bind(p.deadline==='today'?midnight(now,tz,1):iso(Date.parse(now)+Number(p.deadline)*86400000)))
  if(p.today) where.push('first_seen_at>='+bind(midnight(now,tz)))
  if(p.search) where.push(any(['title','role_category','required_skills','company','description'],col=>contains(col,p.search)))
  if(p.savedBy) where.push('id IN (SELECT internship_id FROM saved_internships WHERE user_id='+bind(p.savedBy)+')')
  if(p.appliedBy) where.push('id IN (SELECT internship_id FROM applications WHERE user_id='+bind(p.appliedBy)+')')
  const sqlNow='julianday(?)'
  params.unshift(now,now)
  score.unshift('max(0,'+weights.recency+'-coalesce(CAST(('+sqlNow+'-julianday(posting_date)) AS INTEGER),'+weights.recency+'))',
    'CASE WHEN julianday(deadline)-'+sqlNow+' BETWEEN 0 AND 3 THEN '+weights.urgent+' ELSE 0 END',
    "CASE WHEN status='VERIFIED_ACTIVE' THEN "+weights.verified+" ELSE 0 END")
  const order=Object.hasOwn(sorts,p.sort)?sorts[p.sort]:sorts.relevance
  return {sql:'SELECT *, '+score.join('+')+' AS score FROM internships WHERE '+where.join(' AND ')+' ORDER BY '+order+', id DESC',params}
}
