// Detalles visuales compartidos (prompt-06): toasts, autosize del textarea y
// formateadores es-ES. Sin estado global: funciones puras sobre el DOM.

/** hh:mm de un timestamp ISO-UTC en la zona del producto (Europe/Madrid, R6). */
export function formatTimeEs(isoTimestamp) {
  return new Intl.DateTimeFormat('es-ES', {
    timeZone: 'Europe/Madrid',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(new Date(isoTimestamp));
}

/** 「76,7 %」 — porcentaje es-ES con coma decimal (doc 06 §3). */
export function formatPercentEs(percent) {
  return (percent / 100).toLocaleString('es-ES', {
    style: 'percent',
    maximumFractionDigits: 1,
  });
}

/** Autosize del textarea; el CSS limita a ~10 líneas visibles (doc 06 §3). */
export function autoSize(textarea) {
  textarea.style.height = 'auto';
  textarea.style.height = `${textarea.scrollHeight}px`;
}

const TOAST_MS_OK = 4500;
const TOAST_MS_ERROR = 10_000;

/**
 * Toast único y no bloqueante (doc 06 §7). Kind 'error' dura más y admite un
 * botón de acción («Reintentar»); el texto anterior se descarta: en pantalla
 * queda un solo aviso, siempre el más reciente.
 */
export function showToast(text, { kind = 'ok', actionText, action } = {}) {
  const host = document.getElementById('toasts');
  host.replaceChildren();
  const toast = document.createElement('div');
  toast.className = `toast${kind === 'error' ? ' toast-error' : ''}`;
  toast.textContent = text;
  if (typeof actionText === 'string' && typeof action === 'function') {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'toast-btn';
    button.textContent = actionText;
    button.addEventListener('click', action);
    toast.append(button);
  }
  host.append(toast);
  setTimeout(() => {
    toast.remove();
  }, kind === 'error' ? TOAST_MS_ERROR : TOAST_MS_OK);
}

/** Retira el toast (por ejemplo, tras un guardado que sí funcionó). */
export function dismissToast() {
  document.getElementById('toasts').replaceChildren();
}