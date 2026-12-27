// Domain errors (doc 05 §1). Each class carries the stable `code` string that
// the F5 error handler will translate into the contracted HTTP status.

/**
 * The day changed while a write was in flight (doc 03 §3, prompt-03).
 * F5 answers with 409; the client re-saves on the new day.
 */
export class DayRolledError extends Error {
  constructor(attemptedDate) {
    super('El día ya cambió; guarda de nuevo en el día actual.');
    this.name = 'DayRolledError';
    this.code = 'DAY_ROLLED';
    this.attemptedDate = attemptedDate;
  }
}

/**
 * Someone tried to read a capsule whose year is not open yet (doc 03 §4).
 * F5 answers with 403 CAPSULE_SEALED; not even the owner can read it.
 */
export class SealedError extends Error {
  constructor(year) {
    super('La cápsula de ese año aún está sellada.');
    this.name = 'SealedError';
    this.code = 'CAPSULE_SEALED';
    this.year = year;
  }
}