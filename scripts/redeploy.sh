#!/usr/bin/env bash
# Run this from WSL: bash scripts/redeploy.sh
# Rebuilds contract, redeploys to local substrate-contracts-node,
# copies new ABI into the frontend, and prints the env var to paste.

set -euo pipefail

PROJ_ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$PROJ_ROOT/contracts/flow_pay"

# Tests are optional for redeploy. Skip by default to get to deployment fast.
# Run them explicitly with:  RUN_TESTS=1 bash scripts/redeploy.sh
if [[ "${RUN_TESTS:-0}" == "1" ]]; then
  echo "── Running contract tests ──────────────────────────────────"
  cargo test --quiet
else
  echo "── Skipping tests (set RUN_TESTS=1 to run them) ────────────"
fi

echo "── Building release WASM (first build is slow — be patient) ─"
cargo contract build --release 2>&1 | tail -12

echo "── Copying ABI into frontend ───────────────────────────────"
cp target/ink/flow_pay.json "$PROJ_ROOT/web/src/lib/flow_pay.json"

echo "── Instantiating on local node ─────────────────────────────"
OUT=$(cargo contract instantiate \
  --constructor new \
  --suri //Alice \
  --url ws://127.0.0.1:9944 \
  --skip-confirm \
  --execute 2>&1)
echo "$OUT" | tail -30

ADDR=$(echo "$OUT" | grep -oE 'Contract [^ ]+' | tail -1 | awk '{print $2}')
if [[ -z "$ADDR" ]]; then
  echo "⚠️  Could not parse contract address from instantiate output."
  exit 1
fi

echo ""
echo "✅ Deployed at: $ADDR"
echo ""

# Update .env.local
ENV_FILE="$PROJ_ROOT/web/.env.local"
cat > "$ENV_FILE" <<EOF
NEXT_PUBLIC_RPC_URL=ws://127.0.0.1:9944
NEXT_PUBLIC_CONTRACT_ADDRESS=$ADDR
EOF
echo "📝 Updated $ENV_FILE"
echo ""
echo "Now restart the Next.js dev server so it picks up the new ABI + address:"
echo "  cd $PROJ_ROOT/web && npm run dev"
