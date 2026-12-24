import {spawn} from 'node:child_process'
import {createInterface} from 'node:readline'
import {fileURLToPath} from 'node:url'
import assert from 'node:assert/strict'

const exe=fileURLToPath(new URL('../build/gateway'+(process.platform==='win32'?'.exe':''),import.meta.url))
const low=38000,high=42095,initial=100000000
const modes={limit:0,day:0,ioc:1,fok:2,market:3,stop:3}
export class InputError extends Error {}
function requireValue(ok,message){if(!ok) throw new InputError(message)}
const integer=(x,min,max)=>Number.isSafeInteger(x)&&x>=min&&x<=max
export class Market {
  personal=[]; latest=[]; seq=0; session=1; open=true; cash=initial; shares=0; basis=0; realized=0
  orders=new Map(); trades=[]; alerts=[]; activity=[]; cancels=[]; candles=[]
  price=40000; volume=0; next=1; clock=0; totalTrades=0
  constructor(){
    this.child=spawn(exe,[],{windowsHide:true,stdio:['pipe','pipe','inherit']})
    const die=e=>{this.failed=e; this.pending?.reject(e)}
    this.child.on('error',die)
    this.child.stdin.on('error',die)
    this.child.on('exit',()=>die(new Error('Matching process stopped')))
    createInterface({input:this.child.stdout}).on('line',line=>{
      const p=this.pending; this.pending=null
      try{p.resolve(JSON.parse(line))}catch(e){p.reject(e)}
    })
  }
  close(){this.child.stdin.end()}
  request(op,id,side='B',p=0,q=0,mode=0){
    assert(!this.pending,'Single writer only')
    if(this.failed)throw this.failed
    return new Promise((resolve,reject)=>{
      this.pending={resolve,reject}
      this.child.stdin.write([op,id,side,p,q,mode].join(' ')+'\n')
    })
  }
  owned(){return [...this.orders.values()].filter(x=>x.mine)}
  funds(){
    let available=this.cash,free=this.shares
    for(const o of this.owned()){
      if(o.side==='B') available-=o.qty*(o.type==='stop'?high:o.price)
      else free-=o.qty
    }
    return {available,free}
  }
  alert(label,reason){this.alerts.unshift({seq:this.seq,label,reason});this.alerts.length=Math.min(50,this.alerts.length)}
  record(price,qty,buyer,seller){
    if(buyer.mine&&seller.mine) throw new Error('Self match')
    if(buyer.mine){
      this.cash-=price*qty; this.basis+=price*qty; this.shares+=qty
    }
    if(seller.mine){
      const cost=qty===this.shares?this.basis:Math.round(this.basis*qty/this.shares)
      this.cash+=price*qty;this.realized+=price*qty-cost;this.basis-=cost;this.shares-=qty
    }
    if(Math.abs(price-this.price)*1000>=this.price*4) this.alert('Price move','At least 0.4% between consecutive prices')
    if(qty>=150)this.alert('Block trade',qty+' shares in one fill')
    this.price=price;this.volume+=qty;this.totalTrades++
    const trade={price,qty,seq:this.seq,id:this.totalTrades,side:buyer.mine?'B':seller.mine?'S':'',buyer:buyer.id,seller:seller.id}
    if(trade.side){this.personal.unshift(trade);if(this.personal.length>100)this.personal.pop()}
    this.latest.push(trade);this.trades.unshift(trade);if(this.trades.length>80)this.trades.pop()
    let bar=this.candles.at(-1)
    if(!bar||bar.count===5||bar.session!==this.session){
      bar={o:price,h:price,l:price,c:price,v:0,count:0,session:this.session}
      this.candles.push(bar);if(this.candles.length>80)this.candles.shift()
    }
    bar.h=Math.max(price,bar.h);bar.l=Math.min(price,bar.l);bar.c=price;bar.v+=qty;bar.count++
  }
  depth(){
    const side=s=>{
      const levels=new Map()
      for(const o of this.orders.values())if(o.side===s&&o.type!=='stop')
        levels.set(o.price,(levels.get(o.price)||0)+o.qty)
      return [...levels].sort((a,b)=>s==='B'?b[0]-a[0]:a[0]-b[0]).slice(0,8)
    }
    return {bids:side('B'),asks:side('S')}
  }
  verify(reply){
    const {bids,asks}=this.depth()
    assert.deepEqual(reply.slice(2,6),[...(bids[0]||[0,0]),...(asks[0]||[0,0])])
    const f=this.funds()
    assert(f.available>=0&&f.free>=0&&this.shares>=0&&this.cash>=0)
    assert.equal(this.cash+this.basis,initial+this.realized)
  }
  async remove(o,qty=0){
    const reply=o.type==='stop'?null:await this.request(qty?'R':'C',o.slot,o.side,0,qty)
    if(qty)o.qty=qty
    else this.orders.delete(o.slot)
    if(reply){assert.equal(reply[0],qty?1:2);this.verify(reply)}
  }
  slot(){
    for(let i=1;i<=4096;i++)if(!this.orders.has(i))return i
    throw new Error('Order capacity exceeded')
  }
  crossesOwn(side,price){
    return this.owned().some(x=>x.type!=='stop'&&x.side!==side&&(side==='B'?x.price<=price:x.price>=price))
  }
  async place(side,price,qty,type,mine=false,existing=null){
    const o=existing||{slot:this.slot(),id:this.next++,side,price,qty,type,mine}
    if(type==='stop'){this.orders.set(o.slot,o);return 'armed #'+o.id}
    const r=await this.request('N',o.slot,side,price,qty,modes[type])
    assert.notEqual(r[0],3)
    for(const [slot,p,n] of r[6]){
      const maker=this.orders.get(slot)
      assert(maker&&maker.qty>=n&&maker.side!==side&&maker.price===p)
      this.record(p,n,side==='B'?o:maker,side==='B'?maker:o)
      maker.qty-=n
      if(!maker.qty)this.orders.delete(slot)
    }
    if(r[0]===1){o.qty=r[1];this.orders.set(o.slot,o)}
    this.verify(r)
    return '#'+o.id+' '+['filled','resting','cancelled'][r[0]]+(r[1]?' · '+r[1]+' remaining':'')
  }
  async trigger(){
    let cursor=0
    while(cursor<this.latest.length){
      const observed=this.latest[cursor++].price
      for(const o of this.owned()){
      if(o.type!=='stop'||(o.side==='B'?observed<o.price:observed>o.price))continue
      this.orders.delete(o.slot)
      if(this.crossesOwn(o.side,o.side==='B'?high:low)){
        this.alert('Stop cancelled','Self-match guard for order #'+o.id);continue
      }
      o.type='market';o.price=0
      this.alert('Stop activated',await this.place(o.side,0,o.qty,'market',true,o))
      }
    }
  }
  async tick(){
    for(const o of [...this.orders.values()])if(!o.mine)await this.remove(o)
    const t=++this.clock
    const mid=40000+Math.round(165*Math.sin(t/14)+80*Math.sin(t/5)+25*Math.sin(t*2.7))
    for(let i=0;i<6;i++){
      const d=5+10*i
      await this.place('B',mid-d,60+(t*31+i*73)%170,'limit')
      await this.place('S',mid+d,60+(t*17+i*67)%170,'limit')
    }
    await this.place(t%3?'B':'S',0,t%19===0?350:10+t*23%54,'market')
  }
  async apply(c){
    requireValue(c&&typeof c==='object'&&!Array.isArray(c),'Invalid input')
    requireValue(this.open||c.op==='open','Session closed')
    this.latest=[]
    const before=this.totalTrades
    let message=''
    if(c.op==='order'){
      const {side,qty,type}=c,p=type==='market'?0:c.price
      requireValue(['B','S'].includes(side)&&Object.hasOwn(modes,type)&&typeof type==='string','Invalid order')
      requireValue(integer(qty,1,1000),'Use 1 to 1000 shares')
      requireValue(type==='market'||integer(p,low,high),'Price outside 380.00 to 420.95')
      requireValue(this.owned().length<100,'100 active orders maximum')
      if(type==='stop')requireValue(side==='B'?p>this.price:p<this.price,'Buy stops must be above the last price, sell stops below')
      const cap=type==='market'||type==='stop'?high:p
      const {available,free}=this.funds()
      requireValue(side==='B'?qty*cap<=available:qty<=free,side==='B'?'Insufficient cash at maximum execution price':'Insufficient unreserved shares')
      this.seq++
      if(type!=='stop'&&this.crossesOwn(side,type==='market'?(side==='B'?high:low):p)){
        this.alert('Self-match prevented','Opposite order from this account would cross')
        message='Blocked by self-match guard'
      }else message=await this.place(side,p,qty,type,true)
    }else if(c.op==='cancel'||c.op==='reduce'){
      const o=this.owned().find(x=>x.id===c.id)
      requireValue(o,'Order no longer active')
      if(c.op==='reduce')requireValue(integer(c.qty,1,o.qty-1),'Use a smaller positive quantity')
      this.seq++
      await this.remove(o,c.op==='reduce'?c.qty:0)
      message=c.op+' #'+c.id
      if(c.op==='cancel'){
        this.cancels=this.cancels.filter(n=>this.seq-n<20);this.cancels.push(this.seq)
        if(this.cancels.length===4)this.alert('Cancellation cluster','Four cancellations within 20 commands')
      }
    }else if(c.op==='tick'){
      this.seq++;await this.tick()
    }else if(c.op==='close'){
      this.seq++
      for(const o of [...this.orders.values()])if(!o.mine||o.type==='day')await this.remove(o)
      this.open=false;message='Session closed'
    }else if(c.op==='open'){
      requireValue(!this.open,'Already open')
      this.seq++;this.session++;this.open=true;message='Session opened'
    }else throw new InputError('Unknown action')
    if(this.totalTrades>before)await this.trigger()
    if(c.op==='tick' && this.latest.reduce((sum,t)=>sum+t.qty,0)>=300)
      this.alert('Volume spike','At least 300 shares traded in one simulation step')
    if(message){this.activity.unshift({seq:this.seq,message});this.activity=this.activity.slice(0,30)}
    return message
  }
  snapshot(){
    const {seq,open,session,cash,shares,basis,realized,volume,price,orders,trades,alerts,activity,candles,totalTrades}=this
    return {personal:this.personal,seq,open,session,cash,shares,basis,realized,volume,price,trades,alerts,activity,candles,totalTrades,
      ...this.depth(),...this.funds(),orders:this.owned().map(({slot,...o})=>o)}
  }
}
