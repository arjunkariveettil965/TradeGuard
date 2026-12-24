import {DatabaseSync} from 'node:sqlite'
import {resolve} from 'node:path'
import {writeFileSync} from 'node:fs'
const db=new DatabaseSync(resolve(process.env.TRADEGUARD_DATA||'data','tradeguard.sqlite'),{readOnly:true})
const rows=db.prepare('SELECT * FROM fills ORDER BY id').all()
const lines=['BEGIN;', 'CREATE TABLE tradeguard_fills(id bigint PRIMARY KEY, seq bigint, price_paise bigint, shares bigint, account_side text, buyer bigint, seller bigint);']
for(const r of rows){
  if(![r.id,r.seq,r.price,r.qty,r.buyer,r.seller].every(Number.isSafeInteger)||!['B','S',''].includes(r.side))throw Error('Unexpected field')
  lines.push("INSERT INTO tradeguard_fills VALUES ("+[r.id,r.seq,r.price,r.qty,"'"+r.side+"'",r.buyer,r.seller].join(',')+");")
}
lines.push('COMMIT;')
writeFileSync('tradeguard-fills.sql',lines.join('\n'),{flag:'wx'})
db.close()
console.log('Exported',rows.length,'fills')
