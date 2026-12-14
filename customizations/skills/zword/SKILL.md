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
3. **Byte-level evidence**:
   - Pass `compact_evidence: true` to `decompile` for instruction addresses, sizes, and original bytes alongside pseudocode.

## CLI Quick Reference
```bash
zword --version
zword-mcp --version
```
Every `zword` CLI subcommand emits structured JSON on stdout.
