import os
import json
import time
import hashlib
from substrateinterface import SubstrateInterface, Keypair
from scalecodec.utils.ss58 import ss58_encode

# ── Setup ─────────────────────────────────────────────────────────────────────
portaldot = SubstrateInterface(
    url="ws://127.0.0.1:9944",
    ss58_format=42
)

keypair = Keypair.create_from_uri('//Alice')
print(f"Deployer: {keypair.ss58_address}")

CONTRACT_DIR = os.path.join(
    os.path.dirname(__file__), '..', 'contracts', 'flow_pay', 'target', 'ink'
)
wasm_path = os.path.join(CONTRACT_DIR, 'flow_pay.wasm')
meta_path = os.path.join(CONTRACT_DIR, 'flow_pay.json')

# ── Load WASM + constructor selector ──────────────────────────────────────────
with open(wasm_path, 'rb') as f:
    wasm_bytes = f.read()

with open(meta_path, 'r') as f:
    metadata = json.load(f)

new_selector = None
for c in metadata['spec']['constructors']:
    if c['label'] == 'new':
        new_selector = c['selector']
        break

print(f"WASM size: {len(wasm_bytes)} bytes")
print(f"Constructor 'new' selector: {new_selector}")

# ── Snapshot existing contracts before deploy ────────────────────────────────
print("\nSnapshotting existing contracts...")
existing = set()
try:
    result = portaldot.query_map("Contracts", "ContractInfoOf", max_results=1000)
    for addr, _info in result:
        existing.add(addr.value)
    print(f"  {len(existing)} contracts already on chain")
except Exception as e:
    print(f"  (couldn't snapshot, that's ok: {e})")

# ── Submit instantiate_with_code ──────────────────────────────────────────────
call = portaldot.compose_call(
    call_module='Contracts',
    call_function='instantiate_with_code',
    call_params={
        'endowment': 10_000_000_000_000_000,  # 10,000 tokens — generous, will be refunded
        'gas_limit': 1_500_000_000_000,
        'code': '0x' + wasm_bytes.hex(),
        'data': new_selector,
        'salt': '0x',
    }
)

print("\nSubmitting deployment...")
extrinsic = portaldot.create_signed_extrinsic(call=call, keypair=keypair)
receipt = portaldot.submit_extrinsic(extrinsic, wait_for_inclusion=True)
print(f"Included in block: {receipt.block_hash}")
print(f"Extrinsic hash: {receipt.extrinsic_hash}")

# ── Find the new contract ────────────────────────────────────────────────────
print("\nWaiting for finalization & querying chain for new contract...")
time.sleep(6)  # let chain settle

new_contract = None
try:
    result = portaldot.query_map("Contracts", "ContractInfoOf", max_results=1000)
    for addr, _info in result:
        if addr.value not in existing:
            new_contract = addr.value
            break
except Exception as e:
    print(f"Error querying contracts: {e}")

if new_contract:
    print(f"\n✅ Deployed at: {new_contract}")
    print(f"\nAdd to web/.env.local:")
    print(f"NEXT_PUBLIC_CONTRACT_ADDRESS={new_contract}")
    print(f"NEXT_PUBLIC_RPC_URL=ws://127.0.0.1:9944")
else:
    print("\n⚠️  No new contract found on chain. Possible reasons:")
    print("  - Transaction failed (check chain explorer at block above)")
    print("  - Endowment too low (try setting > 0)")
    print("  - Gas insufficient")
