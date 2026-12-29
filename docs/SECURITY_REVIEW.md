# HushQuota security review plan

This is a checklist for an independent review. It records what to verify and where to find evidence. HushQuota is a Testnet prototype. No independent audit report is available.

## Internal checks on 29 December 2026

The web build completed on Windows with Node 26.15.1. All 64 offline tests passed. A separate Chrome run with two profiles and a synthetic registry passed the Vault delivery, tamper detection, backup restore, duplicate rejection, lost response and shared balance checks. The run used the existing local installation. It didn't create a Testnet purchase or involve an external reviewer.

## Reproduce the current checks

Record the Git commit, Node version, date and environment with each run. Use synthetic passes, fictional messages and a disposable database. The reference [application commit](https://github.com/MesomaMadu/HushQuota/commit/efe78d42680a7b45e5d5081f8f44a58c7cabba39) includes HushVault. A reviewer should confirm the exact release under review, including the deployed contract, proving files and hosting configuration.

With Node 26, npm and Chrome installed, run these commands from the repository root.

```sh
git rev-parse HEAD
node --version
npm ci
npm run build
npm test
npm run test:vault
```

The [offline tests](../tests) include recovery, simultaneous redemptions, quota rollover, storage failure and message encryption. The Vault browser test uses two isolated profiles and a synthetic registry. See the [developer guide](DEVELOPMENT.md#run-the-checks) for additional local checks. Keep credentials, pass files, tokens and real messages out of reports.

For deployment evidence, compare the [manifest](testnet.json) with the [Testnet transactions](DEVELOPMENT.md#testnet-evidence). The [six checks](CIRCOM_RULES.md#where-the-six-gate-checks-run) explain which results come from simulations, the circuit and the database. These results cover selected examples. They cannot establish security for every input or deployment.

## Scope for the reviewer

| Area | Question to answer | Starting point |
| --- | --- | --- |
| Soroban | Does one authorized payment issue exactly one pass at the fixed price and expiry? Confirm registry capacity, storage lifetime and who controls the verification key. | [Contract](../contracts/lib.rs), [Stellar client](../src/stellar.mjs) |
| Eligibility | Do the implemented rules match the written requirements for membership, expiry, slot range and public inputs? Check the provenance of the setup files and verification key. | [Rules](CIRCOM_RULES.md), [circuit](../circuits/pass_check.circom), [public key](verification_key.json) |
| Shared usage | Does each successful action spend one slot across tabs and hosted instances? Verify recovery after a failed write and how the operator protects against database rollback. | [Redemption](../src/redemption.mjs), [hosted storage](../src/hosted-gate.mjs), [concurrency tests](../tests/inbox.test.mjs) |
| HushVault | Confirm the recipient fingerprint, group policy, separate inbox backup, receipt semantics and retention settings. Check which data the API can see. | [Vault design](HUSHVAULT.md), [encryption](../web/sealed.js), [mailbox](../src/mailbox.mjs) |
| Privacy and recovery | Which data reaches the AI, sponsor, hosting logs and browser storage? Verify the opt-in report rules, password handling and what happens to older copies after restoration. | [Draft handling](../web/private-draft.js), [backups](../web/vault.js), [sponsor reporting](SPONSORED_ACCESS.md) |

Use [OWASP ASVS](https://asvs.owasp.org/) to define the web and API portion. Ask for separate coverage of Soroban and the proof system. An assessment of one component doesn't cover the entire application.

## Decisions that remain open

- The installed circomlibjs dependency warns about BN254. The deployed proof system uses it for compatibility. Obtain a specialist assessment of the setup and target security requirements before considering production use.
- The eligibility proof doesn't sign a particular message, recipient or action. A receipt confirms storage. It doesn't prove who wrote the message or whether anyone read it.
- The service operator manages the spent-tag database. Independent installations don't share a global quota. Restoring a backup doesn't revoke an older copy.
- Small groups, timing, IP addresses and distinctive prompts can reveal identities. A sponsor's completed-day totals are voluntary and unsuitable for billing.

## Close the review

Ask the reviewer for the exact commits and deployed artifacts examined, exclusions, evidence for each finding, impact, recommended changes and a retest. Track each issue through a fix and a regression test. Share security-sensitive findings privately until remediation. Publish a dated summary of what was reviewed, what was fixed and what risk remains, with the reviewer's permission.
