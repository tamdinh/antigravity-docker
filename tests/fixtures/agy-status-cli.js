'use strict';

const fs = require('node:fs');

const args = process.argv.slice(2);
if (args[0] === 'login' && args[1] === '--status') {
    if (process.env.AGY_STATUS_NO_PASSWORD && process.env.AUTH_PASSWORD) process.exit(3);

    const counter = process.env.AGY_STATUS_COUNTER;
    if (counter) fs.appendFileSync(counter, '1');

    const mode = process.env.AGY_STATUS_MODE || 'disconnected';
    if (mode === 'connected') process.exit(0);
    if (mode === 'slow') {
        setTimeout(() => process.exit(0), 5000);
        return;
    }
    if (mode === 'error') process.exit(2);
    process.exit(1);
}

process.exit(0);