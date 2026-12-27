// /auth surface (doc 05 §2): Google OAuth 2.0 via passport + a development-only
// login. These routes speak HTML redirects, not JSON — the JSON API contract
// lives under /api. Wiring decisions (prompt-04 task 1):
//  - credentials from config, callbackURL under BASE_URL, scopes at authenticate;
//  - session-backed `state`: passport-oauth2 only generates one when the
//    strategy is built with `state: true` (doc 05 §2: "state automático");
//  - serialize by user.id, deserialize with users.repo.findById (doc 04 §5).

import { Router } from 'express';
import passport from 'passport';
import { Strategy as GoogleStrategy } from 'passport-google-oauth20';

import { config } from '../config.js';
import * as usersRepo from '../db/repos/users.repo.js';

// The dev account: /auth/dev-login logs in AS this very user — creating it
// when missing — so the UI (F6) and the e2e never need Google. The sub string
// is deliberately not Google-shaped and can never collide with a real subject.
// seed:dev (doc 04 §7) seeds entries for the SAME account (same google_sub).
export const DEV_LOGIN_PROFILE = Object.freeze({
  google_sub: 'dev-local',
  email: 'dev@cuotecap.local',
  name: 'Dev CuoteCap',
  picture_url: null,
});

/**
 * Normalized Google profile (passport shape) → users.repo upsert shape
 * (doc 04 §5). google_sub is the stable key — never the email; a profile
 * without photos or displayName must not break the upsert.
 */
export function mapGoogleProfile(profile) {
  return {
    google_sub: profile.id,
    email: profile.emails?.[0]?.value ?? profile._json?.email,
    name: profile.displayName || profile._json?.name || 'Usuario de Google',
    picture_url: profile.photos?.[0]?.value ?? null,
  };
}

/**
 * Verify callback of the Google strategy (prompt-04 task 1): upserts the user
 * through the repo (already covered by the F2 tests) and hands the fresh row
 * to passport. Exported so tests can drive it with fake profiles; here only
 * the wiring is new.
 */
export function googleVerify(db) {
  return (_accessToken, _refreshToken, profile, done) => {
    try {
      const user = usersRepo.upsertFromGoogle(db, mapGoogleProfile(profile));
      return done(null, user);
    } catch (err) {
      return done(err);
    }
  };
}

/** Google strategy instance bound to `db`'s verify callback. */
export function createGoogleStrategy(db) {
  return new GoogleStrategy(
    {
      clientID: config.googleClientId,
      clientSecret: config.googleClientSecret,
      callbackURL: `${config.baseUrl}/auth/google/callback`,
      state: true, // auto state, stored in the session by passport-oauth2
    },
    googleVerify(db),
  );
}

/**
 * A per-app passport Authenticator bound to `db`. createApp builds one per
 * instance: tests run several isolated apps (own :memory: db), and a shared
 * passport singleton would leak users between them.
 */
export function configurePassport(db) {
  const authenticator = new passport.Authenticator();
  authenticator.use(createGoogleStrategy(db));
  authenticator.serializeUser((user, done) => {
    try {
      return done(null, user.id); // the session stores the numeric id only
    } catch (err) {
      return done(err);
    }
  });
  authenticator.deserializeUser((id, done) => {
    try {
      // A session whose user row is gone (db reset) logs itself out.
      return done(null, usersRepo.findById(db, id) || false);
    } catch (err) {
      return done(err);
    }
  });
  return authenticator;
}

/**
 * Router of the /auth surface. `authenticator` must be the same instance the
 * app mounted with initialize()/session() so req.login() reaches the right
 * serialize/deserialize pair.
 */
export function createAuthRouter({ db, authenticator }) {
  const router = Router();

  // /auth/google → 302 to Google's consent screen (doc 05 §2).
  router.get(
    '/google',
    authenticator.authenticate('google', { scope: ['openid', 'email', 'profile'] }),
  );

  // /auth/google/callback → upsert + login → 303 /; failure → 303 /?auth=failed.
  // Custom callback instead of failureRedirect so BOTH redirects honor the
  // contracted 303 (passport's failureRedirect would answer 302).
  router.get('/google/callback', (req, res, next) => {
    authenticator.authenticate('google', (err, user) => {
      if (err) {
        return next(err); // → 500 INTERNAL, never a broken page
      }
      if (!user) {
        return res.redirect(303, '/?auth=failed');
      }
      return req.login(user, (loginErr) => {
        if (loginErr) {
          return next(loginErr);
        }
        return res.redirect(303, '/');
      });
    })(req, res, next);
  });

  // Development login (prompt-04 task 6): only when NODE_ENV !== 'production'.
  // In production next() falls through to the notFound middleware → 404 of
  // the unified contract.
  router.get('/dev-login', (req, res, next) => {
    if (config.nodeEnv === 'production') {
      return next();
    }
    // Idempotent: logs in as the seeded dev user or creates it (same account
    // as npm run seed:dev, which now uses the same google_sub).
    const user = usersRepo.upsertFromGoogle(db, DEV_LOGIN_PROFILE);
    return req.login(user, (err) => {
      if (err) {
        return next(err);
      }
      return res.redirect(303, '/');
    });
  });

  return router;
}