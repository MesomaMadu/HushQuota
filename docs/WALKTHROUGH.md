# Using HushQuota

HushQuota lets people prepay for a limited number of AI sessions without signing in with a wallet whenever they chat. For example, a freelancer can draft a client message without putting their wallet address or the client's name into the model request. A service still needs to enforce its usage limit. HushQuota uses a proof and a one-use tag for that.

This is a Stellar Testnet demo. On the public site, the AI runs on the server. Running the app locally keeps inference on your computer. No real funds or AI account are needed.

## A short demo for judges

1. Open [Developers](https://hushquota.vercel.app/app#developers). Under Public receipts, show the pass contract, the 1 XLM purchase and the separate public redemption. Those are recorded Testnet transactions. They don't belong to the visitor.
2. Choose Run six checks. Read the mode above the button. Testnet mode runs the first three checks against the deployed verifier through Stellar RPC simulation. Local mode uses a temporary registry and the public verification key. The other checks use a temporary SQLite database and the Circom circuit. The button never signs a transaction or spends your chat quota.
3. Read the comparison below the results. Slot A is accepted, slot B is accepted and a fresh proof for slot A is blocked. Two sessions were spent in the temporary database. The letters show which tags match. They aren't identifiers.
4. In [Workspace](https://hushquota.vercel.app/app), unlock a Varial or Sponsored pass. For a wallet-free demo, choose Open demo in [Developers](https://hushquota.vercel.app/app#developers) and restore a pass or select Get demo pass. A new purchase makes a public Testnet payment. Disconnect the wallet if you used Varial. Type “Write a two-sentence thank-you note to Maple Studio for the feedback.” Select the words Maple Studio. Choose Hide details, select Client, then Hide this detail.
5. Send. Check that the preview has replaced the name with `[Client 1]`. Confirm the edited message. The browser restores that label in the reply and highlights the restored text in green. If the model omits a placeholder, there is nothing for the browser to replace.
6. Ask a follow-up such as “Make that warmer and keep it to two sentences.” Open Developers again. Your last session shows the time spent making the proof, the number of public values, completed replies and how much prior conversation went to the model. It contains no prompt or token.
7. Compare the two counters. A new pass starts with 5/5 sessions. One session with two successful replies leaves 4/5 sessions and one reply in the open session. When you're done, lock the pass, then unlock with the same password. The spent session stays spent.

For an organization demo, show the extra group trial below the copied-pass comparison. Two sample sessions open, one opts in, and only one appears when a separate test clock crosses midnight. To fund a real Testnet pass, follow [the two-profile walkthrough](SPONSORED_ACCESS.md). The trial itself never makes a payment.

If a live check is unavailable, show the recorded [browser test](browser-check.json) and [Testnet receipts](testnet.json) as historical evidence. A local test does not demonstrate a new on-chain execution.

## Getting and switching passes

Use the same address, browser profile and workspace each visit. Your hosted browser storage is separate from `127.0.0.1` and `localhost`. To move a pass online, export the encrypted backup from its original browser and restore it with the password on the new site. The optional test workspace at `/app?test=1` has separate storage.

- Varial pass is the default for new users. It lets you pay from your own funded Testnet account in the Chrome profile with Varial installed. Select Connect Varial and check the account and network. Connecting alone spends nothing. Check the price and fees in the extension before approving a purchase.
- Sponsored lets someone else fund the pass you created. Send the HQR1 code to one sponsor. Keep the password and file. A separate HQG1 code is only for voluntary group reports.
- Every purchase has its own daily allowance. Restoring the same backup twice shares one allowance. Switching locks the previous pass, drops the session token and clears the chat, draft and hidden details. Download a separate backup for each purchase.
- A pass lasts 30 UTC calendar days, including the purchase day. There is no automatic renewal. Use the displayed valid-through date. A late-night purchase still counts as the first calendar day.

### Wallet-free testing and older Main passes

In Developers, choose Open demo. You can restore a backup or choose Get demo pass, set a backup password and confirm Buy with free Testnet XLM. Stellar Friendbot funds a temporary wallet in your browser. A purchase transfers 1 Testnet XLM on the public ledger and uses one registry position. Simply opening the demo or running the six checks leaves the registry unchanged.

If your Main pass is already saved, choose Open saved demo and unlock it with the same password. On another device, open the demo and choose Restore pass to use your original `hushquota-pass.json` file. Exit demo returns you to the previous workspace selection. The encrypted Varial and Sponsored passes stay separate.

If payment confirmation is interrupted, keep the saved pass and check the transaction first. A confirmed payment can be unlocked. Replacing a pending pass without checking can leave you without its secret.

## Sending a message

You can brainstorm projects, draft messages, rewrite text or ask for explanations. Give the model a topic, audience and desired length. HushQuota drafts emails. You choose the addresses and send the result from your own email app. Review factual details before using an answer. The model has no live web search.

1. Your browser checks the draft. Privacy Guard looks for common email addresses, phone-like numbers, Stellar credentials and certain keys. Review the preview. Use Hide details for custom text, including names and places. Matching ignores case. Different spellings or descriptions can still identify someone.
2. When a session is needed, the browser checks today's used tags, AI readiness and the public registry. It builds a Groth16 proof locally. The proof demonstrates membership, a valid date and an allowed slot. Your wallet address, pass secret, chosen slot, exact expiry and tree path aren't fields in the request.
3. The API checks the proof against the published verification key, a recent registry root, the UTC day, the five-slot limit and service ID. If you chose to report a sponsored session, it also checks membership in the group against that same tag. The verifier can see the group. A unique database entry records the tag. That spends one daily session and returns a temporary token. Start session does this even if you never send a message.
4. The chat request carries the token, the edited prompt and up to two previous exchanges from this session. The model host sees the text that was sent. The browser can restore marked names only in the displayed answer. It keeps the filtered version for future turns. Automatic redactions are never expanded.
5. Up to three successful replies share a session. It ends after ten minutes or at UTC midnight if sooner. The next message opens another session. A repeated, empty or cut-off answer gets one automatic retry. If generation still fails, the server restores that message credit. The original daily slot stays used and the timer keeps running.
6. Clear chat erases the visible conversation, marked details and context. An open session keeps its remaining replies. Refresh, lock or switch passes to discard the local token. An interrupted network response can leave the outcome uncertain. Check the counter before trying again.

The five-session allowance resets at 00:00 UTC. Workspace shows the reset time in your local time zone. Unused sessions don't roll over. The count comes from the running server's shared record of spent tags. The browser downloads hashed tags and compares them locally. A separate installation has its own database.

## The encrypted JSON and password

Each purchase generates a new random pass secret. The browser sends a commitment derived from it and keeps the secret encrypted. Choose a long, unique backup password of at least 12 characters. It is separate from your wallet password.

| Field | What it does |
| --- | --- |
| `version`, `contract` | Identify the file format and contract. The contract is also checked during decryption. |
| `salt` | A random 16-byte value used with the password to derive a key using PBKDF2 with SHA-256 and 600,000 iterations. |
| `iv` | A fresh 12-byte value for AES-256-GCM encryption. |
| `ciphertext` | The encrypted pass secret with its integrity check. A wrong password or damaged file fails to unlock. |

The file contains no password, wallet key, chat transcript, marked names, session token or remaining balance. Use Manage pass to download it again while it is still stored here. Keep the backup separate from the password. Never paste either into chat.

On the same browser, choose Unlock pass and enter the password. In another profile connected to the same service, choose Restore pass and provide both the JSON file and password. If the selected position already holds a pass, save its backup before selecting Manage pass and Restore another pass. The browser checks the file, registry membership and usage before replacing the selected copy.

A restored copy cannot revoke an old one. Anyone with the file and password can spend that same allowance. A wallet connection or payment receipt alone cannot recover a lost password or a missing secret. Removing a pass from this browser leaves other copies usable.

## Where privacy ends

The purchase, buyer, time and commitment are public. An access proof hides the particular membership witness. It does not encrypt the conversation for the AI host. The service can connect messages within a session, and IP addresses, timing, browser data, prompt content or a small set of buyers may identify someone. Demo passes do not provide a meaningful anonymity guarantee.

The operator controls daily replay protection in SQLite. The public demonstration uses a separate service ID and on-chain replay record. Real chat sends no daily Stellar transaction. A database rollback or independent server can break the shared limit. The hosted functions share the same private, versioned database. This demo has no external security audit.
