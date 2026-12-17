// Correo y calendario de Outlook (Tecnotac) con Microsoft Graph.
// Solo lectura: no puede enviar, responder ni borrar nada.
import { MICROSOFT } from './config.js';

const MSAL = 'https://cdn.jsdelivr.net/npm/@azure/msal-browser@5.31.2/+esm';
const GRAPH = 'https://graph.microsoft.com/v1.0';
const CLAVE_USAR = 'pv_outlook';

let app = null;      // instancia de MSAL
let cuenta = null;   // cuenta de Microsoft con la sesión iniciada

export const activado = () => localStorage.getItem(CLAVE_USAR) === '1';
export const guardarActivado = (v) => localStorage.setItem(CLAVE_USAR, v ? '1' : '0');
export const conectado = () => !!cuenta;
export const nombre = () => (cuenta ? cuenta.username : '');

async function cargar() {
  if (app) return app;
  const msal = await import(MSAL);
  app = new msal.PublicClientApplication({
    auth: {
      clientId: MICROSOFT.clientId,
      authority: `https://login.microsoftonline.com/${MICROSOFT.tenantId}`,
      redirectUri: location.origin + location.pathname,
    },
    cache: { cacheLocation: 'localStorage' },
  });
  await app.initialize();
  await app.handleRedirectPromise();
  const cuentas = app.getAllAccounts();
  if (cuentas.length) cuenta = cuentas[0];
  return app;
}

// Si ya hay sesión guardada, la recupera sin molestar al usuario.
export async function recuperarSesion() {
  if (!activado()) return false;
  await cargar();
  return !!cuenta;
}

export async function entrar() {
  const a = await cargar();
  const peticion = { scopes: MICROSOFT.scopes, loginHint: MICROSOFT.cuenta, prompt: 'select_account' };
  try {
    const r = await a.loginPopup(peticion);
    cuenta = r.account;
  } catch (err) {
    const msg = String(err && err.message ? err.message : err);
    if (/popup_window_error|popup_blocked|empty_window_error/i.test(msg)) {
      guardarActivado(true); // para recoger la sesión al volver de la redirección
      await a.loginRedirect(peticion);
      return null;
    }
    throw err;
  }
  guardarActivado(true);
  return cuenta;
}

export async function salir() {
  guardarActivado(false);
  if (app && cuenta) await app.clearCache({ account: cuenta });
  cuenta = null;
}

async function token() {
  const a = await cargar();
  if (!cuenta) throw Object.assign(new Error('Outlook no está conectado'), { codigo: 'sin_sesion' });
  try {
    const r = await a.acquireTokenSilent({ scopes: MICROSOFT.scopes, account: cuenta });
    return r.accessToken;
  } catch {
    const r = await a.acquireTokenPopup({ scopes: MICROSOFT.scopes, account: cuenta });
    return r.accessToken;
  }
}

async function api(ruta) {
  const t = await token();
  const r = await fetch(`${GRAPH}${ruta}`, { headers: { Authorization: `Bearer ${t}` } });
  const datos = await r.json().catch(() => ({}));
  if (!r.ok) {
    const e = datos && datos.error ? datos.error : {};
    const err = new Error(e.message || `Error ${r.status}`);
    err.codigo = e.code || String(r.status);
    err.estado = r.status;
    throw err;
  }
  return datos;
}

export async function yo() {
  const d = await api('/me?$select=displayName,mail,userPrincipalName');
  return { nombre: d.displayName, email: d.mail || d.userPrincipalName };
}

// ---------- Correo ----------
export async function correos(cuantos = 15) {
  const campos = '$select=subject,from,receivedDateTime,isRead,bodyPreview,webLink';
  const [bandeja, lista] = await Promise.all([
    api('/me/mailFolders/inbox?$select=unreadItemCount'),
    api(`/me/mailFolders/inbox/messages?${campos}&$top=${cuantos}&$orderby=receivedDateTime desc`),
  ]);
  return {
    noLeidos: bandeja.unreadItemCount || 0,
    lista: (lista.value || []).map((m) => {
      const de = (m.from && m.from.emailAddress) || {};
      return {
        id: m.id,
        de: de.name || de.address || '(desconocido)',
        deEmail: de.address || '',
        asunto: m.subject || '(sin asunto)',
        resumen: (m.bodyPreview || '').replace(/\s+/g, ' ').trim(),
        fecha: new Date(m.receivedDateTime),
        noLeido: !m.isRead,
        enlace: m.webLink || '',
        origen: 'outlook',
      };
    }),
  };
}

// ---------- Calendario ----------
export async function eventos(desde, hasta) {
  const p = new URLSearchParams({
    startDateTime: desde.toISOString(),
    endDateTime: hasta.toISOString(),
    $select: 'subject,start,end,isAllDay,location,webLink,showAs',
    $orderby: 'start/dateTime',
    $top: '60',
  });
  const d = await api(`/me/calendarView?${p}`);
  return (d.value || []).map((e) => {
    const todoElDia = !!e.isAllDay;
    // Graph devuelve las horas en UTC si no se pide otra zona
    const inicio = todoElDia ? new Date(e.start.dateTime.slice(0, 10) + 'T00:00:00') : new Date(e.start.dateTime + 'Z');
    const fin = todoElDia ? new Date(e.end.dateTime.slice(0, 10) + 'T00:00:00') : new Date(e.end.dateTime + 'Z');
    return {
      id: `ms-${e.id || Math.random().toString(36).slice(2)}`,
      titulo: e.subject || '(sin título)',
      inicio,
      fin,
      todoElDia,
      color: null,
      lugar: (e.location && e.location.displayName) || '',
      enlace: e.webLink || '',
      origen: 'outlook',
    };
  });
}
