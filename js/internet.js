// Búsquedas en internet gratuitas y sin claves:
// - Lugares: OpenStreetMap (Nominatim). Máximo una consulta por segundo; los datos son © OpenStreetMap.
// - Tiempo: Open-Meteo.
// - Conocimiento general: Wikipedia en español.
import { norm } from './util.js';

const ZONA = 'Europe/Madrid';
const LUGAR_POR_DEFECTO = 'Alicante';
let ultimaNominatim = 0;
const cacheLugares = new Map();

async function esperarTurnoNominatim() {
  const falta = 1100 - (Date.now() - ultimaNominatim);
  if (falta > 0) await new Promise((r) => setTimeout(r, falta));
  ultimaNominatim = Date.now();
}

const enlaceMaps = (lat, lon) => `https://www.google.com/maps/search/?api=1&query=${lat},${lon}`;

// Dirección corta y legible a partir de la de OpenStreetMap
function direccionCorta(x) {
  const a = x.address || {};
  const calle = [a.road, a.house_number].filter(Boolean).join(' ');
  const pueblo = a.city || a.town || a.village || a.municipality || a.suburb || '';
  const nombre = x.name || '';
  const partes = [nombre, calle, pueblo].filter((p, i, arr) => p && arr.indexOf(p) === i);
  return partes.length ? partes.join(', ') : x.display_name.split(',').slice(0, 3).join(',').trim();
}

const VACIAS = new Set(['el', 'la', 'los', 'las', 'de', 'del', 'en', 'y', 'un', 'una', 'restaurante', 'bar', 'cafeteria', 'hotel', 'tienda', 'sitio', 'lugar', 'local']);

async function consultaNominatim(q, soloEspana) {
  await esperarTurnoNominatim();
  const p = new URLSearchParams({
    format: 'jsonv2', limit: '3', addressdetails: '1', 'accept-language': 'es', q,
    // Da preferencia a la provincia de Alicante, sin excluir el resto
    viewbox: '-1.2,38.95,0.3,37.8', bounded: '0',
  });
  if (soloEspana) p.set('countrycodes', 'es');
  const r = await fetch(`https://nominatim.openstreetmap.org/search?${p}`, { headers: { Accept: 'application/json' } });
  if (!r.ok) throw new Error(`OpenStreetMap respondió ${r.status}`);
  return r.json();
}

export async function buscarLugar(texto, { soloEspana = true } = {}) {
  const clave = `${soloEspana}|${norm(texto)}`;
  if (cacheLugares.has(clave)) return cacheLugares.get(clave);
  // Se prueba la frase entera y, si no sale nada, versiones más cortas («restaurante Krokante de San Juan» → «Krokante San Juan» → «Krokante»)
  const palabras = texto.split(/\s+/).filter(Boolean);
  const utiles = palabras.filter((w) => !VACIAS.has(norm(w)));
  const intentos = [...new Set([texto, utiles.join(' '), utiles[0]].filter((x) => x && x.length > 2))];
  let datos = [];
  for (const q of intentos) {
    datos = await consultaNominatim(q, soloEspana);
    if (datos.length) break;
  }
  let lista = datos.map((x) => ({
    nombre: x.name || x.display_name.split(',')[0],
    direccion: direccionCorta(x),
    completa: x.display_name,
    lat: Number(x.lat),
    lon: Number(x.lon),
    maps: enlaceMaps(x.lat, x.lon),
  }));
  if (!lista.length && soloEspana) lista = await buscarLugar(texto, { soloEspana: false });
  cacheLugares.set(clave, lista);
  return lista;
}

// Solo da por buena la búsqueda si el resultado contiene alguna palabra importante de lo pedido.
export async function resolverLugar(texto) {
  if (!texto || texto.length < 4) return null;
  try {
    const l = await buscarLugar(texto);
    if (!l.length) return null;
    const palabras = norm(texto).split(/\s+/).filter((w) => w.length >= 4);
    const r = l[0];
    const enResultado = norm(r.completa);
    if (palabras.length && !palabras.some((w) => enResultado.includes(w))) return null;
    return r;
  } catch {
    return null;
  }
}

// ---------- Tiempo ----------
const CIELO = {
  0: 'despejado', 1: 'casi despejado', 2: 'algo nuboso', 3: 'nublado', 45: 'niebla', 48: 'niebla con escarcha',
  51: 'llovizna débil', 53: 'llovizna', 55: 'llovizna fuerte', 61: 'lluvia débil', 63: 'lluvia', 65: 'lluvia fuerte',
  66: 'lluvia helada', 67: 'lluvia helada fuerte', 71: 'nieve débil', 73: 'nieve', 75: 'nieve fuerte', 77: 'granizo fino',
  80: 'chubascos débiles', 81: 'chubascos', 82: 'chubascos fuertes', 85: 'chubascos de nieve', 86: 'chubascos de nieve fuertes',
  95: 'tormenta', 96: 'tormenta con granizo', 99: 'tormenta fuerte con granizo',
};

async function coordenadas(lugar) {
  const p = new URLSearchParams({ name: lugar, count: '1', language: 'es', format: 'json' });
  const r = await fetch(`https://geocoding-api.open-meteo.com/v1/search?${p}`);
  const d = await r.json();
  const x = d.results && d.results[0];
  return x ? { lat: x.latitude, lon: x.longitude, nombre: x.name } : null;
}

function miPosicion() {
  return new Promise((resolver) => {
    if (!navigator.geolocation) return resolver(null);
    navigator.geolocation.getCurrentPosition(
      (p) => resolver({ lat: p.coords.latitude, lon: p.coords.longitude, nombre: 'donde estás' }),
      () => resolver(null),
      { timeout: 6000, maximumAge: 30 * 60000 }
    );
  });
}

// fechaIso: 'AAAA-MM-DD' o '' para hoy
export async function tiempo(lugar, fechaIso = '') {
  let sitio = lugar ? await coordenadas(lugar) : await miPosicion();
  if (!sitio) sitio = await coordenadas(LUGAR_POR_DEFECTO);
  if (!sitio) throw new Error('No encuentro ese sitio');
  const p = new URLSearchParams({
    latitude: String(sitio.lat),
    longitude: String(sitio.lon),
    daily: 'weathercode,temperature_2m_max,temperature_2m_min,precipitation_probability_max,windspeed_10m_max',
    timezone: ZONA,
    forecast_days: '14',
  });
  const r = await fetch(`https://api.open-meteo.com/v1/forecast?${p}`);
  const d = await r.json();
  const dias = d.daily && d.daily.time ? d.daily.time : [];
  let i = fechaIso ? dias.indexOf(fechaIso) : 0;
  if (i < 0) return { sitio: sitio.nombre, fueraDeRango: true };
  return {
    sitio: sitio.nombre,
    fecha: dias[i],
    cielo: CIELO[d.daily.weathercode[i]] || 'variable',
    max: Math.round(d.daily.temperature_2m_max[i]),
    min: Math.round(d.daily.temperature_2m_min[i]),
    lluvia: d.daily.precipitation_probability_max[i],
    viento: Math.round(d.daily.windspeed_10m_max[i]),
  };
}

// ---------- Wikipedia ----------
export async function saber(tema) {
  const p = new URLSearchParams({ action: 'query', list: 'search', srsearch: tema, format: 'json', origin: '*', srlimit: '1' });
  const r = await fetch(`https://es.wikipedia.org/w/api.php?${p}`);
  const d = await r.json();
  const titulo = d.query && d.query.search && d.query.search[0] && d.query.search[0].title;
  if (!titulo) return null;
  const r2 = await fetch(`https://es.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(titulo.replace(/ /g, '_'))}`);
  const s = await r2.json();
  return {
    titulo: s.title || titulo,
    resumen: s.extract || '',
    enlace: (s.content_urls && s.content_urls.mobile && s.content_urls.mobile.page) || `https://es.wikipedia.org/wiki/${encodeURIComponent(titulo)}`,
  };
}
