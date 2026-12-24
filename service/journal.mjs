import {DatabaseSync} from 'node:sqlite'
import {createHash} from 'node:crypto'
import {Market,InputError} from './market.mjs'
export function digest(m){
  return createHash('sha256').update(JSON.stringify([m.snapshot(),m.clock,m.next,m.cancels,[...m.orders]])).digest('hex')
}
export async function session(path){
  const db=new DatabaseSync(path)
  db.exec('PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL; CREATE TABLE IF NOT EXISTS journal(seq INTEGER PRIMARY KEY, command TEXT NOT NULL, digest TEXT NOT NULL); CREATE TABLE IF NOT EXISTS fills(id INTEGER PRIMARY KEY, seq INTEGER, price INTEGER, qty INTEGER, side TEXT, buyer INTEGER, seller INTEGER);')
  const m=new Market()
  const close=()=>{m.close();db.close()}
  try {
    for(const row of db.prepare('SELECT * FROM journal ORDER BY seq').iterate()){
      await m.apply(JSON.parse(row.command))
      if(row.seq!==m.seq||row.digest!==digest(m))throw Error('Recovery mismatch at command '+row.seq)
    }
  } catch(e){close();throw e}
  const append=db.prepare('INSERT INTO journal VALUES(?,?,?)')
  const fill=db.prepare('INSERT INTO fills VALUES(?,?,?,?,?,?,?)')
  let pending=Promise.resolve(),failure=null
  function enqueue(command){
    const task=pending.then(async()=>{
      if(failure) throw failure
      const prev=m.totalTrades
      const message=await m.apply(command)
      db.exec('BEGIN IMMEDIATE')
      try{
        append.run(m.seq,JSON.stringify(command),digest(m))
        for(const t of m.latest)fill.run(t.id,t.seq,t.price,t.qty,t.side,t.buyer,t.seller)
        if(m.latest.length!==m.totalTrades-prev) throw Error('Incomplete fill history')
        db.exec('COMMIT')
      }catch(e){db.exec('ROLLBACK');throw e}
      return {message,state:m.snapshot()}
    })
    pending=task.catch(e=>{if(!(e instanceof InputError))failure=e})
    return task
  }
  return {m,enqueue,close,history:()=>db.prepare('SELECT * FROM fills ORDER BY id DESC LIMIT 500').all()}
}
