pragma circom 2.1.6;

include "../node_modules/circomlib/circuits/poseidon.circom";
include "../node_modules/circomlib/circuits/comparators.circom";

// Each proof authorizes one daily slot. Only the five inputs listed at
// the end of the file are revealed. The witness stays on the user's device.
template PassCheck(depth) {
    signal input merkle_root;
    signal input day_epoch;
    signal input max_slots;
    signal input service_id;
    signal input nullifier_hash;

    signal input secret;
    signal input expiry_epoch;
    signal input slot;
    signal input merkle_path[depth];
    signal input path_indices[depth];

    // 1. Bind the witness to the purchased commitment and its ledger-set expiry.
    component identity = Poseidon(1);
    identity.inputs[0] <== secret;
    component leaf = Poseidon(2);
    leaf.inputs[0] <== identity.out;
    leaf.inputs[1] <== expiry_epoch;

    // 2. Prove membership. Each bit selects left (0) or right (1).
    // The other child is the sibling supplied for this level, leaf first.
    signal node[depth+1];
    signal swap[depth];
    component branch[depth];
    node[0] <== leaf.out;
    for (var i=0; i<depth; i++) {
        path_indices[i] * (path_indices[i]-1) === 0;
        swap[i] <== path_indices[i] * (merkle_path[i]-node[i]);
        branch[i] = Poseidon(2);
        branch[i].inputs[0] <== node[i]+swap[i];
        branch[i].inputs[1] <== merkle_path[i]-swap[i];
        node[i+1] <== branch[i].out;
    }
    node[depth] === merkle_root;

    // 3. Constrain both dates to unsigned 32-bit UTC day numbers.
    // A pass issued on D covers D through D+29. D+30 is excluded.
    component dayBits = Num2Bits(32);
    dayBits.in <== day_epoch;
    component expiryBits = Num2Bits(32);
    expiryBits.in <== expiry_epoch;
    component active = LessThan(32);
    active.in[0] <== day_epoch;
    active.in[1] <== expiry_epoch;
    active.out === 1;

    // 4. Five slots per service and day. The verifier pins the service ID.
    max_slots === 5;
    component slotBits = Num2Bits(8);
    slotBits.in <== slot;
    component available = LessThan(8);
    available.in[0] <== slot;
    available.in[1] <== max_slots;
    available.out === 1;

    // 5. The same secret, UTC day, slot and service always yield the same
    // redemption identifier, even when another purchase changes the root.
    component tag = Poseidon(4);
    tag.inputs[0] <== secret;
    tag.inputs[1] <== day_epoch;
    tag.inputs[2] <== slot;
    tag.inputs[3] <== service_id;
    tag.out === nullifier_hash;
}

// The verifier must check that the registry recognizes the root, the day is
// current and the service is its own. A separate store enforces single use.
component main {public [merkle_root, day_epoch, max_slots, service_id, nullifier_hash]} = PassCheck(8);
