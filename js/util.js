// Utilidades pequeñas: fechas, creación segura de elementos del DOM y avisos.

export const pad = (n) => String(n).padStart(2, '0');
export const iso = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export const hoyIso = () => iso(new Date());
export const deIso = (s) => {
  const [y, m, d] = s.split('-').map(Number);
  return new Date(y, m - 1, d);
};
export const sumarDias = (d, n) => {
  const r = new Date(d);
  r.setDate(r.getDate() + n);
  return r;
};
export const DIAS = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];
export const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];

export function fechaLarga(d) {
  return `${DIAS[d.getDay()]} ${d.getDate()} de ${MESES[d.getMonth()]}`;
}
export function fechaCorta(s) {
  const d = deIso(s);
  return `${DIAS[d.getDay()].slice(0, 3)} ${d.getDate()}/${pad(d.getMonth() + 1)}`;
}
export function etiquetaDia(s) {
  const hoy = hoyIso();
  if (s === hoy) return 'Hoy';
  if (s === iso(sumarDias(new Date(), 1))) return 'Mañana';
  if (s === iso(sumarDias(new Date(), -1))) return 'Ayer';
  const d = deIso(s);
  return `${DIAS[d.getDay()][0].toUpperCase()}${DIAS[d.getDay()].slice(1)} ${d.getDate()} de ${MESES[d.getMonth()]}`;
}
export function horaDe(d) {
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
}
export function saludo(d = new Date()) {
  const h = d.getHours();
  if (h < 6) return 'Buenas noches';
  if (h < 14) return 'Buenos días';
  if (h < 21) return 'Buenas tardes';
  return 'Buenas noches';
}
export const norm = (s) => (s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
export const mayus = (s) => (s ? s[0].toUpperCase() + s.slice(1) : s);

// Crea elementos sin usar innerHTML (el texto de correos o citas nunca se interpreta como HTML).
export function h(tag, attrs, ...hijos) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2), v);
    else if (k === 'value') el.value = v;
    else if (v === true) el.setAttribute(k, '');
    else el.setAttribute(k, v);
  }
  for (const c of hijos.flat(Infinity)) {
    if (c == null || c === false) continue;
    el.append(c.nodeType ? c : document.createTextNode(String(c)));
  }
  return el;
}

export function vaciar(el) {
  while (el.firstChild) el.removeChild(el.firstChild);
  return el;
}

// Aviso en pantalla con botón opcional (por ejemplo "Deshacer").
export function aviso(texto, accion) {
  const zona = document.getElementById('avisos');
  if (!zona) return;
  const caja = h('div', { class: 'aviso' }, h('span', null, texto));
  if (accion) {
    caja.append(
      h('button', {
        class: 'aviso-btn',
        onclick: () => {
          caja.remove();
          accion.fn();
        },
      }, accion.texto)
    );
  }
  zona.append(caja);
  setTimeout(() => caja.remove(), accion ? 9000 : 4500);
}

// Ventana emergente sencilla. botones: [{texto, clase, fn}] ; fn devuelve false para no cerrar.
export function ventana(titulo, contenido, botones = []) {
  const fondo = h('div', { class: 'fondo' });
  const cerrar = () => fondo.remove();
  const pie = h('div', { class: 'ventana-pie' },
    botones.map((b) =>
      h('button', {
        class: `btn ${b.clase || ''}`,
        type: 'button',
        onclick: async () => {
          const r = b.fn ? await b.fn() : undefined;
          if (r !== false) cerrar();
        },
      }, b.texto)
    )
  );
  const caja = h('div', { class: 'ventana', role: 'dialog', 'aria-label': titulo },
    h('h3', null, titulo), contenido, pie);
  fondo.append(caja);
  fondo.addEventListener('click', (e) => {
    if (e.target === fondo) cerrar();
  });
  document.body.append(fondo);
  const primero = caja.querySelector('input,select,textarea');
  if (primero) primero.focus();
  return { cerrar, caja };
}
