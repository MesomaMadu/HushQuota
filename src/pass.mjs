export const DEPTH = 8;
export const SLOTS = 5;
export const API_SERVICE = 1;
export const DEMO_SERVICE = 2;
export const FIELD = 21888242871839275222246405745257275088548364400416034343698204186575808495617n;
export const utcDay = () => Math.floor(Date.now() / 86400000);

export async function hasher() {
  // Keep the proof library off the initial workspace and judge dashboard.
  const {buildPoseidon}=await import('circomlibjs');
  const poseidon = await buildPoseidon('bn128');
  return (...values) => poseidon.F.toObject(poseidon(values.map(BigInt)));
}

// Find the hidden expiry using the same public snapshot on every client.
// No per-pass lookup or historical RPC receipt is required.
export function findExpiry(hash,leaves,secret,day=utcDay()){
  const commitment=hash(secret);
  const registered=new Set(leaves.map(String));
  for(let expiry=day+1;expiry<=day+30;expiry++){
    if(registered.has(String(hash(commitment,expiry))))return expiry;
  }
  return null;
}

// Only full, ordered leaf snapshots cross the network. The path stays local.
export function tree(hash, leaves, index) {
  if (leaves.length > 2 ** DEPTH || !Number.isInteger(index) || index < 0 || index >= leaves.length)
    throw Error('Missing pass or registry full');
  const merkle_path = [], path_indices = [];
  let level = leaves.map(BigInt), empty = 0n;
  for (let i=0; i<DEPTH; i++) {
    merkle_path.push(String(level[index ^ 1] ?? empty));
    path_indices.push(index & 1);
    const next = [];
    for (let j=0; j<level.length; j+=2) next.push(hash(level[j], level[j+1] ?? empty));
    level = next;
    index >>= 1;
    empty = hash(empty,empty);
  }
  return {merkle_root:String(level[0]), merkle_path, path_indices};
}

export function witness(hash, leaves, {secret, expiry, day, slot, service}) {
  const leaf = hash(hash(secret), expiry);
  const index = leaves.findIndex(x => BigInt(x) === leaf);
  return {
    ...tree(hash,leaves,index), secret:String(secret), expiry_epoch:expiry,
    day_epoch:day, slot, service_id:service, max_slots:SLOTS,
    nullifier_hash:String(hash(secret, day, slot, service))
  };
}

export const publicInputs = w => [w.merkle_root, w.day_epoch, w.max_slots, w.service_id, w.nullifier_hash].map(String);

export function canonical(values) {
  if (!Array.isArray(values) || values.length !== 5 || !values.every(x =>
    typeof x === 'string' && /^(0|[1-9][0-9]{0,76})$/.test(x) && BigInt(x)<FIELD))
    throw Error('Expected five canonical BN254 scalar strings');
  return values;
}
