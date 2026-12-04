#!/usr/bin/env bash
# Profile: rust — Rust toolchain (rustup, cargo, clippy, rustfmt)
set -euo pipefail

echo "==> [profile:rust] Setting up Rust toolchain..."
if ! command -v rustup >/dev/null 2>&1; then
  curl --proto '=https' --tlsv1.2 -sSf https://sh.rustup.rs | sh -s -- -y --no-modify-path
fi

export PATH="$HOME/.cargo/bin:$PATH"
for rc in "$HOME/.bashrc" "$HOME/.profile"; do
  touch "$rc"
  if ! grep -q '\.cargo/bin' "$rc"; then
    echo 'export PATH="$HOME/.cargo/bin:$PATH"' >> "$rc"
  fi
done

rustup component add clippy rustfmt || true
