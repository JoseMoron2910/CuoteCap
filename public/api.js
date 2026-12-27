// Único cliente HTTP del frontend (prompt-06, t3): fetch con JSON centralizado.
// — 401 → redirección a '/' (sesión perdida), salvo cuando la propia '/'
//   detecta la falta de sesión (redirectOn401: false) para no crear un bucle.
// — Cualquier error respeta el contrato unificado (doc 05 §1) y llega como
//   ApiError { status, code, message }, listo para toasts y para el 409/403.

export class ApiError extends Error {
  constructor(status, code, message) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
  }
}

/**
 * fetch + JSON. Devuelve el cuerpo ya parseado (null en 204). Con
 * redirectOn401 (por defecto) una sesión perdida manda a la landing; con false,
 * el 401 se devuelve como ApiError para que '/' pueda reaccionar sin bucle.
 */
export async function apiFetch(path, { method = 'GET', body, redirectOn401 = true } = {}) {
  const options = { method, headers: {}, credentials: 'same-origin' };
  if (body !== undefined) {
    options.headers['Content-Type'] = 'application/json';
    options.body = JSON.stringify(body);
  }

  let response;
  try {
    response = await fetch(path, options);
  } catch {
    throw new ApiError(0, 'NETWORK_ERROR', 'No hay conexión con el servidor.');
  }

  if (response.status === 401 && redirectOn401) {
    window.location.replace('/');
    throw new ApiError(401, 'NOT_AUTHENTICATED', 'La sesión se ha perdido.');
  }

  if (!response.ok) {
    let payload = null;
    try {
      payload = await response.json();
    } catch {
      payload = null;
    }
    const code = payload?.error?.code;
    const message = payload?.error?.message;
    throw new ApiError(
      response.status,
      code ?? 'HTTP_ERROR',
      message ?? 'Error inesperado del servidor.',
    );
  }

  if (response.status === 204) {
    return null;
  }
  return response.json();
}