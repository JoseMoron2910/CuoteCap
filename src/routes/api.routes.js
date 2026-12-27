// /api surface (doc 05 §3): the full data contract of phase 5 — session-
// protected JSON; `sameOrigin` guards every mutation and the write endpoints
// add their own rate limit (60/5 min per IP+user, doc 05 §1). The write day is
// ALWAYS the server's today: there is no date parameter anywhere in the API,
// so R4 (no writing into sealed days) holds by design.

import { Router } from 'express';
import { z } from 'zod';

import { config } from '../config.js';
import { appToday, clockFrom } from '../lib/tz.js';
import { parseOrThrow } from '../lib/validation.js';
import { createWriteRateLimit } from '../middleware/rateLimits.js';
import { requireAuth } from '../middleware/requireAuth.js';
import { sameOrigin } from '../middleware/sameOrigin.js';
import * as capsule from '../services/capsule.service.js';
import { getStats } from '../services/stats.service.js';

/**
 * PUT /api/today accepts ONLY { "body": string } (doc 05 §3, prompt-05 task 2).
 * `.strict()` turns any extra key into INVALID_INPUT — a hypothetical `date` is
 * rejected right here, so writing into a sealed day cannot even be attempted
 * through the API (R4 by construction, doc 03 §3). trim() runs before the
 * 1..PHRASE_MAX_CHARS check, and the trimmed text is what gets stored.
 */
export const putTodaySchema = z
  .object(
    {
      body: z
        .string({
          required_error: 'El campo "body" es obligatorio.',
          invalid_type_error: 'El campo "body" debe ser una cadena de texto.',
        })
        .trim()
        .min(1, 'La frase no puede estar vacía (mínimo 1 carácter tras trim).')
        .max(
          config.phraseMaxChars,
          `La frase supera el máximo de ${config.phraseMaxChars} caracteres.`,
        ),
    },
    {
      invalid_type_error: 'El cuerpo debe ser un objeto { "body": string }.',
    },
  )
  .strict('El cuerpo solo admite { "body": string }: la escritura es siempre sobre hoy.');

/**
 * :year of calendar/capsule — integer 2020–2100 (doc 05 §3: the UI only asks
 * for the active year; anything else → 422 INVALID_INPUT).
 */
export const yearParamSchema = z
  .coerce
  .number({
    invalid_type_error: 'El año debe ser un número entero entre 2020 y 2100.',
  })
  .int('El año debe ser un número entero entre 2020 y 2100.')
  .min(2020, 'El año debe estar entre 2020 y 2100.')
  .max(2100, 'El año debe estar entre 2020 y 2100.');

/**
 * The /api router. `db` and `clock` arrive from buildApp (doc 02 §3): the
 * clock feeds every "hoy" that the F3 services read, so tests can freeze or
 * script the day — the race test of prompt-05 drives it with a counter.
 */
export function createApiRouter({ db, clock = () => new Date(), writeRateLimit = createWriteRateLimit() }) {
  const router = Router();

  // deps.clock may arrive as a frozen Date (tests) or as a function (live by
  // default, scripted in the race tests): the same `now` convention the F3
  // services already speak. clockFrom normalizes both into a zero-arg read
  // shared by the handlers and the services.
  const now = clockFrom(clock);

  // Anti-CSRF: every mutation of /api must come from our own origin
  // (doc 05 §1). GETs pass through untouched by this middleware. It runs
  // BEFORE requireAuth, matching the pipeline of doc 02 §6.
  router.use(sameOrigin);

  // Destroy session → 204 (doc 05 §2). Requires an active session: 401 first.
  router.post('/auth/logout', requireAuth, (req, res, next) => {
    req.logout((logoutErr) => {
      if (logoutErr) {
        return next(logoutErr);
      }
      return req.session.destroy((destroyErr) => {
        if (destroyErr) {
          return next(destroyErr);
        }
        return res.status(204).end();
      });
    });
  });

  // GET /api/me (doc 05 §3): the exact F4 contract — user, today, serverNowUtc,
  // registeredOn (Madrid date of the UTC created_at, doc 03 §1) and maxChars —
  // now breathing the injectable clock like the rest of the API.
  router.get('/me', requireAuth, (req, res) => {
    const user = req.user;
    return res.json({
      user: {
        id: user.id,
        name: user.name,
        email: user.email,
        pictureUrl: user.picture_url,
      },
      today: appToday(now(), config.appTimezone),
      serverNowUtc: now().toISOString(),
      registeredOn: appToday(new Date(user.created_at), config.appTimezone),
      maxChars: config.phraseMaxChars,
    });
  });

  // GET /api/today (doc 05 §3): today is always legible by its owner, entry
  // included. Never speaks of any other day: the route reads no parameters.
  router.get('/today', requireAuth, (req, res) => {
    return res.json(capsule.getToday(db, req.user.id, now));
  });

  // PUT /api/today (doc 05 §3): implicit upsert over TODAY. zod first (only
  // { body }, 1..maxChars after trim), then the service writes inside a
  // BEGIN IMMEDIATE with its rollover re-verifications (DayRolledError → 409
  // through the errorHandler map). Writes are rate-limited 60/5 min IP+user.
  router.put('/today', requireAuth, writeRateLimit, (req, res) => {
    const { body } = parseOrThrow(putTodaySchema, req.body);
    return res.json(capsule.upsertToday(db, req.user.id, body, now)); // 200 { date, entry }
  });

  // DELETE /api/today (doc 05 §3): { deleted: true | false }, today only, with
  // the same rollover guard so a raced delete cannot open yesterday's hole.
  router.delete('/today', requireAuth, writeRateLimit, (req, res) => {
    return res.json(capsule.deleteToday(db, req.user.id, now));
  });

  // GET /api/calendar/:year (doc 05 §3): completedDays and nothing else —
  // bodies are structurally absent (R3 blindada en API, doc 03 §4).
  router.get('/calendar/:year', requireAuth, (req, res) => {
    const year = parseOrThrow(yearParamSchema, req.params.year);
    return res.json(capsule.getCalendar(db, req.user.id, year, now));
  });

  // GET /api/capsule/:year (doc 05 §3): a sealed year raises SealedError →
  // 403 CAPSULE_SEALED (the errorHandler map); an open one lists entries asc.
  router.get('/capsule/:year', requireAuth, (req, res) => {
    const year = parseOrThrow(yearParamSchema, req.params.year);
    return res.json(capsule.listCapsule(db, req.user.id, year, now));
  });

  // GET /api/stats (doc 05 §3): the exact definitions of doc 03 §5.
  router.get('/stats', requireAuth, (req, res) => {
    return res.json(getStats(db, req.user.id, now));
  });

  return router;
}