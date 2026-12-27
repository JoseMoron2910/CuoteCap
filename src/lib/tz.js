// Active-day helper (doc 03 §2). Node ships full-ICU, so Intl solves
// DST transitions (23h/25h days) with no extra code.

/**
 * Returns the active day ("today") as an ISO date string (YYYY-MM-DD)
 * for the given timezone. The 'en-CA' locale renders exactly that shape.
 */
export function appToday(now = new Date(), timeZone = process.env.APP_TIMEZONE) {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(now);
}
