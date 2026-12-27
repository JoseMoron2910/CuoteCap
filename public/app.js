// CuoteCap — frontend de una sola pantalla (prompt-06). ESM vanilla, sin build.
//
// Vistas según location.pathname (doc 06 §2):
//   · '/'          → GET /api/me decide: sin sesión (401) landing; con sesión,
//                    la pantalla principal (frase + calendario + stats).
//   · '/capsule/Y' → cápsula YA abierta; 403/422 devuelven a '/'.
//
// «El reloj que manda es el del servidor» (doc 06 §1): las fechas y la cuenta
// atrás nacen de /api/me; el desfase cliente↔servidor se corrige con
// serverNowUtc y la frontera de día se busca con la MISMA búsqueda binaria de
// src/lib/tz.js (réplica en calendar.js, zona Europe/Madrid por regla R6).
// El setTimeout a la frontera es el mecanismo del rollover en vivo; además,
// un latido silencioso re-sincroniza /api/me cada minuto (y al volver a la
// pestaña): si el día del servidor cambió — en producción coincide con el
// temporizador; en desarrollo, aunque APP_TIMEZONE apunte a otra zona — se
// relanza la carga completa y el rollover se ve con la pestaña abierta.

import { ApiError, apiFetch } from './api.js';
import {
  APP_TIMEZONE,
  WEEKDAY_LETTERS,
  capsuleDateEs,
  capsuleOpenedWithin24h,
  capsuleYearDays,
  dayState,
  longDateEs,
  longestStreak,
  monthCells,
  monthLabelEs,
  msUntilNextDay,
  openCapsuleYears,
} from './calendar.js';
import {
  autoSize,
  dismissToast,
  formatPercentEs,
  formatTimeEs,
  showToast,
} from './ui.js';

const $ = (id) => document.getElementById(id);
const phraseEl = () => $('phrase');

// Micro-copy rotativo del placeholder (doc 06 §7: 3 variantes).
const PLACEHOLDERS = [
  '¿Qué frase definirá tu día de hoy?',
  'Una frase al día. Hoy te toca.',
  'Escribe algo que tu yo del año que viene querrá releer.',
];
const PLACEHOLDERS_MS = 8000;
const RESYNC_MS = 60_000; // latido del reloj del servidor
const NOTICE_MS = 10_000;

const state = {
  me: null, // GET /api/me
  todayDoc: null, // GET /api/today
  calendarDoc: null, // GET /api/calendar/:year
  statsDoc: null, // GET /api/stats
  calMonth: 0, // mes visible del calendario, 0–11
  baseline: '', // cuerpo guardado; el «dirty» se mide contra él
  saving: false,
  deleting: false,
  serverOffsetMs: 0, // desfase reloj servidor vs cliente
  fireAt: 0, // instante (ms del reloj servidor) de la próxima frontera
  placeholderIndex: 0,
  placeholderTimer: 0,
  tickTimer: 0,
  boundaryTimer: 0,
  resyncTimer: 0,
};

let noticeTimer = 0;

/** Instante actual según el reloj DEL SERVIDOR (desfase corregido). */
const serverNow = () => Date.now() + state.serverOffsetMs;

/** Muestra una vista y oculta el arranque y las otras dos (doc 06 §2). */
function showView(id) {
  $('boot').hidden = true;
  for (const view of ['view-landing', 'view-main', 'view-capsule']) {
    $(view).hidden = view !== id;
  }
}

// ————— arranque —————

function start() {
  setupEventHandlers();
  if (/^\/capsule\/\d{4}\/?$/.test(window.location.pathname)) {
    void initCapsule();
  } else {
    void initHome();
  }
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', start);
} else {
  start();
}

// ————— landing · sin sesión (doc 06 §2) —————

function showLanding() {
  showView('view-landing');
  // Acceso directo de desarrollo (prompt-06 QA): solo existe en localhost.
  if (window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1') {
    $('dev-login').hidden = false;
  }
  // 303 desde el callback de Google con fallo (doc 05 §2): mensaje visible.
  if (new URLSearchParams(window.location.search).get('auth') === 'failed') {
    $('auth-error').hidden = false;
    window.history.replaceState({}, '', '/');
  }
}

// ————— pantalla principal · con sesión —————

async function initHome() {
  let me;
  try {
    // redirectOn401:false: la falta de sesión aquí es la LANDING, no un bucle.
    me = await apiFetch('/api/me', { redirectOn401: false });
  } catch (error) {
    showLanding();
    if (error instanceof ApiError && error.status === 401) {
      return; // sin sesión: landing sin ruido
    }
    showToast('No se pudo contactar con el servidor.', {
      kind: 'error',
      actionText: 'Reintentar',
      action: () => window.location.reload(),
    });
    return;
  }
  state.me = me;
  showMainSkeleton();
  try {
    await loadAllAndRender(); // render tras las 4 (doc 06 §3)
  } catch (error) {
    if (error instanceof ApiError && error.status === 401) {
      return; // api.js ya redirigió a '/'
    }
    showToast('No se pudo cargar tu día.', {
      kind: 'error',
      actionText: 'Reintentar',
      action: () => void loadAllAndRender(),
    });
  }
}

/** Carga hoy + calendario + stats en paralelo y renderiza (la 4ª fue /api/me). */
async function loadAllAndRender() {
  const year = Number(state.me.today.slice(0, 4));
  const [todayDoc, calendarDoc, statsDoc] = await Promise.all([
    apiFetch('/api/today'),
    apiFetch(`/api/calendar/${year}`),
    apiFetch('/api/stats'),
  ]);
  state.todayDoc = todayDoc;
  state.calendarDoc = calendarDoc;
  state.statsDoc = statsDoc;
  renderMain();
}

/** Esqueleto de la tarjeta (doc 06 §7) mientras llegan las 4 respuestas. */
function showMainSkeleton() {
  showView('view-main');
  $('main-loading').hidden = false;
  $('main-content').hidden = true;
}

// ————— render de la pantalla principal —————

function renderMain() {
  $('main-loading').hidden = true;
  $('main-content').hidden = false;
  $('long-date').textContent = longDateEs(state.me.today); // fecha larga es-ES
  applyUserMarks();
  renderPhraseArea();
  renderStatsChips();
  state.calMonth = Number(state.me.today.slice(5, 7)) - 1; // el mes inicial es el de hoy
  renderCalendar();
  renderCapsuleLinks();
  startTimers(); // desfase + frontera + cuenta atrás + latido del servidor
}

function renderPhraseArea() {
  const phrase = phraseEl();
  phrase.value = state.todayDoc.entry?.body ?? '';
  state.baseline = phrase.value; // lo guardado: aquí se mide el «dirty»
  phrase.placeholder = PLACEHOLDERS[state.placeholderIndex];
  autoSize(phrase);
  updateCounter();
  updateSaveStatus();
  renderDeleteArea();
}

function updateCounter() {
  const max = state.me.maxChars;
  const stored = phraseEl().value.trim().length; // el servidor trimea y cuenta eso
  const over = stored > max;
  const counter = $('char-counter');
  counter.textContent = `${stored}/${max}`; // 「123/500» (doc 06 §3)
  counter.classList.toggle('over', over);
  refreshSaveButton();
}

function refreshSaveButton() {
  const button = $('btn-save');
  if (state.saving) {
    button.disabled = true;
    button.textContent = 'Guardando…';
    return;
  }
  const stored = phraseEl().value.trim();
  button.textContent = 'Guardar';
  button.disabled = stored === '' || stored.length > state.me.maxChars;
}

function updateSaveStatus() {
  const entry = state.todayDoc.entry;
  $('save-status').textContent = entry === null
    ? ''
    : `✓ Guardada ${formatTimeEs(entry.updatedAt)} · ${entry.editCount}✎`;
}

function renderDeleteArea() {
  // papelera discreta solo si hay frase; confirmación inline, sin modal
  $('delete-area').hidden = state.todayDoc.entry === null;
  $('btn-delete').hidden = false;
  $('delete-confirm').hidden = true;
}

function applyUserMarks() {
  const { user } = state.me;
  const initial = (user.name || user.email || '?').trim().charAt(0).toUpperCase();
  for (const avatarId of ['user-avatar', 'cap-avatar']) {
    const avatar = $(avatarId);
    if (user.pictureUrl) {
      const img = document.createElement('img');
      img.src = user.pictureUrl;
      img.alt = '';
      img.referrerPolicy = 'no-referrer';
      avatar.replaceChildren(img);
    } else {
      avatar.textContent = initial;
    }
  }
  for (const logoutId of ['btn-logout', 'cap-logout']) {
    const button = $(logoutId);
    if (button.dataset.wired !== '1') {
      button.dataset.wired = '1';
      button.addEventListener('click', () => void logout());
    }
  }
}

function renderStatsChips() {
  const stats = state.statsDoc;
  $('stats').innerHTML = [
    `<span class="chip" title="Días seguidos, hasta hoy">🔥 ${stats.streakCurrent}</span>`,
    `<span class="chip" title="Tu mejor racha de este año">🏆 ${stats.streakBest}</span>`,
    `<span class="chip" title="Días completados entre los transcurridos">${formatPercentEs(stats.year.percent)} del año</span>`,
  ].join('');
}

/** Tooltips title por estado de día (doc 06 §4). */
const CELL_TITLES = {
  sealed: 'Sellado: se abre el 1 de enero',
  gap: 'Sin frase',
  preregistro: 'Antes de tu alta',
};

function cellHtml(iso) {
  const kind = dayState(iso, {
    today: state.me.today,
    registeredOn: state.me.registeredOn,
    completedDays: new Set(state.calendarDoc.completedDays),
  });
  const day = iso.slice(8);
  if (kind === 'today-done') {
    // hoy completado → círculo relleno interactivo: focus al textarea (doc 06 §4)
    return `<button type="button" class="cal-cell is-today-done" aria-label="Hoy completado: ir a la frase de hoy" title="Ir a la frase de hoy">${day}</button>`;
  }
  const title = CELL_TITLES[kind] === undefined ? '' : ` title="${CELL_TITLES[kind]}"`;
  return `<span class="cal-cell is-${kind}"${title}>${day}</span>`;
}

function renderCalendar() {
  const year = Number(state.me.today.slice(0, 4));
  $('cal-label').textContent = monthLabelEs(year, state.calMonth);
  $('cal-prev').disabled = state.calMonth === 0; // ◀ ▶ limitados a ene–dic
  $('cal-next').disabled = state.calMonth === 11; // del año activo (doc 06 §4)
  const html = [];
  for (const letter of WEEKDAY_LETTERS) {
    html.push(`<span class="cal-cell cal-weekday" aria-hidden="true">${letter}</span>`);
  }
  for (const cell of monthCells(year, state.calMonth)) {
    html.push(cell === null ? '<span class="cal-cell"></span>' : cellHtml(cell));
  }
  $('cal-grid').innerHTML = html.join('');
}

function renderCapsuleLinks() {
  const years = openCapsuleYears(state.me.registeredOn, state.me.today);
  const nav = $('capsule-links'); // enlaces solo si hay años abiertos
  nav.replaceChildren();
  if (years.length === 0) {
    nav.hidden = true;
    return;
  }
  nav.hidden = false;
  const label = document.createElement('span');
  label.className = 'capsule-title';
  label.textContent = 'Cápsulas abiertas:';
  nav.append(label);
  for (const year of years) {
    const link = document.createElement('a');
    link.className = 'chip chip-link';
    link.href = `/capsule/${year}`;
    link.textContent = String(year);
    nav.append(link);
  }
}

// ————— acciones: guardar y borrar la frase de hoy (doc 06 §3, §7) —————

async function savePhrase() {
  if (state.saving || state.deleting) {
    return;
  }
  const stored = phraseEl().value.trim();
  if (stored === '' || stored.length > state.me.maxChars) {
    return; // el botón ya está deshabilitado; salvaguarda extra
  }
  state.saving = true;
  refreshSaveButton();
  try {
    const result = await apiFetch('/api/today', {
      method: 'PUT',
      body: { body: phraseEl().value }, // el servidor trimea y valida (422 si no)
    });
    state.todayDoc = result; // { date, entry }
    state.saving = false;
    const phrase = phraseEl();
    phrase.value = result.entry.body; // normaliza al texto ya guardado
    state.baseline = result.entry.body;
    autoSize(phrase);
    updateCounter();
    updateSaveStatus();
    renderDeleteArea();
    dismissToast();
    // toast 「Guardada ✓」 + hora (doc 06 §7); el chip pone 「✓ Guardada hh:mm · N✎」
    showToast(`Guardada ✓ ${formatTimeEs(result.entry.updatedAt)}`);
    await refreshCalendarStats(); // celda de hoy + chips al día
  } catch (error) {
    state.saving = false;
    refreshSaveButton();
    if (error instanceof ApiError && error.code === 'DAY_ROLLED') {
      // 409 (doc 06 §7): aviso no-modal + refetch completo con el día nuevo
      await onDayChanged('El día cambió — tu frase de ayer quedó sellada');
      return;
    }
    if (error instanceof ApiError && error.status === 401) {
      return; // api.js ya redirigió a '/'
    }
    showToast('No se pudo guardar la frase.', { // la frase queda en el textarea
      kind: 'error',
      actionText: 'Reintentar',
      action: () => void savePhrase(),
    });
  }
}

async function deletePhrase() {
  if (state.saving || state.deleting) {
    return;
  }
  state.deleting = true;
  try {
    await apiFetch('/api/today', { method: 'DELETE' }); // { deleted: true|false }
    state.todayDoc = { date: state.todayDoc.date, entry: null };
    state.baseline = '';
    const phrase = phraseEl();
    phrase.value = '';
    autoSize(phrase);
    updateCounter();
    updateSaveStatus();
    renderDeleteArea(); // sin frase: papelera fuera y confirmación cerrada
    dismissToast();
    showToast('Frase de hoy borrada');
    await refreshCalendarStats();
  } catch (error) {
    if (error instanceof ApiError && error.code === 'DAY_ROLLED') {
      await onDayChanged('El día cambió — tu frase de ayer quedó sellada');
      return;
    }
    if (error instanceof ApiError && error.status === 401) {
      return;
    }
    showToast('No se pudo borrar la frase.', {
      kind: 'error',
      actionText: 'Reintentar',
      action: () => void deletePhrase(),
    });
  } finally {
    state.deleting = false;
  }
}

/** Tras una mutación con éxito: calendario y stats frescos, sin re-render total. */
async function refreshCalendarStats() {
  try {
    const year = Number(state.me.today.slice(0, 4));
    const [calendarDoc, statsDoc] = await Promise.all([
      apiFetch(`/api/calendar/${year}`),
      apiFetch('/api/stats'),
    ]);
    state.calendarDoc = calendarDoc;
    state.statsDoc = statsDoc;
    renderCalendar();
    renderStatsChips();
  } catch {
    showToast('No se pudieron refrescar calendario y estadísticas.', {
      kind: 'error',
      actionText: 'Reintentar',
      action: () => void refreshCalendarStats(),
    });
  }
}

/** El día rodó bajo nuestros pies (409 DAY_ROLLED): aviso + carga completa. */
async function onDayChanged(notice) {
  showNotice(notice);
  try {
    await rolloverRefresh();
  } catch {
    showToast('No se pudo recargar el día nuevo.', {
      kind: 'error',
      actionText: 'Reintentar',
      action: () => void onDayChanged(notice),
    });
  }
}

function showNotice(text) {
  const notice = $('day-notice');
  notice.textContent = text;
  notice.hidden = false;
  clearTimeout(noticeTimer);
  noticeTimer = setTimeout(() => {
    notice.hidden = true;
  }, NOTICE_MS);
}

// ————— reloj del servidor: cuenta atrás, frontera y latido (doc 06 §3) —————

function startTimers() {
  // desfase cliente↔servidor con la lectura más fresca (doc 05 §5)
  state.serverOffsetMs = Date.parse(state.me.serverNowUtc) - Date.now();
  armBoundary(); // setTimeout a la frontera: el rollover en vivo
  clearInterval(state.tickTimer);
  state.tickTimer = setInterval(renderCountdown, 1000);
  clearInterval(state.placeholderTimer);
  state.placeholderTimer = setInterval(cyclePlaceholder, PLACEHOLDERS_MS);
  clearInterval(state.resyncTimer); // el reloj del servidor manda: latido 1/min
  state.resyncTimer = setInterval(() => void resyncServerClock(), RESYNC_MS);
  renderCountdown();
}

/** Frontera de día con la MISMA búsqueda binaria de src/lib/tz.js (doc 06 §1). */
function armBoundary() {
  const base = serverNow();
  const ms = msUntilNextDay(new Date(base), APP_TIMEZONE);
  state.fireAt = base + ms;
  clearTimeout(state.boundaryTimer);
  state.boundaryTimer = setTimeout(() => void rolloverRefresh(), ms);
}

/** 「Se sella en 5 h 12 min」 — al reloj del servidor, nunca al local. */
function renderCountdown() {
  const element = $('countdown');
  if (state.me === null) {
    return;
  }
  const remaining = state.fireAt - serverNow();
  let text;
  if (remaining <= 0) {
    text = 'Se sella en menos de un minuto';
  } else {
    const hours = Math.floor(remaining / 3600000);
    const minutes = Math.floor((remaining % 3600000) / 60000);
    text = hours > 0
      ? `Se sella en ${hours} h ${minutes} min`
      : `Se sella en ${minutes} min`;
  }
  if (element.textContent !== text) {
    element.textContent = text;
  }
}

function cyclePlaceholder() {
  state.placeholderIndex = (state.placeholderIndex + 1) % PLACEHOLDERS.length;
  const phrase = phraseEl();
  if (phrase.value === '') {
    phrase.placeholder = PLACEHOLDERS[state.placeholderIndex];
  }
}

/**
 * Rollover en vivo con la pestaña abierta (doc 06 §3): pregunta al servidor y,
 * si SU día cambió, lanza el refetch completo + re-render — la frase de ayer
 * desaparece sellada y la cuenta atrás se rearma. La usan el fire del
 * temporizador de frontera y el latido: así el cambio se ve siempre que el
 * servidor lo diga, también en desarrollo con otra APP_TIMEZONE.
 */
async function rolloverRefresh() {
  try {
    const me = await apiFetch('/api/me'); // 401 → '/' (api.js)
    state.serverOffsetMs = Date.parse(me.serverNowUtc) - Date.now();
    if (me.today === state.me.today) {
      armBoundary(); // la frontera calculada no coincidió con la del servidor
      return;
    }
    state.me = me;
    await loadAllAndRender(); // refetch de las 4 + render tras las 4
  } catch {
    armBoundary(); // sin red: el próximo latido sigue mirando
  }
}

/** Latido de un minuto: relee el reloj del servidor y actúa si el día rodó. */
async function resyncServerClock() {
  if (state.me === null || $('view-main').hidden) {
    return; // solo respira la pantalla principal
  }
  if (state.saving || state.deleting) {
    return; // no pisar una escritura en vuelo: el 409 dirá la verdad
  }
  try {
    const me = await apiFetch('/api/me');
    state.serverOffsetMs = Date.parse(me.serverNowUtc) - Date.now();
    if (me.today !== state.me.today) {
      state.me = me;
      await loadAllAndRender(); // el día del servidor rodó: refetch + render
    } else {
      armBoundary(); // re-ajuste fino del temporizador con reloj fresco
    }
  } catch {
    // silencioso: sin red, el próximo latido reintenta; un 401 redirige solo
  }
}

// ————— vista de cápsula abierta (doc 06 §5, prompt-06 t8) —————

async function initCapsule() {
  const year = Number(window.location.pathname.match(/\d{4}/)[0]);
  try {
    state.me = await apiFetch('/api/me'); // sin sesión → '/' (api.js)
    const capsuleDoc = await apiFetch(`/api/capsule/${year}`);
    renderCapsule(capsuleDoc);
  } catch (error) {
    if (error instanceof ApiError && (error.code === 'CAPSULE_SEALED' || error.status === 422)) {
      window.location.replace('/'); // sellada o año inválido: volver (t8)
      return;
    }
    if (error instanceof ApiError && error.status === 401) {
      return; // api.js ya redirigió
    }
    showToast('No se pudo abrir la cápsula.', {
      kind: 'error',
      actionText: 'Reintentar',
      action: () => void initCapsule(),
    });
  }
}

function renderCapsule(capsuleDoc) {
  showView('view-capsule');
  applyUserMarks();
  const { me } = state;
  const { year, entries } = capsuleDoc;
  $('cap-year').textContent = String(year);
  // banner 「abierta 🎉」 si el año abrió hace <24 h (es el 1 de enero)
  $('cap-banner').hidden = !capsuleOpenedWithin24h(year, me.today);
  // resumen (doc 06 §5) calculado del propio listado, sin endpoint extra
  const yearDays = Math.max(1, capsuleYearDays(year, me.registeredOn));
  const percent = formatPercentEs((entries.length / yearDays) * 100);
  const best = longestStreak(entries.map((entry) => entry.date));
  const phraseWord = entries.length === 1 ? 'frase' : 'frases';
  $('cap-summary').textContent =
    `${entries.length} ${phraseWord} · ${percent} del año · racha máxima ${best}`;
  // selector de años abiertos: del año del alta a hoy−1 (prompt-06 t8)
  const yearsNav = $('cap-years');
  yearsNav.replaceChildren();
  const openYears = openCapsuleYears(me.registeredOn, me.today);
  yearsNav.hidden = openYears.length === 0;
  for (const openYear of openYears) {
    const link = document.createElement('a');
    link.className = 'cap-year';
    link.href = `/capsule/${openYear}`;
    link.textContent = String(openYear);
    if (openYear === year) {
      link.setAttribute('aria-current', 'page');
    }
    yearsNav.append(link);
  }
  // lista cronológica: fecha legible es-ES + frase serif grande (doc 06 §5)
  const list = $('cap-list');
  list.replaceChildren();
  for (const entry of entries) {
    const item = document.createElement('li');
    item.className = 'cap-item';
    const dateEl = document.createElement('p');
    dateEl.className = 'cap-date';
    dateEl.textContent = capsuleDateEs(entry.date);
    const bodyEl = document.createElement('p');
    bodyEl.className = 'cap-body serif';
    bodyEl.textContent = entry.body;
    item.append(dateEl, bodyEl);
    list.append(item);
  }
  $('cap-empty').hidden = entries.length > 0;
}

// ————— sesión —————

async function logout() {
  try {
    await apiFetch('/api/auth/logout', { method: 'POST', redirectOn401: false });
  } catch {
    // sin sesión o sin red: da igual, a la landing
  }
  window.location.replace('/');
}

// ————— eventos (se cablean una sola vez) —————

function setupEventHandlers() {
  $('day-form').addEventListener('submit', (event) => {
    event.preventDefault(); // guardado explícito, nunca submit nativo
    void savePhrase();
  });
  const phrase = phraseEl();
  phrase.addEventListener('input', () => {
    autoSize(phrase);
    updateCounter();
  });
  // borrado con confirmación inline, sin modal (doc 06 §3)
  $('btn-delete').addEventListener('click', () => {
    $('btn-delete').hidden = true;
    $('delete-confirm').hidden = false;
    $('btn-delete-yes').focus();
  });
  $('btn-delete-no').addEventListener('click', () => {
    $('delete-confirm').hidden = true;
    $('btn-delete').hidden = false;
    $('btn-delete').focus();
  });
  $('btn-delete-yes').addEventListener('click', () => void deletePhrase());
  // ◀ ▶: los límites ene–dic del año activo los imponen los disabled
  $('cal-prev').addEventListener('click', () => {
    if (state.calMonth > 0) {
      state.calMonth -= 1;
      renderCalendar();
    }
  });
  $('cal-next').addEventListener('click', () => {
    if (state.calMonth < 11) {
      state.calMonth += 1;
      renderCalendar();
    }
  });
  // hoy completado → focus al textarea (doc 06 §4)
  $('cal-grid').addEventListener('click', (event) => {
    if (event.target.closest('.is-today-done') !== null) {
      phraseEl().focus();
    }
  });
  // al volver a la pestaña: re-sincronizar con el reloj del servidor
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) {
      void resyncServerClock();
    }
  });
  // aviso de navegación SOLO con cambios sin guardar (doc 06 §3)
  window.addEventListener('beforeunload', (event) => {
    if (state.me === null) {
      return;
    }
    if (phraseEl().value !== state.baseline) {
      event.preventDefault();
      event.returnValue = '';
    }
  });
}