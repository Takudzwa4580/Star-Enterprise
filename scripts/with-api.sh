#!/bin/sh
# Runs a command with the API server up. Use inside emulators:exec.
set -eu
export FIRESTORE_EMULATOR_HOST=127.0.0.1:8080 FIREBASE_AUTH_EMULATOR_HOST=127.0.0.1:9099 GCLOUD_PROJECT=demo-star-enterprise
PORT=8787 node functions/lib/server.js &
api=$!
trap 'kill $api 2>/dev/null || true' EXIT
for _ in 1 2 3 4 5 6 7 8 9 10; do
  node -e "fetch('http://127.0.0.1:8787/health').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))" && break
  sleep 1
done
sh -c "$1"
