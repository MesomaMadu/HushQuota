import {after} from 'node:test';
export {prove,vk} from '../scripts/prove.mjs';

// snarkjs reuses the ffjavascript BN254 worker pool for the lifetime of the
// process. Release it after each test file so Node can close HTTP handles too.
after(async()=>{await globalThis.curve_bn128?.terminate()});
