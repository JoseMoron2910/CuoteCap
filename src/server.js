import { createApp } from './app.js';
import { config } from './config.js';
import { getDb } from './db/client.js';
import { runMigrations } from './db/migrate.js';
import { appToday } from './lib/tz.js';

// Doc 04 §4: in development, migrations are applied from the startup itself
// (`npm run migrate` is idempotent, so calling it on every boot is safe and
// documented in the README). Production applies them explicitly at deploy
// time (doc 07), never implicitly at boot.
if (config.nodeEnv === 'development') {
  const applied = runMigrations(getDb());
  if (applied.length > 0) {
    console.log(JSON.stringify({ event: 'db.migrations_applied', migrations: applied }));
  }
}

// The real wiring: production db + data/sessions.sqlite + contractual
// rate limits. Tests build their own isolated instances with createApp.
const app = createApp();

// Never open the listening socket when running under the test runner:
// tests exercise the app directly through supertest.
if (config.nodeEnv !== 'test') {
  app.listen(config.port, '127.0.0.1', () => {
    // Structured single-line log (doc 02 §7): journald-friendly.
    console.log(
      JSON.stringify({
        event: 'server.listening',
        url: `http://127.0.0.1:${config.port}`,
        port: config.port,
        today: appToday(new Date(), config.appTimezone),
        timezone: config.appTimezone,
        nodeEnv: config.nodeEnv,
      }),
    );
  });
}
