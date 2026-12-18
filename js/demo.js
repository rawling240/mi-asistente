// Datos de ejemplo para el modo demo (no toca ninguna cuenta real).
import { sumarDias } from './util.js';

const CLAVE = 'pv_demo_eventos';

function base() {
  const hoy = new Date();
  hoy.setSeconds(0, 0);
  const a = (dias, h, m, dur, titulo, color) => {
    const ini = sumarDias(hoy, dias);
    ini.setHours(h, m, 0, 0);
    return { id: `demo-${dias}-${h}${m}`, titulo, inicio: ini.toISOString(), fin: new Date(ini.getTime() + dur * 60000).toISOString(), todoElDia: false, color, lugar: '', enlace: '' };
  };
  return [
    a(0, 10, 0, 60, 'Reunión de taller', '5'),
    a(0, 17, 30, 45, 'Dentista', '10'),
    a(1, 12, 30, 60, 'Visita proveedor', '5'),
    a(3, 21, 0, 120, 'Cena con amigos', '3'),
  ];
}

function leer() {
  let datos;
  try {
    datos = JSON.parse(localStorage.getItem(CLAVE) || 'null');
  } catch { /* nada */ }
  if (!datos) {
    datos = base();
    localStorage.setItem(CLAVE, JSON.stringify(datos));
  }
  return datos.map((e) => ({ ...e, inicio: new Date(e.inicio), fin: new Date(e.fin) }));
}
const escribir = (lista) => localStorage.setItem(CLAVE, JSON.stringify(lista));

export const hayToken = () => true;

export async function eventos(desde, hasta) {
  return leer().filter((e) => e.fin >= desde && e.inicio <= hasta).sort((x, y) => x.inicio - y.inicio);
}

export async function crearEvento({ titulo, fecha, horaIni, horaFin, color, lugar }) {
  const lista = leer();
  const [y, m, d] = fecha.split('-').map(Number);
  const [hi, mi] = (horaIni || '00:00').split(':').map(Number);
  const ini = new Date(y, m - 1, d, hi, mi);
  let fin = new Date(ini.getTime() + 3600000);
  if (horaFin) {
    const [hf, mf] = horaFin.split(':').map(Number);
    fin = new Date(y, m - 1, d, hf, mf);
  }
  const e = { id: `demo-${Date.now()}`, titulo, inicio: ini.toISOString(), fin: fin.toISOString(), todoElDia: !horaIni, color: color || null, lugar: lugar || '', enlace: '' };
  lista.push(e);
  escribir(lista);
  return { ...e, inicio: ini, fin };
}

export async function actualizarEvento(id, cambios) {
  const lista = leer();
  const e = lista.find((x) => x.id === id);
  if (e && 'location' in cambios) e.lugar = cambios.location;
  if (e && cambios.summary) e.titulo = cambios.summary;
  escribir(lista.map((x) => ({ ...x, inicio: x.inicio.toISOString(), fin: x.fin.toISOString() })));
  return e;
}

export async function borrarEvento(id) {
  escribir(leer().filter((e) => e.id !== id).map((e) => ({ ...e, inicio: e.inicio.toISOString(), fin: e.fin.toISOString() })));
}

export async function correos(cuantos = 15, filtrar = true) {
  const ahora = new Date();
  const hace = (min) => new Date(ahora.getTime() - min * 60000);
  const lista = [
    { id: 'c1', de: 'Jesús Riera', deEmail: 'jesus@example.com', asunto: 'Impresión 3D urgente', resumen: 'Pedido para Louboutin: imprimir los números 0 1 9 5 del modelo Ta149. Es muy urgente.', fecha: hace(25), noLeido: true },
    { id: 'c2', de: 'Hoffmann Group', deEmail: 'news@hoffmann-group.com', asunto: 'Calendario de Adviento: carro de taller por menos de 7 €', resumen: 'Hasta el 24 de diciembre, un producto nuevo cada día.', fecha: hace(95), noLeido: true },
    { id: 'c3', de: 'Proveedor Fresas', deEmail: 'ventas@example.com', asunto: 'Presupuesto fresas FsØ8', resumen: 'Adjuntamos la oferta. Reunión el jueves a las 11:00 si os va bien.', fecha: hace(300), noLeido: false },
  ].map((c) => ({ ...c, enlace: '#' }));
  const publi = new Set(['c2']);
  const vistos = filtrar ? lista.filter((c) => !publi.has(c.id)) : lista;
  return { noLeidos: vistos.filter((c) => c.noLeido).length, lista: vistos, filtrado: filtrar };
}


export async function enviarCorreo({ para, asunto }) {
  console.log('Modo demo: no se envía nada', para, asunto);
  return { id: 'demo' };
}

export async function buscarEventos(texto) {
  const desde = new Date();
  const lista = await eventos(desde, new Date(desde.getTime() + 365 * 86400000));
  const n = texto.toLowerCase();
  return lista.filter((e) => e.titulo.toLowerCase().includes(n));
}
