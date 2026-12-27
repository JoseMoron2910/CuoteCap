// capsule.service.js — day-window rules (doc 03 §3–§4). Every function takes
// the db handle first (tests inject their in-memory database, same as repos)
// and a `now` instant: a Date freezes the story, a function is a live clock
// (needed for rollover tests and production re-verification), and the
// default reads the wall clock on every call.

import { config } from '../config.js';
import { appToday, clockFrom } from '../lib/tz.js';
import { DayRolledError, SealedError } from '../lib/errors.js';
import * as entriesRepo from '../db/repos/entries.repo.js';
import * as usersRepo from '../db/repos/users.repo.js';

// doc 05 §3 entry shape (GET/PUT /api/today and open capsules):
// { body, updatedAt, editCount } — or null when the day has no phrase yet.
function mapEntry(row) {
  if (!row) {
    return null;
  }
  return { body: row.body, updatedAt: row.updated_at, editCount: row.edit_count };
}

/** Today is always legible by its owner, entry included (doc 03 §3, doc 05 §3). */
export function getToday(db, userId, now = new Date(), tz = config.appTimezone) {
  const date = appToday(clockFrom(now)(), tz);
  return { date, entry: mapEntry(entriesRepo.getByDate(db, userId, date)) };
}

/**
 * Creates or rewrites today's entry (doc 02 §6, doc 03 §3). `today` is
 * computed INSIDE the BEGIN IMMEDIATE transaction; if the day rolls between
 * the write and the in-transaction re-check the whole thing rolls back and
 * DayRolledError propagates (F5 turns it into 409). A final re-check after
 * the commit (prompt-03) covers a rollover that straddles the commit itself.
 */
export function upsertToday(db, userId, body, now = () => new Date(), tz = config.appTimezone) {
  const clock = clockFrom(now);
  const write = db.transaction(() => {
    const writtenAt = clock(); // read #1 — inside BEGIN IMMEDIATE
    const date = appToday(writtenAt, tz);
    const row = entriesRepo.upsertWithinTransaction(
      db,
      userId,
      date,
      body,
      writtenAt.toISOString(),
    );
    if (appToday(clock(), tz) !== date) {
      // doc 03 §3: raced midnight inside the tx → rollback + 409.
      throw new DayRolledError(date);
    }
    return { date, row };
  });
  const { date, row } = write.immediate();
  if (appToday(clock(), tz) !== date) {
    // Rare: midnight fell exactly on the commit. The client must re-save.
    throw new DayRolledError(date);
  }
  return { date, entry: mapEntry(row) };
}

/**
 * Deletes today's entry (doc 03 §3). Same rollover guard as upsertToday: a
 * delete racing midnight must NOT open a hole in yesterday, so on rollover
 * the transaction rolls back and DayRolledError propagates instead.
 */
export function deleteToday(db, userId, now = () => new Date(), tz = config.appTimezone) {
  const clock = clockFrom(now);
  const remove = db.transaction(() => {
    const date = appToday(clock(), tz);
    const deleted = entriesRepo.deleteByDate(db, userId, date);
    if (appToday(clock(), tz) !== date) {
      throw new DayRolledError(date);
    }
    return { date, deleted };
  });
  const { date, deleted } = remove.immediate();
  if (appToday(clock(), tz) !== date) {
    throw new DayRolledError(date);
  }
  return { deleted };
}

/**
 * 'sealed' while `year` is the active year or later, 'open' once the capsule
 * belongs to a past year (doc 03 §4). Pure function of (year, now).
 */
export function capsuleState(year, now = new Date(), tz = config.appTimezone) {
  const activeYear = Number(appToday(clockFrom(now)(), tz).slice(0, 4));
  return year >= activeYear ? 'sealed' : 'open';
}

/**
 * All entries of an already-open capsule, ascending (doc 03 §4, doc 05 §3).
 * Sealed years — current or future — raise SealedError even for the owner
 * and even when entries exist: their bodies never leave the domain layer.
 */
export function listCapsule(db, userId, year, now = new Date(), tz = config.appTimezone) {
  if (capsuleState(year, now, tz) !== 'open') {
    throw new SealedError(year);
  }
  const entries = entriesRepo.listYear(db, userId, year).map((row) => ({
    date: row.entry_date,
    body: row.body,
    editCount: row.edit_count,
    updatedAt: row.updated_at,
  }));
  return { year, entries };
}

/**
 * Calendar of one year (doc 05 §3, doc 03 §4): its completed dates — and
 * nothing else. Bodies are structurally ABSENT from the calendar, so the
 * sealing (R3) survives even frontend bugs: the API cannot leak what it does
 * not carry. `year` arrives validated (2020–2100, in the route) as a number;
 * every query stays scoped by user_id (doc 04 §6).
 */
export function getCalendar(db, userId, year, now = new Date(), tz = config.appTimezone) {
  const at = clockFrom(now)();
  const user = usersRepo.findById(db, userId);
  return {
    year,
    today: appToday(at, tz),
    registeredOn: user ? appToday(new Date(user.created_at), tz) : null,
    completedDays: entriesRepo.completedDates(db, userId, year),
  };
}