#!/usr/bin/env bash
# Profile: unity — Unity CLI standalone binary (https://docs.unity.com/en-us/unity-cli/use-unity-cli)
set -euo pipefail

echo "==> [profile:unity] Setting up Unity CLI..."
export PATH="$HOME/.local/bin:$PATH"

if ! command -v unity >/dev/null 2>&1; then
  curl -fsSL https://unity.com/install.sh | bash
else
  echo "    Unity CLI already installed, checking for updates..."
  unity self-update || true
fi

unity --version || true

if [ -n "${UNITY_SERVICE_ACCOUNT_ID:-}" ] && [ -n "${UNITY_SERVICE_ACCOUNT_SECRET:-}" ]; then
  echo "    Unity service account credentials detected (UNITY_SERVICE_ACCOUNT_ID)."
fi
