const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const os = require('node:os');
const fs = require('node:fs');
const { PassThrough } = require('node:stream');
const { spawn } = require('node:child_process');
const { launchHub, extractHubBootstrapToken } = require('../proxy/lib/hub-launcher');
const { getHubBootstrapToken } = require('../proxy/lib/hub-bootstrap');

test('extracts bootstrap tokens only from the expected local Hub URL and port', () => {
    const line = 'Hub ready: http://localhost:4402/#t=secret-bootstrap-token';
    assert.equal(extractHubBootstrapToken(line, 4402), 'secret-bootstrap-token');
    assert.equal(extractHubBootstrapToken(line, 4403), null);
    assert.equal(extractHubBootstrapToken('https://evil.example/#t=not-local', 4402), null);
});

test('hub launcher entrypoint runs the configured CLI executable', async () => {
    const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'agy-hub-launcher-main-'));
    const tokenFile = path.join(tempDir, 'bootstrap_token');
    const launcherPath = path.join(__dirname, '../proxy/lib/hub-launcher.js');
    const fixturePath = path.join(__dirname, 'fixtures/hub-bootstrap-cli.js');
    const child = spawn(process.execPath, [launcherPath, fixturePath], {
        env: {
            ...process.env,
            AGY_CLI_BIN: process.execPath,
            AGY_HUB_PORT: '4402',
            AGY_BOOTSTRAP_TOKEN_FILE: tokenFile
        },
        stdio: ['ignore', 'pipe', 'pipe']
    });
    let output = '';
    child.stdout.on('data', (chunk) => { output += chunk.toString(); });

    try {
        const result = await new Promise((resolve, reject) => {
            child.once('error', reject);
            child.once('close', (code, signal) => resolve({ code, signal }));
        });
        assert.equal(result.code, 0);
        assert.equal(fs.readFileSync(tokenFile, 'utf8').trim(), 'secret-bootstrap-token');
        assert.ok(!output.includes('secret-bootstrap-token'));
    } finally {
        fs.rmSync(tempDir, { recursive: true, force: true });
    }
});

test('fallback startup bootstrap tokens are consumed once', async () => {
    const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'agy-hub-bootstrap-fallback-'));
    const tokenFile = path.join(tempDir, 'bootstrap_token');
    const discoveryFile = path.join(tempDir, 'missing-discovery.json');
    fs.writeFileSync(tokenFile, 'one-time-token\n', { mode: 0o600 });

    try {
        assert.equal(await getHubBootstrapToken({
            port: 4402,
            tokenFile,
            discoveryFile
        }), 'one-time-token');
        assert.equal(await getHubBootstrapToken({
            port: 4402,
            tokenFile,
            discoveryFile
        }), '');
        assert.equal(fs.existsSync(tokenFile), false);
    } finally {
        fs.rmSync(tempDir, { recursive: true, force: true });
    }
});

test('hub launcher saves the token privately and redacts it from forwarded output', async () => {
    const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'agy-hub-launcher-test-'));
    const tokenFile = path.join(tempDir, 'bootstrap_token');
    const stdout = new PassThrough();
    const stderr = new PassThrough();
    let output = '';
    stdout.on('data', (chunk) => { output += chunk.toString(); });

    try {
        const child = launchHub({
            command: process.execPath,
            args: [path.join(__dirname, 'fixtures/hub-bootstrap-cli.js')],
            env: { ...process.env, AGY_HUB_PORT: '4402' },
            tokenFile,
            hubPort: 4402,
            stdout,
            stderr
        });
        const result = await new Promise((resolve, reject) => {
            child.once('error', reject);
            child.once('close', (code, signal) => resolve({ code, signal }));
        });

        assert.equal(result.code, 0);
        assert.equal(fs.readFileSync(tokenFile, 'utf8').trim(), 'secret-bootstrap-token');
        assert.match(output, /#t=\[REDACTED\]/);
        assert.ok(!output.includes('secret-bootstrap-token'));
    } finally {
        fs.rmSync(tempDir, { recursive: true, force: true });
    }
});
