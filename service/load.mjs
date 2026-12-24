import {spawn} from 'node:child_process'
import {mkdtempSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {once} from 'node:events'
import {DatabaseSync} from 'node:sqlite'
import assert from 'node:assert/strict'
import {WebSocket} from 'ws'
const dir=mkdtempSync(join(tmpdir(),'tradeguard-load-'))
const port=process.env.TEST_PORT||18797
const url='http://127.0.0.1:'+port
let child,ws,seen=0
async function start(){
  child=spawn(process.execPath,['service/server.mjs'],{windowsHide:true,env:{...process.env,PORT:port,TRADEGUARD_DATA:dir},stdio:['ignore','pipe','inherit']})
  await Promise.race([once(child.stdout,'data'),once(child,'exit').then(()=>{throw Error('server exited')})])
}
async function crash(){
 const exit=once(child,'exit')
 child.kill('SIGKILL')
 await exit
 child=null
}
const get=async path=>(await fetch(url+path)).json()
const times={}
async function post(c,kind){
 const body=JSON.stringify(c)
 const start=performance.now()
 const res=await fetch(url+'/api/commands',{method:'POST',headers:{'content-type':'application/json'},body})
 const data=await res.json()
 const ms=performance.now()-start
 if(!res.ok)throw Error(JSON.stringify(data))
 if(kind)(times[kind]??=[]).push(ms)
 return data
}
try{
 await start()
 ws=new WebSocket(url.replace('http','ws')+'/api/ws')
 ws.on('message',m=>{seen=JSON.parse(m).seq})
 await once(ws,'open')
 const buy={op:'order',type:'market',side:'B',qty:3},sell={...buy,side:'S'}
 const tick={op:'tick'}
 const rounds=Number(process.env.ROUNDS||500)
 const started=performance.now()
 for(let i=-10;i<rounds;i++){
   const k=v=>i<0?null:v
   await post(tick,k('quote refresh'))
   for(const c of [buy,sell]){
     const r=await post({...c,qty:1+Math.abs(i)%8},k('market fill'))
     assert.match(r.message,/filled/)
   }
   const r=await post({op:'order',type:'limit',side:'B',qty:20,price:38100},k('resting limit'))
   const id=Number(r.message.split(' ')[0].slice(1))
   await post({op:'reduce',id,qty:10},k('reduce'))
   await post({op:'cancel',id},k('cancel'))
   await post({op:'order',type:'fok',side:'B',qty:5,price:38100},k('unfilled FOK'))
   if(i%10===0)await Promise.all(Array.from({length:6},()=>post({op:'order',side:'B',type:'ioc',qty:5,price:38100},k('burst IOC'))))
 }
 const before=await get('/api/state'),fills=await get('/api/trades')
 assert.equal(before.shares,0);assert.equal(before.orders.length,0)
 assert.equal(before.seq,seen)
 console.log('Seconds including warmup:',((performance.now()-started)/1000).toFixed(2))
 console.log('WebSocket last sequence',seen,'total fills',before.totalTrades)
 for(const [k,t] of Object.entries(times)){
   t.sort((a,b)=>a-b)
   console.log(k,t.length,...[.5,.95,.99,1].map(p=>t[Math.ceil(t.length*p)-1].toFixed(3)))
 }
 ws.terminate()
 await crash()
 const db=new DatabaseSync(join(dir,'tradeguard.sqlite'))
 assert.equal(db.prepare('pragma integrity_check').get().integrity_check,'ok')
 assert.equal(db.prepare('select count(*) as n from fills').get().n,before.totalTrades)
 assert.equal(db.prepare('select count(*) as n from journal').get().n,seen)
 db.close()
 const t=performance.now()
 await start()
 assert.deepEqual(await get('/api/state'),before)
 assert.deepEqual(await get('/api/trades'),fills)
 console.log('PASS: forced shutdown after acknowledgement, SQLite integrity, row counts, state and last 500 fills. Recovery ms',Math.round(performance.now()-t))
}finally{
 ws?.terminate()
 if(child&&child.exitCode===null)await crash()
 rmSync(dir,{recursive:true,force:true})
}
