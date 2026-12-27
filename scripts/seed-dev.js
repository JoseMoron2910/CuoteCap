// Development seed (doc 04 §7): fake user + 30 alternating completed days so
// the calendar and the streaks have data to render. Only runs with
// NODE_ENV=development. Re-running is safe: existing rows are left untouched.

import { config } from '../src/config.js';
import { getDb } from '../src/db/client.js';
import { runMigrations } from '../src/db/migrate.js';
import { appToday } from '../src/lib/tz.js';
import { upsertFromGoogle } from '../src/db/repos/users.repo.js';
import {
  completedDates,
  distinctYears,
  exists,
  upsertToday,
} from '../src/db/repos/entries.repo.js';

const SEED_ENTRIES = 30; // alternating days => spans roughly the last 60 days

function minusDaysIso(isoDate, days) {
  const utc = new Date(`${isoDate}T00:00:00.000Z`);
  utc.setUTCDate(utc.getUTCDate() - days);
  return utc.toISOString().slice(0, 10);
}

function main() {
  if (config.nodeEnv !== 'development') {
    console.error('[seed] Solo en desarrollo: NODE_ENV debe ser "development".');
    process.exit(1);
  }

  const db = getDb();
  runMigrations(db); // idempotent: a fresh clone goes straight from zero to seeded.

  // Same google_sub as /auth/dev-login (F4): one and the same dev account,
  // so logging in without Google picks up the seeded entries.
  const user = upsertFromGoogle(db, {
    google_sub: 'dev-local',
    email: 'dev@cuotecap.local',
    name: 'Dev CuoteCap',
    picture_url: null,
  });

  const today = appToday(new Date(), config.appTimezone);
  let created = 0;
  let alreadyThere = 0;
  for (let i = 0; i < SEED_ENTRIES; i++) {
    const date = minusDaysIso(today, i * 2);
    if (exists(db, user.id, date)) {
      alreadyThere += 1; // re-run: keep existing rows intact (edit_count stays honest)
      continue;
    }
    upsertToday(
      db,
      user.id,
      date,
      `Frase de desarrollo para el ${date} (entrada sembrada ${i + 1} de ${SEED_ENTRIES}).`,
    );
    created += 1;
  }

  const total = distinctYears(db, user.id).reduce(
    (sum, year) => sum + completedDates(db, user.id, year).length,
    0,
  );
  const firstDate = minusDaysIso(today, (SEED_ENTRIES - 1) * 2);

  console.log(`[seed] usuario: ${user.email} (id=${user.id})`);
  console.log(`[seed] entradas nuevas: ${created}; ya existentes no tocadas: ${alreadyThere}`);
  console.log(`[seed] rango sembrado: ${firstDate} ... ${today} (dias alternos)`);
  console.log(`[seed] total de entradas de ${user.email}: ${total}`);
  db.close();
}

main();