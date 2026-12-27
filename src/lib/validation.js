// zod → domain bridge (doc 05 §1 INVALID_INPUT, prompt-05 tasks 2 and 4). The
// routes validate every body/param with the same one-liner so a failing schema
// always surfaces as InvalidInputError → 422 through the errorHandler map,
// never as a raw ZodError (500). Each endpoint writes its own concrete,
// user-facing Spanish messages inside the schema itself (required_error,
// .min/.max/.strict texts); this bridge picks the FIRST failing issue.

import { InvalidInputError } from './errors.js';

/** Parses with the given schema or throws InvalidInputError with the first issue's message. */
export function parseOrThrow(schema, data) {
  const result = schema.safeParse(data);
  if (!result.success) {
    throw new InvalidInputError(result.error.issues[0]?.message ?? 'Cuerpo o parámetros inválidos.');
  }
  return result.data;
}