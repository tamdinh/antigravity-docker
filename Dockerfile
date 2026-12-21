ARG BASE_IMAGE=ubuntu:26.04
FROM ${BASE_IMAGE} AS slim

LABEL description="Headless Google Antigravity Remote Control Agent (Slim Dev)"

# Prevent interactive prompts during apt installs
ENV DEBIAN_FRONTEND=noninteractive \
    LANG=C.UTF-8 \
    LC_ALL=C.UTF-8 \
    SHELL=/bin/bash

# 1. Install core base utilities, system dependencies, and Python 3
RUN apt-get update && apt-get install -y --no-install-recommends \
    ca-certificates \
    curl \
    gnupg \
    git \
    openssh-client \
    jq \
    procps \
    iproute2 \
    unzip \
    tar \
    xz-utils \
    gosu \
    python3 \
    python3-venv \
    python-is-python3 \
    && rm -rf /var/lib/apt/lists/*

# 2. Install Node.js 26 and Bun runtime
RUN curl -fsSL https://deb.nodesource.com/setup_26.x | bash - && \
    apt-get install -y --no-install-recommends nodejs && \
    npm install -g bun && \
    npm cache clean --force && \
    rm -rf /var/lib/apt/lists/* /root/.npm

# 3. Install standalone uv package manager
RUN curl -LsSf https://astral.sh/uv/install.sh | env UV_INSTALL_DIR="/usr/local/bin" INSTALLER_NO_MODIFY_PATH=1 sh

# 4. Create non-root developer user
ARG USERNAME=developer
ARG USER_UID=1000
ARG USER_GID=1000

RUN if id -u ubuntu >/dev/null 2>&1; then userdel -f -r ubuntu || true; fi && \
    if getent group ubuntu >/dev/null 2>&1; then groupdel ubuntu || true; fi && \
    if ! getent group ${USER_GID} >/dev/null 2>&1; then \
        groupadd --gid ${USER_GID} ${USERNAME}; \
    else \
        groupmod -n ${USERNAME} $(getent group ${USER_GID} | cut -d: -f1); \
    fi && \
    if ! id -u ${USER_UID} >/dev/null 2>&1; then \
        useradd --uid ${USER_UID} --gid ${USER_GID} -m -s /bin/bash ${USERNAME}; \
    else \
        usermod -l ${USERNAME} -d /home/${USERNAME} -m $(id -un ${USER_UID}); \
    fi

# 5. Install Antigravity CLI (agy) for developer user
USER ${USERNAME}
ENV HOME=/home/${USERNAME}
WORKDIR /home/${USERNAME}

RUN mkdir -p /home/${USERNAME}/.local/bin && \
    curl -fsSL https://antigravity.google/cli/install.sh | bash -s -- --dir /home/${USERNAME}/.local/bin && \
    npm config set prefix "/home/${USERNAME}/.local"

# Add Flutter, ~/.local/bin, and package manager binaries to PATH
ENV FLUTTER_HOME="/home/${USERNAME}/.local/share/flutter"
ENV PATH="/home/${USERNAME}/.local/share/flutter/bin:/home/${USERNAME}/.gemini/antigravity-cli/bin:/home/${USERNAME}/.local/bin:/home/${USERNAME}/.cargo/bin:/home/${USERNAME}/.local/share/pnpm:${PATH}"

# Install the stable Flutter SDK and bootstrap its bundled Dart SDK for MCP servers
RUN mkdir -p /home/${USERNAME}/.local/share && \
    git clone --depth 1 --branch stable https://github.com/flutter/flutter.git "${FLUTTER_HOME}" && \
    flutter --suppress-analytics --version && \
    dart --version

ENV AGY_ENABLE_HUB="true" \
    ENABLE_IDE="false" \
    ENABLE_TERMINAL="false"

# Create required directories for persistent storage and workspace
USER root
RUN mkdir -p /home/${USERNAME}/.gemini \
             /workspace && \
    chown -R ${USERNAME}:${USERNAME} /home/${USERNAME} /workspace

COPY assets/ /usr/local/share/antigravity/assets/

COPY package.json /usr/local/bin/package.json
COPY bun.lock /usr/local/bin/bun.lock
RUN cd /usr/local/bin && bun install --production --frozen-lockfile && rm -rf /root/.bun

COPY entrypoint.sh /usr/local/bin/entrypoint.sh
COPY proxy/ /usr/local/bin/
RUN chmod +x /usr/local/bin/entrypoint.sh /usr/local/bin/auth-proxy.js /usr/local/bin/sidecar-manager.js /usr/local/bin/translation-proxy.js

WORKDIR /workspace

EXPOSE 4400

ENTRYPOINT ["/usr/local/bin/entrypoint.sh"]
CMD ["daemon"]

# ==============================================================================
# Full Image Stage (Default): Adds C/C++ build toolchain, extra package managers,
# interactive shells/editors, VS Code Web IDE (code-server), and Web Terminal (ttyd)
# ==============================================================================
FROM slim AS full

ARG USERNAME=developer

LABEL org.opencontainers.image.title="Antigravity Docker" \
      description="Headless Google Antigravity Remote Control Agent with IDE and Web Terminal"

USER root

# 1. Install build toolchain, headers, interactive editors/shells, and extra package managers
RUN apt-get update && apt-get install -y --no-install-recommends \
    wget \
    lsb-release \
    tmux \
    zsh \
    vim \
    nano \
    build-essential \
    pkg-config \
    libssl-dev \
    libffi-dev \
    iputils-ping \
    net-tools \
    python3-pip \
    python3-dev \
    && rm -rf /var/lib/apt/lists/* && \
    npm install -g pnpm yarn && \
    npm cache clean --force && \
    rm -rf /root/.npm && \
    pip install --no-cache-dir --break-system-packages --ignore-installed poetry pipenv virtualenv

# 2. Install code-server (VS Code Web IDE) and ttyd (Web Terminal)
RUN curl -fsSL https://code-server.dev/install.sh | sh && \
    ARCH="$(uname -m)" && \
    case "$ARCH" in \
        x86_64) TTYD_ARCH="x86_64" ;; \
        aarch64|arm64) TTYD_ARCH="aarch64" ;; \
        *) echo "Unsupported arch: $ARCH" && exit 1 ;; \
    esac && \
    curl -fsSL "https://github.com/tsl0922/ttyd/releases/download/1.7.7/ttyd.${TTYD_ARCH}" -o /usr/local/bin/ttyd && \
    chmod +x /usr/local/bin/ttyd

# 3. Configure code-server directories, branding icons, and host-terminal wrapper
RUN mkdir -p /home/${USERNAME}/.local/share/code-server \
             /home/${USERNAME}/.config/code-server && \
    chown -R ${USERNAME}:${USERNAME} /home/${USERNAME}/.local /home/${USERNAME}/.config && \
    if [ -d /usr/lib/code-server/src/browser/media ]; then \
        cp /usr/local/share/antigravity/assets/favicon.svg /usr/lib/code-server/src/browser/media/favicon.svg && \
        cp /usr/local/share/antigravity/assets/favicon.svg /usr/lib/code-server/src/browser/media/favicon-dark-support.svg && \
        cp /usr/local/share/antigravity/assets/favicon.ico /usr/lib/code-server/src/browser/media/favicon.ico && \
        cp /usr/local/share/antigravity/assets/pwa-icon-192.png /usr/lib/code-server/src/browser/media/pwa-icon-192.png 2>/dev/null || true && \
        cp /usr/local/share/antigravity/assets/pwa-icon-512.png /usr/lib/code-server/src/browser/media/pwa-icon-512.png 2>/dev/null || true; \
    fi && \
    if [ -d /usr/lib/code-server/lib/vscode/resources/server ]; then \
        cp /usr/local/share/antigravity/assets/favicon.ico /usr/lib/code-server/lib/vscode/resources/server/favicon.ico 2>/dev/null || true; \
    fi

# 4. Pre-install rea-agents in user-writable npm prefix so `rea --update` works without root
RUN gosu ${USERNAME} npm install -g rea-agents && \
    rm -rf /home/${USERNAME}/.npm

# 5. Pre-install craft-anything-cli (Rust clean-room reverse engineering & rebuild engine)
RUN ARCH="$(uname -m)" && \
    case "$ARCH" in \
        x86_64) CA_ARCH="x86_64" ;; \
        aarch64|arm64) CA_ARCH="aarch64" ;; \
        *) echo "Unsupported arch for craft-anything: $ARCH" && exit 1 ;; \
    esac && \
    CA_TAG="$(curl -fsSL https://api.github.com/repos/storytold/craft-anything/releases/latest 2>/dev/null | jq -r '.tag_name // empty')" && \
    CA_TAG="${CA_TAG:-v0.6.1}" && \
    CA_VER="${CA_TAG#v}" && \
    TMP_CA="$(mktemp -d)" && \
    curl -fsSL "https://github.com/storytold/craft-anything/releases/download/${CA_TAG}/craft-anything-${CA_VER}-linux-${CA_ARCH}.tar.gz" -o "${TMP_CA}/ca.tar.gz" && \
    tar -xzf "${TMP_CA}/ca.tar.gz" -C "${TMP_CA}" --wildcards "*/bin/craft-anything-cli" && \
    mv "${TMP_CA}"/*/bin/craft-anything-cli "/home/${USERNAME}/.local/bin/craft-anything-cli" && \
    chmod +x "/home/${USERNAME}/.local/bin/craft-anything-cli" && \
    chown "${USERNAME}:${USERNAME}" "/home/${USERNAME}/.local/bin/craft-anything-cli" && \
    rm -rf "${TMP_CA}"

COPY scripts/host-terminal.sh /usr/local/bin/host-terminal.sh
RUN chmod +x /usr/local/bin/host-terminal.sh

ENV ENABLE_IDE="true" \
    ENABLE_TERMINAL="true"

# Project-maintained CLI integrations and custom startup configuration.
RUN mkdir -p -m 755 /etc/apt/keyrings && \
    curl -fsSL https://cli.github.com/packages/githubcli-archive-keyring.gpg -o /etc/apt/keyrings/githubcli-archive-keyring.gpg && \
    chmod go+r /etc/apt/keyrings/githubcli-archive-keyring.gpg && \
    echo "deb [arch=$(dpkg --print-architecture) signed-by=/etc/apt/keyrings/githubcli-archive-keyring.gpg] https://cli.github.com/packages stable main" > /etc/apt/sources.list.d/github-cli.list && \
    apt-get update && \
    apt-get install -y --no-install-recommends gh && \
    rm -rf /var/lib/apt/lists/* && \
    npm install -g --allow-scripts=@anthropic-ai/claude-code vercel eas-cli @dokploy/cli @dokploy/mcp skills add-mcp mcp-remote rea-agents @anthropic-ai/claude-code && \
    npm cache clean --force && \
    rm -rf /root/.npm && \
    ARCH="$(uname -m)" && \
    case "$ARCH" in \
        x86_64) ZW_TARGET="x86_64-unknown-linux-gnu" ;; \
        aarch64|arm64) ZW_TARGET="aarch64-unknown-linux-gnu" ;; \
        *) echo "Unsupported arch for zword: $ARCH" && exit 1 ;; \
    esac && \
    ZW_TAG="$(curl -fsSL https://api.github.com/repos/sai2fast/zword/releases/latest 2>/dev/null | sed -n 's/.*"tag_name"[[:space:]]*:[[:space:]]*"\([^"]*\)".*/\1/p' | head -n1)" && \
    ZW_TAG="${ZW_TAG:-v0.2.2}" && \
    ZW_ARCHIVE="zword-${ZW_TAG}-${ZW_TARGET}.tar.gz" && \
    TMP_ZW="$(mktemp -d)" && \
    curl -fsSL "https://github.com/sai2fast/zword/releases/download/${ZW_TAG}/${ZW_ARCHIVE}" -o "${TMP_ZW}/${ZW_ARCHIVE}" && \
    curl -fsSL "https://github.com/sai2fast/zword/releases/download/${ZW_TAG}/SHA256SUMS" -o "${TMP_ZW}/SHA256SUMS" && \
    (cd "${TMP_ZW}" && grep "${ZW_ARCHIVE}" SHA256SUMS | sha256sum -c -) && \
    tar -xzf "${TMP_ZW}/${ZW_ARCHIVE}" -C "${TMP_ZW}" && \
    find "${TMP_ZW}" -type f \( -name "zword" -o -name "zword-mcp" \) -exec cp {} /usr/local/bin/ \; && \
    chmod +x /usr/local/bin/zword /usr/local/bin/zword-mcp && \
    rm -rf "${TMP_ZW}"

COPY customizations/ /usr/local/share/antigravity/customizations/
COPY scripts/fork/ /usr/local/share/antigravity/fork/
COPY scripts/fork/entrypoint.sh /usr/local/bin/fork-entrypoint.sh
COPY scripts/fork/init.sh /usr/local/bin/fork-init.sh

RUN chmod +x /usr/local/share/antigravity/fork/*.sh \
             /usr/local/bin/fork-entrypoint.sh \
             /usr/local/bin/fork-init.sh && \
    cp -f /usr/local/share/antigravity/fork/host-terminal.sh /usr/local/bin/host-terminal.sh && \
    chmod 755 /usr/local/bin/host-terminal.sh && \
    ln -sf /usr/local/share/antigravity/fork/set-password.sh /usr/local/bin/set-password && \
    ln -sf /usr/local/share/antigravity/fork/show-ssh-key.sh /usr/local/bin/show-ssh-key && \
    ln -sf /usr/local/bin/show-ssh-key /usr/local/bin/git-key && \
    ln -sf /usr/local/share/antigravity/fork/browserless-mcp.sh /usr/local/bin/browserless-mcp

ENTRYPOINT ["/usr/local/bin/fork-entrypoint.sh"]
CMD ["daemon"]
