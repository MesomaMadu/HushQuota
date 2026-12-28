#![no_std]

use soroban_poseidon::{Field, PoseidonSponge};
use soroban_sdk::{
    contract, contractimpl, contracttype,
    crypto::bn254::{Bn254Fr as Fr, Bn254G1Affine as G1, Bn254G2Affine as G2},
    token, vec, Address, BytesN, Env, Vec, U256,
};

const DEPTH: u32 = 8;
const ROOT_COUNT: u32 = 30;
const PRICE: i128 = 10_000_000; // 1 Testnet XLM in stroops
const API: u32 = 1;
const DEMO: u32 = 2;

#[contracttype]
#[derive(Clone)]
pub struct Vk {
    pub alpha: BytesN<64>,
    pub beta: BytesN<128>,
    pub gamma: BytesN<128>,
    pub delta: BytesN<128>,
    pub ic: Vec<BytesN<64>>,
}

#[contracttype]
pub struct Proof {
    pub a: BytesN<64>,
    pub b: BytesN<128>,
    pub c: BytesN<64>,
}

#[contracttype]
enum Key {
    Vk,
    Asset,
    Merchant,
    Roots,
    Frontier,
    Leaves,
    Spent(U256),
}

#[contract]
pub struct PassRegistry;

fn day(e: &Env) -> u32 {
    (e.ledger().timestamp() / 86400) as u32
}

fn check(e: &Env, proof: Proof, signals: &Vec<U256>, service: u32) -> bool {
    if signals.len() != 5 || !signals.iter().all(|v| v < Fr::modulus(e)) {
        return false;
    }
    let storage = e.storage().instance();
    let roots: Vec<U256> = storage.get(&Key::Roots).unwrap();
    if !roots.contains(signals.get(0).unwrap())
        || signals.get(1).unwrap() != U256::from_u32(e, day(e))
        || signals.get(2).unwrap() != U256::from_u32(e, 5)
        || signals.get(3).unwrap() != U256::from_u32(e, service)
    {
        return false;
    }
    let vk: Vk = storage.get(&Key::Vk).unwrap();
    let mut bases = Vec::new(e);
    let mut scalars = Vec::new(e);
    for i in 0..5 {
        bases.push_back(G1::from_bytes(vk.ic.get(i + 1).unwrap()));
        scalars.push_back(Fr::from_u256(signals.get(i).unwrap()));
    }
    let bn = e.crypto().bn254();
    let public = G1::from_bytes(vk.ic.get(0).unwrap()) + bn.g1_msm(bases, scalars);
    bn.pairing_check(
        vec![
            e,
            -G1::from_bytes(proof.a),
            public,
            G1::from_bytes(proof.c),
            G1::from_bytes(vk.alpha),
        ],
        vec![
            e,
            G2::from_bytes(proof.b),
            G2::from_bytes(vk.gamma),
            G2::from_bytes(vk.delta),
            G2::from_bytes(vk.beta),
        ],
    )
}

#[contractimpl]
impl PassRegistry {
    pub fn __constructor(e: Env, vk: Vk, asset: Address, merchant: Address) {
        assert_eq!(vk.ic.len(), 6);
        assert!(vk.gamma != vk.delta);
        let store = e.storage().instance();
        store.set(&Key::Vk, &vk);
        store.set(&Key::Asset, &asset);
        store.set(&Key::Merchant, &merchant);
        for key in [Key::Roots, Key::Leaves, Key::Frontier] {
            store.set(&key, &Vec::<U256>::new(&e));
        }
    }

    pub fn purchase(e: Env, buyer: Address, id_commit: U256) -> (u32, u32, U256) {
        buyer.require_auth();
        let store = e.storage().instance();
        let mut leaves: Vec<U256> = store.get(&Key::Leaves).unwrap();
        let index = leaves.len();
        assert!(index < (1 << DEPTH));
        let merchant: Address = store.get(&Key::Merchant).unwrap();
        assert!(buyer != merchant);
        let asset: Address = store.get(&Key::Asset).unwrap();
        let expiry = day(&e).checked_add(30).unwrap();
        let mut sponge = PoseidonSponge::<3, Fr>::new(&e);
        let mut hash = |a, b| sponge.compute_hash(&vec![&e, a, b]);
        let mut node = hash(id_commit, U256::from_u32(&e, expiry));
        leaves.push_back(node.clone());
        let mut frontier: Vec<U256> = store.get(&Key::Frontier).unwrap();
        let mut empty = U256::from_u32(&e, 0);
        for i in 0..DEPTH {
            if (index >> i) & 1 == 0 {
                if index == 0 {
                    frontier.push_back(node.clone());
                } else {
                    frontier.set(i, node.clone());
                }
                node = hash(node, empty.clone());
            } else {
                node = hash(frontier.get(i).unwrap(), node);
            }
            if i + 1 < DEPTH {
                empty = hash(empty.clone(), empty);
            }
        }
        let mut roots: Vec<U256> = store.get(&Key::Roots).unwrap();
        if roots.len() < ROOT_COUNT {
            roots.push_back(node.clone());
        } else {
            roots.set(index % ROOT_COUNT, node.clone());
        }
        token::Client::new(&e, &asset).transfer(&buyer, &merchant, &PRICE);
        store.set(&Key::Leaves, &leaves);
        store.set(&Key::Frontier, &frontier);
        store.set(&Key::Roots, &roots);
        store.extend_ttl(550_000, 600_000);
        (index, expiry, node)
    }

    pub fn snapshot(e: Env) -> (Vec<U256>, Vec<U256>) {
        let s = e.storage().instance();
        (s.get(&Key::Leaves).unwrap(), s.get(&Key::Roots).unwrap())
    }

    // Public audit only. Normal API proofs stay off-chain.
    pub fn verify_pass(e: Env, proof: Proof, signals: Vec<U256>) -> bool {
        check(&e, proof, &signals, API)
    }

    // Separate service domain prevents the public demo burning an API session.
    pub fn redeem_demo(e: Env, proof: Proof, signals: Vec<U256>) -> bool {
        if !check(&e, proof, &signals, DEMO) {
            return false;
        }
        let key = Key::Spent(signals.get(4).unwrap());
        let store = e.storage().temporary();
        if store.has(&key) {
            return false;
        }
        store.set(&key, &true);
        store.extend_ttl(&key, 25_000, 30_000);
        true
    }
}
