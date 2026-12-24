import {mkdtempSync,rmSync} from 'node:fs'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import assert from 'node:assert/strict'
import {Readable} from 'node:stream'
import {EventEmitter} from 'node:events'
const temp=mkdtempSync(join(tmpdir(),'tg-http-'))
process.env.TRADEGUARD_DATA=temp
process.env.PORT='8793'
const {handler,shutdown}=await import('./server.mjs')
const messages=[]
async function call(url,body,code=200){
  const req=Readable.from(body?[JSON.stringify(body)]:[])
  Object.assign(req,{headers:{host:'127.0.0.1:8793','content-type':'application/json'},method:body?'POST':'GET',url})
  const res=Object.assign(new EventEmitter(),{
    writeHead(n){this.status=n},end(x){this.value=x},write(x){messages.push(JSON.parse(x.slice(6)));return true}
  })
  await handler(req,res)
  assert.equal(res.status,code)
  if(typeof res.value==='string')return JSON.parse(res.value)
  return res.value
}
try{
  const html=(await call('/')).toString()
  for(const [,url] of html.matchAll(/(?:href|src)="(\/assets\/[^"]+)"/g))assert((await call(url)).length>500)
  await call('/api/events')
  const state=await call('/api/state')
  assert.equal(state.seq,150)
  await call('/api/commands',{op:'order',side:'B',type:'market',qty:10})
  assert.equal(messages.at(-1).shares,10)
  await call('/api/commands',{op:'order',side:'S',type:'market',qty:11},400)
  await call('/api/commands',{op:'order',side:'S',type:'market',qty:10})
  assert.equal(messages.at(-1).shares,0)
  assert.equal((await call('/api/trades'))[0].side,'S')
  console.log('PASS: static assets, API, stream updates, round trip, rejection and ledger')
}finally{shutdown();rmSync(temp,{recursive:true,force:true})}
