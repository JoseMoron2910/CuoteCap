// Test fixture: spawned by tests/routes/auth.test.js with NODE_ENV=production.
// Boots the app fully isolated (:memory: db and :memory: sessions) and GETs
// /auth/dev-login: in production it must not exist → 404 of the unified
// contract (prompt-04 acceptance). Prints { status, code } as JSON.

import request from 'supertest';

const { createApp } = await import('../../src/app.js');
const { createTestDb } = await import('../../src/db/client.js');

const app = createApp({ db: createTestDb(), sessionsPath: ':memory:' });
const res = await request(app).get('/auth/dev-login');

console.log(JSON.stringify({ status: res.status, code: res.body?.error?.code }));
process.exit(0); // nothing to wait for: report and end the child immediately
