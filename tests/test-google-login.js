const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { spawn } = require('node:child_process');
const vm = require('node:vm');
const { renderLoginPage } = require('../proxy/lib/pages');
const { createGoogleLoginManager } = require('../proxy/lib/google-login');

const STATUS_WRAPPER = path.join(__dirname, 'fixtures/agy-status-wrapper.sh');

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

function spawnProxyWithStatus(port, mode) {
    return spawn(process.execPath, [path.join(__dirname, '../proxy/auth-proxy.js')], {
        env: {
            ...process.env,
            AGY_PORT: String(port),
            AGY_HUB_PORT: String(49996 + port),
            AUTH_PASSWORD: 'status-test-password',
            AGY_CLI_BIN: STATUS_WRAPPER,
            AGY_STATUS_MODE: mode,
            PORT_FILE: `/tmp/test_status_port_${port}`,
            ENABLE_IDE: 'false',
            ENABLE_TERMINAL: 'false'
        },
        stdio: ['ignore', 'ignore', 'ignore']
    });
}

test('login page offers a browser-based Google sign-in for Antigravity', () => {
    const html = renderLoginPage('', '/sidecars');

    assert.match(html, /Sign in to Antigravity with Google/);
    assert.match(html, /__auth\/google\/start/);
    assert.match(html, /__auth\/google\/finish/);
    assert.match(html, /authorization code/i);
    assert.match(html, /name="password"/);
    assert.match(html, /gateway password/i);
    assert.match(html, /verifyGatewayPassword/);
    assert.match(html, /<section id="googleLoginPanel"[^>]*\shidden/);
    assert.doesNotMatch(html, /unlockWorkspace/);
    assert.doesNotMatch(html, />OR</);
    assert.match(html, /name="redirect" value="\/sidecars"/);
    const inlineScripts = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)];
    assert.equal(inlineScripts.length, 1);
    assert.doesNotThrow(() => new vm.Script(inlineScripts[0][1]));
});

test('login page skips Google sign-in when the agent is already connected', () => {
    const html = renderLoginPage('', '/', { agentConnected: true });

    assert.doesNotMatch(html, /Sign in to Antigravity with Google/);
    assert.doesNotMatch(html, /__auth\/google\/start/);
    assert.doesNotMatch(html, /__auth\/verify/);
    assert.match(html, /action="\/__auth\/login"/);
    assert.match(html, /name="redirect" value="\//);
    assert.match(html, /Agent is connected/i);
    assert.match(html, /name="password"/);
});

test('login page uses the connected variant when the agent status probe succeeds', async (t) => {
    const proxy = spawnProxyWithStatus(16893, 'connected');
    t.after(() => proxy.kill('SIGTERM'));
    await waitForProxy(16893);

    const res = await fetch('http://127.0.0.1:16893/__auth/login');
    assert.equal(res.status, 200);
    const html = await res.text();
    assert.doesNotMatch(html, /Sign in to Antigravity with Google/);
    assert.match(html, /action="\/__auth\/login"/);
    assert.match(html, /Agent is connected/i);

    const root = await fetch('http://127.0.0.1:16893/');
    assert.equal(root.status, 200);
    const rootHtml = await root.text();
    assert.doesNotMatch(rootHtml, /Sign in to Antigravity with Google/);
    assert.match(rootHtml, /Agent is connected/i);
});

test('login page keeps the Google flow when the agent status probe reports disconnected', async (t) => {
    const proxy = spawnProxyWithStatus(16894, 'disconnected');
    t.after(() => proxy.kill('SIGTERM'));
    await waitForProxy(16894);

    const res = await fetch('http://127.0.0.1:16894/__auth/login');
    assert.equal(res.status, 200);
    const html = await res.text();
    assert.match(html, /Sign in to Antigravity with Google/);
    assert.match(html, /__auth\/google\/start/);
    assert.match(html, /__auth\/verify/);
});

test('connected login page renders the password error without offering Google', async (t) => {
    const proxy = spawnProxyWithStatus(16895, 'connected');
    t.after(() => proxy.kill('SIGTERM'));
    await waitForProxy(16895);

    const res = await fetch('http://127.0.0.1:16895/__auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ password: 'wrong-password', redirect: '/' })
    });
    assert.equal(res.status, 401);
    const html = await res.text();
    assert.match(html, /Incorrect password/);
    assert.doesNotMatch(html, /Sign in to Antigravity with Google/);
});

test('Google login drives the CLI consent flow and removes the gateway password from child env', async (t) => {
    const manager = createGoogleLoginManager({
        command: process.execPath,
        args: [path.join(__dirname, 'fixtures/google-login-cli.js')],
        env: { ...process.env, AUTH_PASSWORD: 'gateway-secret' },
        urlWaitMs: 1000,
        exchangeWaitMs: 1000,
        expiresInMs: 2000
    });
    t.after(() => manager.cancelAll());

    const started = await manager.start();
    assert.match(started.authUrl, /^https:\/\/accounts\.google\.com\/o\/oauth2\/auth\?/);
    assert.equal(started.redirectUri, 'https://antigravity.google/oauth-callback');
    assert.equal(started.expiresInSecs, 2);

    const outcome = await manager.finish(started.handle, 'valid-code');
    assert.deepEqual(outcome, { signedIn: true, message: null, retryable: false });
});

test('Google login rejects malformed authorization input without consuming the active flow', async (t) => {
    const manager = createGoogleLoginManager({
        command: process.execPath,
        args: [path.join(__dirname, 'fixtures/google-login-cli.js')],
        env: { ...process.env },
        urlWaitMs: 1000,
        exchangeWaitMs: 1000,
        expiresInMs: 2000
    });
    t.after(() => manager.cancelAll());

    const started = await manager.start();
    const empty = await manager.finish(started.handle, '   ');
    assert.equal(empty.signedIn, false);
    assert.equal(empty.retryable, true);

    const multiline = await manager.finish(started.handle, 'code\nother');
    assert.equal(multiline.signedIn, false);
    assert.equal(multiline.retryable, true);

    const outcome = await manager.finish(started.handle, 'valid-code');
    assert.equal(outcome.signedIn, true);
});

test('Google login failure never reflects the submitted authorization code', async (t) => {
    const manager = createGoogleLoginManager({
        command: process.execPath,
        args: [path.join(__dirname, 'fixtures/google-login-cli.js')],
        env: { ...process.env },
        urlWaitMs: 1000,
        exchangeWaitMs: 1000,
        expiresInMs: 2000
    });
    t.after(() => manager.cancelAll());

    const started = await manager.start();
    const outcome = await manager.finish(started.handle, 'super-secret-code');
    assert.equal(outcome.signedIn, false);
    assert.equal(outcome.retryable, false);
    assert.ok(!JSON.stringify(outcome).includes('super-secret-code'));
});

test('Google login ignores authorization URLs outside Google', async (t) => {
    const manager = createGoogleLoginManager({
        command: process.execPath,
        args: [path.join(__dirname, 'fixtures/google-login-invalid-cli.js')],
        env: { ...process.env },
        urlWaitMs: 1000,
        exchangeWaitMs: 1000,
        expiresInMs: 2000
    });
    t.after(() => manager.cancelAll());

    await assert.rejects(manager.start(), /exited before producing a Google link/);
});

test('Google login endpoints require the gateway password and reject cross-origin requests', async (t) => {
    const port = 16891;
    const password = 'google-login-gateway-password';
    const proxy = spawn(process.execPath, [path.join(__dirname, '../proxy/auth-proxy.js')], {
        env: {
            ...process.env,
            AGY_PORT: String(port),
            AGY_HUB_PORT: '49998',
            AUTH_PASSWORD: password,
            PORT_FILE: '/tmp/test_google_login_port_nonexistent',
            ENABLE_IDE: 'false',
            ENABLE_TERMINAL: 'false'
        },
        stdio: ['ignore', 'ignore', 'ignore']
    });
    t.after(() => proxy.kill('SIGTERM'));

    let ready = false;
    for (let i = 0; i < 30; i++) {
        try {
            await fetch(`http://127.0.0.1:${port}/__auth/login`);
            ready = true;
            break;
        } catch (error) {
            await new Promise((resolve) => setTimeout(resolve, 100));
        }
    }
    assert.equal(ready, true, 'proxy should start');

    const badVerification = await fetch(`http://127.0.0.1:${port}/__auth/verify`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ password: 'wrong' })
    });
    assert.equal(badVerification.status, 401);

    const validVerification = await fetch(`http://127.0.0.1:${port}/__auth/verify`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ password })
    });
    assert.equal(validVerification.status, 200);
    assert.deepEqual(await validVerification.json(), { verified: true });
    assert.equal(validVerification.headers.get('set-cookie'), null, 'Password verification must not create a gateway session');

    const badPassword = await fetch(`http://127.0.0.1:${port}/__auth/google/start`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ password: 'wrong' })
    });
    assert.equal(badPassword.status, 401);

    const crossOrigin = await fetch(`http://127.0.0.1:${port}/__auth/google/start`, {
        method: 'POST',
        headers: {
            'Content-Type': 'application/json',
            Origin: 'https://attacker.example'
        },
        body: JSON.stringify({ password })
    });
    assert.equal(crossOrigin.status, 403);
});
