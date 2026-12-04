---
name: unity-cli
description: >-
  Manage Unity Editors, modules, projects, and headless automation using the standalone Unity CLI (`unity`). Use when working with Unity projects, installing Unity Editors/modules, creating Unity projects, or running Unity CLI commands.
---

# Unity Command-Line Interface (CLI)

Use the standalone `unity` binary (`~/.local/bin/unity`) to manage Unity Editors, modules, authentication, and projects in terminal and CI/headless workflows.

## Prerequisites & Authentication
- `unity` CLI installed (`which unity`).
- For unattended/headless environments, authenticate via service account environment variables:
  - `UNITY_SERVICE_ACCOUNT_ID`
  - `UNITY_SERVICE_ACCOUNT_SECRET`
- Check authentication status:
  ```bash
  unity auth status
  ```
- Run diagnostics:
  ```bash
  unity doctor
  ```

## Common Commands (Non-Interactive & Structured Output)
- **Structured output**: Pass `--format json` (or `--format tsv`) and `--no-pager` for machine-readable output:
  ```bash
  unity editors -i --format json --no-pager
  unity releases --format json --no-pager
  ```
- **Install Unity Editor & modules non-interactively**:
  ```bash
  unity install lts -m android ios webgl --accept-eula --yes
  unity install-modules --editor-version <version> -m android ios
  ```
- **Create a local-only project** (without requiring Unity Cloud sign-in):
  ```bash
  unity projects create MyGame --no-cloud
  ```
- **Update Unity CLI**:
  ```bash
  unity self-update
  ```
