# Public Testnet prover

These three public files reproduce the existing demo without a new trusted setup or contract deployment.

- `pass.wasm` calculates the witness for the published circuit.
- `pass.zkey` generates proofs accepted by the deployed verification key. Browsers already download it to prove eligibility.
- `alternate.zkey` generates proofs for a separate key so tests can check rejection. The application never uses this key to grant access.

The build checks each SHA-256 digest in [prepare-prover.mjs](../scripts/prepare-prover.mjs) and refuses to replace a conflicting file. The matching [verification key](../docs/verification_key.json) is public. A proving key doesn't supply a pass secret. Keep individual pass files, setup randomness, test identities and databases private.

To create an independent deployment, follow the full build instructions in the root README in a separate working directory. Newly generated keys don't correspond to the original contract.
