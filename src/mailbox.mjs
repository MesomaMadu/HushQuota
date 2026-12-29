import {address,exact,point,publicPoint,validPolicy,readDigest,receiptId,PADDED_BYTES} from './inbox.mjs';
import {validKey} from './sponsorship.mjs';

const DAY=86400000;
const failure=(status,message)=>{throw Object.assign(Error(message),{status,vaultError:true})};
const malformed=()=>failure(400,'Invalid sealed submission.');

export async function validateLetter(data,contract){
  if(!exact(data,['action','policy','id','proof','publicSignals','membership','enc','ct'])||
    data.action!=='send'||!validPolicy(data.policy)||!validKey(data.id)||!point(data.enc)||
    typeof data.ct!=='string'||data.ct.length!==(PADDED_BYTES+16)*2||!/^[0-9a-f]+$/.test(data.ct))malformed();
  const {id}=await address(data.policy,contract);
  if(data.id!==id)failure(403,'Inbox policy mismatch.');
  try{await Promise.all([publicPoint(data.policy.publicKey),publicPoint(data.enc)])}
  catch{malformed()}
  return {id,enc:data.enc,ct:data.ct,receipt:await receiptId(id,data.enc,data.ct)};
}

export function mailbox(db,contract,clock){
  // No table of unclaimed inboxes, write permissions or per-sender records.
  // Existing quota databases are upgraded only on first Vault use.
  db.exec(`CREATE TABLE IF NOT EXISTS vault_letters (
    receipt TEXT PRIMARY KEY, inbox TEXT NOT NULL, enc TEXT NOT NULL,
    ct TEXT NOT NULL, expires INTEGER NOT NULL
  ) STRICT`);
  return {
    // Called inside the SAME transaction as the unique quota debit.
    save({id,enc,ct,receipt},now){
      db.prepare('DELETE FROM vault_letters WHERE expires<=?').run(now);
      if(db.prepare('SELECT 1 FROM vault_letters WHERE receipt=?').get(receipt))
        failure(409,'This message was already delivered.');
      const {total,local}=db.prepare('SELECT count(*) total, sum(inbox=?) local FROM vault_letters').get(id);
      if(total>=128||local>=32)failure(507,'Inbox storage is full. No slot was spent.');
      const expires=now+DAY;
      db.prepare('INSERT INTO vault_letters VALUES (?,?,?,?,?)').run(receipt,id,enc,ct,expires);
      return {receipt,expires};
    },
    async read(policy,key){
      if(!validKey(key)||!validPolicy(policy)||await readDigest(key)!==policy.reader)
        failure(403,'Inbox access denied.');
      const {id}=await address(policy,contract);
      const letters=db.prepare('SELECT receipt,enc,ct FROM vault_letters WHERE inbox=? AND expires>? ORDER BY rowid DESC')
        .all(id,clock());
      return {letters};
    },
    status(receipt){
      if(!validKey(receipt))failure(400,'Invalid receipt.');
      return {delivered:!!db.prepare('SELECT 1 FROM vault_letters WHERE receipt=? AND expires>?').get(receipt,clock())};
    }
  };
}
