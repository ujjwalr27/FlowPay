#!/usr/bin/env bash
# tick-blocks.sh — FALLBACK block ticker using the manual-seal RPC.
#
# NOTE: the preferred ticker is scripts/tick-blocks.ts (submits a real tx every
# second, which instant-seal always seals into a block). engine_createBlock is
# unreliable on some substrate-contracts-node builds. Use this script only after
# the diagnostic below confirms the RPC actually mints blocks.
#
# Usage:
#   bash scripts/tick-blocks.sh            # run the loop
#   bash scripts/tick-blocks.sh --check    # one-shot diagnostic, prints response
#
# Env overrides:
#   RPC_URL   default http://127.0.0.1:9944
#   INTERVAL  seconds between blocks (default 1)
set -euo pipefail

RPC_URL="${RPC_URL:-http://127.0.0.1:9944}"
INTERVAL="${INTERVAL:-1}"

createblock_payload='{"id":1,"jsonrpc":"2.0","method":"engine_createBlock","params":[true,true]}'

# ── One-shot diagnostic ──────────────────────────────────────────────────────
# Prints the FULL JSON-RPC response so we can see whether engine_createBlock
# returns a block hash (works) or an error (use tick-blocks.ts instead).
if [[ "${1:-}" == "--check" ]]; then
  echo "Calling engine_createBlock once → ${RPC_URL}"
  echo "Response:"
  curl -s -H "Content-Type: application/json" -d "${createblock_payload}" "${RPC_URL}"
  echo
  echo
  echo "→ A \"result\" with a 0x… hash means it works (use this loop or tick-blocks.ts)."
  echo "→ An \"error\" (e.g. method not found / instant-seal) means use: npx ts-node scripts/tick-blocks.ts"
  exit 0
fi

echo "Producing 1 block every ${INTERVAL}s via engine_createBlock → ${RPC_URL}"
echo "(If the counter still doesn't move, run: bash scripts/tick-blocks.sh --check)"
echo "Press Ctrl+C to stop."

while true; do
  curl -s -H "Content-Type: application/json" \
    -d "${createblock_payload}" \
    "${RPC_URL}" > /dev/null || echo "warn: createBlock call failed (node up?)"
  sleep "${INTERVAL}"
done
