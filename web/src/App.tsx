import {useState,useEffect} from 'react'


type Bar={o:number,h:number,l:number,c:number,v:number}
type Level=[number,number]
type State={
  seq:number,session:number,open:boolean,running:boolean,failed:boolean,volume:number,totalTrades:number,
  cash:number,basis:number,price:number,shares:number,realized:number,available:number,free:number,
  candles:Bar[],bids:Level[],asks:Level[],
  personal:{id:number,price:number,side:string,qty:number}[],
  orders:{id:number,price:number,side:string,type:string,qty:number}[],
  trades:{id:number,price:number,side:string,qty:number}[],
  alerts:{seq:number,label:string,reason:string}[],activity:{seq:number,message:string}[]
}
const money=(x:number)=>'₹'+(x/100).toLocaleString('en-IN',{minimumFractionDigits:2,maximumFractionDigits:2})
const color=(v:number)=>v>=0?'up':'down'
function Chart({bars}:{bars:Bar[]}){
 const [cursor,set]=useState(-1)
 const [compact,resize]=useState(false)
 useEffect(()=>{
   const query=window.matchMedia('(max-width: 660px)')
   const sync=()=>resize(query.matches)
   sync();query.addEventListener('change',sync)
   return ()=>query.removeEventListener('change',sync)
 },[])
 const width=compact?330:720, end=width-72, count=compact?19:48
 const b=bars.slice(-count)
 const high=Math.max(...b.map(x=>x.h))+8, low=Math.min(...b.map(x=>x.l))-8
 const y=(n:number)=>16+(high-n)*188/(high-low)
 const active=b[cursor]||b.at(-1)
 if(!active)return null
 const maxVol=Math.max(...b.map(x=>x.v))
 return <>
 <div className="ohlc">{['o','h','l','c','v'].map(k=><span key={k}>{k.toUpperCase()} <b>{k==='v'?active.v:(active[k as keyof Bar]/100).toFixed(2)}</b></span>)}</div>
 <svg viewBox={`0 0 ${width} 270`} role="img" aria-label="Price candles and volume, five trades per candle" onMouseLeave={()=>set(-1)}>
 {[0,1,2,3,4].map(i=><g key={i}><path d={'M0 '+(16+47*i)+'h'+end} stroke="#273448"/><text x={end+7} y={20+47*i}>{((high-i*(high-low)/4)/100).toFixed(2)}</text></g>)}
 {b.map((v,i)=>{const x=(count-b.length+i)*13.5+6,fill=v.c>=v.o?'#4cd8ad':'#fc806f'
 return <g key={i} onMouseEnter={()=>set(i)}>
 <rect x={x-6.75} y="0" width="13.5" height="270" fill={i===cursor?'#29394c':'transparent'}/>
 <line x1={x} x2={x} y1={y(v.h)} y2={y(v.l)} stroke={fill}/>
 <rect x={x-4} y={Math.min(y(v.o),y(v.c))} width="8" height={Math.max(1.5,Math.abs(y(v.o)-y(v.c)))} fill={fill}/>
 <rect x={x-4} y={262-v.v*42/maxVol} width="8" height={v.v*42/maxVol} opacity=".55" fill={fill}/>
 </g>})}</svg></>
}
declare global {interface Window {tgFrames?:State[]}}
export function App({frames}:{frames?:State[]}){
 const [frame,seek]=useState(0)
 const [s,update]=useState<State|undefined>(frames?.[0]),[online,connect]=useState(false),[msg,say]=useState(''),[side,choose]=useState('B'),[type,mode]=useState('limit'),[qty,size]=useState('10'),[price,rate]=useState('400.00'),[pending,wait]=useState(false),[tab,view]=useState('Orders')
 useEffect(()=>{if(frames){update(frames[frame]);return}let stopped=false
 const ws=new WebSocket('ws://'+location.host+'/api/ws')
 let backup:EventSource|undefined
 const receive=(e:MessageEvent)=>{update(JSON.parse(e.data));connect(true)}
 ws.onmessage=receive
 ws.onclose=()=>{
   if(stopped)return
   connect(false)
   backup=new EventSource('/api/events')
   backup.onmessage=receive
   backup.onerror=()=>connect(false)
 }
 return ()=>{stopped=true;ws.close();backup?.close()}},[frame])
 async function send(c:object){
   wait(true)
   try{const r=await fetch('/api/commands',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(c)})
   const data=await r.json();say(data.error||data.message||'Market advanced')}
   catch{say('Connection interrupted. Check order history before retrying.')}
   finally{wait(false)}
 }
 if(!s)return <main><h1>TradeGuard</h1><p>Connecting to the local engine. Keep the start.cmd window open and use the address printed there.</p></main>
 const off=!!frames||!online||s.failed||pending,blocked=off||!s.open
 const bestAsk=s.asks[0]?.[0],bestBid=s.bids[0]?.[0],mark=s.price*s.shares,unrealized=mark-s.basis
 const max=Math.max(1,...[...s.bids,...s.asks].map(l=>l[1]))
 const depth=(levels:Level[],buy:boolean)=>levels.slice(0,6).map(([p,q])=>
  <button className={'level '+(buy?'up':'down')} key={p} onClick={()=>{rate((p/100).toFixed(2));choose(buy?'S':'B');mode('limit')}}>
   <i style={{width:100*q/max+'%'}}/><b>{(p/100).toFixed(2)}</b><span>{q}</span></button>)
 const options=['Orders','My fills','Alerts','Activity']
 return <main>
 <header><div className="brand"><strong>↗</strong> TradeGuard</div><span className="tag">PAPER TRADING</span><span className={frames||online&&!s.failed?'up':'down'}>● {frames?'Replay':s.failed?'Restart required':online?'Local':'Reconnecting'}</span><small>Session {s.session} · #{s.seq}</small>
 {!frames&&<button disabled={off} onClick={()=>send({op:s.open?'close':'open'})}>{s.open?'Close session':'Open session'}</button>}</header>
 <div className="heading"><div><small>ARJROBO / INR &nbsp; · &nbsp; SIMULATED EQUITY</small><h1>{money(s.price)}</h1></div>
 {frames?<div className="controls"><label>Replay {frame+1} / {frames.length}
 <input aria-label="Replay position" type="range" min="0" max={frames.length-1} value={frame} onChange={e=>seek(Number(e.target.value))}/></label>
 <button onClick={()=>seek((frame+1)%frames.length)}>Next</button></div>:<div className="controls"><button disabled={blocked||s.running} onClick={()=>send({op:'tick'})}>Step</button>
 <button className="primary" disabled={blocked} onClick={()=>send({op:s.running?'pause':'play'})}>{s.running?'Ⅱ Pause feed':'▶ Run feed'}</button></div>}</div>
 <div className="tiles">{[['Account value',money(s.cash+mark)],['Available cash',money(s.available)],['Position',s.shares+' shares'],['Realized P&L',money(s.realized)],['Unrealized P&L',money(unrealized)]].map(([label,value],i)=><div key={label}><small>{label}</small><h3 className={i>=3?color(i===3?s.realized:unrealized):''}>{value}</h3></div>)}</div>
 <div className="row details"><span>Average cost &nbsp; {s.shares?money(s.basis/s.shares):'—'}</span><span>Market value &nbsp; {money(mark)}</span><span>Reserved cash &nbsp; {money(s.cash-s.available)}</span></div>
 <div className="grid">
 <section className="chart"><div className="row"><h2>Market price</h2><small>5 fills / candle</small></div><Chart bars={s.candles}/>
 <div className="row"><small>{s.totalTrades} trades · {s.volume.toLocaleString('en-IN')} shares</small><small>{!s.open?'Closed':s.running?'Streaming':'Paused'}</small></div></section>
 <section><h2>Order book</h2><div className="row sub"><small>PRICE ₹</small><small>SHARES</small></div>
 {depth(s.asks,false).reverse()}<div className="spread">Spread &nbsp; {bestAsk&&bestBid?money(bestAsk-bestBid):'—'}</div>{depth(s.bids,true)}</section>
 <section><h2>Order ticket</h2><div className="switch">{['B','S'].map(v=><button key={v} className={side===v?v:''} onClick={()=>choose(v)}>{v==='B'?'Buy':'Sell'}</button>)}</div>
 <form onSubmit={e=>{e.preventDefault();send({op:'order',side,type,qty:Number(qty),price:Math.round(Number(price)*100)})}}>
 <label>Order type<select value={type} onChange={e=>mode(e.target.value)}>{Object.entries({limit:'Limit · GTC',day:'Limit · Day',market:'Market',ioc:'Immediate or cancel',fok:'Fill or kill',stop:'Stop market'}).map(([k,v])=><option key={k} value={k}>{v}</option>)}</select></label>
 <div className="pair"><label>Shares<input required type="number" min="1" max="1000" value={qty} onChange={e=>size(e.target.value)}/></label>
 <label>{type==='stop'?'Trigger ₹':'Limit ₹'}<input disabled={type==='market'} required type="number" step=".01" min="380" max="420.95" value={type==='market'?'':price} onChange={e=>rate(e.target.value)}/></label></div>
 <div className="row sub"><small>{side==='S'?'Free shares':'Max. reserved'}</small><b>{side==='S'?s.free:money(Number(qty)*((type==='market'||type==='stop')?42095:Math.round(Number(price)*100)))}</b></div>
 <button className={'submit '+side} disabled={blocked}>{side==='B'?'Buy':'Sell'} ARJROBO</button></form>
 <div role="status">{frames?'Recorded C++ session. Use start.cmd for order entry.':msg||'Virtual funds only. Click a quote to set your limit.'}</div></section>
 <section className="history"><div className="tabs">{options.map(o=><button key={o} className={tab===o?'active':''} onClick={()=>view(o)}>{o} {o==='Orders'?s.orders.length:o==='Alerts'?s.alerts.length:''}</button>)}</div>
 <div className="scroll">
 {tab==='Orders'&&(s.orders.length?s.orders.map(o=><div key={o.id} className="row entry"><span>#{o.id} · {o.side==='B'?'Buy':'Sell'} {o.qty} · {o.type} @ {money(o.price)}</span><div>
 <button disabled={blocked||o.qty<=1} onClick={()=>send({op:'reduce',id:o.id,qty:Math.floor(o.qty/2)})}>Halve</button>
 <button disabled={blocked} onClick={()=>send({op:'cancel',id:o.id})}>Cancel</button></div></div>):<p>No open orders. Place a limit order to see it here.</p>)}
 {tab==='Alerts'&&!s.alerts.length&&<p>No alerts yet.</p>}
 {tab==='Alerts'&&s.alerts.map((a,i)=><div key={i} className="entry">#{a.seq} · <b>{a.label}</b> — {a.reason}</div>)}
 {tab==='Activity'&&!s.activity.length&&<p>No account activity yet.</p>}
 {tab==='Activity'&&s.activity.map(a=><div key={a.seq} className="entry">#{a.seq} · {a.message}</div>)}
 {tab==='My fills'&&<><small>Latest 100 account fills</small>{s.personal.map(t=><div key={t.id} className="entry">#{t.id} · {t.side==='B'?'Bought':'Sold'} {t.qty} @ {money(t.price)}</div>)}</>}
 </div></section>
 <section><h2>Recent trades</h2>{s.trades.slice(0,6).map(t=><div className="row trade" key={t.id}><small>#{t.id}</small><b>{money(t.price)}</b><span>{t.qty}</span></div>)}</section>
 </div><footer>SIMULATION ONLY &nbsp; / &nbsp; ARJROBO is fictional. Alerts indicate patterns for review. No broker is connected.</footer></main>
}
