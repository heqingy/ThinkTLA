#!/usr/bin/env bash
# Start (or restart) the dev server in the background on $PORT (default 3123).
set -euo pipefail
cd "$(dirname "$0")/.."
PORT="${PORT:-3123}"
if [[ -f /tmp/tla-dev.pid ]] && kill -0 "$(cat /tmp/tla-dev.pid)" 2>/dev/null; then
  kill "$(cat /tmp/tla-dev.pid)" || true
  sleep 1
fi
source ~/.nvm/nvm.sh >/dev/null
nvm use 22 >/dev/null
nohup npx next dev -p "$PORT" > /tmp/tla-dev.log 2>&1 &
echo $! > /tmp/tla-dev.pid
for _ in $(seq 1 60); do
  if curl -s -o /dev/null "http://localhost:$PORT/"; then echo "dev server up on :$PORT"; exit 0; fi
  sleep 1
done
echo "dev server did not start; see /tmp/tla-dev.log" >&2
exit 1
