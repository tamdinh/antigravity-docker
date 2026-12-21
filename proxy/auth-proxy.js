#!/usr/bin/env bun
'use strict';

import { Hono } from 'hono';
import { createRequire } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

const require = createRequire(import.meta.url);

const {
    isFeatureEnabled,
    LISTEN_PORT,
    AGY_HUB_PORT,
    AUTH_PASSWORD,
    getAuthPassword,
    PORT_FILE,
    ENABLE_TERMINAL,
    ENABLE_IDE,
    TERMINAL_PORT,
    IDE_PORT,
    TRUST_PROXY
} = require('./lib/config.js');

const {
    isAuthenticated,
    activeSessions,
    loginRateLimiter,
    parseCookiesFromHeader,
    checkRateLimit,
    recordFailedAttempt,
    SESSION_TTL_MS,
    persistSessions,
} = require('./lib/session.js');

const { safeCompare, readRequestBody, readJsonBody } = require('./lib/security.js');
const { isFaviconRequest, getFaviconAsset } = require('./lib/favicon.js');
const {
    renderLoginPage,
    renderAgentPage,
    renderStatusPage,
    renderStartingPage,
    renderSidecarsPage,
    renderModelsPage,
    checkUpstreamHealth
} = require('./lib/pages.js');
const {
    isSpaRoute,
    proxyWebRequest,
    handleWebSocketClientMessage,
    handleWebSocketUpstreamMessage,
    activeConversationModels
} = require('./lib/proxy.js');
const { defaultManager: modelsManager, maskApiKey } = require('./lib/models-manager.js');
const { createGoogleLoginManager } = require('./lib/google-login.js');
const { createAgentStatusManager } = require('./lib/agent-status.js');
const { getHubBootstrapToken } = require('./lib/hub-bootstrap.js');

const googleLoginManager = createGoogleLoginManager();
const agentStatus = createAgentStatusManager();

let TranslationProxy;
try {
    const tp = require('./translation-proxy.js');
    TranslationProxy = tp.TranslationProxy;
} catch (e) {
    try {
        const tp = require('/usr/local/bin/translation-proxy.js');
        TranslationProxy = tp.TranslationProxy;
    } catch (err) {
        console.error('[Proxy Gateway] Warning: translation-proxy module could not be loaded:', err.message);
    }
}

let sidecarManager;
try {
    sidecarManager = require('./sidecar-manager.js');
} catch (e) {
    try {
        sidecarManager = require('/usr/local/bin/sidecar-manager.js');
    } catch (err) {
        console.error('[Proxy Gateway] Warning: sidecar-manager module could not be loaded:', err.message);
    }
}

const TRANSLATION_PORT = (process.env.TRANSLATION_PORT && (LISTEN_PORT === 4400 || process.env.TRANSLATION_PORT !== '4405'))
    ? parseInt(process.env.TRANSLATION_PORT, 10)
    : (LISTEN_PORT === 4400 ? 4405 : (LISTEN_PORT > 0 ? LISTEN_PORT + 5 : 4405));

let TARGET_PORT = AGY_HUB_PORT;
if (sidecarManager && TARGET_PORT) {
    sidecarManager.setLsAddress(`127.0.0.1:${TARGET_PORT}`);
}

function setTargetPort(port) {
    const newPort = parseInt(port, 10);
    if (!newPort || newPort === TARGET_PORT) return;
    TARGET_PORT = newPort;
    console.log(`[Proxy Gateway] 🔗 Bridged port ${LISTEN_PORT} -> http://127.0.0.1:${TARGET_PORT}`);
    if (sidecarManager) {
        sidecarManager.setLsAddress(`127.0.0.1:${TARGET_PORT}`);
        sidecarManager.getCsrfToken().catch(() => {});
    }
}

function checkPortFile() {
    try {
        if (fs.existsSync(PORT_FILE)) {
            const content = fs.readFileSync(PORT_FILE, 'utf8').trim();
            const port = parseInt(content, 10);
            if (port && port !== TARGET_PORT) {
                setTargetPort(port);
            }
        }
    } catch (e) {}
}

function getClientIpFromContext(c, srv) {
    if (TRUST_PROXY && c.req.header('x-forwarded-for')) {
        return c.req.header('x-forwarded-for').split(',')[0].trim();
    }
    if (srv) {
        try {
            const ip = srv.requestIP(c.req.raw);
            if (ip && ip.address) {
                return ip.address.replace(/^::ffff:/, '');
            }
        } catch (e) {}
    }
    return '127.0.0.1';
}

const app = new Hono();

// Global middleware: Apply standard HTTP Security Headers (SEC-14)
app.use('*', async (c, next) => {
    await next();
    if (c.req.path.startsWith('/ide') || c.req.path.startsWith('/vscode-remote-resource')) {
        return; // Allow code-server to manage its own CSP, X-Frame-Options, and MIME policies
    }
    c.header('X-Content-Type-Options', 'nosniff');
    c.header('X-Frame-Options', 'SAMEORIGIN');
    c.header('Referrer-Policy', 'strict-origin-when-cross-origin');
    c.header('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
    c.header('Content-Security-Policy', "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com data:; img-src 'self' data: https:; connect-src 'self' ws: wss:; frame-ancestors 'self';");
    c.header('X-Accel-Buffering', 'no');
    const isHttps = c.req.header('x-forwarded-proto') === 'https';
    if (isHttps) {
        c.header('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
    }
});

// Favicon & app icon requests (ALWAYS UNAUTHENTICATED)
app.use('*', async (c, next) => {
    if (isFaviconRequest(c.req.path)) {
        const { contentType, data } = getFaviconAsset(c.req.path);
        return new Response(data, {
            status: 200,
            headers: {
                'Content-Type': contentType,
                'Content-Length': String(data.length),
                'Cache-Control': 'public, max-age=86400, must-revalidate',
                'X-Content-Type-Options': 'nosniff'
            }
        });
    }
    return next();
});

// Custom CSS stylesheet serving (ALWAYS UNAUTHENTICATED)
const CUSTOM_CSS_PATH = path.join(import.meta.dir || __dirname, 'custom.css');
app.get('/custom.css', (c) => {
    let cssData = '';
    try {
        if (fs.existsSync(CUSTOM_CSS_PATH)) {
            cssData = fs.readFileSync(CUSTOM_CSS_PATH, 'utf8');
        }
    } catch (e) {}
    return new Response(cssData, {
        status: 200,
        headers: {
            'Content-Type': 'text/css; charset=utf-8',
            'Cache-Control': 'no-cache, no-store, must-revalidate',
            'Pragma': 'no-cache',
            'Expires': '0',
            'X-Content-Type-Options': 'nosniff'
        }
    });
});

// /status health check endpoint (ALWAYS UNAUTHENTICATED)
async function handleStatus(c) {
    checkPortFile();
    const health = await checkUpstreamHealth(TARGET_PORT);
    const statusCode = health.up ? 200 : 503;
    const wantsJson = c.req.header('accept')?.includes('application/json') || c.req.query('format') === 'json';

    if (wantsJson) {
        return c.json({ status: health.up ? 'ok' : 'error' }, statusCode, {
            'Cache-Control': 'no-cache, no-store, must-revalidate'
        });
    }
    return c.html(renderStatusPage(health), statusCode, {
        'Cache-Control': 'no-cache, no-store, must-revalidate'
    });
}
app.get('/status', handleStatus);
app.get('/status/', handleStatus);

app.get('/agent', async (c) => {
    if (getAuthPassword() && !isAuthenticated(c)) {
        return c.redirect('/__auth/login?redirect=' + encodeURIComponent('/agent'), 302);
    }
    let state = 'unknown';
    try {
        state = await agentStatus.getStatus();
    } catch {}
    return c.html(renderAgentPage(state), 200, { 'Cache-Control': 'no-cache, no-store, must-revalidate' });
});

app.get('/__auth/agent/status', async (c) => {
    if (!isAuthenticated(c)) return c.json({ error: 'Unauthorized' }, 401);
    let state = 'unknown';
    try {
        state = await agentStatus.getStatus();
    } catch {}
    return c.json({ state, connected: state === 'connected' }, 200, { 'Cache-Control': 'no-store' });
});

// Logout (GET & POST)
function handleLogout(c) {
    const cookieHeader = c.req.header('cookie');
    const cookies = parseCookiesFromHeader(cookieHeader);
    if (cookies['antigravity_session']) {
        activeSessions.delete(cookies['antigravity_session']);
        persistSessions();
    }
    c.header('Set-Cookie', 'antigravity_session=; Path=/; Max-Age=0; HttpOnly; SameSite=Lax');
    return c.redirect(getAuthPassword() ? '/__auth/login' : '/', 302);
}
app.all('/__auth/logout', handleLogout);
app.all('/logout', handleLogout);

// Login GET
app.get('/__auth/login', async (c) => {
    if (!getAuthPassword() || isAuthenticated(c)) {
        return c.redirect('/', 302);
    }
    const redirectParam = c.req.query('redirect') || '';
    return c.html(await renderLoginPageWithStatus('', redirectParam), 200);
});
app.get('/login', (c) => {
    const redirectParam = c.req.query('redirect');
    return c.redirect('/__auth/login' + (redirectParam ? `?redirect=${encodeURIComponent(redirectParam)}` : ''), 302);
});

// Login POST
app.post('/__auth/login', async (c) => {
    const srv = c.env?.server;
    const clientIp = getClientIpFromContext(c, srv);
    const rateCheck = checkRateLimit(clientIp);

    if (!rateCheck.allowed) {
        return c.html(await renderLoginPageWithStatus(rateCheck.message), 429);
    }

    let bodyText = '';
    try {
        bodyText = await readRequestBody(c.req.raw, 16 * 1024);
    } catch (e) {
        if (e.message === 'Payload Too Large') {
            return c.text('Payload Too Large', 413);
        }
        return c.text('Bad Request', 400);
    }

    const params = new URLSearchParams(bodyText);
    const enteredPassword = params.get('password') || '';
    const currentPassword = getAuthPassword();

    if (currentPassword && safeCompare(enteredPassword, currentPassword)) {
        loginRateLimiter.delete(clientIp);

        const sessionToken = crypto.randomBytes(32).toString('hex');
        const now = Date.now();
        activeSessions.set(sessionToken, {
            createdAt: now,
            expiresAt: now + SESSION_TTL_MS
        });
        persistSessions();

        const isHttps = c.req.header('x-forwarded-proto') === 'https';
        const secureFlag = isHttps ? '; Secure' : '';

        const redirectTarget = params.get('redirect') || c.req.query('redirect') || '/?useWebSocket=true';
        const safeRedirect = (redirectTarget.startsWith('/') && !redirectTarget.startsWith('//'))
            ? redirectTarget
            : '/?useWebSocket=true';
        let finalRedirect = safeRedirect;
        let spaPath = '';
        try {
            spaPath = new URL(safeRedirect, 'http://gateway.local').pathname;
        } catch (error) {}
        if (isSpaRoute(spaPath)) {
            const bootstrapToken = await getHubBootstrapToken({ port: AGY_HUB_PORT });
            if (bootstrapToken) {
                finalRedirect = `${safeRedirect.split('#')[0]}#t=${encodeURIComponent(bootstrapToken)}`;
            }
        }

        c.header('Set-Cookie', `antigravity_session=${sessionToken}; Path=/; Max-Age=2592000; HttpOnly; SameSite=Lax${secureFlag}`);
        return c.redirect(finalRedirect, 302);
    } else {
        recordFailedAttempt(clientIp);
        const redirectTarget = params.get('redirect') || c.req.query('redirect') || '';
        return c.html(await renderLoginPageWithStatus('Incorrect password. Please try again.', redirectTarget), 401);
    }
});

async function renderLoginPageWithStatus(error, redirect) {
    // Google sign-in is a server-side agent connection, not a per-browser login.
    // Skip it when the CLI reports an active session; otherwise keep the old flow.
    let agentConnected = false;
    try {
        agentConnected = (await agentStatus.getStatus()) === 'connected';
    } catch {}
    return renderLoginPage(error, redirect, { agentConnected });
}

function isSameOriginRequest(c) {
    const origin = c.req.header('origin');
    if (!origin) return true;
    try {
        const originUrl = new URL(origin);
        const expectedHost = c.req.header('x-forwarded-host') || c.req.header('host');
        if (!expectedHost || originUrl.host !== expectedHost) return false;
        const forwardedProto = c.req.header('x-forwarded-proto')?.split(',')[0].trim();
        if (forwardedProto && originUrl.protocol !== `${forwardedProto}:`) return false;
        return originUrl.protocol === 'http:' || originUrl.protocol === 'https:';
    } catch (error) {
        return false;
    }
}

function validateGoogleLoginRequest(c, password) {
    const clientIp = getClientIpFromContext(c, c.env?.server);
    const rateCheck = checkRateLimit(clientIp);
    if (!rateCheck.allowed) {
        return c.json({ error: rateCheck.message }, 429, { 'Cache-Control': 'no-store' });
    }

    const currentPassword = getAuthPassword();
    if (currentPassword && !safeCompare(password, currentPassword)) {
        recordFailedAttempt(clientIp);
        return c.json({ error: 'Incorrect gateway password.' }, 401, { 'Cache-Control': 'no-store' });
    }
    loginRateLimiter.delete(clientIp);
    return null;
}

function authorizeGoogleRequest(c, password) {
    // A logged-in browser can reconnect the agent without re-entering the password.
    if (isAuthenticated(c)) return null;
    return validateGoogleLoginRequest(c, password);
}

async function readGoogleLoginBody(c) {
    if (!c.req.header('content-type')?.toLowerCase().includes('application/json')) {
        return { error: c.json({ error: 'Content-Type must be application/json.' }, 415) };
    }
    try {
        const body = await readJsonBody(c.req.raw, 16 * 1024);
        if (!body || typeof body !== 'object' || Array.isArray(body)) {
            return { error: c.json({ error: 'Request body must be a JSON object.' }, 400) };
        }
        return { body };
    } catch (error) {
        return { error: c.json({ error: error.message === 'Payload Too Large' ? error.message : 'Invalid JSON.' }, error.message === 'Payload Too Large' ? 413 : 400) };
    }
}

function rejectCrossOriginGoogleLogin(c) {
    if (isSameOriginRequest(c)) return null;
    return c.json({ error: 'Cross-origin Google sign-in requests are not allowed.' }, 403, { 'Cache-Control': 'no-store' });
}

app.post('/__auth/verify', async (c) => {
    const originError = rejectCrossOriginGoogleLogin(c);
    if (originError) return originError;
    const parsed = await readGoogleLoginBody(c);
    if (parsed.error) return parsed.error;
    if (!getAuthPassword()) {
        return c.json({ error: 'Gateway password is not configured.' }, 400, { 'Cache-Control': 'no-store' });
    }
    const authError = validateGoogleLoginRequest(c, parsed.body.password);
    if (authError) return authError;
    return c.json({ verified: true }, 200, { 'Cache-Control': 'no-store' });
});

app.post('/__auth/google/start', async (c) => {
    const originError = rejectCrossOriginGoogleLogin(c);
    if (originError) return originError;
    const parsed = await readGoogleLoginBody(c);
    if (parsed.error) return parsed.error;
    const authError = authorizeGoogleRequest(c, parsed.body.password);
    if (authError) return authError;

    try {
        const started = await googleLoginManager.start();
        return c.json(started, 200, { 'Cache-Control': 'no-store' });
    } catch (error) {
        return c.json({ error: error.message || 'Could not start Google sign-in.' }, 503, { 'Cache-Control': 'no-store' });
    }
});

app.post('/__auth/google/finish', async (c) => {
    const originError = rejectCrossOriginGoogleLogin(c);
    if (originError) return originError;
    const parsed = await readGoogleLoginBody(c);
    if (parsed.error) return parsed.error;
    const authError = authorizeGoogleRequest(c, parsed.body.password);
    if (authError) return authError;

    try {
        const outcome = await googleLoginManager.finish(parsed.body.handle, parsed.body.code);
        return c.json(outcome, 200, { 'Cache-Control': 'no-store' });
    } catch (error) {
        return c.json({ error: error.message || 'Could not complete Google sign-in.' }, 400, { 'Cache-Control': 'no-store' });
    }
});

app.post('/__auth/google/cancel', async (c) => {
    const originError = rejectCrossOriginGoogleLogin(c);
    if (originError) return originError;
    const parsed = await readGoogleLoginBody(c);
    if (parsed.error) return parsed.error;
    const authError = authorizeGoogleRequest(c, parsed.body.password);
    if (authError) return authError;

    await googleLoginManager.cancel(parsed.body.handle);
    return c.json({ cancelled: true }, 200, { 'Cache-Control': 'no-store' });
});

// Authentication guard for ALL other routes
app.use('*', async (c, next) => {
    if (!isAuthenticated(c)) {
        if (c.req.path.startsWith('/api/')) {
            return c.json({ error: 'Unauthorized. Please sign in.' }, 401);
        }
        const rawUrl = c.req.raw.url.replace(/^https?:\/\/[^/]+/, '');
        return c.html(await renderLoginPageWithStatus('', rawUrl), 200);
    }
    return next();
});

// UI routes
app.get('/sidecars', (c) => c.html(renderSidecarsPage(), 200, { 'Cache-Control': 'no-cache, no-store, must-revalidate' }));
app.get('/sidecars/', (c) => c.html(renderSidecarsPage(), 200, { 'Cache-Control': 'no-cache, no-store, must-revalidate' }));
app.get('/models', (c) => c.html(renderModelsPage(), 200, { 'Cache-Control': 'no-cache, no-store, must-revalidate' }));
app.get('/models/', (c) => c.html(renderModelsPage(), 200, { 'Cache-Control': 'no-cache, no-store, must-revalidate' }));

// REST: Projects
app.get('/api/projects', (c) => {
    const projects = sidecarManager ? sidecarManager.listProjects() : [];
    return c.json(projects);
});

// REST: Sidecars
app.get('/api/sidecars', (c) => {
    if (!sidecarManager) return c.json({ error: 'Sidecar manager subsystem not available.' }, 500);
    return c.json(sidecarManager.listSidecars());
});

app.post('/api/sidecars', async (c) => {
    if (!sidecarManager) return c.json({ error: 'Sidecar manager subsystem not available.' }, 500);
    try {
        const body = await readJsonBody(c.req.raw, 64 * 1024);
        const saved = await sidecarManager.saveSidecar(body);
        return c.json(saved);
    } catch (e) {
        return c.json({ error: e.message }, e.message === 'Payload Too Large' ? 413 : 400);
    }
});

app.post('/api/sidecars/:id/toggle', async (c) => {
    if (!sidecarManager) return c.json({ error: 'Sidecar manager subsystem not available.' }, 500);
    try {
        const id = c.req.param('id');
        const body = await readJsonBody(c.req.raw, 16 * 1024);
        const updated = await sidecarManager.toggleSidecar(id, body.enabled);
        return c.json(updated);
    } catch (e) {
        return c.json({ error: e.message }, e.message === 'Payload Too Large' ? 413 : 400);
    }
});

app.post('/api/sidecars/:id/run', async (c) => {
    if (!sidecarManager) return c.json({ error: 'Sidecar manager subsystem not available.' }, 500);
    try {
        const id = c.req.param('id');
        const result = await sidecarManager.triggerSidecar(id);
        return c.json(result);
    } catch (e) {
        return c.json({ error: e.message }, 400);
    }
});

app.get('/api/sidecars/:id/logs', (c) => {
    if (!sidecarManager) return c.json({ error: 'Sidecar manager subsystem not available.' }, 500);
    const id = c.req.param('id');
    const logs = sidecarManager.getLogs(id);
    return c.json({ logs });
});

app.delete('/api/sidecars/:id', async (c) => {
    if (!sidecarManager) return c.json({ error: 'Sidecar manager subsystem not available.' }, 500);
    try {
        const id = c.req.param('id');
        await sidecarManager.deleteSidecar(id);
        return c.json({ success: true });
    } catch (e) {
        return c.json({ error: e.message }, 400);
    }
});

app.get('/api/sidecars/:id', (c) => {
    if (!sidecarManager) return c.json({ error: 'Sidecar manager subsystem not available.' }, 500);
    const id = c.req.param('id');
    const s = sidecarManager.getSidecar(id);
    if (!s) return c.json({ error: 'Sidecar not found' }, 404);
    return c.json(s);
});

// REST: Models
app.get('/api/models', (c) => {
    if (!modelsManager) return c.json({ error: 'Models manager subsystem not available.' }, 500);
    return c.json(modelsManager.listProviders());
});

app.post('/api/models/test', async (c) => {
    if (!modelsManager) return c.json({ error: 'Models manager subsystem not available.' }, 500);
    try {
        const body = await readJsonBody(c.req.raw, 64 * 1024);
        const result = await modelsManager.testProvider(body);
        return c.json(result);
    } catch (e) {
        return c.json({ error: e.message }, e.message === 'Payload Too Large' ? 413 : 400);
    }
});

app.post('/api/models', async (c) => {
    if (!modelsManager) return c.json({ error: 'Models manager subsystem not available.' }, 500);
    try {
        const body = await readJsonBody(c.req.raw, 64 * 1024);
        const saved = modelsManager.saveProvider(body);
        ensureTranslationProxyStarted(true);
        return c.json({
            ...saved,
            apiKey: maskApiKey(saved.apiKey),
            hasKey: Boolean(saved.apiKey && saved.apiKey.trim().length > 0)
        });
    } catch (e) {
        return c.json({ error: e.message }, e.message === 'Payload Too Large' ? 413 : 400);
    }
});

app.delete('/api/models/:id', (c) => {
    if (!modelsManager) return c.json({ error: 'Models manager subsystem not available.' }, 500);
    try {
        const id = c.req.param('id');
        const deleted = modelsManager.deleteProvider(id);
        if (deleted) return c.json({ success: true });
        return c.json({ error: 'Provider not found' }, 404);
    } catch (e) {
        return c.json({ error: e.message }, 400);
    }
});

app.get('/api/models/:id', (c) => {
    if (!modelsManager) return c.json({ error: 'Models manager subsystem not available.' }, 500);
    const id = c.req.param('id');
    const p = modelsManager.getProvider(id);
    if (!p) return c.json({ error: 'Provider not found' }, 404);
    return c.json({
        ...p,
        apiKey: maskApiKey(p.apiKey),
        hasKey: Boolean(p.apiKey && p.apiKey.trim().length > 0)
    });
});

// Terminal routes
app.all('/terminal', (c) => {
    if (!ENABLE_TERMINAL) return c.text('Host Terminal is disabled (ENABLE_TERMINAL=false)', 404);
    return c.redirect('/terminal/', 302);
});

app.all('/terminal/*', (c) => {
    if (!ENABLE_TERMINAL) return c.text('Host Terminal is disabled (ENABLE_TERMINAL=false)', 404);
    const rawUrl = c.req.raw.url.replace(/^https?:\/\/[^/]+/, '');
    return proxyWebRequest(c, TERMINAL_PORT, rawUrl, { isTerminal: true });
});

// IDE routes
app.all('/ide', (c) => {
    if (!ENABLE_IDE) return c.text('Web IDE is disabled (ENABLE_IDE=false)', 404);
    return c.redirect('/ide/', 302);
});

app.all('/ide/*', (c) => {
    if (!ENABLE_IDE) return c.text('Web IDE is disabled (ENABLE_IDE=false)', 404);
    const rawUrl = c.req.raw.url.replace(/^https?:\/\/[^/]+/, '');
    const strippedPath = rawUrl.replace(/^\/ide/, '') || '/';
    return proxyWebRequest(c, IDE_PORT, strippedPath, { isIde: true });
});

// Root-level /vscode-remote-resource for code-server extensions and webviews
app.all('/vscode-remote-resource/*', (c) => {
    if (!ENABLE_IDE) return c.text('Web IDE is disabled (ENABLE_IDE=false)', 404);
    const rawUrl = c.req.raw.url.replace(/^https?:\/\/[^/]+/, '');
    return proxyWebRequest(c, IDE_PORT, rawUrl, { isIde: true });
});
app.all('/vscode-remote-resource', (c) => {
    if (!ENABLE_IDE) return c.text('Web IDE is disabled (ENABLE_IDE=false)', 404);
    const rawUrl = c.req.raw.url.replace(/^https?:\/\/[^/]+/, '');
    return proxyWebRequest(c, IDE_PORT, rawUrl, { isIde: true });
});

// SPA check & Upstream Antigravity Hub proxy
app.all('*', (c) => {
    const pathname = c.req.path;
    if (c.req.method === 'GET' && isSpaRoute(pathname)) {
        if (c.req.query('useWebSocket') !== 'true') {
            const url = new URL(c.req.raw.url);
            url.searchParams.set('useWebSocket', 'true');
            return c.redirect(url.pathname + url.search, 302);
        }
    }

    if (!TARGET_PORT) {
        return c.html(renderStartingPage(), 503);
    }

    const rawUrl = c.req.raw.url.replace(/^https?:\/\/[^/]+/, '');
    return proxyWebRequest(c, TARGET_PORT, rawUrl, {
        isUpstream: true,
        sidecarManager,
        modelsManager
    });
});

checkPortFile();

if (sidecarManager) {
    sidecarManager.init().catch(err => {
        console.error('[Proxy Gateway] Failed to initialize Sidecar Manager:', err);
    });
}

let translationProxy = null;
function ensureTranslationProxyStarted(forceOnEnabledModels = false) {
    if (translationProxy && translationProxy.isRunning) return;
    if (!TranslationProxy) return;

    const hasModels = Boolean(
        modelsManager &&
        typeof modelsManager.hasEnabledModels === 'function' &&
        modelsManager.hasEnabledModels()
    );
    const shouldStart = forceOnEnabledModels
        ? hasModels
        : isFeatureEnabled(process.env.ENABLE_TRANSLATION_PROXY, true);

    if (!shouldStart) return;

    if (!translationProxy) {
        translationProxy = new TranslationProxy({
            port: TRANSLATION_PORT,
            modelsManager,
            activeConversationModels
        });
    }
    translationProxy.start().catch(err => {
        console.error('[Proxy Gateway] Warning: Translation Proxy failed to start:', err.message);
    });
}

ensureTranslationProxyStarted(false);

const server = Bun.serve({
    port: LISTEN_PORT,
    hostname: '0.0.0.0',
    fetch(req, server) {
        if (req.headers.get('upgrade')?.toLowerCase() === 'websocket') {
            if (!isAuthenticated(req)) {
                return new Response('Unauthorized', { status: 401 });
            }

            const url = new URL(req.url);
            let wsTargetPort = TARGET_PORT;
            let wsTargetPath = url.pathname + url.search;

            if (url.pathname.startsWith('/terminal')) {
                if (!ENABLE_TERMINAL) {
                    return new Response('Host Terminal is disabled (ENABLE_TERMINAL=false)', { status: 404 });
                }
                wsTargetPort = TERMINAL_PORT;
            } else if (url.pathname.startsWith('/ide') || url.pathname.startsWith('/vscode-remote-resource') || url.searchParams.has('reconnectionToken')) {
                if (!ENABLE_IDE) {
                    return new Response('Web IDE is disabled (ENABLE_IDE=false)', { status: 404 });
                }
                wsTargetPort = IDE_PORT;
                wsTargetPath = wsTargetPath.replace(/^\/ide/, '') || '/';
            } else {
                if (!TARGET_PORT) {
                    return new Response('Service Unavailable', { status: 503 });
                }
                wsTargetPort = TARGET_PORT;
            }

            const safeWsPath = '/' + wsTargetPath.replace(/^\/+/, '');

            const success = server.upgrade(req, {
                data: {
                    wsTargetPort,
                    wsTargetPath: safeWsPath,
                    headers: Object.fromEntries(req.headers.entries())
                }
            });
            if (!success) {
                return new Response('WebSocket Upgrade Failed', { status: 400 });
            }
            return;
        }

        return app.fetch(req, { server });
    },
    websocket: {
        open(ws) {
            const { wsTargetPort, wsTargetPath, headers } = ws.data;
            const targetUrl = `ws://127.0.0.1:${wsTargetPort}${wsTargetPath}`;
            const upstreamHeaders = { ...headers };
            if (wsTargetPort === IDE_PORT) {
                const hostHeader = headers['x-forwarded-host'] || headers['host'] || `localhost:${IDE_PORT}`;
                const protoHeader = headers['x-forwarded-proto'] || 'http';
                upstreamHeaders['host'] = hostHeader;
                upstreamHeaders['x-forwarded-host'] = hostHeader;
                upstreamHeaders['x-forwarded-proto'] = protoHeader;
                upstreamHeaders['x-forwarded-prefix'] = '/ide';
                if (headers['origin']) {
                    upstreamHeaders['origin'] = headers['origin'];
                }
            } else {
                upstreamHeaders['host'] = `localhost:${wsTargetPort}`;
                upstreamHeaders['origin'] = `http://localhost:${wsTargetPort}`;
                if (upstreamHeaders['referer']) {
                    upstreamHeaders['referer'] = upstreamHeaders['referer'].replace(/^https?:\/\/[^/]+/, `http://localhost:${wsTargetPort}`);
                }
            }

            const isConnectWs = wsTargetPort === TARGET_PORT && typeof wsTargetPath === 'string' && wsTargetPath.startsWith('/connect-websocket');

            const subprotocols = headers['sec-websocket-protocol']
                ? headers['sec-websocket-protocol'].split(',').map(s => s.trim())
                : undefined;

            try {
                const upstreamWs = new WebSocket(targetUrl, {
                    headers: upstreamHeaders,
                    protocols: subprotocols
                });
                upstreamWs.binaryType = 'arraybuffer';
                ws.data.upstreamWs = upstreamWs;
                ws.data.pendingMessages = [];
                if (isConnectWs) {
                    ws.data.activeStreams = new Map();
                }

                upstreamWs.onopen = () => {
                    if (ws.data.pendingMessages && ws.data.pendingMessages.length > 0) {
                        for (const msg of ws.data.pendingMessages) {
                            upstreamWs.send(msg);
                        }
                        ws.data.pendingMessages = null;
                    }
                };

                upstreamWs.onmessage = (event) => {
                    try {
                        let dataToSend = event.data;
                        if (isConnectWs) {
                            dataToSend = handleWebSocketUpstreamMessage(ws, event, modelsManager);
                        }
                        ws.send(dataToSend);
                    } catch (e) {
                        try { ws.send(event.data); } catch (err) {}
                    }
                };

                upstreamWs.onclose = () => {
                    ws.data?.activeStreams?.clear();
                    try { ws.close(); } catch (e) {}
                };

                upstreamWs.onerror = () => {
                    ws.data?.activeStreams?.clear();
                    try { ws.close(); } catch (e) {}
                };
            } catch (err) {
                console.error('[WebSocket Bridge Error]', err.message);
                ws.close();
            }
        },
        message(ws, message) {
            let processedMessage = message;
            if (ws.data?.activeStreams) {
                processedMessage = handleWebSocketClientMessage(ws, message, modelsManager, activeConversationModels);
            }

            const upstreamWs = ws.data?.upstreamWs;
            if (upstreamWs && upstreamWs.readyState === WebSocket.OPEN) {
                upstreamWs.send(processedMessage);
            } else if (ws.data?.pendingMessages) {
                ws.data.pendingMessages.push(processedMessage);
            }
        },
        close(ws) {
            ws.data?.activeStreams?.clear();
            if (ws.data?.upstreamWs) {
                try { ws.data.upstreamWs.close(); } catch (e) {}
            }
        }
    }
});

console.log(`[Proxy Gateway] 🛡️  Listening on 0.0.0.0:${LISTEN_PORT} (Password Protection: ${getAuthPassword() ? 'ENABLED' : 'DISABLED'})`);

export {
    app,
    server,
    setTargetPort,
    checkPortFile
};
