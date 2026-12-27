// Development reset (doc 04 §7): deletes data/ (database + sessions + WAL
// files) after an explicit confirmation. Only runs with NODE_ENV=development.

import { existsSync, rmSync } from 'node:fs';
import { dirname } from 'node:path';
import { createInterface } from 'node:readline/promises';

import { config } from '../src/config.js';

async function ask(question) {
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  try {
    return await rl.question(question);
  } finally {
    rl.close();
  }
}

async function main() {
  if (config.nodeEnv !== 'development') {
    console.error('[db:reset] Solo en desarrollo: NODE_ENV debe ser "development".');
    process.exit(1);
  }

  const dataDir = dirname(config.dbPath);
  if (!existsSync(dataDir)) {
    console.log(`[db:reset] ${dataDir} no existe: nada que borrar.`);
    return;
  }

  const answer = await ask(
    `[db:reset] Esto BORRARA sin recuperacion todo ${dataDir} (BD, sesiones, WAL).\n` +
      '[db:reset] Escriba "si" y Enter para confirmar (cualquier otra cosa cancela): ',
  );
  if (!/^s[ií]?$/i.test(answer.trim())) {
    console.log('[db:reset] Cancelado: no se ha borrado nada.');
    return;
  }

  try {
    rmSync(dataDir, { recursive: true, force: true });
    console.log(`[db:reset] ${dataDir} eliminado. Recrea la BD con: npm run migrate`);
  } catch (err) {
    console.error(
      `[db:reset] No se pudo borrar (${err.code ?? 'ERROR'}). ` +
        'Cierre el servidor de desarrollo que tenga la BD abierta y reintente.',
    );
    process.exitCode = 1;
  }
}

main().catch(() => {
  console.error('[db:reset] Cancelado (no se recibio confirmacion).');
  process.exitCode = 1;
});