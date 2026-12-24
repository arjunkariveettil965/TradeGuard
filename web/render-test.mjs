import ts from 'typescript'
import {readFileSync,writeFileSync,unlinkSync} from 'node:fs'
import {renderToStaticMarkup} from 'react-dom/server'
import {createElement} from 'react'
import assert from 'node:assert/strict'
const replay=readFileSync(new URL('../TradeGuard-Replay.html',import.meta.url),'utf8')
const frames=JSON.parse(replay.match(/window\.tgFrames=(.+?);<\/script>/)[1])
const code=ts.transpileModule(readFileSync(new URL('./src/App.tsx',import.meta.url),'utf8'),{compilerOptions:{jsx:ts.JsxEmit.ReactJSX,target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.ESNext}}).outputText
const path=new URL('./render-temp.mjs',import.meta.url)
writeFileSync(path,code)
try{
 const {App}=await import(path)
 for(const frame of frames){
   const html=renderToStaticMarkup(createElement(App,{frames:[frame]}))
   for(const text of ['ARJROBO','Market price','Order book','Order ticket','₹','<svg','Replay']) assert(html.includes(text))
   assert(!html.includes('NaN'))
 }
 console.log('PASS: all '+frames.length+' recorded states rendered with React DOM')
}finally{unlinkSync(path)}
