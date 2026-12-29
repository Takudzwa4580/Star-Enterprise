#!/bin/sh
set -eu
export FIRESTORE_EMULATOR_HOST=127.0.0.1:8080 FIREBASE_AUTH_EMULATOR_HOST=127.0.0.1:9099
node functions/scripts/seed.mjs
if [ "${SKIP_DEMO_BALANCES:-0}" != 1 ]; then node scripts/seed-finance.mjs; fi
