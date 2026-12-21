const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { spawn } = require('node:child_process');
const vm = require('node:vm');
const { renderLoginPage } = require('../proxy/lib/pages');
const { createGoogleLoginManager } = require('../proxy/lib/google-login');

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
