import {Market} from './market.mjs'
import {readFileSync,writeFileSync} from 'node:fs'
const m=new Market()
const frames=[]
try {
  for(let i=0;i<160;i++)await m.apply({op:'tick'})
  for(let i=0;i<36;i++){
    if(i===0)await m.apply({op:'order',side:'B',type:'market',qty:75})
    else if(i===2)await m.apply({op:'order',side:'B',type:'limit',price:39400,qty:20})
    else if(i===16)await m.apply({op:'order',side:'S',type:'market',qty:25})
    else if(i===24)await m.apply({op:'cancel',id:m.owned()[0].id})
    else await m.apply({op:'tick'})
    frames.push({...m.snapshot(),running:false,failed:false})
  }
}finally{m.close()}
const read=f=>readFileSync('web/dist/'+f,'utf8')
const html=read('index.html')
const css=read(html.match(/href="\/(assets\/[^"]+)"/)[1])
const js=read(html.match(/src="\/(assets\/[^"]+)"/)[1])
const out=html.replace(/<script[^>]*><\/script>/,'').replace(/<link[^>]*>/,()=>'<style>'+css+'</style>').replace('</body>',()=>'<script>window.tgFrames='+JSON.stringify(frames).replaceAll('<','\\u003c')+';</script><script type="module">'+js.replaceAll('</script','<\\/script')+'</script></body>')
writeFileSync('TradeGuard-Replay.html',out)
console.log('Recorded',frames.length,'states,',frames.at(-1).totalTrades,'market fills')
