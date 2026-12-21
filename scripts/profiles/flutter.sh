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
  if ! grep -q '\.local/bin' "$rc"; then
    echo 'export PATH="$HOME/.local/bin:$PATH"' >> "$rc"
  fi
  if ! grep -q '\.local/share/flutter/bin' "$rc"; then
    echo 'export PATH="$HOME/.local/share/flutter/bin:$PATH"' >> "$rc"
  fi
done

# Warm the SDK so bin/dart (and its cached Dart SDK) is available before linking.
flutter --suppress-analytics --version || true

# IDEs and MCP servers launched by the Antigravity CLI do not source ~/.bashrc,
# so expose flutter/dart through ~/.local/bin, which is on the default PATH for
# the CLI/IDE and persisted in shell rc files.
mkdir -p "$HOME/.local/bin"
export PATH="$HOME/.local/bin:$PATH"
for bin in flutter dart; do
  target="$FLUTTER_DIR/bin/$bin"
  link="$HOME/.local/bin/$bin"
  if [ ! -e "$target" ]; then
    echo "    Warning: $target not found; skipping symlink." >&2
    continue
  fi
  # Replace stale symlinks, but never clobber an unrelated executable already
  # installed in ~/.local/bin (e.g. a standalone Dart SDK).
  if [ -L "$link" ] || [ ! -e "$link" ]; then
    ln -sfn "$target" "$link"
  else
    echo "    Note: $link already exists and is not a symlink; leaving it unchanged." >&2
  fi
done

if ! command -v dart >/dev/null 2>&1; then
  echo "    Warning: 'dart' is still not on PATH after setup." >&2
  exit 1
fi
dart --version || true
