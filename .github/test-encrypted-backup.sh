#!/usr/bin/env bash
set -euo pipefail
umask 077
temp="$(mktemp -d)"
trap 'rm -rf -- "$temp"' EXIT
export GNUPGHOME="$temp/gnupg"
mkdir -m 700 "$GNUPGHOME"
printf '%s' 'synthetic-fixture-only' > "$temp/pass"
printf '%s' 'wrong-fixture-password' > "$temp/wrong"
printf '%s' '{"products":{"demo":{"stock":3}},"orders":{}}' | gzip > "$temp/db.gz"
printf '%s' '{"products":{"demo":{"stock":4}}}' | gzip > "$temp/other.gz"
gpg --batch --yes --quiet --pinentry-mode loopback --no-symkey-cache \
  --passphrase-file "$temp/pass" --symmetric --cipher-algo AES256 \
  -o "$temp/db.gpg" "$temp/db.gz"
verify=.github/verify-encrypted-backup.sh
bash "$verify" "$temp/db.gz" "$temp/db.gpg" "$temp/pass"
if bash "$verify" "$temp/other.gz" "$temp/db.gpg" "$temp/pass"; then exit 1; fi
if bash "$verify" "$temp/db.gz" "$temp/db.gpg" "$temp/wrong"; then exit 1; fi
head -c 40 "$temp/db.gpg" > "$temp/truncated.gpg"
if bash "$verify" "$temp/db.gz" "$temp/truncated.gpg" "$temp/pass"; then exit 1; fi
echo "Backup integrity regression passed (synthetic data only)"
