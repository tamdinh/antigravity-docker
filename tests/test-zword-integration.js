const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');
const os = require('node:os');
const { execFileSync } = require('node:child_process');

test('Zword CLI & MCP Server Integration', async (t) => {
    const rootDir = path.resolve(__dirname, '..');
    const dockerfileForkPath = path.join(rootDir, 'Dockerfile.fork');
    const cloudSetupPath = path.join(rootDir, 'scripts', 'cloud-setup.sh');
    const forkInitPath = path.join(rootDir, 'scripts', 'fork', 'init.sh');
    const customizationsDir = path.join(rootDir, 'customizations');

    await t.test('Dockerfile.fork installs zword and zword-mcp with SHA256 verification', () => {
        const content = fs.readFileSync(dockerfileForkPath, 'utf8');
        assert.ok(content.includes('sai2fast/zword'), 'Dockerfile.fork must download from sai2fast/zword');
        assert.ok(content.includes('SHA256SUMS'), 'Dockerfile.fork must verify SHA256SUMS');
        assert.ok(content.includes('zword-mcp'), 'Dockerfile.fork must install zword-mcp');
    });

    await t.test('scripts/cloud-setup.sh installs zword, verifies SHA256, and registers user-scope Claude Code MCP', () => {
        const content = fs.readFileSync(cloudSetupPath, 'utf8');
        assert.ok(content.includes('sai2fast/zword'), 'cloud-setup.sh must download from sai2fast/zword');
        assert.ok(content.includes('SHA256SUMS'), 'cloud-setup.sh must verify SHA256SUMS');
        assert.ok(content.includes('zword-mcp'), 'cloud-setup.sh must install zword-mcp');
        assert.ok(
            content.includes('claude mcp add --scope user zword'),
            'cloud-setup.sh must register user-scope zword MCP for Claude Code'
        );
        assert.ok(
            !content.includes('zword-mcp setup'),
            'cloud-setup.sh must not run zword-mcp setup which writes project-local .mcp.json'
        );
    });

    await t.test('customizations/mcp_config.json configures zword MCP server', () => {
        const mcpConfigPath = path.join(customizationsDir, 'mcp_config.json');
        const mcpData = JSON.parse(fs.readFileSync(mcpConfigPath, 'utf8'));
        assert.ok(mcpData.mcpServers.zword, 'zword MCP server must be configured');
        assert.equal(mcpData.mcpServers.zword.command, 'zword-mcp');
        assert.deepEqual(mcpData.mcpServers.zword.args, ['--tools', 'compact']);
    });

    await t.test('customizations/skills/zword/SKILL.md documents Remote Cloud CLI fallback and MCP usage', () => {
        const skillFile = path.join(customizationsDir, 'skills', 'zword', 'SKILL.md');
        assert.ok(fs.existsSync(skillFile), 'zword/SKILL.md must exist');
        const content = fs.readFileSync(skillFile, 'utf8');
        assert.ok(content.startsWith('---'), 'SKILL.md must start with YAML frontmatter ---');
        const endFrontmatter = content.indexOf('---', 3);
        assert.ok(endFrontmatter > 0, 'SKILL.md must have closing frontmatter ---');
        const frontmatter = content.substring(3, endFrontmatter);
        assert.ok(frontmatter.includes('name: zword'));
        assert.ok(frontmatter.includes('description:'));
        assert.ok(content.includes('zword --store /tmp/zword-store inspect'), 'SKILL.md must document zword inspect CLI fallback');
        assert.ok(content.includes('zword --store /tmp/zword-store decompile'), 'SKILL.md must document zword decompile CLI fallback');
        assert.ok(content.includes('--store'), 'SKILL.md must document --store option');
    });

    await t.test('customizations/rules/AGENTS.md includes Zword Remote Cloud CLI fallback guidelines', () => {
        const rulePath = path.join(customizationsDir, 'rules', 'AGENTS.md');
        const ruleContent = fs.readFileSync(rulePath, 'utf8');
        assert.ok(ruleContent.includes('Zword Static Analysis & Decompilation Guidelines'), 'AGENTS.md must have Zword section');
        assert.ok(ruleContent.includes('zword inspect'), 'AGENTS.md must mention zword CLI fallback commands');
        assert.ok(ruleContent.includes('--store /tmp/zword-store'), 'AGENTS.md must advise --store /tmp/zword-store for workspace hygiene');
    });

    await t.test('scripts/fork/init.sh merges zword and customizations/mcp_config.json into existing mcp_config.json', () => {
        const initContent = fs.readFileSync(forkInitPath, 'utf8');
        assert.ok(initContent.includes('"$CUSTOMIZATIONS_SRC/mcp_config.json"'), 'init.sh must pass $CUSTOMIZATIONS_SRC/mcp_config.json to merge script');
        assert.ok(initContent.includes("zword: { command: 'zword-mcp', args: ['--tools', 'compact'] }"), 'init.sh defaults must include zword');

        const match = initContent.match(/node - "\$MCP_TARGET" "\$CUSTOMIZATIONS_SRC\/mcp_config\.json" <<'NODE'\n([\s\S]*?)\nNODE/);
        assert.ok(match, 'init.sh must contain Node MCP merge heredoc');

        const tempBase = fs.mkdtempSync(path.join(os.tmpdir(), 'zword-init-test-'));
        try {
            const mockMcpFile = path.join(tempBase, 'mcp_config.json');
            const srcMcpFile = path.join(customizationsDir, 'mcp_config.json');
            fs.writeFileSync(mockMcpFile, JSON.stringify({
                mcpServers: {
                    'custom-tool': { command: 'node', args: ['tool.js'] },
                    zword: undefined,
                },
            }, null, 2), 'utf8');

            execFileSync('node', ['-', mockMcpFile, srcMcpFile], { input: match[1] });

            const merged = JSON.parse(fs.readFileSync(mockMcpFile, 'utf8'));
            assert.deepEqual(merged.mcpServers['custom-tool'], { command: 'node', args: ['tool.js'] }, 'User-defined servers must be preserved');
            assert.deepEqual(merged.mcpServers.zword, { command: 'zword-mcp', args: ['--tools', 'compact'] }, 'zword must be merged');
            assert.ok(merged.mcpServers.cloudflare, 'cloudflare must be merged');
            assert.ok(merged.mcpServers['craft-anything'], 'craft-anything must be merged');
            assert.ok(merged.mcpServers.browserless, 'browserless must be merged');
        } finally {
            fs.rmSync(tempBase, { recursive: true, force: true });
        }
    });
});
