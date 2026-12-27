import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

// Fixture that just loads src/config.js with the child process' environment
// (see tests/fixtures/load-config.mjs).
const FIXTURE = fileURLToPath(new URL('./fixtures/load-config.mjs', import.meta.url));

// Windows needs SystemRoot for a healthy child process; it is not app config.
const BASE_ENV = process.platform === 'win32' ? { SystemRoot: process.env.SystemRoot } : {};

// The fixture runs from an empty temp dir, so dotenv finds no .env file:
// the environment comes exclusively from what each test passes in.
function runConfig(envVars) {
  const cwd = mkdtempSync(join(tmpdir(), 'cuotecap-config-'));
  try {
    return spawnSync(process.execPath, [FIXTURE], {
      cwd,
      env: { ...BASE_ENV, ...envVars },
      encoding: 'utf8',
    });
  } finally {
    rmSync(cwd, { recursive: true, force: true });
  }
}

function without(vars, key) {
  const copy = { ...vars };
  delete copy[key];
  return copy;
}

const VALID = {
  NODE_ENV: 'development',
  BASE_URL: 'http://127.0.0.1:3210',
  APP_TIMEZONE: 'Europe/Madrid',
  SESSION_SECRET: 'x'.repeat(40),
  GOOGLE_CLIENT_ID: 'test-client-id.apps.googleusercontent.com',
  GOOGLE_CLIENT_SECRET: 'test-client-secret',
};

test('no .env and no variables → captured abort with a readable message', () => {
  const res = runConfig({});
  assert.notEqual(res.status, 0); // aborted, test runner itself is unaffected
  assert.match(res.stderr, /BASE_URL|SESSION_SECRET|APP_TIMEZONE/);
  assert.equal(res.stdout, '');
});

test('missing SESSION_SECRET → abort mentioning the variable', () => {
  const res = runConfig(without(VALID, 'SESSION_SECRET'));
  assert.notEqual(res.status, 0);
  assert.match(res.stderr, /SESSION_SECRET/);
});

test('short SESSION_SECRET → abort outside test env', () => {
  const res = runConfig({ ...VALID, SESSION_SECRET: 'demasiado-corto' });
  assert.notEqual(res.status, 0);
  assert.match(res.stderr, /SESSION_SECRET/);
  assert.match(res.stderr, /32/);
});

test('missing GOOGLE_CLIENT_ID → abort mentioning the variable', () => {
  const res = runConfig(without(VALID, 'GOOGLE_CLIENT_ID'));
  assert.notEqual(res.status, 0);
  assert.match(res.stderr, /GOOGLE_CLIENT_ID/);
});

test('invalid APP_TIMEZONE → abort mentioning the variable', () => {
  const res = runConfig({ ...VALID, APP_TIMEZONE: 'Mars/Olympus' });
  assert.notEqual(res.status, 0);
  assert.match(res.stderr, /APP_TIMEZONE/);
});

test('invalid BASE_URL → abort mentioning the variable', () => {
  const res = runConfig({ ...VALID, BASE_URL: 'esto-no-es-una-url' });
  assert.notEqual(res.status, 0);
  assert.match(res.stderr, /BASE_URL/);
});

test('valid environment → config loads with documented defaults', () => {
  const res = runConfig(VALID);
  assert.equal(res.status, 0);
  const cfg = JSON.parse(res.stdout);
  assert.equal(cfg.nodeEnv, 'development');
  assert.equal(cfg.port, 3210);
  assert.equal(cfg.baseUrl, 'http://127.0.0.1:3210');
  assert.equal(cfg.appTimezone, 'Europe/Madrid');
  assert.equal(cfg.phraseMaxChars, 500);
});

test('test env waives the 32-char SESSION_SECRET rule', () => {
  const res = runConfig({
    ...VALID,
    NODE_ENV: 'test',
    SESSION_SECRET: 'test-secret',
  });
  assert.equal(res.status, 0);
});
