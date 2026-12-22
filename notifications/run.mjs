import {dispatch} from './send.mjs'
const {CLOUDFLARE_ACCOUNT_ID, DATABASE_ID, CLOUDFLARE_API_TOKEN, TELEGRAM_BOT_TOKEN}=process.env
async function sql(sql,params=[]){
  const response=await fetch('https://api.cloudflare.com/client/v4/accounts/'+CLOUDFLARE_ACCOUNT_ID+'/d1/database/'+DATABASE_ID+'/query',{
    method:'POST',headers:{Authorization:'Bearer '+CLOUDFLARE_API_TOKEN,'Content-Type':'application/json'},
    body:JSON.stringify({sql,params}),signal:AbortSignal.timeout(20000)
  })
  const data=await response.json()
  if(!data.success||!data.result[0].success) throw Error('D1 unavailable')
  return data.result[0].results
}
async function send(payload){
  const result=await fetch('https://api.telegram.org/bot'+TELEGRAM_BOT_TOKEN+'/sendMessage',{
    method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(payload),
    signal:AbortSignal.timeout(10000)
  })
  return result.json()
}
console.log(JSON.stringify({event:'dispatch',sent:await dispatch(sql,send)}))
