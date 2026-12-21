'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { getAuthPassword, TRUST_PROXY } = require('./config');

// In-Memory Session Store: Map<sessionToken, { createdAt: number, expiresAt: number }>
const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000; // 30 days
const activeSessions = new Map();
const SESSION_FILE = process.env.GATEWAY_SESSION_FILE
    || path.join(process.env.HOME || '/home/developer', '.gemini', 'gateway-sessions.json');

function persistSessions() {
    const sessions = {};
    const now = Date.now();
    for (const [token, session] of activeSessions.entries()) {
        if (session.expiresAt > now) {
            sessions[token] = { createdAt: session.createdAt, expiresAt: session.expiresAt };
        }
    }

    const temporary = `${SESSION_FILE}.${process.pid}.tmp`;
    try {
        fs.mkdirSync(path.dirname(SESSION_FILE), { recursive: true, mode: 0o700 });
        fs.writeFileSync(temporary, JSON.stringify({ version: 1, sessions }, null, 2), { mode: 0o600 });
        fs.chmodSync(temporary, 0o600);
        fs.renameSync(temporary, SESSION_FILE);
    } catch (error) {
        console.warn(`[Session] Could not persist sessions: ${error.message}`);
    }
}

function loadSessions() {
    let raw;
    try {
        raw = fs.readFileSync(SESSION_FILE, 'utf8');
    } catch (error) {
        if (error.code !== 'ENOENT') console.warn(`[Session] Could not read sessions: ${error.message}`);
        return;
    }

    try {
        const data = JSON.parse(raw);
        const now = Date.now();
        for (const [token, session] of Object.entries(data?.sessions || {})) {
            if (session && Number.isFinite(session.expiresAt) && session.expiresAt > now) {
                activeSessions.set(token, {
                    createdAt: session.createdAt || now,
                    expiresAt: session.expiresAt
                });
            }
        }
    } catch (error) {
        console.warn(`[Session] Discarding invalid session file: ${error.message}`);
    }
}

loadSessions();

// Rate Limiter Store for login attempts: Map<ip, { attempts: number, resetTime: number, lockUntil: number }>
const loginRateLimiter = new Map();
const MAX_LOGIN_ATTEMPTS = 5;
const RATE_LIMIT_WINDOW_MS = 60 * 1000; // 1 minute
const LOCKOUT_DURATION_MS = 5 * 60 * 1000; // 5 minutes

// Clean up expired sessions and rate limits periodically
setInterval(() => {
    const now = Date.now();
    for (const [token, session] of activeSessions.entries()) {
        if (session.expiresAt <= now) activeSessions.delete(token);
    }
    for (const [ip, record] of loginRateLimiter.entries()) {
        if (record.resetTime <= now && record.lockUntil <= now) loginRateLimiter.delete(ip);
    }
}, 60 * 1000);

// Check rate limit status for login
function checkRateLimit(ip) {
    const now = Date.now();
    let record = loginRateLimiter.get(ip);
    if (!record) {
        record = { attempts: 0, resetTime: now + RATE_LIMIT_WINDOW_MS, lockUntil: 0 };
        loginRateLimiter.set(ip, record);
    }
    if (record.lockUntil > now) {
        const remainingSeconds = Math.ceil((record.lockUntil - now) / 1000);
        return { allowed: false, message: `Too many failed attempts. Locked out for ${remainingSeconds} seconds.` };
    }
    if (record.resetTime <= now) {
        record.attempts = 0;
        record.resetTime = now + RATE_LIMIT_WINDOW_MS;
    }
    return { allowed: true, record };
}

// Record a failed login attempt
function recordFailedAttempt(ip) {
    const record = loginRateLimiter.get(ip);
    if (record) {
        record.attempts += 1;
        if (record.attempts >= MAX_LOGIN_ATTEMPTS) {
            record.lockUntil = Date.now() + LOCKOUT_DURATION_MS;
        }
    }
}

// Parse cookies from header string safely
function parseCookiesFromHeader(cookieHeader) {
    const list = {};
    if (!cookieHeader || typeof cookieHeader !== 'string') return list;

    cookieHeader.split(';').forEach(cookie => {
        let [name, ...rest] = cookie.split('=');
        name = name?.trim();
        if (!name) return;
        const value = rest.join('=').trim();
        try {
            list[name] = decodeURIComponent(value);
        } catch {
            list[name] = value;
        }
    });
    return list;
}

// Check if token or session is valid
function isTokenValid(token) {
    if (!getAuthPassword()) return true;
    if (!token) return false;
    const session = activeSessions.get(token);
    if (!session) return false;
    if (session.expiresAt <= Date.now()) {
        activeSessions.delete(token);
        return false;
    }
    return true;
}

// Check if request, context, or cookie header is authenticated
function isAuthenticated(reqOrHeader) {
    if (!getAuthPassword()) return true; // No password configured -> open access
    if (!reqOrHeader) return false;

    let cookieHeader = null;
    if (typeof reqOrHeader === 'string') {
        cookieHeader = reqOrHeader;
    } else if (reqOrHeader.req && typeof reqOrHeader.req.header === 'function') {
        cookieHeader = reqOrHeader.req.header('cookie');
    } else if (reqOrHeader.headers) {
        cookieHeader = typeof reqOrHeader.headers.get === 'function'
            ? reqOrHeader.headers.get('cookie')
            : reqOrHeader.headers.cookie;
    }

    const cookies = parseCookiesFromHeader(cookieHeader);
    const token = cookies['antigravity_session'];
    return isTokenValid(token);
}

module.exports = {
    SESSION_TTL_MS,
    activeSessions,
    loginRateLimiter,
    checkRateLimit,
    recordFailedAttempt,
    parseCookiesFromHeader,
    isAuthenticated,
    persistSessions,
};
