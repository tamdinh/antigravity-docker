const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');

test('Zword CLI & MCP Server Integration', async (t) => {
    const rootDir = path.resolve(__dirname, '..');
    const dockerfileForkPath = path.join(rootDir, 'Dockerfile.fork');
    const cloudSetupPath = path.join(rootDir, 'scripts', 'cloud-setup.sh');
    const customizationsDir = path.join(rootDir, 'customizations');

    await t.test('Dockerfile.fork installs zword and zword-mcp with SHA256 verification', () => {
        const content = fs.readFileSync(dockerfileForkPath, 'utf8');
        assert.ok(content.includes('sai2fast/zword'), 'Dockerfile.fork must download from sai2fast/zword');
        assert.ok(content.includes('SHA256SUMS'), 'Dockerfile.fork must verify SHA256SUMS');
        assert.ok(content.includes('zword-mcp'), 'Dockerfile.fork must install zword-mcp');
    });

    await t.test('scripts/cloud-setup.sh installs zword and zword-mcp with SHA256 verification', () => {
        const content = fs.readFileSync(cloudSetupPath, 'utf8');
        assert.ok(content.includes('sai2fast/zword'), 'cloud-setup.sh must download from sai2fast/zword');
        assert.ok(content.includes('SHA256SUMS'), 'cloud-setup.sh must verify SHA256SUMS');
        assert.ok(content.includes('zword-mcp'), 'cloud-setup.sh must install zword-mcp');
    });

    await t.test('customizations/mcp_config.json configures zword MCP server', () => {
        const mcpConfigPath = path.join(customizationsDir, 'mcp_config.json');
        const mcpData = JSON.parse(fs.readFileSync(mcpConfigPath, 'utf8'));
        assert.ok(mcpData.mcpServers.zword, 'zword MCP server must be configured');
        assert.equal(mcpData.mcpServers.zword.command, 'zword-mcp');
        assert.deepEqual(mcpData.mcpServers.zword.args, ['--tools', 'compact']);
    });

    await t.test('customizations/skills/zword/SKILL.md exists with valid YAML frontmatter', () => {
        const skillFile = path.join(customizationsDir, 'skills', 'zword', 'SKILL.md');
        assert.ok(fs.existsSync(skillFile), 'zword/SKILL.md must exist');
        const content = fs.readFileSync(skillFile, 'utf8');
        assert.ok(content.startsWith('---'), 'SKILL.md must start with YAML frontmatter ---');
        const endFrontmatter = content.indexOf('---', 3);
        assert.ok(endFrontmatter > 0, 'SKILL.md must have closing frontmatter ---');
        const frontmatter = content.substring(3, endFrontmatter);
        assert.ok(frontmatter.includes('name: zword'));
        assert.ok(frontmatter.includes('description:'));
    });
});
