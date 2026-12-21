const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createAgentStatusManager } = require('../proxy/lib/agent-status');

const fixture = path.join(__dirname, 'fixtures/agy-status-cli.js');

function makeManager(overrides = {}) {
    return createAgentStatusManager({
        command: process.execPath,
        args: [fixture],
        env: { ...process.env, AGY_STATUS_MODE: 'disconnected' },
        ttlMs: 60_000,
        timeoutMs: 1000,
        ...overrides
    });
}

test('agent status reports connected when the CLI exits 0', async () => {
    const manager = makeManager({ env: { ...process.env, AGY_STATUS_MODE: 'connected' } });

    assert.equal(await manager.getStatus(), 'connected');
});

test('agent status reports disconnected when the CLI exits 1', async () => {
    const manager = makeManager();

    assert.equal(await manager.getStatus(), 'disconnected');
});

test('agent status reports unknown when the CLI exits with another code', async () => {
    const manager = makeManager({ env: { ...process.env, AGY_STATUS_MODE: 'error' } });

    assert.equal(await manager.getStatus(), 'unknown');
});

test('agent status reports unknown when the CLI probe times out', async () => {
    const manager = makeManager({ env: { ...process.env, AGY_STATUS_MODE: 'slow' }, timeoutMs: 200 });

    assert.equal(await manager.getStatus(), 'unknown');
});

test('agent status does not pass the gateway password to the CLI', async () => {
    const manager = makeManager({
        env: {
            ...process.env,
            AGY_STATUS_MODE: 'connected',
            AGY_STATUS_NO_PASSWORD: '1',
            AUTH_PASSWORD: 'gateway-secret'
        }
    });

    assert.equal(await manager.getStatus(), 'connected');
});

test('agent status caches a successful probe until the TTL expires', async () => {
    const counter = path.join(os.tmpdir(), `agy-status-counter-${process.pid}-${Date.now()}`);
    const manager = makeManager({
        env: { ...process.env, AGY_STATUS_MODE: 'connected', AGY_STATUS_COUNTER: counter },
        ttlMs: 60_000
    });

    try {
        assert.equal(await manager.getStatus(), 'connected');
        assert.equal(await manager.getStatus(), 'connected');
        assert.equal(Number(fs.readFileSync(counter, 'utf8')), 1);
    } finally {
        fs.rmSync(counter, { force: true });
    }
});