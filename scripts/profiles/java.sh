#!/usr/bin/env bash
# Profile: java — Rootless JDK (Temurin 21), Maven, and Gradle via SDKMAN
set -euo pipefail

export SDKMAN_DIR="${SDKMAN_DIR:-$HOME/.sdkman}"
echo "==> [profile:java] Setting up Java (SDKMAN + JDK 21, Maven, Gradle)..."

if [ ! -s "$SDKMAN_DIR/bin/sdkman-init.sh" ]; then
  curl -fsSL "https://get.sdkman.io?rcupdate=false" | bash
fi

for rc in "$HOME/.bashrc" "$HOME/.profile"; do
  touch "$rc"
  if ! grep -q 'sdkman-init\.sh' "$rc"; then
    cat <<'EOF' >> "$rc"
export SDKMAN_DIR="$HOME/.sdkman"
[[ -s "$SDKMAN_DIR/bin/sdkman-init.sh" ]] && source "$SDKMAN_DIR/bin/sdkman-init.sh"
EOF
  fi
done

# sdkman-init.sh uses unbound variables internally
set +u
# shellcheck disable=SC1091
source "$SDKMAN_DIR/bin/sdkman-init.sh"
if ! command -v java >/dev/null 2>&1; then
  sdk install java 21.0.5-tem || sdk install java
fi
command -v mvn >/dev/null 2>&1 || sdk install maven || true
command -v gradle >/dev/null 2>&1 || sdk install gradle || true
set -u
