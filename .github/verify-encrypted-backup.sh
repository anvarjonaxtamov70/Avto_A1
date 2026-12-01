#!/usr/bin/env bash
# Verify the encrypted artifact without writing decrypted customer data or logging it.
set -euo pipefail
if [[ $# != 3 ]]; then
  echo "Usage: verify-encrypted-backup.sh original.gz backup.gpg passphrase-file" >&2
  exit 2
fi
gzip -t -- "$1"
if ! gpg --batch --quiet --pinentry-mode loopback --no-symkey-cache \
    --passphrase-file "$3" --decrypt -- "$2" 2>/dev/null | cmp -s -- "$1" -; then
  echo "Backup decrypt/integrity verification failed" >&2
  exit 1
fi
echo "Encrypted backup round-trip verified"
