import {mkdtempSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {createServer} from 'node:http'
import {once} from 'node:events'
import assert from 'node:assert/strict'

const dir=mkdtempSync(join(tmpdir(),'tg-network-'))
process.env.TRADEGUARD_DATA=dir
let handler
const server=createServer((req,res)=>handler(req,res))
server.listen(0,'127.0.0.1')
await once(server,'listening')
const port=server.address().port
process.env.PORT=String(port)
const base='http://127.0.0.1:'+port
const service=await import('./server.mjs')
handler=service.handler
const signal=AbortSignal.timeout(15000)
async function post(command,expected=200){
  const r=await fetch(base+'/api/commands',{method:'POST',body:JSON.stringify(command),headers:{'Content-Type':'application/json',Origin:base},signal})
  assert.equal(r.status,expected)
  return r.json()
}
try {
  const r=await fetch(base+'/',{signal})
  assert.match(await r.text(),/TradeGuard/)
  const feed=await fetch(base+'/api/events',{signal})
  const reader=feed.body.pipeThrough(new TextDecoderStream()).getReader()
  let pending=''
  async function next(){
    while(!pending.includes('\n\n')){
      const {done,value}=await reader.read()
      assert(!done)
      pending+=value
    }
    const end=pending.indexOf('\n\n'),out=JSON.parse(pending.slice(6,end))
    pending=pending.slice(end+2)
    return out
  }
  assert.equal((await next()).seq,150)
  await post({op:'order',side:'B',type:'market',qty:25})
  assert.equal((await next()).shares,25)
  await post({op:'order',side:'S',type:'market',qty:26},400)
  await post({op:'play'});assert.equal((await next()).running,true)
  assert.equal((await next()).seq,152)
  await post({op:'pause'})
  await reader.cancel()
  console.log('PASS: loopback HTTP, persistent stream, simulated purchase, rejection, live tick and pause')
}finally{
  service.shutdown()
  server.closeAllConnections()
  server.close()
  rmSync(dir,{recursive:true,force:true})
}
