#!/bin/sh
set -eu
. scripts/java.sh
exec node_modules/.bin/firebase emulators:start --only auth,firestore --project demo-star-enterprise
