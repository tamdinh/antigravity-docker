#!/usr/bin/env bash
# Profile: python — Python package & environment managers (uv, poetry, pipenv, virtualenv)
set -euo pipefail

echo "==> [profile:python] Installing Python tooling (uv, poetry, pipenv, virtualenv)..."
if ! command -v uv >/dev/null 2>&1; then
  curl -LsSf https://astral.sh/uv/install.sh | env UV_INSTALL_DIR="$HOME/.local/bin" INSTALLER_NO_MODIFY_PATH=1 sh
fi
uv tool install poetry || true
uv tool install pipenv || true
uv tool install virtualenv || true
