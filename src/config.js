import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import dotenv from 'dotenv';
import { z } from 'zod';

// The only place in the codebase that reads .env (doc 02 §5).
dotenv.config();

// Intl signals an invalid zone by throwing; probe it instead.
function isValidTimeZone(timeZone) {
  try {
    new Intl.DateTimeFormat('en-CA', { timeZone });
    return true;
  } catch {
    return false;
  }
}

const schema = z
  .object({
    NODE_ENV: z
      .enum(['development', 'production', 'test'], {
        errorMap: () => ({
          message: 'NODE_ENV debe ser "development", "production" o "test".',
        }),
      })
      .default('development'),
    PORT: z.coerce
      .number({ invalid_type_error: 'PORT debe ser un número entero del 1 al 65535.' })
      .int('PORT debe ser un número entero del 1 al 65535.')
      .min(1, 'PORT debe estar entre 1 y 65535.')
      .max(65535, 'PORT debe estar entre 1 y 65535.')
      .default(3210),
    BASE_URL: z
      .string({
        required_error: 'Falta BASE_URL: copia .env.example a .env y complétalo.',
      })
      .min(1, 'Falta BASE_URL: copia .env.example a .env y complétalo.')
      .url('BASE_URL debe ser una URL válida (p. ej. https://cuotecap.example.com).')
      .refine((value) => /^https?:\/\//.test(value), {
        message: 'BASE_URL debe empezar por http:// o https://.',
      }),
    APP_TIMEZONE: z
      .string({ required_error: 'Falta APP_TIMEZONE: usa p. ej. Europe/Madrid.' })
      .min(1, 'Falta APP_TIMEZONE: usa p. ej. Europe/Madrid.')
      .refine(isValidTimeZone, {
        message: 'APP_TIMEZONE no es una zona válida (p. ej. Europe/Madrid).',
      }),
    SESSION_SECRET: z.string().default(''),
    GOOGLE_CLIENT_ID: z
      .string({
        required_error: 'Falta GOOGLE_CLIENT_ID (doc 07 §4; se usa desde la fase 4).',
      })
      .min(1, 'Falta GOOGLE_CLIENT_ID (doc 07 §4; se usa desde la fase 4).'),
    GOOGLE_CLIENT_SECRET: z
      .string({
        required_error: 'Falta GOOGLE_CLIENT_SECRET (doc 07 §4; se usa desde la fase 4).',
      })
      .min(1, 'Falta GOOGLE_CLIENT_SECRET (doc 07 §4; se usa desde la fase 4).'),
    PHRASE_MAX_CHARS: z.coerce
      .number({
        invalid_type_error: 'PHRASE_MAX_CHARS debe ser un número entero positivo.',
      })
      .int('PHRASE_MAX_CHARS debe ser un número entero positivo.')
      .min(1, 'PHRASE_MAX_CHARS debe ser al menos 1.')
      .max(5000, 'PHRASE_MAX_CHARS debe ser como máximo 5000.')
      .default(500),
  })
  .superRefine((cfg, ctx) => {
    // The >= 32 chars requirement is waived in test (doc 02 §5).
    if (cfg.NODE_ENV === 'test') {
      return;
    }
    if (cfg.SESSION_SECRET.length === 0) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['SESSION_SECRET'],
        message:
          'Falta SESSION_SECRET: genera un secreto aleatorio de al menos 32 caracteres.',
      });
      return;
    }
    if (cfg.SESSION_SECRET.length < 32) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['SESSION_SECRET'],
        message: 'SESSION_SECRET debe tener al menos 32 caracteres.',
      });
    }
  });

const parsed = schema.safeParse(process.env);

if (!parsed.success) {
  console.error('Configuración inválida: el arranque se aborta.');
  for (const issue of parsed.error.issues) {
    const field = issue.path.length > 0 ? issue.path.join('.') : '(general)';
    console.error(`  - ${field}: ${issue.message}`);
  }
  console.error(
    'Revisa .env (copia de .env.example). Detalle del contrato: docs/02-arquitectura-tecnologica.md §5.',
  );
  process.exit(1);
}

const env = parsed.data;

// Doc 04 §1: fixed SQLite file locations under data/ (created at runtime,
// never committed — see .gitignore). Derived here so that src/db/client.js and
// the session middleware have config as their single source of truth.
const projectRoot = fileURLToPath(new URL('../', import.meta.url));

// Exported shape for the rest of the app (camelCase, not raw env keys).
export const config = {
  nodeEnv: env.NODE_ENV,
  port: env.PORT,
  baseUrl: env.BASE_URL,
  appTimezone: env.APP_TIMEZONE,
  sessionSecret: env.SESSION_SECRET,
  googleClientId: env.GOOGLE_CLIENT_ID,
  googleClientSecret: env.GOOGLE_CLIENT_SECRET,
  phraseMaxChars: env.PHRASE_MAX_CHARS,
  dbPath: join(projectRoot, 'data', 'cuotecap.db'),
  sessionsPath: join(projectRoot, 'data', 'sessions.sqlite'),
};
