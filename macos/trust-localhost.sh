#!/bin/bash
set -euo pipefail
umask 077
tls="$HOME/Library/Application Support/LiquidSlide/tls"
mkdir -p "$tls"
if [[ ! -f "$tls/localhost.key" || ! -f "$tls/localhost.crt" ]] || ! openssl x509 -checkend 86400 -noout -in "$tls/localhost.crt" >/dev/null; then
  bash "$(dirname "$0")/remove-certificate.sh" "$tls/localhost.crt"
  openssl req -x509 -newkey rsa:2048 -nodes -days 365 -sha256 -subj '/CN=localhost/O=LiquidSlide' \
    -addext 'subjectAltName=DNS:localhost,IP:127.0.0.1' -addext 'basicConstraints=critical,CA:FALSE' \
    -addext 'extendedKeyUsage=serverAuth' -keyout "$tls/localhost.key" -out "$tls/localhost.crt"
fi
if ! security verify-cert -c "$tls/localhost.crt" -p ssl -s localhost >/dev/null 2>&1; then
  security add-trusted-cert -r trustRoot -p ssl -s localhost -k "$HOME/Library/Keychains/login.keychain-db" "$tls/localhost.crt"
fi
