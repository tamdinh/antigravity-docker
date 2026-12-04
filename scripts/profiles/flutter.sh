#!/usr/bin/env bash
# Profile: flutter — Flutter SDK & Dart (rootless installation in ~/.local/share/flutter)
set -euo pipefail

FLUTTER_DIR="$HOME/.local/share/flutter"
echo "==> [profile:flutter] Setting up Flutter SDK in $FLUTTER_DIR..."

if [ ! -d "$FLUTTER_DIR/.git" ]; then
  mkdir -p "$(dirname "$FLUTTER_DIR")"
  git clone --depth 1 --branch stable https://github.com/flutter/flutter.git "$FLUTTER_DIR"
else
  echo "    Flutter SDK already present, skipping clone."
fi

export PATH="$FLUTTER_DIR/bin:$PATH"
for rc in "$HOME/.bashrc" "$HOME/.profile"; do
  touch "$rc"
  if ! grep -q '\.local/share/flutter/bin' "$rc"; then
    echo 'export PATH="$HOME/.local/share/flutter/bin:$PATH"' >> "$rc"
  fi
done

flutter --suppress-analytics --version || true
