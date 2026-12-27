import { app } from './app.js';
import { config } from './config.js';
import { appToday } from './lib/tz.js';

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
