const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const vm = require('node:vm');
const { spawn } = require('node:child_process');
const { renderAgentPage } = require('../proxy/lib/pages');

const PROXY = path.join(__dirname, '../proxy/auth-proxy.js');
const DUAL_WRAPPER = path.join(__dirname, 'fixtures/agy-dual-wrapper.sh');

function startProxy({ port, sessionFile, statusMode, password = 'agent-password' }) {
    return spawn(process.execPath, [PROXY], {
        env: {
            ...process.env,
            AGY_PORT: String(port),
            AGY_HUB_PORT: String(45000 + (port % 10000)),
            AUTH_PASSWORD: password,
            AGY_CLI_BIN: DUAL_WRAPPER,
            AGY_STATUS_MODE: statusMode,
            GATEWAY_SESSION_FILE: sessionFile,
            PORT_FILE: `/tmp/test_agent_port_${port}_${process.pid}`,
            ENABLE_IDE: 'false',
            ENABLE_TERMINAL: 'false'
        },
        stdio: ['ignore', 'ignore', 'ignore']
    });
}

async function waitForProxy(port) {
    for (let i = 0; i < 30; i++) {
        try {
            const res = await fetch(`http://127.0.0.1:${port}/__auth/login`, { redirect: 'manual' });
            if (res.status < 500) return;
        } catch {}
        await new Promise((resolve) => setTimeout(resolve, 100));
    }
    throw new Error(`proxy on port ${port} did not start`);
}

function startTestServer(t, { port, statusMode = 'disconnected', password = 'agent-password' }) {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'agent-reconnect-'));
    const sessionFile = path.join(dir, 'sessions.json');
    const proxy = startProxy({ port, sessionFile, statusMode, password });
    t.after(() => {
        proxy.kill('SIGTERM');
        fs.rmSync(dir, { recursive: true, force: true });
    });
    return waitForProxy(port).then(() => ({
        base: `http://127.0.0.1:${port}`,
        login: async () => {
            const res = await fetch(`http://127.0.0.1:${port}/__auth/login`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
                body: new URLSearchParams({ password, redirect: '/' }),
                redirect: 'manual'
            });
            assert.equal(res.status, 302);
            const match = /antigravity_session=([^;]+)/.exec(res.headers.get('set-cookie') || '');
            assert.ok(match[1], 'login should set a session cookie');
            return match[1];
        }
    }));
}

function cookieHeader(cookie) {
    return `antigravity_session=${cookie}`;
}

test('agent page renders the connect flow when disconnected', () => {
    const html = renderAgentPage('disconnected');

    assert.match(html, /Connect agent/);
    assert.match(html, /__auth\/google\/start/);
    assert.match(html, /__auth\/google\/finish/);
    assert.match(html, /authorization code or callback URL/i);
});

test('agent page renders the connected state', () => {
    const html = renderAgentPage('connected');

    assert.match(html, /Agent connected/i);
    assert.match(html, /Open workspace/);
    assert.doesNotMatch(html, /Connect agent/);
});

test('agent page inline script is valid JavaScript', () => {
    const html = renderAgentPage('disconnected');
    const scripts = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)];

    assert.ok(scripts.length > 0);
    assert.doesNotThrow(() => new vm.Script(scripts[0][1]));
});

test('agent page requires a gateway session', async (t) => {
    const server = await startTestServer(t, { port: 16911 });
    const res = await fetch(`${server.base}/agent`, { redirect: 'manual' });

    assert.equal(res.status, 302);
    assert.match(res.headers.get('location') || '', /^\/__auth\/login\?redirect=%2Fagent/);
});

test('agent page shows the connect flow when disconnected', async (t) => {
    const server = await startTestServer(t, { port: 16912 });
    const cookie = await server.login();
    const res = await fetch(`${server.base}/agent`, { headers: { Cookie: cookieHeader(cookie) } });

    assert.equal(res.status, 200);
    const html = await res.text();
    assert.match(html, /Connect agent/);
    assert.match(html, /__auth\/google\/start/);
    assert.match(html, /__auth\/google\/finish/);
});

test('agent page shows the connected state', async (t) => {
    const server = await startTestServer(t, { port: 16913, statusMode: 'connected' });
    const cookie = await server.login();
    const res = await fetch(`${server.base}/agent`, { headers: { Cookie: cookieHeader(cookie) } });

    assert.equal(res.status, 200);
    const html = await res.text();
    assert.match(html, /Agent connected/i);
    assert.match(html, /Open workspace/);
    assert.doesNotMatch(html, /Connect agent/);
});

test('agent page is accessible when no gateway password is configured', async (t) => {
    const server = await startTestServer(t, { port: 16917, password: '' });
    const res = await fetch(`${server.base}/agent`);

    assert.equal(res.status, 200);
    const html = await res.text();
    assert.match(html, /Connect agent/);
});

test('agent status endpoint requires a session and reports the CLI state', async (t) => {
    const server = await startTestServer(t, { port: 16914 });

    const anon = await fetch(`${server.base}/__auth/agent/status`);
    assert.equal(anon.status, 401);

    const cookie = await server.login();
    const res = await fetch(`${server.base}/__auth/agent/status`, { headers: { Cookie: cookieHeader(cookie) } });
    assert.equal(res.status, 200);
    assert.deepEqual(await res.json(), { state: 'disconnected', connected: false });
});

test('agent session can start and finish Google sign-in without re-entering the password', async (t) => {
    const server = await startTestServer(t, { port: 16915 });
    const cookie = await server.login();
    const headers = { Cookie: cookieHeader(cookie) };

    const start = await fetch(`${server.base}/__auth/google/start`, {
        method: 'POST',
        headers: { ...headers, 'Content-Type': 'application/json' },
        body: '{}'
    });
    assert.equal(start.status, 200);
    const started = await start.json();
    assert.match(started.authUrl, /^https:\/\/accounts\.google\.com\/o\/oauth2\/auth\?/);
    assert.equal(started.redirectUri, 'https://antigravity.google/oauth-callback');
    assert.ok(started.handle);

    const finish = await fetch(`${server.base}/__auth/google/finish`, {
        method: 'POST',
        headers: { ...headers, 'Content-Type': 'application/json' },
        body: JSON.stringify({ handle: started.handle, code: 'valid-code' })
    });
    assert.equal(finish.status, 200);
    assert.deepEqual(await finish.json(), { signedIn: true, message: null, retryable: false });
});

test('google sign-in still requires the password when there is no session', async (t) => {
    const server = await startTestServer(t, { port: 16916 });

    const noSession = await fetch(`${server.base}/__auth/google/start`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: '{}'
    });
    assert.equal(noSession.status, 401);

    const start = await fetch(`${server.base}/__auth/google/start`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ password: 'agent-password' })
    });
    assert.equal(start.status, 200);
    const started = await start.json();
    assert.ok(started.handle);

    const cancel = await fetch(`${server.base}/__auth/google/cancel`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ handle: started.handle, password: 'agent-password' })
    });
    assert.equal(cancel.status, 200);
});