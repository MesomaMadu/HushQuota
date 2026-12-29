# HushQuota

A university can pay for a student's AI access without making the student sign in with a wallet every time they ask a question. HushQuota separates the public payment on Stellar from the proof a student presents to use the service.

[Open HushQuota](https://hushquota.vercel.app) · [Run the verification demo](https://hushquota.vercel.app/app#developers) · [Try HushVault](https://hushquota.vercel.app/app#vault)

## Try it without a wallet

These steps use sample data. They don't buy a pass or spend any of your daily allowance.

1. Open [Developers](https://hushquota.vercel.app/app#developers) and select **Run six checks**. Look for **6 of 6 passed**. One valid proof should be accepted and five invalid uses should be blocked.
2. Find the comparison below the checks. Slot A works, slot B works, and a copy of the pass trying slot A again fails. Even a fresh proof for that slot produces the same one-use tag.
3. Open [HushVault](https://hushquota.vercel.app/app#vault). Choose **Try encryption**, then **Test a changed message**. The original opens. The changed copy fails to decrypt. This example runs in your browser. The [two-profile walkthrough](docs/HUSHVAULT.md) also tests eligibility and delivery.

## What a pass buys

One payment of **1 Testnet XLM** buys five slots per UTC day for 30 calendar days, including the purchase day. You can pay with Varial or [ask a sponsor to fund your request](docs/SPONSORED_ACCESS.md).

| Use one slot for | What happens |
| --- | --- |
| AI chat | Get up to three replies in ten minutes. The session ends earlier at midnight UTC. |
| Sealed feedback | As an invited member of a sponsored group, send one encrypted text message to the group's inbox. |

If you start one chat and send one sealed message, you have three slots left that day. Restoring an encrypted backup with its password gives you another copy of the same pass. Both copies share the remaining slots on that service. The original still works.

To try chat, follow the [sample prompt and recovery steps](docs/WALKTHROUGH.md). Creating a demo pass uses free Testnet XLM and records a public purchase.

## What Stellar verifies

At purchase, the browser generates a secret. The [Soroban contract](contracts/lib.rs) receives a commitment to it, takes payment and records the pass and its expiry in a Merkle tree. The tree's root is a compact summary of the registry.

At use, the browser creates a **zero-knowledge proof** that it knows a valid pass in that registry and has selected an allowed slot. The proof keeps the pass's position, expiry and slot number private. The [API](src/redemption.mjs) checks the proof against a recent Stellar root and records a one-use tag, also called a nullifier. That tag repeats for the same pass, service, day and slot. This is how the API catches a second attempt without asking for the buyer's address.

For [HushVault](docs/HUSHVAULT.md), the browser also encrypts the text for the recipient and proves membership in the approved group. The API stores the encrypted message and spends the slot together.

### How to read the six checks

| What the demo tries | Expected result | Where it runs in Testnet mode |
| --- | --- | --- |
| A valid proof | Accepted | Soroban simulation |
| A changed one-use tag | Blocked | Soroban simulation |
| A proof made with a different key | Blocked | Soroban simulation |
| The same slot twice | Second attempt blocked | Temporary SQLite database |
| A sixth slot on the same day | Proof generation fails | Local circuit check |
| An expired pass | Proof generation fails | Local circuit check |

The first three simulations read the deployed contract without submitting a transaction. Local mode uses a temporary registry instead. The [circuit guide](docs/CIRCOM_RULES.md) explains each rule and the [test evidence](docs/testnet.json) records the deployment.

[View the contract](https://stellar.expert/explorer/testnet/contract/CBEVXBVYX56LERGKU3ROE5QCUQ6FUQRGWEDQSEIZPB7VYPJWOY25MGFF) · [Inspect the purchase](https://stellar.expert/explorer/testnet/tx/9a134c0d049cb845dac8af87be2ae246416291c238ad941f350f4bb073bee860) · [Inspect an on-chain proof redemption](https://stellar.expert/explorer/testnet/tx/8ac2aeb57957d3e8cdcd4738e789468be47af9a8482e16510e5a1b5ff87d747c)

## Where privacy ends

- The payment is public. Timing, IP addresses, a small group or the words you write can identify you.
- The AI host sees submitted prompts. **Hide details** can replace an exact name with a label such as `[Client 1]` before sending. Only Vault messages are encrypted for the recipient.
- Sponsors can see voluntary session totals for completed UTC days in groups with at least three funded passes. One person can hold multiple passes.
- Daily usage is enforced off-chain by the API's database. The on-chain demonstration has its own replay record. Vault checks eligibility, but the proof doesn't sign the message or establish authorship.

This Testnet prototype has automated tests. It hasn't had an independent security audit. Use fictional messages and test funds only. See the [security review plan](docs/SECURITY_REVIEW.md).

## Run locally

Use Node.js 26 and npm from the repository root.

```sh
npm ci
npm run demo:vault
```

Open the [recipient inbox](http://127.0.0.1:4174/?recipient) and [sender page](http://127.0.0.1:4174/) in different browser profiles. Practice uses temporary data and needs no model download.

For the full app, run `npm run demo` and open [Workspace](http://127.0.0.1:4173/app). First launch downloads about 1.12 GB of Qwen model weights. Run `npm test` for the offline suite. The [developer guide](docs/DEVELOPMENT.md) covers setup, test commands, the codebase and deployment.
