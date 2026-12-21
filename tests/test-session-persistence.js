const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn } = require('node:child_process');

const PROXY = path.join(__dirname, '../proxy/auth-proxy.js');
const STATUS_WRAPPER = path.join(__dirname, 'fixtures/agy-status-wrapper.sh');

function startProxy({ port, sessionFile, statusMode = 'connected' }) {
    return spawn(process.execPath, [PROXY], {
        env: {
            ...process.env,
            AGY_PORT: String(port),
            AGY_HUB_PORT: String(45000 + (port % 10000)),
            AUTH_PASSWORD: 'persist-password',
            AGY_CLI_BIN: STATUS_WRAPPER,
            AGY_STATUS_MODE: statusMode,
            GATEWAY_SESSION_FILE: sessionFile,
            PORT_FILE: `/tmp/test_persist_port_${port}_${process.pid}`,
            ENABLE_IDE: 'false',
            ENABLE_TERMINAL: 'false'
        },
        stdio: ['ignore', 'ignore', 'ignore']
    });
}

async function waitForProxy(port) {
    for (let i = 0; i < 30; i++) {
        try {
            const res = await fetch(`http://127.0.0.1:${port}/__auth/login`);
            if (res.ok) return;
        } catch {}
        await new Promise((resolve) => setTimeout(resolve, 100));
    }
    throw new Error(`proxy on port ${port} did not start`);
}

function sessionCookie(header) {
    const match = /antigravity_session=([^;]+)/.exec(header || '');
    return match ? match[1] : null;
}

async function login(port) {
    const res = await fetch(`http://127.0.0.1:${port}/__auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ password: 'persist-password', redirect: '/' }),
        redirect: 'manual'
    });
    assert.equal(res.status, 302);
    const cookie = sessionCookie(res.headers.get('set-cookie'));
    assert.ok(cookie, 'login should set a session cookie');
    return cookie;
}

test('gateway sessions survive a proxy restart when the session file is persistent', async (t) => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gateway-sessions-'));
    const sessionFile = path.join(dir, 'sessions.json');
    const port = 16901;
    let proxy = startProxy({ port, sessionFile });
    t.after(() => {
        proxy.kill('SIGTERM');
        fs.rmSync(dir, { recursive: true, force: true });
    });
    await waitForProxy(port);

    const cookie = await login(port);
    proxy.kill('SIGTERM');
    await new Promise((resolve) => proxy.once('exit', resolve));

    proxy = startProxy({ port, sessionFile });
    await waitForProxy(port);

    const authed = await fetch(`http://127.0.0.1:${port}/__auth/login`, {
        headers: { Cookie: `antigravity_session=${cookie}` },
        redirect: 'manual'
    });
    assert.equal(authed.status, 302, 'restored session should be authenticated');
    assert.match(authed.headers.get('location') || '/', /^\//);

    const anon = await fetch(`http://127.0.0.1:${port}/__auth/login`, { redirect: 'manual' });
    assert.equal(anon.status, 200, 'request without a cookie should show the login page');
});

test('logout revokes the persisted session', async (t) => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gateway-sessions-'));
    const sessionFile = path.join(dir, 'sessions.json');
    const port = 16902;
    const proxy = startProxy({ port, sessionFile });
    t.after(() => {
        proxy.kill('SIGTERM');
        fs.rmSync(dir, { recursive: true, force: true });
    });
    await waitForProxy(port);

    const cookie = await login(port);
    const logout = await fetch(`http://127.0.0.1:${port}/logout`, {
        headers: { Cookie: `antigravity_session=${cookie}` },
        redirect: 'manual'
    });
    assert.equal(logout.status, 302);

    const after = await fetch(`http://127.0.0.1:${port}/__auth/login`, {
        headers: { Cookie: `antigravity_session=${cookie}` },
        redirect: 'manual'
    });
    assert.equal(after.status, 200, 'logged-out session should no longer authenticate');
});