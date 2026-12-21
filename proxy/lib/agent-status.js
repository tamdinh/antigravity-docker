'use strict';

const { spawn } = require('node:child_process');

const DEFAULT_TIMEOUT_MS = 3000;
const DEFAULT_TTL_MS = 30_000;
const DEFAULT_UNKNOWN_TTL_MS = 5_000;

// `agy login --status` exits 0 when signed in and 1 when not; anything else is unknown.

function createAgentStatusManager(options = {}) {
    const command = options.command || process.env.AGY_CLI_BIN || 'agy';
    const baseArgs = options.args || [];
    const statusArgs = options.statusArgs || ['login', '--status'];
    const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
    const ttlMs = options.ttlMs ?? DEFAULT_TTL_MS;
    const unknownTtlMs = options.unknownTtlMs ?? DEFAULT_UNKNOWN_TTL_MS;
    const env = options.env || process.env;
    const childEnv = { ...env };
    delete childEnv.AUTH_PASSWORD;
    delete childEnv.AUTH_PASSWORD_FILE;

    let cached = { state: 'unknown', expiresAt: 0 };
    let inFlight = null;

    function probe() {
        return new Promise((resolve) => {
            let child;
            try {
                child = spawn(command, [...baseArgs, ...statusArgs], {
                    env: childEnv,
                    stdio: ['ignore', 'ignore', 'ignore']
                });
            } catch {
                resolve('unknown');
                return;
            }

            let settled = false;
            const finish = (state) => {
                if (settled) return;
                settled = true;
                clearTimeout(timer);
                resolve(state);
            };

            const timer = setTimeout(() => {
                try { child.kill('SIGKILL'); } catch {}
                finish('unknown');
            }, timeoutMs);

            child.once('error', () => finish('unknown'));
            child.once('close', (code) => {
                if (code === 0) finish('connected');
                else if (code === 1) finish('disconnected');
                else finish('unknown');
            });
        });
    }

    async function refresh() {
        let state = 'unknown';
        try {
            state = await probe();
        } catch {
            state = 'unknown';
        }
        cached = {
            state,
            expiresAt: Date.now() + (state === 'unknown' ? unknownTtlMs : ttlMs)
        };
        return state;
    }

    async function getStatus() {
        if (Date.now() < cached.expiresAt) return cached.state;
        if (inFlight) return inFlight;
        inFlight = refresh().finally(() => {
            inFlight = null;
        });
        return inFlight;
    }

    return { getStatus, refresh, probe };
}

module.exports = { createAgentStatusManager };