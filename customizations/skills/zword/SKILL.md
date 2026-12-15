---
name: zword
description: >-
  Static binary analysis, decompilation, cross-references, and emulation using zword CLI and zword-mcp. Use when inspecting ELF/PE/Mach-O binaries, IPSW/kernelcache/dyld caches, .NET/DEX/JVM/Wasm bytecode, or reverse engineering native artifacts.
---

# Zword Static Analysis & Decompilation

Use `zword` (CLI, outputs one JSON document on stdout) and the `zword` MCP server (`zword-mcp --tools compact`) for local static binary analysis, decompilation, and evidence extraction.

## Prerequisites
- `zword` and `zword-mcp` installed on `PATH` (`which zword zword-mcp`).
- Store directory defaults to `.zword` in the current working directory (override with `--store <path>`).

## Choosing MCP vs. CLI (Antigravity Remote Cloud Fallback)
- In **Antigravity Remote Agents (Cloud)** sessions, local stdio MCP configs (`~/.gemini/config/mcp_config.json`) are ignored—only Marketplace plugins are connected.
- When the `zword` MCP server is not connected, **do not report that zword is unavailable**: verify `which zword` and invoke the `zword` CLI directly via terminal. Every `zword` CLI subcommand imports target paths on first use and emits a single structured JSON document to `stdout`.
- Pass `--store /tmp/zword-store` (or add `.zword/` to `.gitignore`) when analyzing binaries inside a workspace so cached analysis stores do not pollute Git repositories.

## CLI Workflow (Works Everywhere — Including Remote Cloud)
1. **Quick start** (every command imports `<file>` automatically on first use and prints JSON to `stdout`):
   ```bash
   zword --store /tmp/zword-store inspect <file>
   zword --store /tmp/zword-store find-function <file> <name> [--contains]
   zword --store /tmp/zword-store decompile <file> <name-or-0xaddress> --text
   zword --store /tmp/zword-store callers <file> <name-or-0xaddress>
   zword --store /tmp/zword-store find-string <file> <text>
   ```
2. **Extended subcommands**:
   - **Cross-references & data flow**: `callees`, `caller-args`, `value-origin`, `value-uses`, `search-bytes`, `search-insns`, `search-const`
   - **Bytecode / mobile / PE / Apple / IDA**: `dex-decompile`, `android-jni-binding`, `cil-decompile`, `jvm-decompile`, `pe-exports`, `pe-imports`, `dyld-cache`, `i64-inspect`
   - **Emulation, C++ classes & diffing**: `emulate`, `classes`, `class`, `diff`

## MCP Workflow (`zword-mcp --tools compact`)
1. **Direct tools** (19 built-in tools in `compact` catalog):
   - `import_artifact`, `inspect_artifact`, `list_store`
   - `find_function`, `function_at`, `list_functions`
   - `decompile`, `read_decompilation`, `instructions_at`
   - `callers`, `callees`, `caller_args`, `xrefs`
   - `find_string`, `search_constants`, `search_instructions`
   - `metadata`, `read_class`, `emulate_function`
2. **Discovery & invocation for extended tools**:
   - Call `discover_tools` with a short `query` (or exact `name`) to inspect full schemas (e.g. `function_coverage`, `prepare_binary`, `start_sweep`, `i64_inspect`).
   - Call `invoke_tool` (or `invoke_read_tool` for read-only operations) with `name` and `arguments`.
3. **Byte-level evidence & import roots**:
   - Pass `compact_evidence: true` to `decompile` for instruction addresses, sizes, and original bytes alongside pseudocode.
   - Note: `zword-mcp` requires `--import-root <dir>` to open files by path when launched directly (default Claude Code user-scope setup uses `--store ~/zword/store --import-root ~/zword/samples`).

## CLI Quick Reference
```bash
zword --version
zword-mcp --version
```
Every `zword` CLI subcommand emits structured JSON on stdout.
