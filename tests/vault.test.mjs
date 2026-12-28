import {test} from 'node:test';
import assert from 'node:assert/strict';
import {freshSecret,seal,unlock,redact} from '../web/vault.js';
import {FIELD} from '../src/pass.mjs';

test('purchase secrets are independent canonical field elements',()=>{
  const a=freshSecret();
  assert(BigInt(a)<FIELD);
  assert.notEqual(a,freshSecret());
});
test('backup is portable and authenticated for one contract',async()=>{
  const secret=freshSecret(),password='a test password only';
  const a=await seal(secret,password,'test-deployment');
  const b=await seal(secret,password,'test-deployment');
  assert.notEqual(a,b);
  assert(!a.includes(secret));
  assert.equal(await unlock(a,password,'test-deployment'),secret);
  await assert.rejects(unlock(a,'wrong','test-deployment'));
  await assert.rejects(unlock(a,password,'another-deployment'));
  const corrupted=JSON.parse(a);
  corrupted.ciphertext=JSON.parse(b).ciphertext;
  await assert.rejects(unlock(JSON.stringify(corrupted),password,'test-deployment'));
  await assert.rejects(seal(secret,'short','test-deployment'));
});
test('Privacy Guard previews common identifying details',()=>{
  assert.equal(redact('Send to me@example.org at +1 123 456 7890'),'Send to [email] at [number]');
  assert.equal(redact('G'+'A'.repeat(55)),'[Stellar credential]');
  assert.equal(redact('key sk-0123456789ABCDE'),'key [key]');
  assert.equal(redact('Write a thank you note.'),'Write a thank you note.');
});
