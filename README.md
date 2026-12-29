# HushQuota

One payment of 1 Testnet XLM buys five daily slots for 30 UTC calendar days. Start an AI chat or, as an invited member of a sponsored group, send sealed feedback. Your browser proves access without putting a wallet address or purchase ID in either request. The purchase is public.

Open [HushQuota](https://hushquota.vercel.app) or go straight to [Developers](https://hushquota.vercel.app/app#developers). Choose **Run six checks** to see the verification results, compare two sessions with a copied pass and inspect the public receipts. This takes no wallet, payment or chat credit. Read the [short judge walkthrough](docs/WALKTHROUGH.md) for the full demo.

## Who it's for

A freelancer writing to a client can pay for a limited amount of AI access without using a wallet as their chat identity. They can replace client details locally before sending a draft. An AI provider can enforce a prepaid daily limit without asking for an email or posting each prompt to a blockchain. The demo illustrates that use case. We have no customer adoption or revenue data.

An organization can also fund someone else's pass. The recipient sends a request code and keeps their secret. Optional group reports count session starts for completed UTC days, with at least three funded passes in a group. Read the [sponsor walkthrough and limits](docs/SPONSORED_ACCESS.md).

## Try HushVault

Open [Vault](https://hushquota.vercel.app/app#vault) and select Try encryption, then Test a changed message. This uses temporary browser keys and no daily slot. For delivery, a recipient approves a group and members verify the inbox fingerprint through another trusted channel. Each delivery spends one shared slot. The server receives encrypted text and two proofs. It checks access but cannot establish authorship. Use fictional examples only.

After installing dependencies, run `npm run demo:vault` to try both roles at [the practice inbox](http://127.0.0.1:4174/?recipient) and [the sender page](http://127.0.0.1:4174/). The practice server uses a synthetic pass, a temporary group and an in-memory database. It doesn't start an AI model or touch the Stellar registry. Read the [Vault walkthrough and limits](docs/HUSHVAULT.md).

## Run locally

Use Node.js 26 with npm in the project directory. Install the locked dependencies once with `npm ci`. Then start the demo with one command.

```sh
npm run demo
```

Open [Workspace](http://127.0.0.1:4173/app), [Sponsors](http://127.0.0.1:4173/app#sponsors), [Developers](http://127.0.0.1:4173/app#developers) or [How it works](http://127.0.0.1:4173/app#guide). See the [walkthrough and short judge demo](docs/WALKTHROUGH.md). Windows PowerShell users can use `npm.cmd` if script execution is restricted.

The build checks the public proof files against the original Testnet deployment. First launch downloads and checks the official [Qwen 2.5 1.5B Instruct Q4_K_M model](https://huggingface.co/Qwen/Qwen2.5-1.5B-Instruct-GGUF), about 1.12 GB. The local CPU does the inference. No AI API key, personal wallet, environment file, Rust toolchain or contract redeployment is needed to try this build. A connection is needed for Testnet purchases, registry checks and the first model download. Allow time for the first download. It can resume from a partial file.

For a smaller model, use `npm run demo:small` to install and use Qwen 2.5 0.5B, about 491 MB. It is less reliable at following instructions. After setup, `npm start` uses the larger model when installed. Optional settings are `HUSHQUOTA_MODEL=standard` or `small` and `PORT` for a different loopback port. Never change the origin or clear site storage without a backup. The desktop app needs a recent browser. Browser automation tests need Chrome or Edge.

### Verify the demo without a personal wallet

- Choose Run six checks in Developers. A fresh checkout uses a temporary local registry, real proof generation, the deployment's verification key and a temporary database. This checks verification and replay locally. No hidden Testnet purchase runs at startup. The original Testnet receipts remain independently inspectable.
- The same button runs an extra group report trial with a separate test clock. Two sessions start, one opts in, and the sponsor sees only one session after that clock passes midnight. The live database and clock are untouched.
- On an installation with a disposable Testnet sample, the first three checks call the deployed contract by read-only simulation. The remaining checks test the actual local replay store and circuit. The A, B, A comparison uses two distinct daily slots and a second proof for the first slot. Only two should open. No visitor's pass or chat balance is involved.
- To enable these live simulations on a fresh machine, optionally run `npm run sample:testnet` once. This command explicitly buys a separate sample with 1 free Testnet XLM plus network fees using a new faucet-funded account. It uses a public registry entry and stores the disposable sample in the private `.local` directory. It refuses to replace an existing fixture. There is no need to run it to buy a regular user pass in the app.
- `npm run test:sample` runs the local proof checks. `npm run test:demo` requires a live Testnet fixture and fails if none is present. Passing local proofs never grants a real chat session. A Testnet outage does not silently change a live run to local mode.

### Using a local workspace

<details>
<summary>For local testers with a saved pass</summary>

The local build listens only on this machine. The hosted service has its own browser storage. To move an existing pass to [the hosted workspace](https://hushquota.vercel.app/app), export its encrypted JSON from your original browser, then restore it with its password. Keep the original copy until you verify the new one.

</details>

Use the same browser profile and origin for subsequent visits. Testnet purchases are public. The server sees the prompt, recent context, network metadata and temporary token. It does not receive your pass password or wallet address in normal chat requests.

For a separate test pass, open the [test workspace with a cache refresh](http://127.0.0.1:4173/app?fresh=1). This asks the browser to clear cached resources for this origin. The test workspace uses a separate encrypted pass in browser storage. Subsequent visits reuse that test pass. Choose “Return to main workspace” to see the original pass. Both workspaces use the same registry and daily redemption database. Restoring the same backup in both won't reset its daily quota.

Workspace opens on Varial pass for new users. Choose Sponsored if someone else pays. Switching locks the previous pass and clears its chat. Save each backup separately. Each newly purchased pass has its own daily allowance. Restoring the same pass more than once shares one allowance.

For a wallet-free chat demo, open [Developers](http://127.0.0.1:4173/app#developers) and choose Open demo. Select Get demo pass to use a temporary wallet funded by Friendbot. Buying the pass creates a public Testnet transaction and uses a registry position. Opening the demo or running the six checks makes no purchase.

If you used Main pass before, choose Open saved demo in Developers and unlock with the original password. The encrypted file stays in its original storage location. On another device, choose Open demo, then Restore pass and select `hushquota-pass.json`. Exit demo takes you back to the previous workspace selection. Neither Varial nor Sponsored is overwritten.

Open [Connect Varial](http://127.0.0.1:4173/app#wallet) in the Chrome profile where the extension is installed. Select “Connect Varial” to approve access and check the account on Stellar Testnet. Connecting doesn't sign a payment, replace a pass or prove that an existing pass belongs to the wallet. A successful account lookup doesn't confirm the spendable balance. To buy a pass, choose “Buy with Varial” and check the transaction in Varial. The address stays in page memory. Disconnect explicitly in the wallet menu when finished. Reloading forgets the address locally. The extension may retain site permission.

If the wallet doesn't respond, verify that Varial is enabled for this site in that Chrome profile and reload the page. T3's isolated preview doesn't share Chrome extensions. Unlock Varial inside the extension and select Stellar Testnet. Keep enough Testnet XLM for the price, reserve and fees. Never enter your wallet password, secret key or recovery phrase in HushQuota. The pass backup password is separate.

1. In Workspace, select Buy with Varial and choose a unique backup password of at least 12 characters. Keep it separate from your wallet password.
2. Review the payment and fees in your funded Varial Testnet wallet. Save the encrypted backup when the transaction confirms.
3. Start a session or send a message. The first request prepares a proof in the browser. Each session permits three messages for ten minutes or until UTC midnight, whichever comes first. Reloading clears the chat and ends access to the current session, so save any response you want to keep.
4. To recover on another device running the same deployment, choose Restore pass, select the encrypted JSON file and enter the password. Both copies remain usable and share the same five slots. The counter shows unused sessions for the selected pass. Unlocking never issues a session. Sessions expire after ten minutes or at UTC midnight, but their slots stay spent through the UTC day. Workspace shows the 00:00 UTC reset in your local time zone. The wallet alone cannot recover the pass.

To have someone else pay, open Sponsors and create a request. Save your encrypted pass and give only the HQR1 code to one trusted sponsor. They review the payment and choose a Testnet wallet. Use Check funding or unlock the Sponsored pass to chat. No email is sent by the app. For groups of three or more, the sponsor can create a separate HQG1 code. Reporting is optional per unlock. It adds a second membership proof to new session requests and reveals the group to the verifier. The dashboard withholds today's totals. See [sponsored access](docs/SPONSORED_ACCESS.md) for sponsor backups and the trust boundary.

To hide a client name, select it in your message, choose Hide details, choose a label and press Hide this detail. Check the preview before sending. The browser replaces phrases in new messages and recent context. It restores surviving labels only in the displayed answer. Clear chat, lock, refresh or switch passes to clear the local dictionary. Other spellings can get through. Automatic redactions stay hidden.

The landing page uses the dashboard's green palette, custom line artwork, and a cloud texture. The hero is an illustrative preview. Lenis eases mouse wheel and section navigation while preserving native touch scrolling. Cards fade into view as you scroll. Chat shows the outgoing message right away, displays a waiting indicator and restores the draft if sending fails. The reduced-motion preference disables eased navigation, scroll fades and animated message effects.

See [Developers](http://127.0.0.1:4173/app#developers) for the client API, verification results and session details. The live report shares one in-flight run and may reuse its timestamped results for up to 15 seconds. The deployed functions share one versioned SQLite database. Independent installations have separate spent-tag stores. A hosted balance won't track later activity on localhost.

Concurrent registry requests share a single in-flight read. Temporary network failures get one retry inside that read. If the registry remains unavailable, the app stops the operation without trusting stale data. This retry never resubmits a payment, proof redemption or chat prompt.

The API returns the same sorted list of hashed daily redemption tags to all browsers at `GET /api/usage`. Unlock, restore and session start check the list. The active tab also refreshes on focus and every 30 seconds locally or two minutes on the hosted site. The five candidate tags are derived and compared locally, so the client never sends a batch of tags or a pass identifier to check usage. The list exposes aggregate activity and changes over time. The server's unique tag constraint remains authoritative if two devices redeem simultaneously.

Start with [the annotated Circom rules](docs/CIRCOM_RULES.md) and [the circuit](circuits/pass_check.circom). The [gate results](docs/CIRCOM_RULES.md#where-the-six-gate-checks-run) distinguish transactions, Testnet simulations and local witness checks.

## Testnet evidence

The [sponsor checkout simulation](docs/sponsor-simulation.json) is a separate, read-only Testnet result. It checks request decoding, the contract’s computed expiry, the resulting Merkle root and recipient-side lookup. It doesn’t create a payment receipt. The links below cover the original deployment and transactions.

- [Deployed registry and verifier](https://stellar.expert/explorer/testnet/contract/CBEVXBVYX56LERGKU3ROE5QCUQ6FUQRGWEDQSEIZPB7VYPJWOY25MGFF)
- [Pass purchase](https://stellar.expert/explorer/testnet/tx/9a134c0d049cb845dac8af87be2ae246416291c238ad941f350f4bb073bee860)
- [Successful proof and demo redemption](https://stellar.expert/explorer/testnet/tx/8ac2aeb57957d3e8cdcd4738e789468be47af9a8482e16510e5a1b5ff87d747c)
- [Transaction hashes and deployment fingerprints](docs/testnet.json), [public verification key](docs/verification_key.json) and [Chrome test results](docs/browser-check.json)

The contract combines registry and verification functions. It fixes the asset, merchant and key at deployment. It has no upgrade or key replacement method. The purchase transfers 10,000,000 stroops and appends a leaf in one transaction. The registry retains 30 roots and has space for 256 passes. The ring advances with each purchase. Clients should prefer a common current root, refresh their path after a stale-root error and never request a path by wallet address.

## Check the prepared Windows workspace

From the project directory in PowerShell, run the following checks. No wallet, API key or environment file is required.

```powershell
npm.cmd run build
npm.cmd test
npm.cmd run test:wallet
npm.cmd run test:workspace
npm.cmd run test:sponsors
npm.cmd run test:landing
npm.cmd run test:ui -- --local --no-screenshots
npm.cmd run test:developers -- --live
npm.cmd run test:sample
npm.cmd run test:replies
npm.cmd run test:ai
```

The unit tests run offline. Run `npm run test:stress` to repeat just the local load checks. They use real proofs, an in-memory SQLite database, a controlled clock, and simulated registry and model responses. They cover concurrent snapshots, duplicate redemptions, message limits, RPC outages, session expiry and UTC rollover. The wallet check runs a simulated Varial extension and ledger in an isolated Chrome profile. It signs local transactions with a disposable key and blocks external requests. It can't confirm that a personal browser profile has permission to use Varial.

The sponsor browser test signs real Testnet-format transactions against an isolated ledger and simulates an interrupted payment. It uses real proofs and the normal database code. An optional `npm run test:payment` runs a read-only purchase simulation against the deployed contract. It needs the original demo buyer’s transaction to be available through Stellar RPC.

Circom prints expected assertion errors for invalid witnesses. The final test summary should report zero failures. The landing check covers navigation, scroll easing, reduced motion and four viewport widths. The UI check uses a simulated AI to reproduce a repeated response, confirm the message credit survives and inspect rendered markup and hidden details. The Developers check with `--live` uses the real check worker in the available mode. Without `--live` it uses a controlled UI fixture. `test:replies` runs synthetic prompts against the installed local model. Review answers for quality as well as checking the tests. `test:ai` opens the actual browser chat with real inference and an isolated database. It uses the disposable fixture if present, otherwise a temporary local registry. Use `-- --local` for explicit local mode.

With a current Testnet fixture, `npm run test:browser` generates a browser proof in clean Chrome, tests a separate SQLite gate, simulates `verify_pass` on Stellar and updates [the recorded browser result](docs/browser-check.json). Refresh the web build afterward. No transaction is submitted. `npm run verify:setup` additionally needs the original R1CS and phase-two parameters from a full circuit build. Those ceremony files aren't in the quick-start package.

The browser check uses Chrome by default. To use installed Edge instead, set `$env:BROWSER_CHANNEL = 'msedge'` in that PowerShell session. The client finds an unexpired pass in the current registry. It doesn't need the original RPC transaction history. An expired sample or a Testnet reset requires a current sample or a new deployment, respectively.

## Build a new deployment from source

The quick start reuses the published contract. Follow this section only for an independent deployment, starting in a separate directory with no generated build files.

1. Install Node 26, Rust with the `wasm32v1-none` target, and Stellar CLI 30.0.1. The tested Rust host was 1.94.1 on Windows GNU. Install a working host linker. On Windows place the [Circom 2.2.3 Windows binary](https://github.com/iden3/circom/releases/tag/v2.2.3) at `.tools/circom.exe`. Its SHA-256 is `e43f132ee6f0aa79b705beceb59c2a7e6a54d7bdeab917ca34e9fc1951d185e1`. Other platforms use the locked npm compiler. Only Windows was exercised.
2. Run `npm ci` followed by `npm run setup:circuit` once in an empty build directory. It generates new Testnet keys. Keep the outputs associated with the deployment. Running setup again creates a different key, so the script refuses to overwrite an existing proving key.
3. Run `npm run verify:setup`, then `npm test`. Build the contract with `npm run build:contract` on Windows or `stellar contract build` elsewhere. The Windows script supports the project's local w64devkit installation.
4. Run `npm run testnet` for a new deployment. It checks the Testnet passphrase and Protocol 30, creates two disposable Friendbot accounts, uploads Wasm, deploys the contract, buys one pass and submits a public demo redemption. It writes public evidence in the docs directory. The transaction journal records each hash before submission. If a transaction is uncertain the script polls its existing hash and stops on failure. Check the ledger before attempting a replacement.
5. Run `npm run setup:model` to download and checksum the 1.5B weights in the ignored local directory. Run `npm start` to build the browser bundles and start the app.
6. Run `npm run test:browser` to exercise the purchased pass. New deployments have new IDs and keys. Use the generated manifest for that run. The explorer links above record the original demo.

## Implementation

| File | Responsibility |
| --- | --- |
| [Contract](contracts/lib.rs) | XLM payment, Poseidon tree, verification key, BN254 verification and separate demo replay store |
| [Client](src/pass.mjs) | Merkle path, service-specific nullifier and ordered signals |
| [Stellar bridge](src/stellar.mjs) | Soroban struct serialization, G2 coordinate order, simulations and transaction receipts |
| [Redemption module](src/redemption.mjs) | Local Groth16 verification, pinned key, RPC root check, atomic SQLite insert and token budget |
| [Check worker](scripts/check-pass.mjs) | Independent positive, negative and replay checks on a disposable pass |
| [Sponsored access](web/sponsors.js) | Recipient funding, separate sponsor backups and voluntary completed-day totals |
| [Group checks](src/sponsorship.mjs) | Request codes, shared roster and group identifier |
| [Private drafting](web/private-draft.js) | In-memory substitutions and text-only restoration of replies |
| [Browser test](scripts/browser-spike.mjs) | End-to-end proof generation using a dummy pass and the registry snapshot |
| [Web application](web/app.js) | Pass purchase, recovery, privacy guard and chat |
| [API handler](src/handler.mjs) | Same-origin checks and session enforcement for local and hosted requests |
| [Hosted quota store](src/hosted-gate.mjs) | Private, versioned SQLite snapshots shared by the API functions |
| [Qwen inference](src/model.mjs) | Checksum verification and CPU inference with a fresh context per request |

The legacy Rust package and Wasm filename remain unchanged to preserve the existing Testnet build. HushQuota is the product name.

## Hosted Testnet demo

Run `npm run test:hosted` to compare the public proof files with your checkout, check AI readiness, and run the six checks and sponsor trial. This command never requests a payment or sends a chat prompt. For a browser chat with the single-thread model settings and a temporary registry, run `npm run test:ai -- --local --hosted-cpu` after installing the weights and building the client.

The [public source](https://github.com/MesomaMadu/HushQuota) includes the [Vercel settings](vercel.json). This is a noncommercial hackathon demo. Free hosting has usage limits, and the first answer after inactivity can be slow.

1. Import the repository on Vercel using Node 26. The build checks the public proving files and model checksum. Only the files listed in [build-hosted.mjs](scripts/build-hosted.mjs) go into the public site. The chat function runs Qwen on the server, so the host can see submitted text and network metadata. No separate inference API key is needed.
2. Connect a private Vercel Blob store to the project. Each quota change reads the current database, applies the operation in a private temporary directory and saves only if the version still matches. Contending requests retry on a version conflict. Storage failures stop access. This small snapshot design trades throughput for simplicity. Never delete or roll back the active store to reset a session.
3. Optionally set `HUSHQUOTA_TESTNET_SAMPLE` as a sensitive production variable containing only the disposable sample's 31-byte pass secret in hexadecimal. The isolated check worker uses this for read-only Testnet verification. Without it the worker uses a temporary registry. Keep wallet keys, user backups, passwords, live tokens and setup randomness off the server and out of Git.
4. For a one-time migration, `HUSHQUOTA_MIGRATED_USAGE` can hold the previous service's `/api/usage` JSON for the current UTC day. Only the day and hashed markers are required. The import stops applying at the next UTC midnight. No session token transfers.

The API restricts browser origins to the current deployment hosts. Preview and production use separate database paths. Run `npm test` for duplicate redemption, quota races, storage failure, UTC rollover and origin checks. See [the Circom rules](docs/CIRCOM_RULES.md) for what the proof guarantees.

## Limits

- The model can invent facts or miss instructions. The service discards loops, blank replies and token cutoffs, retries generation once and restores a message credit on final generation failure. It cannot guarantee factual correctness. A session still expires on its original timer.
- Testnet only. The setup is unaudited. The installed circomlibjs 0.2.0 warns about BN254. It was retained for this requested interoperability test. Do not treat this setup as suitable for real funds.
- The disposable account keys and dummy pass secret are stored in plaintext in the ignored local directory. Never add real credentials, publish this directory or serve the workspace as a static site. A small demo set of purchasers offers no meaningful anonymity.
- The API must trust its RPC and share a durable spent-tag database across requests. Rolling back that database can allow replay. The on-chain verification demo uses a different service ID and cannot enforce the API's off-chain policy.
- The proving key and witness Wasm are required for proving. Only the three public files in `public-prover` are packaged. Private fixtures, the development build folder and downloaded tools are excluded from Git. The public verification key alone cannot create proofs.
- The sponsor flow has client-side duplicate checks. Two independent sponsors can still race to pay for one request. A group of three funded passes can include multiple passes held by one person. Reports are voluntary and unsuitable for billing.
- The buyer's public payment, timing, small anonymity sets, IP address and prompt content can identify a user. Proofs do not hide network metadata or make the provider forget requests. The explicit public audit is for dummy proofs only.
- The service uses Node’s built-in SQLite implementation. A real-money deployment would need a scalable transactional database, stronger abuse controls, contract lifetime monitoring, reviewed setup parameters and a security review.
