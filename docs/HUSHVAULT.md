# HushVault

This Testnet prototype accepts short, encrypted feedback from holders of a pass on a recipient-approved roster. Use fictional text only. No documents, email, confidential records or AI processing are supported.

## Try both sides without a purchase

Use Node 26. Install dependencies with `npm ci`, then run `npm run demo:vault`. The practice server listens on loopback only. It supplies four synthetic registry entries, a three-entry group and one example pass shared by all practice senders. The same browser proof code, pinned key, verifier and SQLite checks run as in the regular app.

1. In the [recipient profile](http://127.0.0.1:4174/?recipient), leave the sample group in place. Set a temporary inbox password of at least 12 characters and save the encrypted backup.
2. In a [second profile](http://127.0.0.1:4174/), paste the HQV1 invitation. In real use, confirm the fingerprint directly with the recipient through a separate trusted channel. A code and fingerprint from the same untrusted source can both be replaced.
3. Try a wrong fingerprint. Sending stops before a slot is used. Then use the correct fingerprint and send a fictional sentence. Five practice slots become four.
4. In the recipient profile, click Check inbox and Decrypt on this device. Lock the inbox and restore it with the downloaded JSON and its password. A pass backup cannot unlock an inbox.
5. Inspect the send request in browser developer tools. It contains two proofs, five public signals, the public inbox policy, the address and the encrypted envelope. It contains no original text, pass secret, inbox password or decryption key. The recipient sends a separate read credential when checking for mail.

Stopping the practice server discards its database and group. A backup unlocks the keys, but it cannot recover erased messages. The practice pass is public to this local sandbox. Never use it with a real deployment.

## Hosted and local apps

Open [hosted Vault](https://hushquota.vercel.app/app#vault) or run `npm run demo` and open [local Vault](http://127.0.0.1:4173/app#vault). Use the same host for both roles. Try encryption and Test a changed message run entirely in the browser. That short walkthrough uses temporary keys and doesn't exercise authorization.

For a real Testnet check, use an existing sponsor's HQG1 group and a funded member's Sponsored pass. The recipient must confirm the roster with the sponsor before creating an inbox. Share the same invitation with every participant. Sending does not opt anyone into sponsor reporting. A slot buys either a chat session or one delivery. Using another valid slot is possible, so this doesn't establish one response per person.

The inbox backup uses the password encryption scheme for pass backups in a separate authenticated context. Save the JSON and password separately. Locking the inbox or reloading clears the unlocked keys from the page. Losing the password and access to the unlocked keys means losing the ability to decrypt. No key rotation or revocation is provided.

## What is checked

- The address commits to the Testnet contract, roster mask, closing day, P-256 public key and hash of a random read credential. A different policy addresses a different inbox. The 128-bit verification fingerprint is a prefix of the address. Only a party holding the read credential can request ciphertexts for this policy. The encryption private key stays in the browser.
- The browser uses [RFC 9180 HPKE](https://www.rfc-editor.org/rfc/rfc9180.html) base mode with P-256, HKDF-SHA256 and AES-256-GCM. Each message has a fresh encapsulation. The authenticated context includes the inbox address. A two-byte length and padding make the plaintext block 1,024 bytes. The UI renders decrypted content as text.
- The API requires a proof against a recent Stellar root and a second proof against the inbox subset. The UTC day, limit, service and one-use tag must match. Both methods use service 1 and the same unique redemption key. Storing the envelope and consuming a slot happen in one transaction. No usable chat token is issued for a delivery.
- On an uncertain write, check the opaque receipt instead of retrying automatically. A receipt confirms storage, not that someone read the message. The API hides messages after 24 hours and removes expired rows on the next successful Vault write. This doesn't guarantee physical erasure from storage or backups. Limits are 32 current messages per inbox and 128 total.

## Limits

The existing circuit doesn't bind an unused proof to a message, recipient or action. A copied proof may be used first. The API associates a valid redemption with an envelope. A recipient cannot independently prove who wrote it or whether it is truthful. An unreadable envelope can still cost a slot. Eligibility establishes knowledge of a funded pass secret in the approved set, not a legal identity, sponsor identity or group size in people.

The service can observe the group, time, network metadata and inbox. Distinct invitations, small groups, shared devices or the text itself can identify a participant. Privacy also depends on trusted browser code and an independently authenticated recipient key. The circuit and integration have not had an independent audit. Daily replay protection depends on one durable service database.

## Automated checks

- `npm test` checks expiry, backup separation, altered ciphertext, wrong recipient, group mismatch, quota races, storage failures and retention.
- After `npm run build`, run `npm run test:vault` to exercise two Chrome profiles with a synthetic registry. Use `npm run test:vault:testnet` only with an existing private sample and at least three registry entries. It performs read-only RPC calls, constructs a demo roster and keeps all spends in memory. Neither command creates a purchase.
