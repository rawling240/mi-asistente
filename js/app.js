// Panel de vida: pantallas y lógica principal.
import { h, vaciar, aviso, ventana, iso, hoyIso, deIso, sumarDias, fechaLarga, etiquetaDia, horaDe, pad, mayus, norm } from './util.js';
import * as almacen from './store.js';
import * as google from './google.js';
import * as demo from './demo.js';
import { parseOrden, parsePregunta, parseSoloHoraFecha, esClaro, coincide, resumenDia, analizarCorreo, colorPorTexto } from './ia.js';
import * as ia from './ia-local.js';
import * as red from './internet.js';
import * as outlook from './outlook.js';
import { TAREAS_INICIALES } from './semilla.js';
import { COLORES } from './config.js';

const $ = (id) => document.getElementById(id);
const estado = {
  modo: null, // 'nube' | 'demo'
  cuentas: null,
  usuario: null,
  tareas: [],
  diario: [],
  notas: [],
  eventos: [],
  correos: [],
  noLeidos: 0,
  conectado: false,
  errorCal: '',
  errorCorreo: '',
  cargando: false,
  pestana: 'chat',
  borrandoId: null,
  verHechas: false,
  filtroCorreo: localStorage.getItem('pv_filtro_correo') !== 'todo',
  ocultos: [],
  chat: [],
  memoria: [],
  eventosOutlook: [],
  correosOutlook: [],
  noLeidosOutlook: 0,
  outlookConectado: false,
  errorOutlook: '',
  pendiente: null,
  pensando: false,
  progresoIA: '',
  cancelar: [],
  repintarPendiente: false,
};

const PESTANAS = [
  ['chat', '💬', 'Chat'],
  ['resumen', '⌂', 'Resumen'],
  ['agenda', '📅', 'Agenda'],
  ['tareas', '✔', 'Tareas'],
  ['correo', '✉', 'Correo'],
  ['diario', '📓', 'Diario'],
];

// ---------- pequeños ayudantes ----------
function confirmar(texto, boton = 'Sí, borrar') {
  return new Promise((resolver) => {
    ventana('Confirmar', h('p', null, texto), [
      { texto: 'No', fn: () => resolver(false) },
      { texto: boton, clase: 'peligro', fn: () => resolver(true) },
    ]);
  });
}
const ordenPrioridad = { alta: 0, normal: 1, baja: 2 };
function tareasAbiertas() {
  return estado.tareas
    .filter((t) => !t.hecha)
    .sort((a, b) =>
      (ordenPrioridad[a.prioridad] ?? 1) - (ordenPrioridad[b.prioridad] ?? 1) ||
      (a.fecha || '9999') .localeCompare(b.fecha || '9999') ||
      (a.creada || '').localeCompare(b.creada || ''));
}
const claseColor = (c) => (c ? `c${c}` : '');
function horaRelativa(fecha) {
  const hoy = new Date();
  return fecha.toDateString() === hoy.toDateString() ? horaDe(fecha) : `${pad(fecha.getDate())}/${pad(fecha.getMonth() + 1)}`;
}
const descartados = () => new Set(JSON.parse(localStorage.getItem('pv_descartados') || '[]'));
const descartar = (id) => localStorage.setItem('pv_descartados', JSON.stringify([...descartados(), id].slice(-200)));

// ---------- repintado ----------
function repintar() {
  const activo = document.activeElement;
  if (activo && $('vista').contains(activo) && ['INPUT', 'TEXTAREA', 'SELECT'].includes(activo.tagName)) {
    estado.repintarPendiente = true;
    return;
  }
  estado.repintarPendiente = false;
  document.body.classList.toggle('en-chat', estado.pestana === 'chat');
  pintarMenu();
  const v = vaciar($('vista'));
  const vistas = { chat: vistaChat, resumen: vistaResumen, agenda: vistaAgenda, tareas: vistaTareas, correo: vistaCorreo, diario: vistaDiario };
  v.append(...[].concat(vistas[estado.pestana]()).filter(Boolean));
}
document.addEventListener('focusout', () => {
  if (estado.repintarPendiente) setTimeout(repintar, 150);
});

function pintarMenu() {
  const urgentes = tareasAbiertas().filter((t) => t.prioridad === 'alta').length;
  const menu = vaciar($('menu'));
  PESTANAS.forEach(([id, icono, nombre]) => {
    let punto = 0;
    if (id === 'tareas') punto = urgentes;
    if (id === 'correo') punto = estado.noLeidos;
    menu.append(
      h('button', { type: 'button', class: estado.pestana === id ? 'activa' : '', onclick: () => cambiarPestana(id) },
        h('span', { class: 'ic' }, icono), h('span', null, nombre), punto ? h('span', { class: 'punto' }, punto > 99 ? '99+' : punto) : null)
    );
  });
}
function cambiarPestana(id) {
  if (id === 'chat') chatVisto = '';
  estado.pestana = id;
  estado.borrandoId = null;
  repintar();
  window.scrollTo({ top: 0 });
}

// ---------- lo que la app va aprendiendo ----------
// Guarda en la nube el lugar, la hora y el color que sueles usar para cada tipo de cita,
// y las palabras tuyas (nombres de clientes, máquinas, referencias) para no destrozarlas al dictar.
const PALABRAS_CLAVE_FUERA = new Set(['para', 'con', 'este', 'esta', 'unos', 'unas', 'desde', 'hasta', 'sobre', 'donde', 'cuando', 'nuevo', 'nueva']);

function claveDe(titulo) {
  const palabras = norm(titulo).replace(/[^a-z0-9ñ ]/g, ' ').split(/\s+/).filter((p) => p.length >= 4 && !PALABRAS_CLAVE_FUERA.has(p));
  return palabras.slice(0, 2).join(' ');
}

function recordado(tipo, titulo) {
  const clave = claveDe(titulo);
  if (!clave) return null;
  const exacto = estado.memoria.find((m) => m.tipo === tipo && m.clave === clave);
  if (exacto) return exacto.valor;
  const primera = clave.split(' ')[0];
  const parcial = estado.memoria.find((m) => m.tipo === tipo && m.clave.split(' ')[0] === primera);
  return parcial ? parcial.valor : null;
}

async function aprender(tipo, clave, valor) {
  if (!clave || !valor) return;
  const id = `${tipo}-${clave}`.replace(/[^a-z0-9ñ -]/gi, '_').slice(0, 100);
  const prev = estado.memoria.find((m) => m.id === id);
  const veces = prev && prev.valor === valor ? (prev.veces || 1) + 1 : 1;
  await almacen.guardar('memoria', id, { tipo, clave, valor, veces, actualizado: new Date().toISOString() });
}

async function aprenderDeCita(datos) {
  const clave = claveDe(datos.titulo);
  if (!clave) return;
  if (datos.lugar) await aprender('lugar', clave, datos.lugar);
  if (datos.horaIni) await aprender('hora', clave, datos.horaIni);
  if (datos.colorManual) await aprender('color', clave, String(datos.colorManual));
}

// Palabras tuyas: nombres propios y referencias (Stuart, Repetto, FsØ8, Gentiger…)
function aprenderPalabras(texto) {
  const trozos = (texto || '').split(/[\s,;.:()"«»]+/);
  const palabras = trozos
    .slice(1) // la primera palabra suele ir en mayúscula por ser el principio de la frase
    .filter((w) => w.length >= 4 && /[A-ZÁÉÍÓÚÑ0-9Ø]/.test(w));
  palabras.slice(0, 8).forEach((w) => aprender('palabra', norm(w), w));
}

function distancia(a, b) {
  if (Math.abs(a.length - b.length) > 1) return 9;
  const m = [];
  for (let i = 0; i <= a.length; i++) m[i] = [i];
  for (let j = 0; j <= b.length; j++) m[0][j] = j;
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      m[i][j] = Math.min(m[i - 1][j] + 1, m[i][j - 1] + 1, m[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
  }
  return m[a.length][b.length];
}

// Arregla una palabra mal dictada si se parece mucho a una tuya ya conocida.
function corregirPalabras(texto) {
  const conocidas = estado.memoria.filter((m) => m.tipo === 'palabra' && (m.veces || 1) >= 2);
  if (!conocidas.length) return { texto, cambios: [] };
  const cambios = [];
  const salida = texto.replace(/[\wÁÉÍÓÚÑáéíóúñØ-]{5,}/g, (w) => {
    const nw = norm(w);
    if (conocidas.some((c) => c.clave === nw)) return w;
    const cerca = conocidas.find((c) => distancia(nw, c.clave) === 1);
    if (cerca && cerca.valor.toLowerCase() !== w.toLowerCase()) {
      cambios.push(`${w} → ${cerca.valor}`);
      return cerca.valor;
    }
    return w;
  });
  return { texto: salida, cambios };
}

// ---------- tareas ----------
async function guardarTarea(t) {
  const id = t.id || almacen.nuevoId();
  const { id: _omitido, ...datos } = t;
  await almacen.guardar('tareas', id, {
    titulo: datos.titulo,
    prioridad: datos.prioridad || 'normal',
    fecha: datos.fecha || '',
    hora: datos.hora || '',
    origen: datos.origen || '',
    hecha: !!datos.hecha,
    creada: datos.creada || new Date().toISOString(),
    completada: datos.completada || '',
  });
  return id;
}

function marcarHecha(t) {
  estado.borrandoId = null;
  almacen.guardar('tareas', t.id, { hecha: true, completada: new Date().toISOString() });
  aviso(`Tarea terminada: ${t.titulo.slice(0, 50)}`, {
    texto: 'Deshacer',
    fn: () => almacen.guardar('tareas', t.id, { hecha: false, completada: '' }),
  });
}

function filaTarea(t) {
  const borrando = estado.borrandoId === t.id;
  const hoy = hoyIso();
  const vence = t.fecha && t.fecha <= hoy;
  return h('div', { class: `fila tarea ${borrando ? 'borrando' : ''}` },
    h('button', {
      class: 'circulo',
      type: 'button',
      'aria-label': 'Terminar tarea',
      onclick: () => {
        estado.borrandoId = borrando ? null : t.id;
        repintar();
      },
    }),
    h('div', { class: 'cuerpo' },
      h('div', { class: 'titulo', onclick: () => editarTarea(t), style: 'cursor:pointer' }, t.titulo),
      h('div', { class: 'meta' },
        h('span', { class: `etq ${t.prioridad || 'normal'}` }, t.prioridad === 'alta' ? 'Máxima' : t.prioridad === 'baja' ? 'Baja' : 'Normal'),
        t.fecha ? h('span', { class: vence ? 'etq vence' : '' }, `${vence && t.fecha < hoy ? 'Venció' : 'Para'} ${etiquetaDia(t.fecha).toLowerCase()}${t.hora ? ' · ' + t.hora : ''}`) : null,
        t.origen ? h('span', null, ` · ${t.origen}`) : null),
      borrando
        ? h('div', { class: 'acciones' },
          h('span', null, '¿Terminarla y quitarla de la lista?'),
          h('button', { class: 'btn pequeno peligro', type: 'button', onclick: () => marcarHecha(t) }, 'Sí, borrar'),
          h('button', { class: 'btn pequeno', type: 'button', onclick: () => { estado.borrandoId = null; repintar(); } }, 'No'))
        : null));
}

function editarTarea(t) {
  const nueva = !t || !t.id;
  const base = t || { titulo: '', prioridad: 'normal', fecha: '', origen: '' };
  const titulo = h('input', { type: 'text', value: base.titulo, placeholder: 'Qué hay que hacer' });
  const prio = h('select', null,
    ['alta', 'normal', 'baja'].map((p) => h('option', { value: p, selected: base.prioridad === p }, p === 'alta' ? 'Máxima prioridad' : mayus(p))));
  const fecha = h('input', { type: 'date', value: base.fecha || '' });
  const origen = h('input', { type: 'text', value: base.origen || '', placeholder: 'Opcional: de dónde viene' });
  const contenido = h('div', null,
    h('label', { class: 'campo' }, 'Tarea'), titulo,
    h('div', { class: 'dos-col' },
      h('div', null, h('label', { class: 'campo' }, 'Prioridad'), prio),
      h('div', null, h('label', { class: 'campo' }, 'Para el día'), fecha)),
    h('label', { class: 'campo' }, 'Nota'), origen);
  ventana(nueva ? 'Nueva tarea' : 'Editar tarea', contenido, [
    { texto: 'Cancelar' },
    {
      texto: 'Guardar',
      clase: 'primario',
      fn: async () => {
        if (!titulo.value.trim()) {
          titulo.focus();
          return false;
        }
        await guardarTarea({ ...base, titulo: titulo.value.trim(), prioridad: prio.value, fecha: fecha.value, origen: origen.value.trim() });
        aviso(nueva ? 'Tarea añadida' : 'Tarea guardada');
      },
    },
  ]);
}

async function importarTareasIniciales() {
  for (const t of TAREAS_INICIALES) {
    const existe = estado.tareas.find((x) => x.id === t.id);
    if (!existe) await guardarTarea(t);
  }
  aviso('Tareas iniciales importadas');
}

function vistaTareas() {
  const abiertas = tareasAbiertas();
  const hechas = estado.tareas.filter((t) => t.hecha).sort((a, b) => (b.completada || '').localeCompare(a.completada || ''));
  const campo = h('input', { type: 'text', placeholder: 'Nueva tarea…', 'aria-label': 'Nueva tarea' });
  const prio = h('select', { 'aria-label': 'Prioridad' }, h('option', { value: 'normal' }, 'Normal'), h('option', { value: 'alta' }, 'Máxima'), h('option', { value: 'baja' }, 'Baja'));
  const anadir = async () => {
    if (!campo.value.trim()) return;
    await guardarTarea({ titulo: campo.value.trim(), prioridad: prio.value });
    campo.value = '';
    aviso('Tarea añadida');
  };
  campo.addEventListener('keydown', (e) => e.key === 'Enter' && (e.preventDefault(), anadir()));
  const grupos = [['alta', 'Máxima prioridad'], ['normal', 'Normales'], ['baja', 'Baja prioridad']];
  const tarjeta = h('section', { class: 'tarjeta' },
    h('h2', null, 'Tareas pendientes', h('span', { class: 'suave' }, `${abiertas.length}`)),
    h('div', { class: 'nuevo' }, campo, prio, h('button', { class: 'btn primario', type: 'button', onclick: anadir }, 'Añadir')),
    !abiertas.length ? h('p', { class: 'vacio' }, 'No tienes tareas pendientes.') : null,
    grupos.map(([clave, nombre]) => {
      const l = abiertas.filter((t) => (t.prioridad || 'normal') === clave);
      return l.length ? [h('div', { class: 'grupo-cab' }, nombre), l.map(filaTarea)] : null;
    }),
    hechas.length
      ? h('details', { open: estado.verHechas ? true : null, ontoggle: (e) => { estado.verHechas = e.target.open; } },
        h('summary', null, `Terminadas (${hechas.length})`),
        hechas.slice(0, 30).map((t) =>
          h('div', { class: 'fila hechas' },
            h('div', { class: 'cuerpo' }, h('div', { class: 'titulo' }, t.titulo),
              h('div', { class: 'acciones' },
                h('button', { class: 'btn pequeno', type: 'button', onclick: () => almacen.guardar('tareas', t.id, { hecha: false, completada: '' }) }, 'Recuperar'),
                h('button', { class: 'btn pequeno peligro', type: 'button', onclick: async () => { if (await confirmar(`¿Eliminar para siempre «${t.titulo.slice(0, 60)}»?`, 'Sí, eliminar')) almacen.borrar('tareas', t.id); } }, 'Eliminar'))))))
      : null);
  const salida = [tarjeta];
  if (!estado.tareas.length) {
    salida.unshift(h('div', { class: 'banda' }, h('span', null, 'Todavía no hay tareas. ¿Importo las 9 que tenías en el panel de Claude?'),
      h('button', { class: 'btn pequeno primario', type: 'button', onclick: importarTareasIniciales }, 'Importar')));
  }
  return salida;
}

// ---------- agenda ----------
function bandaConectar() {
  if (estado.conectado || estado.modo === 'demo') return null;
  return h('div', { class: 'banda' },
    h('span', null, 'Toca la pantalla o pulsa Conectar para seguir viendo tus citas y tu correo de Google.'),
    h('button', { class: 'btn pequeno primario', type: 'button', onclick: conectarGoogle }, 'Conectar'));
}

function filaEvento(e, conBorrar) {
  return h('div', { class: 'fila' },
    h('div', { class: `franja ${claseColor(e.color)}` }),
    h('div', { class: 'hora' }, e.todoElDia ? 'Día' : horaDe(e.inicio)),
    h('div', { class: 'cuerpo' },
      h('div', { class: 'titulo' }, e.titulo),
      h('div', { class: 'meta' }, e.todoElDia ? 'Todo el día' : `${horaDe(e.inicio)} – ${horaDe(e.fin)}`),
      e.origen === 'outlook' ? h('div', { class: 'meta' }, h('span', { class: 'etq trabajo' }, 'Outlook')) : null,
      e.lugar
        ? h('div', { class: 'meta' },
          h('a', { class: 'enlace', href: `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(e.lugar)}`, target: '_blank', rel: 'noopener noreferrer' }, `📍 ${e.lugar}`))
        : null,
      conBorrar && e.origen !== 'outlook'
        ? h('div', { class: 'acciones' },
          h('button', { class: 'btn pequeno peligro', type: 'button', onclick: () => borrarCita(e) }, 'Borrar'))
        : null));
}

async function ponerUbicacion(e, lugar) {
  const antes = e.lugar || '';
  try {
    const nuevo = await estado.cuentas.actualizarEvento(e.id, { location: lugar });
    estado.eventos = estado.eventos.map((x) => (x.id === e.id ? nuevo : x));
    repintar();
    aviso(`Ubicación de ${nuevo.titulo}: ${lugar}`, {
      texto: 'Deshacer',
      fn: async () => {
        const v = await estado.cuentas.actualizarEvento(e.id, { location: antes });
        estado.eventos = estado.eventos.map((x) => (x.id === e.id ? v : x));
        repintar();
      },
    });
  } catch (err) {
    if (err.codigo === 'token') estado.conectado = false;
    aviso(`No se pudo cambiar la ubicación: ${err.message}`);
    repintar();
  }
}

async function borrarCita(e) {
  if (!(await confirmar(`¿Borrar la cita «${e.titulo}» de Google Calendar?`))) return;
  try {
    await estado.cuentas.borrarEvento(e.id);
    estado.eventos = estado.eventos.filter((x) => x.id !== e.id);
    repintar();
    aviso('Cita borrada');
  } catch (err) {
    aviso(`No se pudo borrar: ${err.message}`);
  }
}

const todosLosEventos = () => [...estado.eventos, ...estado.eventosOutlook].sort((a, b) => a.inicio - b.inicio);

function eventosDelDia(fechaIso) {
  return todosLosEventos().filter((e) => iso(e.inicio) === fechaIso || (e.todoElDia && iso(e.inicio) <= fechaIso && iso(e.fin) > fechaIso));
}

function nuevaCita(pre = {}) {
  if (!estado.conectado && estado.modo !== 'demo') {
    aviso('Primero conecta Google.');
    return;
  }
  const titulo = h('input', { type: 'text', value: pre.titulo || '', placeholder: 'Qué cita es' });
  const fecha = h('input', { type: 'date', value: pre.fecha || hoyIso() });
  const ini = h('input', { type: 'time', value: pre.horaIni || '' });
  const fin = h('input', { type: 'time', value: pre.horaFin || '' });
  const tipo = h('select', null,
    h('option', { value: 'auto' }, 'Color automático'),
    h('option', { value: 'medico' }, 'Médico (verde)'),
    h('option', { value: 'trabajo' }, 'Trabajo (amarillo)'),
    h('option', { value: 'social' }, 'Social (morado)'),
    h('option', { value: 'ninguno' }, 'Sin color'));
  const avisos = h('select', null,
    h('option', { value: 'norm' }, 'Avisos normales de Google'),
    h('option', { value: '15' }, '15 minutos antes'),
    h('option', { value: '60' }, '1 hora antes'),
    h('option', { value: '3' }, '3 avisos: 1 día, 2 h y 1 h antes'));
  if (pre.avisos && pre.avisos.length) avisos.value = pre.avisos.length >= 3 ? '3' : String(pre.avisos[0]) === '60' ? '60' : '15';
  const lugar = h('input', { type: 'text', value: pre.lugar || '', placeholder: 'Opcional: dónde es' });
  const contenido = h('div', null,
    h('label', { class: 'campo' }, 'Cita'), titulo,
    h('div', { class: 'dos-col' },
      h('div', null, h('label', { class: 'campo' }, 'Día'), fecha),
      h('div', null, h('label', { class: 'campo' }, 'Color'), tipo)),
    h('label', { class: 'campo' }, 'Lugar'), lugar,
    h('div', { class: 'dos-col' },
      h('div', null, h('label', { class: 'campo' }, 'Hora de inicio (vacío = todo el día)'), ini),
      h('div', null, h('label', { class: 'campo' }, 'Hora de fin (vacío = 1 hora)'), fin)),
    h('label', { class: 'campo' }, 'Avisos'), avisos);
  ventana('Nueva cita', contenido, [
    { texto: 'Cancelar' },
    {
      texto: 'Crear cita',
      clase: 'primario',
      fn: async () => {
        if (!titulo.value.trim() || !fecha.value) {
          titulo.focus();
          return false;
        }
        const color = tipo.value === 'auto' ? colorPorTexto(titulo.value).id : tipo.value === 'ninguno' ? null : COLORES[tipo.value];
        const lista = avisos.value === '3' ? [1440, 120, 60] : avisos.value === 'norm' ? [] : [Number(avisos.value)];
        await crearCita({ titulo: titulo.value.trim(), fecha: fecha.value, horaIni: ini.value || null, horaFin: fin.value || null, color, avisos: lista, lugar: lugar.value.trim(), colorManual: tipo.value === 'auto' ? null : color });
      },
    },
  ]);
}

async function crearCita(datos) {
  try {
    const e = await estado.cuentas.crearEvento(datos);
    aprenderDeCita(datos);
    aprenderPalabras(datos.titulo);
    estado.eventos = [...estado.eventos, e].sort((a, b) => a.inicio - b.inicio);
    repintar();
    aviso(`Cita creada: ${datos.titulo} · ${etiquetaDia(datos.fecha).toLowerCase()}${datos.horaIni ? ' a las ' + datos.horaIni : ''}`, {
      texto: 'Deshacer',
      fn: async () => {
        await estado.cuentas.borrarEvento(e.id);
        estado.eventos = estado.eventos.filter((x) => x.id !== e.id);
        repintar();
      },
    });
    return e;
  } catch (err) {
    if (err.codigo === 'token') estado.conectado = false;
    aviso(`No se pudo crear la cita: ${err.message}`);
    repintar();
  }
}

function vistaAgenda() {
  const dias = [];
  for (let i = 0; i < 15; i++) dias.push(iso(sumarDias(new Date(), i)));
  const con = dias.map((d) => [d, eventosDelDia(d)]).filter(([, l]) => l.length);
  return [
    bandaConectar(),
    h('section', { class: 'tarjeta' },
      h('h2', null, 'Próximos 15 días', h('button', { class: 'btn pequeno primario', type: 'button', onclick: () => nuevaCita() }, '+ Cita')),
      estado.errorCal ? h('p', { class: 'error' }, estado.errorCal) : null,
      !con.length ? h('p', { class: 'vacio' }, estado.conectado || estado.modo === 'demo' ? 'No tienes citas en estos días.' : 'Conecta Google para ver tu calendario.') : null,
      con.map(([d, l]) => [h('div', { class: 'dia' }, etiquetaDia(d)), l.map((e) => filaEvento(e, true))])),
  ];
}

// ---------- correo ----------
function convertirEnTarea(c, sug) {
  const t = { titulo: sug.titulo, prioridad: sug.prioridad || 'normal', origen: `Correo de ${c.de}, ${horaRelativa(c.fecha)}` };
  guardarTarea(t).then(() => {
    descartar(c.id);
    repintar();
    aviso('Tarea añadida desde el correo');
  });
}

// Remitentes que el usuario ha decidido no ver (se guardan en la nube y valen en todos los dispositivos).
const dominioDe = (email) => (email || '').toLowerCase().split('@')[1] || '';
function estaOculto(email) {
  const e = (email || '').toLowerCase();
  const d = dominioDe(e);
  return estado.ocultos.some(({ valor }) => {
    const v = (valor || '').toLowerCase();
    return v && (e === v || d === v || d.endsWith('.' + v));
  });
}
const idOculto = (valor) => valor.toLowerCase().replace(/[^a-z0-9.@-]/g, '_');

async function ocultarRemitente(c) {
  const valor = dominioDe(c.deEmail) || c.deEmail;
  const id = idOculto(valor);
  await almacen.guardar('ocultos', id, { valor, nombre: c.de, creada: new Date().toISOString() });
  aviso(`Ocultado: ${valor}`, { texto: 'Deshacer', fn: () => almacen.borrar('ocultos', id) });
}

const correosVisibles = () => (estado.filtroCorreo ? estado.correos.filter((c) => !estaOculto(c.deEmail)) : estado.correos);

function filaCorreo(c) {
  const sug = descartados().has(c.id) ? null : analizarCorreo(c);
  return h('div', { class: `fila ${c.noLeido ? 'nolei' : 'leido'}` },
    h('div', { class: 'cuerpo' },
      h('div', { class: 'meta' }, h('span', { class: 'de' }, c.de), ` · ${horaRelativa(c.fecha)}`),
      h('div', { class: 'titulo' }, c.asunto),
      h('div', { class: 'meta' }, c.resumen.slice(0, 140)),
      sug
        ? h('div', { class: 'sugerencia' },
          sug.tipo === 'cita' ? 'Parece una cita. ' : 'Parece una tarea. ',
          sug.tipo === 'cita'
            ? h('button', { class: 'btn pequeno primario', type: 'button', onclick: () => nuevaCita({ titulo: sug.titulo, fecha: sug.orden.fecha, horaIni: sug.orden.horaIni, horaFin: sug.orden.horaFin }) }, 'Crear cita')
            : h('button', { class: 'btn pequeno primario', type: 'button', onclick: () => convertirEnTarea(c, sug) }, 'Añadir como tarea'),
          ' ',
          h('button', { class: 'btn pequeno', type: 'button', onclick: () => { descartar(c.id); repintar(); } }, 'Descartar'))
        : null,
      h('div', { class: 'acciones' },
        c.enlace && c.enlace !== '#' ? h('a', { class: 'enlace', href: c.enlace, target: '_blank', rel: 'noopener noreferrer' }, c.origen === 'outlook' ? 'Abrir en Outlook' : 'Abrir en Gmail') : null,
        // Outlook es solo lectura y su bandeja no pasa por el filtro de Gmail
        c.origen === 'outlook' ? null : h('button', { class: 'btn pequeno', type: 'button', title: `No volver a ver correos de ${dominioDe(c.deEmail)}`, onclick: () => ocultarRemitente(c) }, 'Ocultar remitente'))));
}

function cambiarFiltro(filtrar) {
  if (estado.filtroCorreo === filtrar) return;
  estado.filtroCorreo = filtrar;
  localStorage.setItem('pv_filtro_correo', filtrar ? 'util' : 'todo');
  cargarGoogle();
}

function selectorFiltro() {
  return h('div', { class: 'nuevo' },
    h('button', { class: `btn pequeno ${estado.filtroCorreo ? 'primario' : ''}`, type: 'button', onclick: () => cambiarFiltro(true) }, 'Sin publicidad'),
    h('button', { class: `btn pequeno ${estado.filtroCorreo ? '' : 'primario'}`, type: 'button', onclick: () => cambiarFiltro(false) }, 'Todo el correo'),
    h('button', { class: 'btn pequeno', type: 'button', onclick: () => cargarGoogle() }, estado.cargando ? 'Actualizando…' : 'Actualizar'));
}

function tarjetaOutlook() {
  return h('section', { class: 'tarjeta' },
    h('h2', null, `Outlook · Tecnotac${estado.outlookConectado ? ' · ' + estado.noLeidosOutlook + ' sin leer' : ''}`,
      estado.outlookConectado
        ? h('button', { class: 'btn pequeno', type: 'button', onclick: () => cargarOutlook() }, 'Actualizar')
        : h('button', { class: 'btn pequeno primario', type: 'button', onclick: conectarOutlook }, 'Conectar Outlook')),
    estado.errorOutlook ? h('p', { class: 'error' }, estado.errorOutlook) : null,
    !estado.outlookConectado
      ? h('p', { class: 'suave' }, 'El correo del trabajo, solo lectura. No puede enviar ni borrar nada.')
      : null,
    estado.outlookConectado && !estado.correosOutlook.length ? h('p', { class: 'vacio' }, 'No hay correos.') : null,
    estado.correosOutlook.map(filaCorreo));
}

function tarjetaGmail() {
  return h('section', { class: 'tarjeta' },
    h('h2', null, `Gmail · ${estado.noLeidos} sin leer`, estado.filtroCorreo ? h('span', { class: 'suave' }, 'Sin publicidad ni redes') : null),
    selectorFiltro(),
    estado.errorCorreo ? h('p', { class: 'error' }, estado.errorCorreo) : null,
    !correosVisibles().length ? h('p', { class: 'vacio' }, estado.conectado || estado.modo === 'demo' ? (estado.filtroCorreo ? 'No hay correos sin publicidad.' : 'No hay correos.') : 'Conecta Google para ver tu correo.') : null,
    correosVisibles().map(filaCorreo));
}

function vistaCorreo() {
  return [
    bandaConectar(),
    h('div', { class: 'rejilla mitades' }, tarjetaOutlook(), tarjetaGmail()),
  ];
}

// ---------- resumen ----------
function vistaResumen() {
  const hoy = hoyIso();
  const manana = iso(sumarDias(new Date(), 1));
  const eventosHoy = eventosDelDia(hoy);
  const eventosManana = eventosDelDia(manana);
  const sugerencias = correosVisibles().filter((c) => c.noLeido && !descartados().has(c.id) && analizarCorreo(c)).length;
  const lineas = resumenDia({
    eventosHoy, eventosManana, tareas: estado.tareas, noLeidos: estado.noLeidos, sugerencias,
    googleConectado: estado.conectado || estado.modo === 'demo',
  });
  const prioridades = tareasAbiertas().filter((t) => t.prioridad === 'alta' || (t.fecha && t.fecha <= hoy)).slice(0, 6);
  const sinLeer = [...correosVisibles(), ...estado.correosOutlook].filter((c) => c.noLeido).sort((a, b) => b.fecha - a.fecha).slice(0, 5);
  return [
    bandaConectar(),
    h('section', { class: 'tarjeta destacada briefing' }, lineas.map((l) => h('p', null, l))),
    h('div', { class: 'rejilla dos' },
      h('section', { class: 'tarjeta' },
        h('h2', null, 'Agenda', h('button', { class: 'btn pequeno', type: 'button', onclick: () => cambiarPestana('agenda') }, 'Ver todo')),
        estado.errorCal ? h('p', { class: 'error' }, estado.errorCal) : null,
        !eventosHoy.length && !eventosManana.length ? h('p', { class: 'vacio' }, 'Sin citas hoy ni mañana.') : null,
        eventosHoy.length ? [h('div', { class: 'dia' }, 'Hoy'), eventosHoy.map((e) => filaEvento(e, false))] : null,
        eventosManana.length ? [h('div', { class: 'dia' }, 'Mañana'), eventosManana.map((e) => filaEvento(e, false))] : null),
      h('section', { class: 'tarjeta' },
        h('h2', null, 'Prioridades', h('button', { class: 'btn pequeno', type: 'button', onclick: () => cambiarPestana('tareas') }, 'Ver todas')),
        prioridades.length ? prioridades.map(filaTarea) : h('p', { class: 'vacio' }, 'Nada urgente.'))),
    h('section', { class: 'tarjeta' },
      h('h2', null, `Correos sin leer · ${estado.noLeidos + estado.noLeidosOutlook}`, h('button', { class: 'btn pequeno', type: 'button', onclick: () => cambiarPestana('correo') }, 'Abrir')),
      estado.filtroCorreo ? h('p', { class: 'suave' }, 'Sin contar publicidad ni redes sociales.') : null,
      estado.errorCorreo ? h('p', { class: 'error' }, estado.errorCorreo) : null,
      sinLeer.length ? sinLeer.map(filaCorreo) : h('p', { class: 'vacio' }, estado.conectado || estado.modo === 'demo' ? 'Nada sin leer.' : 'Sin conexión con Gmail.')),
  ];
}

// ---------- diario ----------
function vistaDiario() {
  const hoy = hoyIso();
  const hoyDoc = estado.diario.find((d) => d.id === hoy) || {};
  const bien = h('textarea', { placeholder: '¿Qué ha ido bien hoy?' }, hoyDoc.bien || '');
  const mal = h('textarea', { placeholder: '¿Qué no ha ido bien?' }, hoyDoc.mal || '');
  const mejorar = h('textarea', { placeholder: '¿Qué mejoro mañana?' }, hoyDoc.mejorar || '');
  let nota = hoyDoc.valor || 0;
  const estrellas = h('div', { class: 'estrellas' });
  const pintarEstrellas = () => {
    vaciar(estrellas);
    for (let i = 1; i <= 5; i++) estrellas.append(h('button', { type: 'button', class: i <= nota ? 'on' : '', 'aria-label': `${i} de 5`, onclick: () => { nota = i; pintarEstrellas(); } }, '★'));
  };
  pintarEstrellas();
  const guardarDia = async () => {
    await almacen.guardar('diario', hoy, { fecha: hoy, bien: bien.value.trim(), mal: mal.value.trim(), mejorar: mejorar.value.trim(), valor: nota });
    aviso('Diario guardado');
  };
  // Vacia los tres cuadros y las estrellas. Si el dia ya estaba guardado, tambien lo borra.
  const vaciarDia = async () => {
    const habia = bien.value.trim() || mal.value.trim() || mejorar.value.trim() || nota;
    if (habia && !(await confirmar('¿Vaciar lo escrito hoy?'))) return;
    bien.value = '';
    mal.value = '';
    mejorar.value = '';
    nota = 0;
    pintarEstrellas();
    if (hoyDoc.id) await almacen.borrar('diario', hoy);
    bien.focus();
  };
  const ultimos = estado.diario.filter((d) => d.id !== hoy).sort((a, b) => b.id.localeCompare(a.id)).slice(0, 14);
  const semana = estado.diario.filter((d) => d.valor && d.id >= iso(sumarDias(new Date(), -6)));
  const media = semana.length ? (semana.reduce((s, d) => s + d.valor, 0) / semana.length).toFixed(1) : null;
  const notas = [...estado.notas].sort((a, b) => (b.creada || '').localeCompare(a.creada || ''));
  return [
    h('section', { class: 'tarjeta' },
      h('h2', null, 'Diario de hoy', h('span', { class: 'suave' }, fechaLarga(new Date()))),
      h('label', { class: 'campo' }, 'Cómo ha ido el día'), estrellas,
      h('label', { class: 'campo' }, 'Qué ha ido bien'), bien,
      h('label', { class: 'campo' }, 'Qué no'), mal,
      h('label', { class: 'campo' }, 'Qué mejorar mañana'), mejorar,
      h('div', { class: 'ventana-pie' },
        h('button', { class: 'btn', type: 'button', onclick: vaciarDia }, 'Vaciar'),
        h('button', { class: 'btn primario', type: 'button', onclick: guardarDia }, 'Guardar'))),
    h('section', { class: 'tarjeta' },
      h('h2', null, 'Últimos días', media ? h('span', { class: 'suave' }, `Media de la semana: ${media} / 5 (${semana.length} días)`) : null),
      ultimos.length
        ? ultimos.map((d) => h('div', { class: 'fila' }, h('div', { class: 'cuerpo' },
          h('div', { class: 'titulo' }, `${etiquetaDia(d.id)} ${d.valor ? '· ' + '★'.repeat(d.valor) : ''}`),
          d.bien ? h('div', { class: 'meta diario-nota' }, `Bien: ${d.bien}`) : null,
          d.mal ? h('div', { class: 'meta diario-nota' }, `No: ${d.mal}`) : null,
          d.mejorar ? h('div', { class: 'meta diario-nota' }, `Mejorar: ${d.mejorar}`) : null,
          h('div', { class: 'acciones' }, h('button', { class: 'btn pequeno peligro', type: 'button', onclick: async () => { if (await confirmar(`¿Borrar el día ${etiquetaDia(d.id)}?`)) almacen.borrar('diario', d.id); } }, 'Borrar')))))
        : h('p', { class: 'vacio' }, 'Aún no hay días anteriores.')),
    h('section', { class: 'tarjeta' },
      h('h2', null, 'Notas rápidas', h('span', { class: 'suave' }, 'Escribe «nota taller: …» en la caja de órdenes')),
      notas.length
        ? notas.slice(0, 30).map((n) => h('div', { class: 'fila' }, h('div', { class: 'cuerpo' },
          h('div', { class: 'meta' }, `${n.tema ? n.tema + ' · ' : ''}${(n.creada || '').slice(0, 10)}`),
          h('div', { class: 'diario-nota' }, n.texto),
          h('div', { class: 'acciones' }, h('button', { class: 'btn pequeno peligro', type: 'button', onclick: async () => { if (await confirmar('¿Borrar esta nota?')) almacen.borrar('notas', n.id); } }, 'Borrar')))))
        : h('p', { class: 'vacio' }, 'Sin notas.')),
  ];
}

// ---------- correo ----------
function ventanaCorreo(pre = {}) {
  const para = h('input', { type: 'email', value: pre.para || '', placeholder: 'direccion@ejemplo.com' });
  const asunto = h('input', { type: 'text', value: pre.asunto || '', placeholder: 'Asunto' });
  const cuerpo = h('textarea', { style: 'min-height:120px' }, pre.cuerpo || '');
  const contenido = h('div', null,
    h('label', { class: 'campo' }, 'Para'), para,
    h('label', { class: 'campo' }, 'Asunto'), asunto,
    h('label', { class: 'campo' }, 'Mensaje'), cuerpo,
    h('p', { class: 'suave', style: 'margin-top:10px' }, 'Se enviará desde tu Gmail. Repásalo antes.'));
  ventana('Enviar correo', contenido, [
    { texto: 'Cancelar' },
    {
      texto: 'Enviar',
      clase: 'primario',
      fn: async () => {
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(para.value.trim())) {
          aviso('La dirección no es válida.');
          para.focus();
          return false;
        }
        if (!cuerpo.value.trim() && !asunto.value.trim()) {
          asunto.focus();
          return false;
        }
        try {
          await estado.cuentas.enviarCorreo({ para: para.value.trim(), asunto: asunto.value.trim(), cuerpo: cuerpo.value });
          aviso(`Correo enviado a ${para.value.trim()}`);
        } catch (err) {
          if (err.estado === 403 || /scope|permis/i.test(err.message)) {
            estado.conectado = false;
            repintar();
            aviso('Falta el permiso de envío: pulsa Conectar y acepta "Enviar correo en tu nombre".');
          } else {
            aviso(`No se pudo enviar: ${err.message}`);
          }
          return false;
        }
      },
    },
  ]);
}

// ---------- órdenes ----------
async function ejecutarOrden(texto) {
  const o = parseOrden(texto);
  if (o.tipo === 'tarea') {
    if (!o.titulo) return 'No he entendido qué tarea quieres. Prueba con «tarea cambiar las brocas el viernes».';
    const id = await guardarTarea({ titulo: o.titulo, prioridad: o.prioridad, fecha: o.fecha, hora: o.horaIni || '' });
    aprenderPalabras(o.titulo);
    const txt = `Tarea creada: ${o.titulo}${o.fecha ? ' · ' + etiquetaDia(o.fecha).toLowerCase() : ''}${o.prioridad === 'alta' ? ' · máxima prioridad' : ''}`;
    aviso(txt, { texto: 'Deshacer', fn: () => almacen.borrar('tareas', id) });
    return txt;
  }
  if (o.tipo === 'cita') {
    if (!o.titulo) return 'No he entendido qué cita crear.';
    if (!estado.conectado && estado.modo !== 'demo') return 'Para crear citas tengo que conectarme a Google. Pulsa Conectar arriba.';
    // Lo que ya sabe de este tipo de cita
    const lugarSabido = (o.lugar ? await mejorarLugar(o.lugar) : '') || recordado('lugar', o.titulo) || '';
    const colorSabido = o.color || recordado('color', o.titulo) || null;
    if (!o.horaIni) {
      const horaSabida = recordado('hora', o.titulo);
      estado.pendiente = { tipo: 'cita', datos: { titulo: o.titulo, fecha: o.fecha, avisos: o.avisos, lugar: lugarSabido, color: colorSabido }, horaSugerida: horaSabida };
      return horaSabida
        ? `¿A qué hora es «${o.titulo}»? La última vez fue a las ${horaSabida}: dime «sí» y la pongo así, o dame otra hora.`
        : `¿A qué hora es «${o.titulo}»? Dime solo la hora.`;
    }
    const e = await crearCita({ titulo: o.titulo, fecha: o.fecha, horaIni: o.horaIni, horaFin: o.horaFin, color: colorSabido, avisos: o.avisos, lugar: lugarSabido });
    if (!e) return 'No he podido crear la cita.';
    const recuerdo = !o.lugar && lugarSabido ? ' (el sitio de siempre)' : '';
    return `Cita creada: ${o.titulo} · ${etiquetaDia(o.fecha).toLowerCase()} a las ${o.horaIni}${lugarSabido ? ' en ' + lugarSabido + recuerdo : ''}${o.avisos && o.avisos.length ? ` · ${o.avisos.length} aviso${o.avisos.length > 1 ? 's' : ''}` : ''}`;
  }
  if (o.tipo === 'correo') {
    if (!estado.conectado && estado.modo !== 'demo') return 'Para enviar correos tengo que conectarme a Google.';
    const datos = { para: o.para, asunto: o.asunto, cuerpo: o.cuerpo };
    estado.pendiente = { tipo: 'correo', datos };
    if (!datos.para) return 'Tengo el correo preparado, pero ¿a qué dirección lo mando?';
    return `${textoCorreo(datos)}\n\n¿Lo envío? Dime «sí», o «no» para dejarlo. También puedes decirme «asunto: …» o «cuerpo: …» para cambiarlo.`;
  }
  if (o.tipo === 'ubicacion') {
    if (!estado.conectado && estado.modo !== 'demo') return 'Para cambiar citas tengo que conectarme a Google.';
    let citas = estado.eventos.filter((e) => coincide(e.titulo, o.busca));
    // Si no está en las próximas dos semanas, se busca en todo el año que viene
    if (!citas.length || o.fecha) {
      try {
        const lejos = (await estado.cuentas.buscarEventos(o.busca)).filter((e) => coincide(e.titulo, o.busca));
        const ids = new Set(citas.map((e) => e.id));
        citas = [...citas, ...lejos.filter((e) => !ids.has(e.id))];
      } catch { /* sin conexión: se queda con lo que hay */ }
    }
    if (o.fecha) {
      const delDia = citas.filter((e) => iso(e.inicio) === o.fecha);
      if (delDia.length) citas = delDia;
    }
    if (!citas.length) return `No encuentro ninguna cita que se llame «${o.busca}»${o.fecha ? ' el ' + etiquetaDia(o.fecha).toLowerCase() : ''} en tu calendario.`;
    if (citas.length > 1) return `Hay varias que encajan: ${citas.slice(0, 3).map((e) => `${e.titulo.slice(0, 30)} (${etiquetaDia(iso(e.inicio)).toLowerCase()})`).join(' / ')}. Dime también el día.`;
    // Busca la dirección real (p. ej. «Imed de Alicante» → calle y número) para que el enlace de Maps sea exacto
    let lugar = o.lugar;
    try { lugar = await mejorarLugar(o.lugar); } catch { /* sin internet: el nombre tal cual */ }
    await ponerUbicacion(citas[0], lugar);
    return `Ubicación de «${citas[0].titulo}» (${etiquetaDia(iso(citas[0].inicio)).toLowerCase()}): ${lugar}`;
  }
  if (o.tipo === 'nota') {
    const id = almacen.nuevoId();
    await almacen.guardar('notas', id, { tema: o.tema, texto: o.texto, creada: new Date().toISOString() });
    aprenderPalabras(`${o.tema} ${o.texto}`);
    const txt = `Nota guardada${o.tema ? ' en ' + o.tema : ''}: ${o.texto}`;
    aviso(`Nota guardada${o.tema ? ' en ' + o.tema : ''}`, { texto: 'Deshacer', fn: () => almacen.borrar('notas', id) });
    return txt;
  }
  if (o.tipo === 'completar') {
    const l = tareasAbiertas().filter((t) => coincide(t.titulo, o.busca));
    if (l.length === 1) {
      marcarHecha(l[0]);
      return `Hecha: ${l[0].titulo}`;
    }
    return l.length ? `Hay varias: ${l.slice(0, 3).map((t) => t.titulo.slice(0, 35)).join(' / ')}. ¿Cuál?` : 'No encuentro esa tarea.';
  }
  if (o.tipo === 'borrar') {
    const buscaCita = o.objeto && /cita|reunion|evento/.test(o.objeto);
    const tareas = !buscaCita && o.objeto !== 'nota' ? tareasAbiertas().filter((t) => coincide(t.titulo, o.busca)) : [];
    const citas = o.objeto !== 'tarea' && o.objeto !== 'nota' ? estado.eventos.filter((e) => coincide(e.titulo, o.busca)) : [];
    const notas = o.objeto === 'nota' ? estado.notas.filter((x) => coincide(x.texto, o.busca)) : [];
    const total = tareas.length + citas.length + notas.length;
    if (total === 0) return 'No encuentro nada con ese nombre.';
    if (total > 1) return 'Hay varias coincidencias. Sé un poco más concreto.';
    if (tareas.length) {
      marcarHecha(tareas[0]);
      return `Quitada de la lista: ${tareas[0].titulo}`;
    }
    if (citas.length) {
      await borrarCita(citas[0]);
      return `Cita borrada: ${citas[0].titulo}`;
    }
    if (await confirmar('¿Borrar esa nota?')) {
      almacen.borrar('notas', notas[0].id);
      return 'Nota borrada.';
    }
    return 'No he borrado nada.';
  }
  return 'No te he entendido. Escribe «ayuda» y te digo lo que sé hacer.';
}

// ---------- chat ----------
function textoCorreo(d) {
  return `Para: ${d.para || '(falta)'}\nAsunto: ${d.asunto || '(sin asunto)'}\n\n${d.cuerpo || '(vacío)'}`;
}

async function enviarPendiente(d) {
  try {
    await estado.cuentas.enviarCorreo({ para: d.para, asunto: d.asunto || '(sin asunto)', cuerpo: d.cuerpo || '' });
    aprenderPalabras(`${d.asunto} ${d.cuerpo}`);
    return `Correo enviado a ${d.para}.`;
  } catch (err) {
    if (err.estado === 403 || /scope|permis/i.test(err.message)) {
      estado.conectado = false;
      repintar();
      return 'Me falta el permiso para enviar. Entra en ⚙ Ajustes → Volver a conectar Google y acepta «Enviar correo en tu nombre». Luego repítemelo.';
    }
    return `No he podido enviarlo: ${err.message}`;
  }
}

const AYUDA = [
  'Esto es lo que sé hacer:',
  '• Tareas: «tarea urgente llamar a Stuart mañana», «hecha tarea brocas», «borra la tarea del postprocesador».',
  '• Citas: «cita dentista el jueves a las 17:30 en Clínica Petrer», «pon en el calendario "Comida con Ángela" mañana a las 14:00 y avísame una hora antes».',
  '• Cambiar una cita: «a la cita de "Marta" añade la ubicación Restaurante Krokante».',
  '• Correos: «envía un correo a juan@empresa.es con el asunto "Pedido" y el cuerpo "Lo necesito el lunes"».',
  '• Notas: «nota taller: FsØ8 ranurado a 0,5 mm».',
  '• Preguntas: «¿qué tengo mañana?», «¿cuántas tareas me quedan?», «¿cuál es mi próxima cita?», «¿correos sin leer?».',
].join('\n');

function listaEventosTexto(l) {
  return l.map((e) => `• ${e.todoElDia ? 'Todo el día' : horaDe(e.inicio)} · ${e.titulo}${e.lugar ? ' (' + e.lugar + ')' : ''}`).join('\n');
}

async function responderPregunta(p) {
  const hoy = hoyIso();
  if (p.sobre === 'lugar') {
    try {
      const l = await red.buscarLugar(p.consulta);
      if (!l.length) return `No encuentro «${p.consulta}» en el mapa. Prueba añadiendo el pueblo.`;
      return `He encontrado ${l.length === 1 ? 'esto' : 'estos sitios'}:\n${l.map((x) => `📍 ${x.direccion}\n${x.maps}`).join('\n')}\n(Datos de © OpenStreetMap)`;
    } catch (err) {
      return `No he podido buscar en el mapa: ${err.message}`;
    }
  }
  if (p.sobre === 'tiempo') {
    try {
      const t = await red.tiempo(p.consulta, p.fecha);
      if (t.fueraDeRango) return 'Solo tengo la previsión de las dos próximas semanas.';
      return `${etiquetaDia(t.fecha)} en ${t.sitio}: ${t.cielo}, entre ${t.min} y ${t.max} °C, ${t.lluvia ?? 0} % de probabilidad de lluvia y viento de hasta ${t.viento} km/h.`;
    } catch (err) {
      return `No he podido consultar el tiempo: ${err.message}`;
    }
  }
  if (p.sobre === 'saber') {
    try {
      const w = await red.saber(p.consulta);
      if (!w || !w.resumen) return `No encuentro nada claro sobre «${p.consulta}» en la Wikipedia.`;
      const corto = w.resumen.length > 600 ? w.resumen.slice(0, 600).replace(/\s+\S*$/, '') + '…' : w.resumen;
      return `${w.titulo}: ${corto}\nMás en la Wikipedia: ${w.enlace}`;
    } catch (err) {
      return `No he podido buscarlo: ${err.message}`;
    }
  }
  if (p.sobre === 'saludo') {
    return resumenDia({
      eventosHoy: eventosDelDia(hoy),
      eventosManana: eventosDelDia(iso(sumarDias(new Date(), 1))),
      tareas: estado.tareas,
      noLeidos: estado.noLeidos,
      sugerencias: 0,
      googleConectado: estado.conectado || estado.modo === 'demo',
    }).join('\n');
  }
  if (p.sobre === 'ayuda') return AYUDA;
  if (p.sobre === 'proxima') {
    const ahora = new Date();
    const sig = [...estado.eventos].filter((e) => e.inicio > ahora).sort((a, b) => a.inicio - b.inicio)[0];
    if (!sig) return 'No tienes ninguna cita por delante en los próximos 15 días.';
    const faltan = Math.round((sig.inicio - ahora) / 60000);
    const cuanto = faltan < 60 ? `en ${faltan} min` : faltan < 1440 ? `en ${Math.round(faltan / 60)} h` : etiquetaDia(iso(sig.inicio)).toLowerCase();
    return `Tu próxima cita es «${sig.titulo}», ${cuanto}, a las ${horaDe(sig.inicio)}${sig.lugar ? ' en ' + sig.lugar : ''}.`;
  }
  if (p.sobre === 'correo') {
    if (!estado.conectado && estado.modo !== 'demo') return 'No estoy conectado a Gmail ahora mismo.';
    const sinLeer = [...correosVisibles(), ...estado.correosOutlook].filter((c) => c.noLeido).sort((a, b) => b.fecha - a.fecha);
    if (!estado.noLeidos && !estado.noLeidosOutlook) return 'No tienes correos sin leer.';
    const quien = [...new Set(sinLeer.slice(0, 5).map((c) => c.de))].join(', ');
    const trabajo = estado.outlookConectado ? ` y ${estado.noLeidosOutlook} en el Outlook del trabajo` : '';
    return `Tienes ${estado.noLeidos} correos sin leer en Gmail${estado.filtroCorreo ? ' (sin contar publicidad)' : ''}${trabajo}.${quien ? '\nLos últimos, de: ' + quien + '.' : ''}`;
  }
  if (p.sobre === 'tareas') {
    const abiertas = tareasAbiertas();
    if (!abiertas.length) return 'No te queda ninguna tarea pendiente.';
    const delDia = p.fecha ? abiertas.filter((t) => t.fecha === p.fecha) : null;
    const lista = delDia && delDia.length ? delDia : abiertas;
    const cab = delDia && delDia.length
      ? `Para ${etiquetaDia(p.fecha).toLowerCase()} tienes ${lista.length}:`
      : `Tienes ${abiertas.length} tareas pendientes, ${abiertas.filter((t) => t.prioridad === 'alta').length} de máxima prioridad:`;
    return `${cab}\n${lista.slice(0, 10).map((t) => `• ${t.titulo}${t.fecha ? ' · ' + etiquetaDia(t.fecha).toLowerCase() : ''}`).join('\n')}`;
  }
  if (p.sobre === 'agenda') {
    if (!estado.conectado && estado.modo !== 'demo') return 'No estoy conectado al calendario ahora mismo.';
    const dia = p.fecha || hoy;
    const l = eventosDelDia(dia);
    const etq = etiquetaDia(dia).toLowerCase();
    if (!l.length) return `No tienes nada en la agenda para ${etq}.`;
    const tareasDia = tareasAbiertas().filter((t) => t.fecha === dia);
    return `Agenda de ${etq}:\n${listaEventosTexto(l)}${tareasDia.length ? `\nY ${tareasDia.length} tarea${tareasDia.length > 1 ? 's' : ''} para ese día.` : ''}`;
  }
  if (p.sobre === 'resumen') {
    return resumenDia({
      eventosHoy: eventosDelDia(hoy),
      eventosManana: eventosDelDia(iso(sumarDias(new Date(), 1))),
      tareas: estado.tareas,
      noLeidos: estado.noLeidos,
      sugerencias: 0,
      googleConectado: estado.conectado || estado.modo === 'demo',
    }).join('\n');
  }
  return 'Eso no sé contestarlo todavía. Escribe «ayuda» y te digo lo que sé hacer.';
}

async function apuntarChat(rol, texto) {
  const id = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`;
  await almacen.guardar('chat', id, { rol, texto, creado: new Date().toISOString() });
  // La conversación no crece sin fin: se queda con los 200 últimos mensajes.
  if (estado.chat.length > 220) {
    const viejos = [...estado.chat].sort((a, b) => (a.creado || '').localeCompare(b.creado || '')).slice(0, estado.chat.length - 200);
    for (const m of viejos) almacen.borrar('chat', m.id);
  }
}

// ---------- IA local ----------
let ultimoPintadoIA = 0;
function progresoIA(texto, fraccion) {
  const pct = fraccion ? ` ${Math.round(fraccion * 100)} %` : '';
  estado.progresoIA = `${String(texto).split('.')[0].slice(0, 80)}${pct}`;
  if (Date.now() - ultimoPintadoIA > 600) {
    ultimoPintadoIA = Date.now();
    repintar();
  }
}

const GENERICAS = new Set(['restaurante', 'bar', 'cafeteria', 'cafe', 'hotel', 'clinica', 'hospital', 'centro', 'calle', 'avenida', 'plaza', 'playa', 'sala', 'oficina', 'tienda', 'casa', 'colegio', 'instituto', 'ayuntamiento', 'taller', 'san', 'santa', 'dental', 'medico']);

// Si el lugar es un sitio con nombre (Krokante, IMED…), busca su dirección real en el mapa.
async function mejorarLugar(lugar) {
  if (!lugar || /\d/.test(lugar)) return lugar;
  const distintivas = norm(lugar).split(/\s+/).filter((w) => w.length >= 4 && !GENERICAS.has(w));
  if (!distintivas.length) return lugar;
  const r = await red.resolverLugar(lugar);
  if (!r) return lugar;
  const nombre = norm(r.nombre);
  return distintivas.some((w) => nombre.includes(w)) ? r.direccion : lugar;
}

function describirAccion(x) {
  if (x.tipo === 'tarea') return `Tarea: ${x.titulo}${x.fecha ? ' · ' + etiquetaDia(x.fecha).toLowerCase() : ''}${x.prioridad === 'alta' ? ' · máxima prioridad' : ''}`;
  if (x.tipo === 'cita') return `Cita: ${x.titulo} · ${etiquetaDia(x.fecha).toLowerCase()}${x.horaIni ? ' a las ' + x.horaIni : ''}${x.lugar ? ' · ' + x.lugar : ''}`;
  if (x.tipo === 'nota') return `Nota${x.tema ? ' (' + x.tema + ')' : ''}: ${x.texto}`;
  return '';
}

async function ejecutarAccionIA(x) {
  if (x.tipo === 'tarea') {
    const id = await guardarTarea({ titulo: x.titulo, prioridad: x.prioridad || 'normal', fecha: x.fecha || '' });
    aprenderPalabras(x.titulo);
    aviso(`Tarea creada: ${x.titulo}`, { texto: 'Deshacer', fn: () => almacen.borrar('tareas', id) });
    return `Hecho. ${describirAccion(x)}`;
  }
  if (x.tipo === 'cita') {
    if (!estado.conectado && estado.modo !== 'demo') return 'Para crear citas tengo que conectarme a Google.';
    const e = await crearCita({ titulo: x.titulo, fecha: x.fecha, horaIni: x.horaIni, horaFin: null, lugar: x.lugar, color: recordado('color', x.titulo) || colorPorTexto(x.titulo).id, avisos: [] });
    return e ? `Hecho. ${describirAccion(x)}` : 'No he podido crear la cita.';
  }
  if (x.tipo === 'nota') {
    const id = almacen.nuevoId();
    await almacen.guardar('notas', id, { tema: x.tema || '', texto: x.texto, creada: new Date().toISOString() });
    return `Hecho. ${describirAccion(x)}`;
  }
  return 'No sé hacer eso todavía.';
}

// La IA traduce la frase a una acción; aquí se convierte en algo que la app sabe hacer.
async function accionDeIA(a, texto) {
  const fh = (cuando, hora) => parseSoloHoraFecha(`${cuando || ''} ${hora ? 'a las ' + hora.replace(/^a las\s+/i, '') : ''}`.trim());
  switch (a.accion) {
    case 'charla':
      return a.respuesta || '¡Aquí estoy! Escribe «ayuda» si quieres ver lo que sé hacer.';
    case 'pregunta_agenda': {
      const f = fh(a.cuando).fecha || hoyIso();
      return responderPregunta({ sobre: 'agenda', fecha: f });
    }
    case 'pregunta_tareas':
      return responderPregunta({ sobre: 'tareas', fecha: fh(a.cuando).fecha });
    case 'pregunta_correo':
      return responderPregunta({ sobre: 'correo' });
    case 'buscar_lugar':
      return responderPregunta({ sobre: 'lugar', consulta: a.consulta || a.lugar || texto });
    case 'tiempo':
      return responderPregunta({ sobre: 'tiempo', consulta: a.consulta || '', fecha: fh(a.cuando).fecha || hoyIso() });
    case 'saber':
      return responderPregunta({ sobre: 'saber', consulta: a.consulta || texto });
    case 'correo': {
      const datos = { para: (/[\w.+-]+@[\w-]+\.[\w.-]+/.exec(`${a.para} ${texto}`) || [''])[0], asunto: a.asunto || '', cuerpo: a.cuerpo || '' };
      estado.pendiente = { tipo: 'correo', datos };
      if (!datos.para) return 'Te preparo el correo, pero ¿a qué dirección lo mando?';
      return `${textoCorreo(datos)}\n\n¿Lo envío?`;
    }
    case 'cita': {
      const x = fh(a.cuando, a.hora);
      const titulo = mayus(a.titulo || texto.slice(0, 60));
      const lugar = a.lugar ? await mejorarLugar(a.lugar) : recordado('lugar', titulo) || '';
      const fecha = x.fecha || hoyIso();
      if (!x.horaIni) {
        const horaSabida = recordado('hora', titulo);
        estado.pendiente = { tipo: 'cita', datos: { titulo, fecha, lugar, avisos: [], color: recordado('color', titulo) }, horaSugerida: horaSabida };
        return horaSabida ? `Entiendo que es una cita: «${titulo}», ${etiquetaDia(fecha).toLowerCase()}. ¿A las ${horaSabida} como la última vez? Dime «sí» u otra hora.` : `Entiendo que es una cita: «${titulo}», ${etiquetaDia(fecha).toLowerCase()}. ¿A qué hora?`;
      }
      const accion = { tipo: 'cita', titulo, fecha, horaIni: x.horaIni, lugar };
      estado.pendiente = { tipo: 'ia', accion };
      return `He entendido esto:\n${describirAccion(accion)}\n¿Lo hago? (sí / no)`;
    }
    case 'nota': {
      const accion = { tipo: 'nota', tema: mayus(a.titulo || ''), texto: a.cuerpo || texto };
      estado.pendiente = { tipo: 'ia', accion };
      return `He entendido esto:\n${describirAccion(accion)}\n¿La guardo? (sí / no)`;
    }
    default: {
      const dicePrisa = /\b(urgente|urge|importante|cuanto antes|sin falta|prioridad)\b/.test(norm(texto));
      const accion = { tipo: 'tarea', titulo: mayus(a.titulo || texto.slice(0, 80)), fecha: fh(a.cuando).fecha, prioridad: a.prioridad === 'alta' && dicePrisa ? 'alta' : 'normal' };
      estado.pendiente = { tipo: 'ia', accion };
      return `He entendido esto:\n${describirAccion(accion)}\n¿Lo apunto? (sí / no)`;
    }
  }
}

async function consultarIA(texto) {
  estado.pensando = true;
  estado.progresoIA = ia.cargada() ? 'Pensando…' : 'Preparando la IA (la primera vez tarda un poco)…';
  repintar();
  try {
    const a = await ia.interpretar(texto, progresoIA);
    estado.progresoIA = 'Pensando…';
    return await accionDeIA(a, texto);
  } catch (err) {
    console.error('IA', err);
    // Si la IA falla, las reglas de siempre
    const r = await ejecutarOrden(texto);
    return `${r}\n(La IA no ha podido: ${err.message})`;
  } finally {
    estado.pensando = false;
    estado.progresoIA = '';
    repintar();
  }
}

async function activarIA(pref) {
  ia.guardarPreferencia(pref);
  cambiarPestana('chat');
  await apuntarChat('el', pref === 'nano' ? 'Preparo la IA de Chrome…' : `Descargo la IA ${ia.MODELOS_IA[pref].nombre.toLowerCase()} (${ia.MODELOS_IA[pref].tamano}, solo esta vez). Puedes seguir usando la app mientras.`);
  estado.pensando = true;
  repintar();
  try {
    await ia.cargar(pref, progresoIA);
    await apuntarChat('el', 'IA lista. Ahora, cuando no entienda una frase con las reglas, se la paso a ella y te pido confirmación antes de hacer nada.');
  } catch (err) {
    ia.guardarPreferencia('off');
    await apuntarChat('el', `No he podido activar la IA en este dispositivo: ${err.message}`);
  } finally {
    estado.pensando = false;
    estado.progresoIA = '';
    repintar();
  }
}

async function procesarMensaje(textoOriginal) {
  await apuntarChat('yo', textoOriginal);
  const arreglo = corregirPalabras(textoOriginal);
  const texto = arreglo.texto;
  const nota = arreglo.cambios.length ? `\n(He entendido: ${arreglo.cambios.join(', ')})` : '';
  let respuesta;
  let informativa = false;
  try {
    // ¿Estaba esperando que confirmaras lo que entendió la IA?
    if (estado.pendiente && estado.pendiente.tipo === 'ia') {
      const tn = norm(texto).trim();
      const accion = estado.pendiente.accion;
      if (/^(si|sí|vale|ok|okey|dale|adelante|hazlo|apuntalo|guardala|correcto|perfecto)\b/.test(tn)) {
        estado.pendiente = null;
        respuesta = await ejecutarAccionIA(accion);
        await apuntarChat('el', respuesta);
        return respuesta;
      }
      if (/^(no|cancela|dejalo|nada|olvidalo)\b/.test(tn)) {
        estado.pendiente = null;
        respuesta = 'Vale, no hago nada.';
        await apuntarChat('el', respuesta);
        return respuesta;
      }
      estado.pendiente = null;
    }
    // ¿Estaba esperando que confirmaras un correo?
    if (estado.pendiente && estado.pendiente.tipo === 'correo') {
      const d = estado.pendiente.datos;
      const tn = norm(texto).trim();
      const email = (/[\w.+-]+@[\w-]+\.[\w.-]+/.exec(texto) || [''])[0];
      const mAs = /^(?:el\s+)?asunto\s*:?\s*(.+)$/i.exec(texto.trim());
      const mCu = /^(?:el\s+)?(?:cuerpo|mensaje|texto)\s*:?\s*(.+)$/i.exec(texto.trim());
      if (/^(si|sí|vale|ok|okey|dale|adelante|envia|envialo|enviala|confirmo|correcto|perfecto)\b/.test(tn)) {
        estado.pendiente = null;
        respuesta = d.para ? await enviarPendiente(d) : 'Me falta la dirección. ¿A quién se lo mando?';
        if (!d.para) estado.pendiente = { tipo: 'correo', datos: d };
        await apuntarChat('el', respuesta);
        return respuesta;
      }
      if (/^(no|cancela|dejalo|dejalo ya|nada|olvidalo)\b/.test(tn)) {
        estado.pendiente = null;
        respuesta = 'Vale, no lo envío.';
        await apuntarChat('el', respuesta);
        return respuesta;
      }
      if (mAs || mCu || email) {
        if (mAs) d.asunto = mAs[1].trim().replace(/^["«]|["»]$/g, '');
        if (mCu) d.cuerpo = mCu[1].trim().replace(/^["«]|["»]$/g, '');
        if (email) d.para = email;
        respuesta = `${textoCorreo(d)}\n\n¿Lo envío?`;
        await apuntarChat('el', respuesta);
        if (estado.pestana !== 'chat') cambiarPestana('chat');
        return respuesta;
      }
      estado.pendiente = null;
    }
    // ¿Estaba esperando un dato que faltaba?
    if (estado.pendiente && estado.pendiente.tipo === 'cita') {
      const sugerida = estado.pendiente.horaSugerida;
      if (sugerida && /^(si|sí|vale|ok|eso|igual|como siempre|la misma|lo mismo)\b/.test(norm(texto).trim())) {
        const d = estado.pendiente.datos;
        estado.pendiente = null;
        const e = await crearCita({ ...d, horaIni: sugerida });
        respuesta = e ? `Cita creada: ${d.titulo} · ${etiquetaDia(d.fecha).toLowerCase()} a las ${sugerida}${d.lugar ? ' en ' + d.lugar : ''}` : 'No he podido crear la cita.';
        await apuntarChat('el', respuesta);
        return respuesta;
      }
      const extra = parseSoloHoraFecha(texto);
      if (extra.horaIni) {
        const d = estado.pendiente.datos;
        estado.pendiente = null;
        const e = await crearCita({ ...d, fecha: extra.fecha || d.fecha, horaIni: extra.horaIni, horaFin: extra.horaFin, color: d.color || colorPorTexto(d.titulo).id });
        respuesta = e
          ? `Cita creada: ${d.titulo} · ${etiquetaDia(extra.fecha || d.fecha).toLowerCase()} a las ${extra.horaIni}`
          : 'No he podido crear la cita.';
        await apuntarChat('el', respuesta);
        return respuesta;
      }
      if (/^(no|dejalo|déjalo|nada|cancela)\b/i.test(texto.trim())) {
        estado.pendiente = null;
        respuesta = 'Vale, lo dejo.';
        await apuntarChat('el', respuesta);
        return respuesta;
      }
      estado.pendiente = null;
    }
    const p = parsePregunta(texto);
    if (p) {
      respuesta = await responderPregunta(p);
      informativa = true;
    } else if (ia.activa() && parseOrden(texto).tipo === 'tarea' && !esClaro(texto)) {
      // Las reglas no lo tienen claro: que lo interprete la IA
      respuesta = await consultarIA(texto);
      informativa = true;
    } else {
      respuesta = await ejecutarOrden(texto);
      informativa = /\?$/.test(respuesta) || respuesta.startsWith('No ') || respuesta.startsWith('Hay varias');
    }
  } catch (err) {
    console.error(err);
    respuesta = `Algo ha fallado: ${err.message}`;
    informativa = true;
  }
  respuesta += nota;
  await apuntarChat('el', respuesta);
  if ((informativa || nota) && estado.pestana !== 'chat') cambiarPestana('chat');
  return respuesta;
}

// Convierte las direcciones web del texto en enlaces que se pueden tocar (sin usar HTML).
function conEnlaces(texto) {
  const partes = [];
  let ultimo = 0;
  const re = /https?:\/\/[^\s)]+/g;
  let m;
  while ((m = re.exec(texto))) {
    if (m.index > ultimo) partes.push(texto.slice(ultimo, m.index));
    const url = m[0];
    const corto = url.includes('google.com/maps') ? 'Abrir en Maps' : url.includes('wikipedia.org') ? 'Abrir en la Wikipedia' : url.replace(/^https?:\/\//, '').slice(0, 40);
    partes.push(h('a', { class: 'enlace', href: url, target: '_blank', rel: 'noopener noreferrer' }, corto));
    ultimo = m.index + url.length;
  }
  if (ultimo < texto.length) partes.push(texto.slice(ultimo));
  return partes;
}

let chatVisto = '';
function vistaChat() {
  const msgs = [...estado.chat].sort((a, b) => (a.creado || '').localeCompare(b.creado || '')).slice(-60);
  const caja = h('section', { class: 'tarjeta' },
    h('h2', null, 'Chat', msgs.length ? h('button', { class: 'btn pequeno', type: 'button', onclick: borrarChat }, 'Vaciar') : null),
    h('div', { class: 'chat' },
      msgs.length
        ? msgs.map((m) => h('div', { class: `msg ${m.rol === 'yo' ? 'yo' : 'el'}` },
          conEnlaces(m.texto),
          h('span', { class: 'hora' }, horaDe(new Date(m.creado || Date.now())))))
        : h('p', { class: 'vacio' }, 'Escríbeme arriba lo que necesites: «¿qué tengo mañana?», «tarea comprar brocas», «cita dentista el jueves a las 17:30»… Escribe «ayuda» para ver todo lo que sé hacer.'),
      estado.pensando ? h('div', { class: 'msg el pensando' }, estado.progresoIA || 'Pensando…') : null));
  // Solo baja al final cuando hay algo nuevo en la conversación, no en cada repintado
  const firma = `${msgs.length}|${msgs.length ? msgs[msgs.length - 1].creado : ''}|${estado.pensando ? estado.progresoIA || 1 : 0}`;
  if (firma !== chatVisto) {
    chatVisto = firma;
    setTimeout(() => window.scrollTo({ top: document.body.scrollHeight, behavior: 'smooth' }), 60);
  }
  return [caja];
}

async function borrarChat() {
  if (!(await confirmar('¿Vaciar la conversación? Las tareas y citas no se tocan.'))) return;
  for (const m of estado.chat) await almacen.borrar('chat', m.id);
  aviso('Conversación vaciada');
}

let alLimpiarOrden = () => {};
let verOrdenLimpiar = () => {};

function configurarOrden() {
  const limpiar = $('orden-limpiar');
  const campo = $('orden-texto');
  const verBoton = () => { limpiar.hidden = !campo.value; };
  campo.addEventListener('input', verBoton);
  limpiar.addEventListener('click', () => {
    campo.value = '';
    alLimpiarOrden();
    verBoton();
    campo.focus();
  });
  verOrdenLimpiar = verBoton;

  $('orden').addEventListener('submit', async (e) => {
    e.preventDefault();
    const campo = $('orden-texto');
    const texto = campo.value.trim();
    if (!texto) return;
    // Si el permiso de Google ha caducado, se renueva aquí mismo (enviar cuenta como gesto tuyo)
    // y la orden espera a que vuelva la conexión antes de ejecutarse
    const renovando = estado.modo === 'nube' && !google.hayToken() ? google.renovarEnSilencio() : null;
    campo.value = '';
    verOrdenLimpiar();
    if (renovando || (estado.modo === 'nube' && !estado.conectado && google.hayToken())) {
      const ok = renovando ? await renovando : true;
      if (ok && !estado.conectado) {
        estado.conectado = true;
        await cargarGoogle();
      }
    }
    await procesarMensaje(texto);
  });
  configurarDictado();
}

// Dictado: se pulsa una vez para empezar y otra para parar. Mientras tanto se queda
// escuchando y el texto va apareciendo en la caja, para poder repasarlo antes de enviar.
function configurarDictado() {
  const Rec = window.SpeechRecognition || window.webkitSpeechRecognition;
  const mic = $('orden-mic');
  const campo = $('orden-texto');
  if (!Rec) {
    mic.hidden = true;
    return;
  }
  let rec = null;
  let escuchando = false;
  let base = '';
  let inicio = 0;
  const LIMITE = 5 * 60000; // deja de escuchar sola a los 5 minutos

  const apagar = () => {
    escuchando = false;
    rec = null;
    mic.classList.remove('grabando');
    mic.textContent = '🎙';
    mic.setAttribute('aria-label', 'Dictar');
    if (campo.value.trim()) campo.focus();
  };

  const crear = () => {
    const r = new Rec();
    r.lang = 'es-ES';
    r.continuous = true;
    r.interimResults = true;
    r.onresult = (ev) => {
      let interino = '';
      for (let i = ev.resultIndex; i < ev.results.length; i++) {
        const trozo = ev.results[i][0].transcript;
        if (ev.results[i].isFinal) base += trozo + ' ';
        else interino += trozo;
      }
      campo.value = (base + interino).replace(/\s+/g, ' ').trimStart();
      verOrdenLimpiar();
    };
    r.onerror = (ev) => {
      if (ev.error === 'not-allowed' || ev.error === 'service-not-allowed') {
        escuchando = false;
        aviso('No tengo permiso para usar el micrófono. Actívalo en los ajustes del navegador.');
      } else if (ev.error === 'audio-capture') {
        escuchando = false;
        aviso('No encuentro ningún micrófono.');
      }
      // Los demás errores («no-speech», cortes de red) no paran el dictado: se reintenta.
    };
    // El navegador corta solo al callar unos segundos: mientras no se pulse parar, se reanuda.
    r.onend = () => {
      if (escuchando && Date.now() - inicio < LIMITE) setTimeout(() => escuchando && crear(), 250);
      else apagar();
    };
    rec = r;
    try {
      r.start();
    } catch {
      apagar();
    }
  };

  const parar = () => {
    if (!escuchando) return;
    escuchando = false;
    try {
      if (rec) rec.stop();
      else apagar();
    } catch {
      apagar();
    }
  };

  alLimpiarOrden = () => {
    base = '';
  };

  mic.addEventListener('click', () => {
    if (escuchando) {
      parar();
      return;
    }
    base = campo.value.trim() ? campo.value.trim() + ' ' : '';
    escuchando = true;
    inicio = Date.now();
    mic.classList.add('grabando');
    mic.textContent = '⏹';
    mic.setAttribute('aria-label', 'Parar de dictar');
    crear();
  });

  $('orden').addEventListener('submit', parar);
}

// ---------- Google ----------
// Google solo renueva el permiso dentro de un gesto tuyo, así que se aprovecha
// el primer toque o clic que des en la app después de que caduque.
let esperandoGesto = false;
let siguienteIntento = 0;
function vigilarPermisoGoogle() {
  const intentar = (ev) => {
    esperandoGesto = false;
    if (estado.modo !== 'nube' || google.hayToken()) return;
    // Sin await antes de esta llamada: el navegador solo la permite dentro del gesto
    const pedido = google.renovarEnSilencio();
    return seguir(pedido, ev);
  };
  const seguir = async (pedido) => {
    const ok = await pedido;
    if (ok) {
      estado.conectado = true;
      await cargarGoogle();
    } else {
      // Si Google no lo ha dado, no se vuelve a intentar hasta dentro de 10 minutos,
      // para no abrir una ventanita cada vez que tocas la pantalla
      siguienteIntento = Date.now() + 10 * 60000;
    }
  };
  const armar = () => {
    if (esperandoGesto || Date.now() < siguienteIntento) return;
    esperandoGesto = true;
    document.addEventListener('pointerdown', intentar, { once: true, capture: true });
    document.addEventListener('keydown', intentar, { once: true, capture: true });
  };
  setInterval(() => {
    if (estado.modo === 'nube' && !google.hayToken()) armar();
  }, 60000);
  if (estado.modo === 'nube' && !google.hayToken()) armar();
}

async function conectarGoogle() {
  // Primero se intenta reaprovechar la sesión de Google: suele entrar sin preguntar nada
  if (estado.modo === 'nube' && !google.hayToken() && (await google.renovarEnSilencio())) {
    estado.conectado = true;
    await cargarGoogle();
    aviso('Google conectado');
    return;
  }
  try {
    const u = await google.entrar();
    if (!u) return; // se está entrando por redirección: la página se recarga
    estado.conectado = true;
    aviso('Google conectado');
    await cargarGoogle();
  } catch (err) {
    if (err.code === 'auth/popup-blocked') aviso('El navegador bloqueó la ventana. Permite las ventanas emergentes y vuelve a pulsar.');
    else if (err.code !== 'auth/popup-closed-by-user' && err.code !== 'auth/cancelled-popup-request') aviso(`No se pudo conectar: ${err.message}`);
  }
}

async function cargarGoogle() {
  if (!estado.cuentas) return;
  // Si el permiso ha caducado, se renueva solo antes de pedir nada
  if (estado.modo === 'nube' && !estado.cuentas.hayToken()) await google.renovarEnSilencio();
  if (!estado.cuentas.hayToken()) {
    estado.conectado = false;
    repintar();
    return;
  }
  estado.cargando = true;
  const boton = $('btn-actualizar');
  if (boton) boton.classList.add('girando');
  repintar();
  const desde = new Date();
  desde.setHours(0, 0, 0, 0);
  const hasta = sumarDias(desde, 15);
  const [ev, co] = await Promise.allSettled([estado.cuentas.eventos(desde, hasta), estado.cuentas.correos(20, estado.filtroCorreo)]);
  estado.conectado = true;
  estado.errorCal = '';
  estado.errorCorreo = '';
  const caducado = [ev, co].some((r) => r.status === 'rejected' && r.reason?.codigo === 'token');
  if (caducado) estado.conectado = false;
  if (ev.status === 'fulfilled') estado.eventos = ev.value;
  else if (!caducado) estado.errorCal = `Google Calendar: ${ev.reason.message}`;
  if (co.status === 'fulfilled') {
    estado.correos = co.value.lista;
    estado.noLeidos = co.value.noLeidos;
  } else if (!caducado) estado.errorCorreo = `Gmail: ${co.reason.message}`;
  estado.cargando = false;
  if (boton) boton.classList.remove('girando');
  repintar();
}

// ---------- Outlook del trabajo ----------
async function cargarOutlook() {
  if (!outlook.conectado()) {
    estado.outlookConectado = false;
    return;
  }
  estado.outlookConectado = true;
  const desde = new Date();
  desde.setHours(0, 0, 0, 0);
  const [ev, co] = await Promise.allSettled([outlook.eventos(desde, sumarDias(desde, 15)), outlook.correos(15)]);
  estado.errorOutlook = '';
  if (ev.status === 'fulfilled') estado.eventosOutlook = ev.value;
  else estado.errorOutlook = `Calendario de Outlook: ${ev.reason.message}`;
  if (co.status === 'fulfilled') {
    estado.correosOutlook = co.value.lista;
    estado.noLeidosOutlook = co.value.noLeidos;
  } else if (!estado.errorOutlook) estado.errorOutlook = `Correo de Outlook: ${co.reason.message}`;
  repintar();
}

async function conectarOutlook() {
  try {
    const c = await outlook.entrar();
    if (!c) return;
    aviso(`Outlook conectado: ${outlook.nombre()}`);
    await cargarOutlook();
  } catch (err) {
    const msg = String(err && err.message ? err.message : err);
    if (/9002326|cross-origin/i.test(msg)) {
      aviso('El registro de Microsoft está como «Web» y tiene que ser «Aplicación de página única (SPA)». Díselo al informático.');
    } else if (/AADSTS65001|consent/i.test(msg)) {
      aviso('Faltan los permisos: el administrador tiene que conceder el consentimiento.');
    } else if (!/user_cancelled|popup_window_error/i.test(msg)) {
      aviso(`No se pudo conectar Outlook: ${msg.slice(0, 120)}`);
    }
  }
}

// ---------- avisos de citas ----------
function vigilarCitas() {
  const avisadas = new Set(JSON.parse(sessionStorage.getItem('pv_avisadas') || '[]'));
  setInterval(() => {
    const ahora = Date.now();
    estado.eventos.forEach((e) => {
      if (e.todoElDia || avisadas.has(e.id)) return;
      const falta = e.inicio.getTime() - ahora;
      if (falta > 0 && falta <= 15 * 60000) {
        avisadas.add(e.id);
        sessionStorage.setItem('pv_avisadas', JSON.stringify([...avisadas]));
        const texto = `En ${Math.max(1, Math.round(falta / 60000))} min: ${e.titulo}`;
        aviso(texto);
        if ('Notification' in window && Notification.permission === 'granted') new Notification('Panel de vida', { body: texto, icon: 'icons/icon-192.png' });
      }
    });
  }, 30000);
}

// ---------- ajustes ----------
function seccionIA() {
  const caja = h('div', null, h('label', { class: 'campo' }, 'Inteligencia artificial (dentro del dispositivo, gratis)'));
  const estadoTxt = h('p', { class: 'suave' }, 'Comprobando qué admite este dispositivo…');
  const botones = h('div', { style: 'display:grid;gap:8px;margin-top:8px' });
  caja.append(estadoTxt, botones);
  const pref = ia.preferencia();
  ia.comprobar().then((d) => {
    const nanoOk = ['available', 'downloadable', 'downloading'].includes(d.nano);
    const actual = pref === 'off' ? 'Desactivada' : pref === 'nano' ? 'Activada: IA de Chrome (Gemini Nano)' : `Activada: modelo ${ia.MODELOS_IA[pref].nombre.toLowerCase()}`;
    estadoTxt.textContent = `${actual}. ${nanoOk ? 'Este Chrome trae su propia IA.' : ''} ${d.webgpu ? 'La gráfica admite modelos locales.' : 'Este navegador no admite modelos locales (falta WebGPU).'}`;
    const cerrarY = (fn) => () => {
      document.querySelector('.fondo')?.remove();
      fn();
    };
    if (nanoOk && pref !== 'nano') botones.append(h('button', { class: 'btn', type: 'button', onclick: cerrarY(() => activarIA('nano')) }, 'Usar la IA de Chrome (recomendado en el PC)'));
    if (d.webgpu) {
      if (pref !== 'rapida') botones.append(h('button', { class: 'btn', type: 'button', onclick: cerrarY(() => activarIA('rapida')) }, `IA rápida · ${ia.MODELOS_IA.rapida.tamano}`));
      if (pref !== 'lista') botones.append(h('button', { class: 'btn', type: 'button', onclick: cerrarY(() => activarIA('lista')) }, `IA más lista · ${ia.MODELOS_IA.lista.tamano}`));
    }
    if (pref !== 'off') {
      botones.append(h('button', { class: 'btn', type: 'button', onclick: () => {
        ia.guardarPreferencia('off');
        ia.descargar();
        aviso('IA desactivada');
        document.querySelector('.fondo')?.remove();
      } }, 'Desactivar la IA'));
    }
  });
  return caja;
}

function abrirAjustes() {
  const nube = estado.modo === 'nube';
  const contenido = h('div', null,
    h('p', { class: 'suave' }, nube ? `Sesión: ${estado.usuario?.email}` : 'Modo demo: los datos son de ejemplo y se quedan en este dispositivo.'),
    h('div', { class: 'acciones', style: 'display:grid;gap:8px;margin-top:12px' },
      nube ? h('button', { class: 'btn', type: 'button', onclick: () => { conectarGoogle(); } }, 'Volver a conectar Google') : null,
      'Notification' in window ? h('button', { class: 'btn', type: 'button', onclick: async () => { const r = await Notification.requestPermission(); aviso(r === 'granted' ? 'Avisos activados' : 'Avisos no permitidos'); } }, 'Activar avisos de citas (15 min antes)') : null,
      h('button', { class: 'btn', type: 'button', onclick: () => { document.querySelector('.fondo')?.remove(); if (estado.outlookConectado) { outlook.salir().then(() => { estado.outlookConectado = false; estado.correosOutlook = []; estado.eventosOutlook = []; estado.noLeidosOutlook = 0; repintar(); aviso('Outlook desconectado'); }); } else conectarOutlook(); } },
        estado.outlookConectado ? `Desconectar Outlook (${outlook.nombre()})` : 'Conectar Outlook de Tecnotac'),
      h('button', { class: 'btn', type: 'button', onclick: importarTareasIniciales }, 'Importar las 9 tareas iniciales'),
      h('button', { class: 'btn', type: 'button', onclick: () => location.reload() }, 'Recargar la app')),
    seccionIA(),
    estado.memoria.length
      ? h('div', null,
        h('label', { class: 'campo' }, `Lo que he aprendido (${estado.memoria.length})`),
        estado.memoria
          .filter((m) => m.tipo !== 'palabra')
          .slice(0, 15)
          .map((m) => h('div', { class: 'fila' },
            h('div', { class: 'cuerpo' },
              h('div', { class: 'titulo' }, `${m.clave}: ${m.tipo === 'color' ? 'color propio' : m.valor}`),
              h('div', { class: 'meta' }, `${m.tipo === 'lugar' ? 'Lugar' : m.tipo === 'hora' ? 'Hora habitual' : 'Color'} · ${m.veces || 1} ${(m.veces || 1) === 1 ? 'vez' : 'veces'}`)),
            h('button', { class: 'btn pequeno', type: 'button', onclick: (e) => { almacen.borrar('memoria', m.id); e.target.closest('.fila').remove(); } }, 'Olvidar'))),
        estado.memoria.some((m) => m.tipo === 'palabra')
          ? h('p', { class: 'suave' }, `Y ${estado.memoria.filter((m) => m.tipo === 'palabra').length} palabras tuyas (nombres, referencias y máquinas).`)
          : null)
      : null,
    estado.ocultos.length
      ? h('div', null,
        h('label', { class: 'campo' }, `Remitentes ocultos (${estado.ocultos.length})`),
        estado.ocultos.map((o) =>
          h('div', { class: 'fila' },
            h('div', { class: 'cuerpo' },
              h('div', { class: 'titulo' }, o.valor),
              o.nombre ? h('div', { class: 'meta' }, o.nombre) : null),
            h('button', { class: 'btn pequeno', type: 'button', onclick: (e) => { almacen.borrar('ocultos', o.id); e.target.closest('.fila').remove(); } }, 'Volver a ver'))))
      : null,
    h('p', { class: 'suave', style: 'margin-top:14px' }, 'Los avisos solo funcionan con la app abierta o en segundo plano.'));
  ventana('Ajustes', contenido, [
    {
      texto: nube ? 'Cerrar sesión' : 'Salir del modo demo',
      clase: 'peligro',
      fn: async () => {
        if (nube) await google.salir();
        else {
          localStorage.removeItem('pv_demo');
          location.href = location.pathname;
        }
      },
    },
    { texto: 'Cerrar' },
  ]);
}

// ---------- arranque ----------
function mostrarEntrada(error) {
  $('cargando').hidden = true;
  $('app').hidden = true;
  $('entrada').hidden = false;
  const e = $('entrada-error');
  e.hidden = !error;
  e.textContent = error || '';
}

function mostrarApp() {
  $('cargando').hidden = true;
  $('entrada').hidden = true;
  $('app').hidden = false;
  $('fecha-hoy').textContent = fechaLarga(new Date());
}

function suscribirTodo() {
  estado.cancelar.forEach((f) => f());
  estado.cancelar = [
    almacen.suscribir('tareas', (l) => { estado.tareas = l; repintar(); }),
    almacen.suscribir('diario', (l) => { estado.diario = l; repintar(); }),
    almacen.suscribir('notas', (l) => { estado.notas = l; repintar(); }),
    almacen.suscribir('ocultos', (l) => { estado.ocultos = l; repintar(); }),
    almacen.suscribir('chat', (l) => { estado.chat = l; repintar(); }),
    almacen.suscribir('memoria', (l) => { estado.memoria = l; }),
  ];
}

let sesionIniciada = null;
async function iniciarNube(user) {
  if (sesionIniciada === user.uid) return;
  sesionIniciada = user.uid;
  estado.modo = 'nube';
  estado.usuario = user;
  estado.cuentas = google;
  almacen.usarNube(user.uid);
  mostrarApp();
  suscribirTodo();
  estado.conectado = google.hayToken();
  repintar();
  google.prepararRenovacion();
  cargarGoogle();
  vigilarPermisoGoogle();
}

function iniciarDemo() {
  localStorage.setItem('pv_demo', '1');
  estado.modo = 'demo';
  estado.cuentas = demo;
  estado.conectado = true;
  almacen.usarLocal();
  if (!localStorage.getItem('pv_demo_sembrado')) {
    localStorage.setItem('pv_demo_sembrado', '1');
    const obj = {};
    TAREAS_INICIALES.forEach(({ id, ...d }) => (obj[id] = d));
    localStorage.setItem('pv_tareas', JSON.stringify(obj));
  }
  mostrarApp();
  suscribirTodo();
  cargarGoogle();
}

// Instalar como aplicación (Chrome y Edge avisan cuando se puede)
let avisoInstalar = null;
window.addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault();
  avisoInstalar = e;
  const b = document.getElementById('btn-instalar');
  if (b) b.hidden = false;
});
window.addEventListener('appinstalled', () => {
  avisoInstalar = null;
  const b = document.getElementById('btn-instalar');
  if (b) b.hidden = true;
  aviso('App instalada. Ya la tienes con su icono en este dispositivo.');
});

// Cuando la ventana de inicio de sesión de Microsoft vuelve a la app, solo hay que
// devolver la respuesta a la ventana principal (puente oficial de MSAL) y nada más.
function esRespuestaMicrosoft() {
  const h = `${location.hash}&${location.search}`;
  return /[#&?]state=/.test(h) && /[#&?](code|error)=/.test(h);
}

async function puenteMicrosoft() {
  for (const id of ['app', 'entrada', 'cargando']) {
    const el = document.getElementById(id);
    if (el) el.hidden = id !== 'cargando';
  }
  const c = document.getElementById('cargando');
  if (c) c.querySelector('p').textContent = 'Conectando con Microsoft…';
  try {
    const m = await import('https://cdn.jsdelivr.net/npm/@azure/msal-browser@5.31.2/redirect-bridge/+esm');
    await m.broadcastResponseToMainFrame();
  } catch (err) {
    console.error('Microsoft', err);
    if (c) c.querySelector('p').textContent = 'No se ha podido completar la conexión con Microsoft. Cierra esta ventana y vuelve a intentarlo.';
  }
}

async function arrancar() {
  if (esRespuestaMicrosoft()) {
    await puenteMicrosoft();
    return;
  }
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('./sw.js', { updateViaCache: 'none' }).catch(() => {});
  configurarOrden();
  // Botones del chat para ir a la cabecera y al final de la conversación
  $('subir').onclick = () => window.scrollTo({ top: 0, behavior: 'smooth' });
  $('bajar').onclick = () => window.scrollTo({ top: document.body.scrollHeight, behavior: 'smooth' });
  $('btn-ajustes').addEventListener('click', abrirAjustes);
  $('btn-instalar').addEventListener('click', async () => {
    if (!avisoInstalar) return;
    avisoInstalar.prompt();
    await avisoInstalar.userChoice;
    avisoInstalar = null;
    $('btn-instalar').hidden = true;
  });
  $('btn-actualizar').addEventListener('click', () => {
    if (estado.conectado || estado.modo === 'demo') cargarGoogle();
    else conectarGoogle();
  });
  $('btn-demo').addEventListener('click', iniciarDemo);
  $('btn-entrar').addEventListener('click', async () => {
    try {
      await google.entrar();
    } catch (err) {
      if (err.code === 'auth/popup-blocked') mostrarEntrada('El navegador bloqueó la ventana de Google. Permite las ventanas emergentes y vuelve a probar.');
      else if (err.code !== 'auth/popup-closed-by-user' && err.code !== 'auth/cancelled-popup-request') mostrarEntrada(`No se pudo entrar: ${err.message}`);
    }
  });
  const red = () => ($('estado-red').hidden = navigator.onLine);
  window.addEventListener('online', red);
  window.addEventListener('offline', red);
  red();
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden && estado.cuentas) cargarGoogle();
  });
  setInterval(() => estado.cuentas && !document.hidden && cargarGoogle(), 5 * 60000);
  vigilarCitas();
  outlook.recuperarSesion().then((ok) => {
    if (ok) cargarOutlook();
  }).catch(() => {});
  setInterval(() => estado.outlookConectado && !document.hidden && cargarOutlook(), 5 * 60000);

  if (new URLSearchParams(location.search).has('demo') || localStorage.getItem('pv_demo') === '1') {
    iniciarDemo();
    return;
  }
  try {
    await google.recogerRedireccion();
    await google.alCambiarSesion(async (user) => {
      if (user && google.emailPermitido(user)) {
        iniciarNube(user);
      } else if (user) {
        await google.salir();
        mostrarEntrada('Esta app es privada: solo puede entrar la cuenta de Pedro.');
      } else {
        sesionIniciada = null;
        estado.cancelar.forEach((f) => f());
        estado.cancelar = [];
        estado.cuentas = null;
        mostrarEntrada('');
      }
    });
  } catch (err) {
    console.error(err);
    mostrarEntrada('No se ha podido cargar. Comprueba la conexión y recarga.');
  }
}

arrancar();
