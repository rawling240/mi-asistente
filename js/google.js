// Inicio de sesión con Google (Firebase Auth) y acceso a Google Calendar y Gmail.
// El permiso de Google dura 1 hora: pasado ese tiempo la app muestra "Conectar".
import { cargarFirebase } from './firebase.js';
import { EMAIL_PERMITIDO, SCOPES, ZONA, REMITENTES_SIEMPRE, GOOGLE_CLIENT_ID } from './config.js';
import { pad, horaDe } from './util.js';

const CLAVE_TOKEN = 'pv_gtoken';

function leerToken() {
  try {
    const t = JSON.parse(localStorage.getItem(CLAVE_TOKEN) || 'null');
    if (t && t.exp > Date.now()) return t.t;
  } catch { /* nada */ }
  return null;
}
const guardarToken = (t) => localStorage.setItem(CLAVE_TOKEN, JSON.stringify({ t, exp: Date.now() + 55 * 60 * 1000 }));
const olvidarToken = () => localStorage.removeItem(CLAVE_TOKEN);

export const hayToken = () => !!leerToken();

// ---------- renovar el permiso sin molestar ----------
// Google solo da el permiso durante una hora. Con la librería de identidad de Google
// se pide otro en segundo plano, sin ventanas, mientras la sesión de Google siga abierta.
let gis = null;
let clienteToken = null;
let renovando = null;
let preparando = null;

function cargarGis() {
  if (gis) return gis;
  gis = new Promise((resolver, rechazar) => {
    if (window.google && window.google.accounts && window.google.accounts.oauth2) return resolver(window.google);
    const s = document.createElement('script');
    s.src = 'https://accounts.google.com/gsi/client';
    s.async = true;
    s.onload = () => resolver(window.google);
    s.onerror = () => {
      gis = null;
      rechazar(new Error('No se ha podido cargar la librería de Google'));
    };
    document.head.append(s);
  });
  return gis;
}

// Pide otro permiso a Google reaprovechando la sesión que ya tienes abierta en el navegador.
// Google obliga a abrir una ventana, así que esto solo funciona desde un toque o un clic tuyo:
// se abre y se cierra sola en un instante, sin pedir cuenta ni permisos otra vez.
// Se prepara al arrancar para que la renovacion pueda salir del toque del usuario:
// si hubiera que cargar la libreria en ese momento, el navegador ya no la considera un gesto.
export function prepararRenovacion() {
  if (clienteToken || preparando) return preparando || Promise.resolve(true);
  preparando = cargarGis()
    .then((g) => {
      clienteToken = g.accounts.oauth2.initTokenClient({
        client_id: GOOGLE_CLIENT_ID,
        scope: SCOPES.join(' '),
        hint: EMAIL_PERMITIDO,
        prompt: '',
        callback: () => {},
      });
      return true;
    })
    .catch(() => false)
    .finally(() => {
      preparando = null;
    });
  return preparando;
}

// Pide otro permiso reaprovechando la sesion de Google que ya tienes en el navegador.
// Tiene que llamarse dentro de un toque o un clic tuyo, y sin esperar a nada antes.
export function renovarEnSilencio() {
  if (leerToken()) return Promise.resolve(true);
  if (renovando) return renovando;
  if (!clienteToken) {
    prepararRenovacion();
    return Promise.resolve(false);
  }
  renovando = new Promise((resolver) => {
    const corte = setTimeout(() => resolver(null), 12000);
    clienteToken.callback = (r) => {
      clearTimeout(corte);
      resolver(r && r.access_token ? r.access_token : null);
    };
    clienteToken.error_callback = () => {
      clearTimeout(corte);
      resolver(null);
    };
    try {
      clienteToken.requestAccessToken({ prompt: '' });
    } catch {
      clearTimeout(corte);
      resolver(null);
    }
  })
    .then((t) => {
      if (t) guardarToken(t);
      return !!t;
    })
    .finally(() => {
      renovando = null;
    });
  return renovando;
}

// ---------- sesión ----------
export async function alCambiarSesion(cb) {
  const { auth, Auth } = await cargarFirebase();
  return Auth.onAuthStateChanged(auth, (user) => cb(user));
}

// En el móvil o en la app instalada la ventana emergente a veces no se puede abrir:
// en ese caso se entra redirigiendo la propia página a Google.
const ERRORES_REDIRECCION = ['auth/popup-blocked', 'auth/operation-not-supported-in-this-environment', 'auth/web-storage-unsupported', 'auth/popup-closed-by-user'];

function proveedorGoogle(Auth) {
  const proveedor = new Auth.GoogleAuthProvider();
  SCOPES.forEach((s) => proveedor.addScope(s));
  proveedor.setCustomParameters({ login_hint: EMAIL_PERMITIDO, prompt: 'select_account' });
  return proveedor;
}

// Devuelve el usuario, o null si ha empezado una redirección (la página se recarga).
export async function entrar() {
  const { auth, Auth } = await cargarFirebase();
  const proveedor = proveedorGoogle(Auth);
  try {
    const res = await Auth.signInWithPopup(auth, proveedor);
    const cred = Auth.GoogleAuthProvider.credentialFromResult(res);
    if (cred && cred.accessToken) guardarToken(cred.accessToken);
    return res.user;
  } catch (err) {
    if (ERRORES_REDIRECCION.includes(err.code)) {
      await Auth.signInWithRedirect(auth, proveedor);
      return null;
    }
    throw err;
  }
}

// Al arrancar, recoge el permiso cuando se ha entrado por redirección.
export async function recogerRedireccion() {
  try {
    const { auth, Auth } = await cargarFirebase();
    const res = await Auth.getRedirectResult(auth);
    if (res) {
      const cred = Auth.GoogleAuthProvider.credentialFromResult(res);
      if (cred && cred.accessToken) guardarToken(cred.accessToken);
      return res.user;
    }
  } catch (err) {
    console.error('Entrada por redirección', err);
  }
  return null;
}

export async function salir() {
  const { auth, Auth } = await cargarFirebase();
  olvidarToken();
  await Auth.signOut(auth);
}

export const emailPermitido = (user) => !!user && (user.email || '').toLowerCase() === EMAIL_PERMITIDO;

// ---------- llamadas a las API de Google ----------
async function api(url, opciones = {}, reintento = false) {
  let token = leerToken();
  if (!token) {
    const ok = await renovarEnSilencio();
    token = ok ? leerToken() : null;
  }
  if (!token) throw Object.assign(new Error('Falta conectar Google'), { codigo: 'token' });
  const r = await fetch(url, {
    ...opciones,
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json', ...(opciones.headers || {}) },
  });
  if (r.status === 401) {
    olvidarToken();
    if (!reintento && (await renovarEnSilencio())) return api(url, opciones, true);
    throw Object.assign(new Error('El permiso de Google ha caducado'), { codigo: 'token' });
  }
  if (r.status === 204) return null;
  const datos = await r.json().catch(() => ({}));
  if (!r.ok) {
    const motivo = datos?.error?.errors?.[0]?.reason || datos?.error?.status || r.status;
    const msg = datos?.error?.message || `Error ${r.status}`;
    throw Object.assign(new Error(msg), { codigo: String(motivo), estado: r.status });
  }
  return datos;
}

// ---------- Google Calendar ----------
const CAL = 'https://www.googleapis.com/calendar/v3/calendars/primary/events';

function aEvento(e) {
  const todoElDia = !!e.start?.date;
  const inicio = new Date(e.start.dateTime || e.start.date + 'T00:00:00');
  const fin = new Date(e.end?.dateTime || (e.end?.date ? e.end.date + 'T00:00:00' : inicio));
  return {
    id: e.id,
    titulo: e.summary || '(sin título)',
    inicio,
    fin,
    todoElDia,
    color: e.colorId || null,
    lugar: e.location || '',
    enlace: e.htmlLink || '',
  };
}

export async function eventos(desde, hasta) {
  const p = new URLSearchParams({
    timeMin: desde.toISOString(),
    timeMax: hasta.toISOString(),
    singleEvents: 'true',
    orderBy: 'startTime',
    maxResults: '60',
  });
  const d = await api(`${CAL}?${p}`);
  return (d.items || []).filter((e) => e.status !== 'cancelled').map(aEvento);
}

// Busca citas por texto en el calendario, desde hoy hasta dentro de un año
export async function buscarEventos(texto, dias = 365) {
  const desde = new Date();
  desde.setHours(0, 0, 0, 0);
  const hasta = new Date(desde.getTime() + dias * 86400000);
  const p = new URLSearchParams({
    q: texto,
    timeMin: desde.toISOString(),
    timeMax: hasta.toISOString(),
    singleEvents: 'true',
    orderBy: 'startTime',
    maxResults: '20',
  });
  const d = await api(`${CAL}?${p}`);
  return (d.items || []).filter((e) => e.status !== 'cancelled').map(aEvento);
}

function fechaHoraLocal(fecha, hora) {
  return `${fecha}T${hora}:00`;
}

// {titulo, fecha:'2026-12-22', horaIni:'12:30'|null, horaFin:'13:30'|null, color, avisos:[minutos]}
export async function crearEvento({ titulo, fecha, horaIni, horaFin, color, avisos, lugar }) {
  const cuerpo = { summary: titulo };
  if (lugar) cuerpo.location = lugar;
  if (horaIni) {
    let fin = horaFin;
    if (!fin) {
      const [hh, mm] = horaIni.split(':').map(Number);
      const d = new Date(2000, 0, 1, hh + 1, mm);
      fin = horaDe(d);
    }
    cuerpo.start = { dateTime: fechaHoraLocal(fecha, horaIni), timeZone: ZONA };
    cuerpo.end = { dateTime: fechaHoraLocal(fecha, fin), timeZone: ZONA };
  } else {
    const [y, m, d] = fecha.split('-').map(Number);
    const sig = new Date(y, m - 1, d + 1);
    cuerpo.start = { date: fecha };
    cuerpo.end = { date: `${sig.getFullYear()}-${pad(sig.getMonth() + 1)}-${pad(sig.getDate())}` };
  }
  if (color) cuerpo.colorId = String(color);
  if (avisos && avisos.length) {
    cuerpo.reminders = { useDefault: false, overrides: avisos.map((minutes) => ({ method: 'popup', minutes })) };
  }
  const e = await api(CAL, { method: 'POST', body: JSON.stringify(cuerpo) });
  return aEvento(e);
}

// Cambia campos sueltos de una cita que ya existe (por ejemplo la ubicación).
export async function actualizarEvento(id, cambios) {
  const e = await api(`${CAL}/${encodeURIComponent(id)}`, { method: 'PATCH', body: JSON.stringify(cambios) });
  return aEvento(e);
}

export async function borrarEvento(id) {
  await api(`${CAL}/${encodeURIComponent(id)}`, { method: 'DELETE' });
}

// ---------- Gmail (solo lectura) ----------
const GMAIL = 'https://gmail.googleapis.com/gmail/v1/users/me';

function cabecera(msg, nombre) {
  const c = (msg.payload?.headers || []).find((x) => x.name.toLowerCase() === nombre.toLowerCase());
  return c ? c.value : '';
}

// Gmail devuelve el resumen con códigos HTML (&#39;, &amp;…): se convierten en texto normal.
function textoPlano(s) {
  return new DOMParser().parseFromString(s || '', 'text/html').documentElement.textContent || '';
}

function separarRemitente(texto) {
  const m = /^\s*"?([^"<]*?)"?\s*<([^>]+)>\s*$/.exec(texto);
  if (m) return { nombre: m[1].trim() || m[2], email: m[2] };
  return { nombre: texto, email: texto };
}

// Deja fuera lo que Gmail clasifica como publicidad, redes sociales y foros.
// Las novedades (bancos, pedidos, avisos) sí se mantienen, y los remitentes
// de REMITENTES_SIEMPRE pasan aunque Gmail los clasifique como publicidad.
const SIN_PUBLI = '-category:promotions -category:social -category:forums';
export const FILTRO_UTIL = REMITENTES_SIEMPRE.length
  ? `(${SIN_PUBLI}) OR ${REMITENTES_SIEMPRE.map((d) => `from:${d}`).join(' OR ')}`
  : SIN_PUBLI;

// Envía un correo desde la cuenta de Gmail del usuario.
function b64(texto) {
  const bytes = new TextEncoder().encode(texto);
  let bin = '';
  bytes.forEach((x) => { bin += String.fromCharCode(x); });
  return btoa(bin);
}
const b64url = (texto) => b64(texto).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

export async function enviarCorreo({ para, asunto, cuerpo }) {
  const cabeceras = [
    `To: ${para}`,
    `Subject: =?UTF-8?B?${b64(asunto)}?=`,
    'MIME-Version: 1.0',
    'Content-Type: text/plain; charset="UTF-8"',
    'Content-Transfer-Encoding: base64',
  ].join('\r\n');
  const bruto = `${cabeceras}\r\n\r\n${b64(cuerpo)}`;
  return api(`${GMAIL}/messages/send`, { method: 'POST', body: JSON.stringify({ raw: b64url(bruto) }) });
}

export async function correos(cuantos = 15, filtrar = true) {
  const q = filtrar ? FILTRO_UTIL : '';
  const paramsLista = new URLSearchParams({ maxResults: String(cuantos), labelIds: 'INBOX' });
  if (q) paramsLista.set('q', q);
  const paramsNoLeidos = new URLSearchParams({ maxResults: '1', q: q ? `in:inbox is:unread (${q})` : 'in:inbox is:unread' });
  const [etiqueta, lista] = await Promise.all([
    api(`${GMAIL}/messages?${paramsNoLeidos}`),
    api(`${GMAIL}/messages?${paramsLista}`),
  ]);
  const ids = (lista.messages || []).map((m) => m.id);
  const meta = new URLSearchParams();
  meta.set('format', 'metadata');
  ['From', 'Subject', 'Date'].forEach((x) => meta.append('metadataHeaders', x));
  const mensajes = await Promise.all(ids.map((id) => api(`${GMAIL}/messages/${id}?${meta}`)));
  return {
    noLeidos: etiqueta.resultSizeEstimate || 0,
    filtrado: filtrar,
    lista: mensajes.map((m) => {
      const r = separarRemitente(cabecera(m, 'From'));
      return {
        id: m.id,
        de: r.nombre,
        deEmail: r.email,
        asunto: cabecera(m, 'Subject') || '(sin asunto)',
        resumen: textoPlano(m.snippet),
        fecha: new Date(Number(m.internalDate)),
        noLeido: (m.labelIds || []).includes('UNREAD'),
        enlace: `https://mail.google.com/mail/u/0/#inbox/${m.id}`,
      };
    }),
  };
}
