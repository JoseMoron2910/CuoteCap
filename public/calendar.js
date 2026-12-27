// Fechas y calendario del cliente (prompt-06 t5–t6). Espejo deliberado de
// src/lib/tz.js para la frontera de día — MISMAS 24 iteraciones de búsqueda
// binaria — con la zona del producto (R6: Europe/Madrid) y el reloj del
// SERVIDOR como única entrada: app.js corrige el desfase con serverNowUtc
// antes de llamar aquí (doc 06 §1: «el servidor manda»).

/** Zona del producto (doc 01 R6): el día rueda a la medianoche de Madrid. */
export const APP_TIMEZONE = 'Europe/Madrid';

const MS_PER_DAY = 24 * 3600 * 1000;

/** Día activo «hoy» en ISO YYYY-MM-DD (idéntico a appToday del servidor). */
export function appToday(now = new Date(), tz = APP_TIMEZONE) {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: tz,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(now);
}

/** Réplica exacta de msUntilNextDay (src/lib/tz.js): ms hasta la frontera. */
export function msUntilNextDay(now = new Date(), tz = APP_TIMEZONE) {
  const start = now.getTime();
  const today = appToday(now, tz);
  let lo = start; // appToday(lo) === today
  let hi = start + 50 * 3600 * 1000; // appToday(hi) !== today
  for (let i = 0; i < 24; i += 1) {
    const mid = Math.floor((lo + hi) / 2);
    if (appToday(new Date(mid), tz) === today) {
      lo = mid;
    } else {
      hi = mid;
    }
  }
  return hi - start;
}

// Aritmética ISO pura en UTC (los días de la cápsula no tienen hora).
function toUtcMs(isoDate) {
  const [y, m, d] = isoDate.split('-').map(Number);
  return Date.UTC(y, m - 1, d);
}

/** Mediodía UTC del día ISO: instante neutro para Intl con timeZone 'UTC'. */
function isoNoonDate(isoDate) {
  return new Date(toUtcMs(isoDate) + 12 * 3600 * 1000);
}

/** Días completos entre dos fechas ISO, ambos extremos incluidos. */
export function daysBetweenInclusive(a, b) {
  return Math.round((toUtcMs(b) - toUtcMs(a)) / MS_PER_DAY) + 1;
}

/**
 * Estado de un día del año activo (doc 06 §4). El orden importa: un día
 * completado SIEMPRE se ve sellado/completado — el seed de dev escribe días
 * anteriores al alta ficticia y deben leerse como sellados, no pre-registro.
 */
export function dayState(iso, { today, registeredOn, completedDays }) {
  if (iso === today) {
    return completedDays.has(iso) ? 'today-done' : 'today-empty';
  }
  if (iso > today) {
    return 'future';
  }
  if (completedDays.has(iso)) {
    return 'sealed';
  }
  if (iso < registeredOn) {
    return 'preregistro';
  }
  return 'gap';
}

/** Cabecera L→D de la semana es-ES (doc 06 §4: la semana empieza el lunes). */
export const WEEKDAY_LETTERS = ['L', 'M', 'X', 'J', 'V', 'S', 'D'];

/**
 * Celdas del mes (null = blanco de alineación). `month` es 0–11; la
 * aritmética es de calendario puro (mediodía UTC), sin zona horaria.
 */
export function monthCells(year, month) {
  const firstDay = new Date(Date.UTC(year, month, 1, 12));
  const totalDays = new Date(Date.UTC(year, month + 1, 0, 12)).getUTCDate();
  const leadingBlanks = (firstDay.getUTCDay() + 6) % 7; // lunes = 0 … domingo = 6
  const cells = [];
  for (let i = 0; i < leadingBlanks; i += 1) {
    cells.push(null);
  }
  for (let day = 1; day <= totalDays; day += 1) {
    cells.push(
      `${year}-${String(month + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`,
    );
  }
  return cells;
}

/** 「Marzo 2027」 — mes largo es-ES con mayúscula inicial (doc 06 §3). */
export function monthLabelEs(year, month) {
  const label = new Intl.DateTimeFormat('es-ES', {
    timeZone: 'UTC',
    month: 'long',
    year: 'numeric',
  }).format(isoNoonDate(`${year}-${String(month + 1).padStart(2, '0')}-01`));
  return label.charAt(0).toUpperCase() + label.replace(' de ', ' ').slice(1);
}

/** 「Miércoles, 17 de marzo de 2027」 — fecha larga de la pantalla principal. */
export function longDateEs(iso) {
  const text = new Intl.DateTimeFormat('es-ES', {
    timeZone: 'UTC',
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  }).format(isoNoonDate(iso));
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/** 「17 de marzo de 2026» — fecha legible de cada frase en la cápsula. */
export function capsuleDateEs(iso) {
  return new Intl.DateTimeFormat('es-ES', {
    timeZone: 'UTC',
    dateStyle: 'long',
  }).format(isoNoonDate(iso));
}

/**
 * Años con cápsula abierta (prompt-06 t8): del año del alta al año activo
 * menos 1 — una cápsula solo se abre el 1 de enero siguiente (R5), y la UI
 * nunca pide años por encima de eso.
 */
export function openCapsuleYears(registeredOn, todayIso) {
  const first = Math.max(2020, Number(registeredOn.slice(0, 4)));
  const last = Number(todayIso.slice(0, 4)) - 1;
  const years = [];
  for (let year = first; year <= last; year += 1) {
    years.push(year);
  }
  return years;
}

/**
 * Banner 「abierta 🎉」 si el año abrió hace <24 h: HOY es el día de apertura
 * (el 1 de enero de Madrid dura exactamente 24 h — nunca hay DST en Año
 * Nuevo). `todayIso` es el del servidor, claro.
 */
export function capsuleOpenedWithin24h(year, todayIso) {
  return todayIso === `${year + 1}-01-01`;
}

/** Días computables de un año de cápsula: del alta a fin de año. */
export function eligibleYearDays(year, registeredOn) {
  const start = registeredOn > `${year}-01-01` ? registeredOn : `${year}-01-01`;
  return Math.max(0, daysBetweenInclusive(start, `${year}-12-31`));
}

/**
 * Denominador del % de una cápsula (doc 03 §5 trasladado al cliente). Con el
 * alta POSTERIOR al propio año (solo posible en BD de pruebas), el año ya
 * transcurrió por completo: se usa su longitud 365/366.
 */
export function capsuleYearDays(year, registeredOn) {
  if (Number(registeredOn.slice(0, 4)) > year) {
    return daysBetweenInclusive(`${year}-01-01`, `${year}-12-31`);
  }
  return eligibleYearDays(year, registeredOn);
}

/** Racha máxima dentro de una lista de fechas ISO (doc 03 §5, para cápsulas). */
export function longestStreak(isoDates) {
  const times = isoDates.map(toUtcMs).sort((a, b) => a - b);
  let best = 0;
  let run = 0;
  let previous = Number.NaN;
  for (const time of times) {
    run = time - previous === MS_PER_DAY ? run + 1 : 1;
    if (run > best) {
      best = run;
    }
    previous = time;
  }
  return best;
}