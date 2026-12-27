// Site shell (prompt-06 task 1): HTML routes + static assets. '/' and
// '/capsule/:year' answer the VERY SAME public/index.html — the client picks
// the view (landing, main screen or capsule) from location.pathname and the
// /api/me outcome (doc 06 §2). No SSR, no session logic here: the landing is
// public and the data surface still lives under /api.

import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express, { Router } from 'express';

// <repo>/public — two levels above this file (src/routes).
const PUBLIC_DIR = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../../public',
);

// The shell is only served for 4-digit years; anything else falls through to
// the unified 404 JSON contract (notFound), like any other unknown route.
const CAPSULE_YEAR = /^\d{4}$/;

function sendShell(_req, res) {
  // Always revalidate the shell: a deploy must become visible at once.
  res.setHeader('Cache-Control', 'no-cache');
  res.sendFile(path.join(PUBLIC_DIR, 'index.html'), { cacheControl: false });
}

/** HTML + statics router: assets first, then the two shell routes. */
export function createSiteRouter() {
  const router = Router();

  // Statics from public/ (styles.css, app.js and its ES modules). index:false:
  // the root is decided by the GET / route below, never by the directory.
  router.use(express.static(PUBLIC_DIR, { index: false, extensions: [] }));

  router.get('/', sendShell);

  router.get('/capsule/:year', (req, res, next) => {
    if (!CAPSULE_YEAR.test(req.params.year)) {
      return next(); // '/capsule/20x7' & friends: 404 of the error contract
    }
    return sendShell(req, res);
  });

  return router;
}