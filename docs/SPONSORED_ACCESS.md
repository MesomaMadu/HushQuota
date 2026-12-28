# Sponsored access

A school or company can pay for a pass without creating a chat account for the recipient. Each recipient makes a separate secret. The organization can offer a shared usage report without receiving a transcript or a per-person activity feed.

## Try it without making a payment

Open [Developers](https://hushquota.vercel.app/app#developers) and choose Run six checks. Scroll to “What does a sponsor learn?” The extra demonstration opens two valid sessions in a separate database. One opts in. The report stays empty during that UTC day. The test advances its own clock to the next day and reads one reported session. It does not change the clock, usage or reports of the running app.

Testnet mode uses a sample pass and public registry entries in an isolated test group. Local mode builds a temporary sample registry. Neither test establishes that a real organization adopted the product.

See the [recorded checkout simulation](sponsor-simulation.json). The deployed contract calculated a new position, expiry and tree root. The recipient could match the simulated pass locally. No transaction was signed or sent. The real registry held four passes before and after the check.

## Request and fund a pass

Use two browser profiles on the same HushQuota server for a demo. Open [Sponsors](https://hushquota.vercel.app/app#sponsors) in both.

1. In the recipient profile, choose Create a request. Enter a unique password of at least 12 characters twice. Download the encrypted pass. Keep the file and password separate.
2. Send just the HQR1 code to a single trusted sponsor through a channel you already use. It contains the public commitment to your pass secret. A person who knows the code can match the request to its public payment. They can’t use it to unlock the pass.
3. In the sponsor profile, paste the code, choose Review payment and check its ending against the recipient’s copy. A checksum detects mistakes. Confirm who sent the code yourself. A valid code is no proof of someone’s identity.
4. Choose Varial on Stellar Testnet or use a temporary wallet funded by Friendbot. Review the price of 1 Testnet XLM plus fees. Each purchase is a separate public transaction. A pass lasts 30 UTC days including the day it was funded. No real funds are needed.
5. In the recipient profile, select Check funding. If you left the page, open Workspace, choose Sponsored, then Unlock pass. Enter your pass password. You can use all five sessions per UTC day without connecting a wallet.
6. Send a harmless prompt. Restoring that same pass on a second device should show four sessions left if one was used. A session allows three replies within ten minutes or until midnight UTC, whichever comes first.

If a payment response is lost, check the transaction under Sponsor records. The browser saves its hash before submission. Check status only reads the ledger. A failed or expired transaction can be reviewed again. If the transaction is still pending, don’t send a replacement. A missing response cannot prove that no payment went through.

The client checks the registry and local records for duplicate requests. Independent sponsors racing with the same code can still pay twice because the deployed contract accepts repeated commitments. Send a request to only one sponsor and create a fresh one for each purchase. Copying the pass shares its daily limit.

## Count sessions without showing a live feed

1. Once at least three distinct active passes are funded from a sponsor’s browser, choose Create group code. Review the group size. The app groups all currently ungrouped active passes in these records. The group closes at the first expiry. Additional passes can form a new group.
2. Share the same HQG1 code with everyone in the group. It contains a group identifier, a set of public registry positions and the group end day. It contains no sponsor read key or pass secret.
3. A recipient who wants to report unlocks their Sponsored pass, opens Sponsors and selects Enter a group code. The browser checks the membership locally. Count my future sessions enables reporting for the current unlock only. Turn it off in Sponsors at any time. Locking, switching or refreshing turns it off too.
4. The sponsor can select View totals after 00:00 UTC the following day. Only days with reported session starts appear. Starting a session counts even if no prompt follows. An already open session is unchanged by opt-in or opt-out. Declining reporting never changes the daily allowance.

These counts exclude unreported sessions. They don’t tell you how many different people used the service. They can’t establish attendance, total consumption or an invoice.

## Keep the two backups separate

| File | What it restores | What it leaves out |
| --- | --- | --- |
| `hushquota-pass-sponsored.json` | One recipient’s pass secret, protected by the pass password | Wallet credentials, chats and extra allowance |
| `hushquota-sponsor-records.json` | The sponsor’s public receipts, groups and private report keys, protected by a separate password | Recipient secrets, prompts and the server database |

The sponsor profile stores its report keys locally. Use a private browser profile. Save an updated encrypted sponsor backup after adding payments or groups. To move it, choose Restore records in an empty sponsor profile and enter the sponsor backup password. Report totals live on the original API server. Restoring the file cannot recreate a lost server database. The server receives the private read key when the sponsor requests totals.

Lost passwords can’t be reset. Restoring a pass leaves the original usable. The browser uses the same password-based encryption as ordinary passes and authenticates sponsor exports in a separate context.

## What the verifier checks

The pass contract, deployed key and [circuit](CIRCOM_RULES.md) stay unchanged. Sponsorship is a way to pay for a recipient-created commitment. The sponsor transfers payment, and the recipient holds the only secret needed to use the pass unless they give someone a copy.

- Ordinary access sends one proof and five public signals to `POST /api/redeem`. The server verifies the pinned key, current UTC day, service, five-slot limit and recent Stellar registry root.
- With explicit opt-in, the request carries an additional proof plus a shared group ID, a 256-bit roster mask and an end day. The server selects at least three different funded leaves from the same registry in index order. It rebuilds their Merkle root and verifies a second proof with that root and the same day, limit, service and one-use tag. A mismatched proof fails before a slot is spent.
- The API inserts the one-use tag and increments the daily group counter in one SQLite transaction. Replays, including a switch between reported and ordinary redemption, cannot spend a slot twice. The counter table contains a group digest, UTC day and count. It has no field linking an individual tag to a group.
- `POST /api/sponsor/totals` takes the sponsor read key as a bearer credential and the roster mask and end day in JSON. It uses the server clock and returns daily counts only for dates strictly before the current UTC day. No client-selected release date is accepted.
- `POST /api/chat` carries the session token, prompt and recent context. It receives no sponsor code, report key or wallet field.

## Limits

The service sees the reporting group and can associate it with the token during redemption. The server operator controls the database and sees submitted prompts. A shared host, IP address, distinctive wording, public funding time, group end date, the changing list of spent tags or a small group can reveal patterns. Three funded positions do not prove three different people. A sponsor could control several passes. A person’s group membership and permission to receive funding must be checked separately by the organization.

The Testnet registry can hold 256 purchases in total. Expired entries still occupy positions. It supports one payment at a time. A rollout for 500 recipients would require a different deployment, a distribution plan and a shared durable service. Local copies of the API maintain independent replay databases.

For automated checks, run `npm run test:sponsors` after building the app. The test uses isolated Chrome profiles, simulated payment settlement and model responses, real signed transactions, real proofs and SQLite. `npm run test:payment` simulates the purchase on Testnet using the original public receipt as a source. It makes no payment and needs that receipt to be available through RPC.
