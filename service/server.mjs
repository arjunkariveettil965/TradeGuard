import {WebSocketServer} from 'ws'
import {createServer} from 'node:http'
import {readFileSync,mkdirSync} from 'node:fs'
import {fileURLToPath} from 'node:url'
import {resolve,extname,sep} from 'node:path'
import {InputError} from './market.mjs'
import {session} from './journal.mjs'

const root=fileURLToPath(new URL('../web/dist/',import.meta.url))
const port=Number(process.env.PORT||8787)
const host='127.0.0.1:'+port
const dir=process.env.TRADEGUARD_DATA||fileURLToPath(new URL('../data/',import.meta.url))
mkdirSync(dir,{recursive:true})
const store=await session(resolve(dir,'tradeguard.sqlite'))
let state=store.m.snapshot()
if(!state.seq)for(let i=0;i<150;i++)state=(await store.enqueue({op:'tick'})).state
let running=false,busy=false,failed=false
const streams=new Set()
const sockets=new WebSocketServer({noServer:true,maxPayload:1024})
sockets.on('connection',ws=>{
  ws.on('error',()=>ws.terminate())
  ws.send(view())
})
const view=()=>JSON.stringify({...state,running,failed})
function notify(){
  const body=view()
  for(const ws of sockets.clients){
    if(ws.bufferedAmount>262144) ws.terminate()
    else if(ws.readyState===1)ws.send(body)
  }
  const data='data: '+body+'\n\n'
  for(const s of streams)if(!s.write(data))s.end()
}
async function apply(c){
  try {
    const result=await store.enqueue(c)
    state=result.state
    if(!state.open)running=false
    notify()
    return result.message
  }catch(e){
    if(!(e instanceof InputError)){failed=true;running=false;notify();console.error(e)}
    throw e
  }
}
const timer=setInterval(async()=>{
  if(!running||busy||failed)return
  busy=true
  try{await apply({op:'tick'})}catch(e){console.error(e.message)}
  finally{busy=false}
},800)
export async function handler(req,res){
  const send=(code,obj)=>{
    res.writeHead(code,{'Content-Type':'application/json','Cache-Control':'no-store'})
    res.end(JSON.stringify(obj))
  }
  if(req.headers.host!==host || (req.headers.origin && req.headers.origin!=='http://'+host))return send(403,{error:'Local origin required'})
  const path=req.url.split('?')[0]
  try{
    if(req.method==='GET'){
      if(path==='/api/state')return send(200,JSON.parse(view()))
      if(path==='/api/trades')return send(200,store.history())
      if(path==='/api/events'){
        res.writeHead(200,{'Content-Type':'text/event-stream','Cache-Control':'no-cache'})
        streams.add(res);res.on('close',()=>streams.delete(res));res.write('data: '+view()+'\n\n');return
      }
      const target=resolve(root,path==='/'?'index.html':path.slice(1))
      if(!target.startsWith(root))return send(404,{})
      const mime={'.js':'text/javascript','.css':'text/css','.html':'text/html'}[extname(target)]
      if(!mime)return send(404,{})
      const content=readFileSync(target)
      res.writeHead(200,{'Content-Type':mime+'; charset=utf-8','Cache-Control':'no-cache'})
      return res.end(content)
    }
    if(req.method!=='POST'||path!=='/api/commands')return send(404,{})
    if(failed)return send(503,{error:'Restart required'})
    if(req.headers['content-type']!=='application/json')return send(415,{error:'Expected JSON'})
    let body=''
    for await(const chunk of req){body+=chunk;if(body.length>1024)return send(413,{error:'Command too large'})}
    const c=JSON.parse(body)
    if(c?.op==='play'||c?.op==='pause'){
      running=c.op==='play'&&state.open;notify();return send(200,{message:running?'Feed running':'Feed paused'})
    }
    const message=await apply(c)
    send(200,{message,seq:state.seq})
  }catch(e){
    if(e instanceof SyntaxError||e instanceof InputError)return send(400,{error:e.message})
    send(500,{error:'Request failed. Check the terminal.'})
  }
}
export const server=createServer(handler)
server.on('upgrade',(req,socket,head)=>{
  if(req.url!=='/api/ws'||req.headers.host!==host||
     (req.headers.origin&&req.headers.origin!=='http://'+host))return socket.destroy()
  sockets.handleUpgrade(req,socket,head,ws=>sockets.emit('connection',ws,req))
})
if(process.argv[1]===fileURLToPath(import.meta.url))server.listen(port,'127.0.0.1',()=>console.log('TradeGuard ready at http://'+host))
export function shutdown(){
  clearInterval(timer)
  for(const ws of sockets.clients)ws.terminate()
  sockets.close()
  for(const s of streams)s.end()
  if(server.listening)server.close()
  store.close()
}
process.on('SIGINT',()=>{shutdown();process.exit(0)})
