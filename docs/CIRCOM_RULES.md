# HushQuota circuit rules

Read this beside [pass_check.circom](../circuits/pass_check.circom). The circuit proves knowledge of one unexpired pass and a legal slot. It exposes a tag that lets a verifier recognize a repeat use of that slot without receiving the secret.

## What the verifier receives

The order comes from the first five rows of the compiler's symbol file. The test suite compares this order with the signals returned by snarkjs on every successful proof.

| Index | Public signal | Meaning | Required check outside the proof |
| --- | --- | --- | --- |
| 0 | `merkle_root` | Snapshot of the registry tree | Present among the last 30 roots of the pinned registry |
| 1 | `day_epoch` | UTC day number since 1970-01-01 | Equals today's day from the ledger or server clock |
| 2 | `max_slots` | Daily quota | Exactly 5, also enforced in the circuit |
| 3 | `service_id` | Which verifier may accept this proof | 1 for private API access, 2 for the public redemption demo |
| 4 | `nullifier_hash` | Single-use tag for this service, day and slot | Atomically register the tag before granting access |

The 19 private inputs are one secret, one expiry day, one slot, eight sibling hashes and eight direction bits. The witness is the full set of values used to satisfy the circuit. A verifier needs only the proof and public signals.

## How to read the rules

In Circom, `<==` sets a signal and adds a constraint. The operator `===` requires two expressions to be equal. Arithmetic is in a finite field. The range checks below give dates and slot numbers their ordinary unsigned integer meaning.

### 1. Bind the pass to its secret and expiry

[Lines 19 to 25](../circuits/pass_check.circom#L19) compute two Poseidon hashes.

```text
id_commit = Poseidon(secret)
leaf = Poseidon(id_commit, expiry_epoch)
```

The buyer sends the commitment at purchase. The contract computes the expiry from ledger time and commits both values into a leaf. The circuit rebuilds that leaf privately. A different secret or a later expiry changes the leaf and breaks the membership check.

Generate a fresh random secret for every purchase. Two passes sharing one secret would produce identical tags for the same service, day and slot. The proof establishes knowledge of a secret, so someone who copies that secret can also use the pass.

### 2. Prove membership without revealing the leaf index

[Lines 27 to 42](../circuits/pass_check.circom#L27) start from the leaf and walk up eight levels. This pilot supports 256 leaves.

- Each level checks `bit * (bit - 1) === 0`. Only 0 or 1 is allowed.
- For 0 the running node is the left child. Hash the node followed by its sibling.
- For 1 the running node is the right child. Hash the sibling followed by the node.
- The final hash must equal the public root.

The client downloads a complete ordered leaf snapshot and calculates the path locally. No request for an individual pass is needed. The verifier still checks the root against the deployed registry. Membership alone says nothing about who published a tree.

### 3. Require an active UTC day

[Lines 44 to 53](../circuits/pass_check.circom#L44) use `Num2Bits(32)` on both dates and require `LessThan(32)` to return 1.

```text
purchase_day = floor(ledger_timestamp_seconds / 86400)
expiry_epoch = purchase_day + 30
day_epoch < expiry_epoch
```

The first two lines run in the contract. The circuit checks the third. On the demo purchase, day 20813 counts as day one, 20842 is the last valid day, and 20843 is rejected. A purchase just before midnight gets a partial first day. The clock check outside the circuit stops a client from submitting yesterday's proof.

### 4. Restrict the slot to 0 through 4

[Lines 55 to 62](../circuits/pass_check.circom#L55) pin the quota to 5, require an unsigned eight-bit slot and check `slot < max_slots`. A customer can choose any of 0, 1, 2, 3 or 4. The slot number stays private. Asking for a higher quota or using slot 5 fails the circuit.

This rule limits the number of distinct daily tags. A separate store is responsible for enforcing single use.

### 5. Bind each tag to one entitlement

[Lines 64 to 71](../circuits/pass_check.circom#L64) require the public tag to match the following calculation.

```text
nullifier_hash = Poseidon(secret, day_epoch, slot, service_id)
```

A new proof or updated Merkle root cannot refresh an already spent slot. The tag stays the same. The service ID separates the public demo from real API redemptions. The API's SQLite primary key makes competing inserts for the same tag mutually exclusive.

### 6. Fix what the proof makes public

[The main declaration](../circuits/pass_check.circom#L76) exposes exactly the five signals above and specifies a tree of depth eight. No main output signals are declared. A circuit change requires recompilation, new circuit-specific keys and a matching deployment. The verification key is set in the contract constructor. Callers cannot replace it.

## How sponsored reporting uses these rules

The recipient creates the secret and gives the sponsor only a public commitment to fund. The purchase contract, circuit, signal order and pinned verification key stay the same.

For an opted-in session the browser proves membership twice. The ordinary proof uses the Stellar registry. The additional proof uses the selected group's tree of at least three distinct funded leaves. The API reconstructs this second root in registry order. It checks the second proof against the same day, quota, service and one-use tag as the first proof. The shared tag ties the two proofs to one slot. This group proof cannot bypass the required registry check. The database records one redemption and one counter increment together.

Group size, opt-in, the group's end day and withholding current-day totals are application rules outside Circom. The service sees the group during redemption. A sponsor can receive session counts only for completed UTC days through the dashboard. See [the reporting protocol and limits](SPONSORED_ACCESS.md).

## Where the six gate checks run

| Requirement | Evidence |
| --- | --- |
| Valid proof and recorded tag | Confirmed Testnet transaction in `redeem_demo`, plus a successful `verify_pass` simulation |
| Altered public input | The deployed verifier returned false in a Testnet RPC simulation |
| Different verification key | A proof from a second key for the same circuit verified under that key and failed the deployed verifier's pinned key in simulation |
| Reused tag | A Testnet simulation against the confirmed redemption returned false. SQLite also rejected competing and repeated requests |
| Slot at or above the limit | Local witness generation with the Testnet leaf rejected slots 5 and 6 |
| Expired day | Local witness generation with the Testnet leaf rejected both expiry and expiry plus one. A separate simulation rejected an altered public day |

The last two checks cannot be observed as direct comparisons of private values by Soroban. If a witness fails, the prover stops before producing a valid proof to submit. An altered public day also fails the current-day policy, so that simulation alone cannot demonstrate the hidden expiry rule. Failed witness generation is test evidence, not a formal circuit audit.

## Privacy boundary

Payment, its timestamp and the commitment are public. An ordinary redemption omits the wallet, commitment, exact expiry, leaf index and private path. Group reporting adds a set of candidate registry positions and a shared end day. That date can coincide with a member's expiry. A small registry, root choice, IP address, timing, cookies or prompt content can still identify a user. A single demo pass provides no meaningful anonymity. The local API operator controls its spent-tag database. The public demonstration permanently exposes its transaction and should use a dedicated demo identity.
