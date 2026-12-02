#!/bin/bash
set -euo pipefail
cert="$1"
keychain="$HOME/Library/Keychains/login.keychain-db"
if [[ -f "$cert" ]]; then
  fingerprint=$(openssl x509 -in "$cert" -noout -fingerprint -sha256 | cut -d= -f2 | tr -d :)
  if security find-certificate -a -Z "$keychain" | grep -F "$fingerprint" >/dev/null; then
    security remove-trusted-cert "$cert"
    if security find-certificate -a -Z "$keychain" | grep -F "$fingerprint" >/dev/null; then
      security delete-certificate -Z "$fingerprint" "$keychain"
    fi
  fi
fi
