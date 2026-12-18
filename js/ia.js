// Motor de reglas (sin IA de pago): entiende órdenes en español, escribe el resumen del día
// y detecta tareas o citas en los correos. Todo funciona dentro del dispositivo.
import { COLORES, NOMBRE } from './config.js';
import { DIAS, MESES, iso, sumarDias, norm, mayus, pad, saludo, horaDe, hoyIso } from './util.js';

const NOMBRES_DIA = ['domingo', 'lunes', 'martes', 'miercoles', 'jueves', 'viernes', 'sabado'];
const NOMBRES_MES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];

export function colorPorTexto(texto) {
  const n = norm(texto);
  if (/dentista|medic|doctor|hospital|analitica|revision medica|revision de la vista|pediatra|\beco\b|imed|clinica|fisio|oculista|cardiolog|ginecolog|matrona|ecograf|urgencias|centro de salud|enfermer|vacuna/.test(n)) return { clave: 'medico', id: COLORES.medico };
  if (/\bcena\b|comida con|cumple|quedada|amigos|boda|fiesta|cafe con|\bcopa\b|barbacoa|celebr|bautizo|comunion/.test(n)) return { clave: 'social', id: COLORES.social };
  if (/reunion|cliente|proveedor|taller|tecnotac|molde|matriz|troquel|revision|entrega|visita|presupuesto|videollamada|teams|llamada|feria/.test(n)) return { clave: 'trabajo', id: COLORES.trabajo };
  return { clave: 'ninguno', id: null };
}

// ---------- Órdenes escritas o dictadas ----------
const NUMEROS = { un: 1, uno: 1, una: 1, dos: 2, tres: 3, cuatro: 4, cinco: 5, seis: 6, media: 0.5, medio: 0.5 };

function aMinutos(cantidad, unidad) {
  const n = NUMEROS[cantidad] ?? parseFloat(String(cantidad).replace(',', '.'));
  if (/^d/.test(unidad)) return Math.round(n * 1440);
  if (/^h/.test(unidad)) return Math.round(n * 60);
  return Math.round(n);
}

export function parseOrden(texto, ahora = new Date()) {
  const t = texto.replace(/\s+/g, ' ').trim();
  const n = norm(t); // misma longitud que t
  const usado = new Array(t.length).fill(false);
  const marcar = (m) => {
    for (let i = m.index; i < m.index + m[0].length; i++) usado[i] = true;
  };
  const buscar = (re) => {
    const m = re.exec(n);
    if (m) marcar(m);
    return m;
  };

  // --- tipo de orden ---
  let m;
  if ((m = /^(?:por favor |oye |vale )?(borra|borrar|elimina|eliminar|quita|quitar|cancela|cancelar)\s+(?:la |el |las |los )?(cita|reunion|evento|tarea|nota)?\s*(?:de la |del |de |sobre )?(.+)$/.exec(n))) {
    return { tipo: 'borrar', objeto: m[2] || null, busca: m[3].trim() };
  }
  if ((m = /^(?:marca |pon )?(hecha|hecho|completa|completada|completado|terminada|terminado|termina|finaliza|ya he hecho|he hecho)\s+(?:la |el )?(?:tarea )?(?:de |del |de la )?(.+)$/.exec(n))) {
    return { tipo: 'completar', busca: m[2].trim() };
  }
  if ((m = /^(?:anota |apunta |crea |a[nñ]ade )?(?:una )?nota\s*(?:de |del |sobre )?([^:]{0,30}:)?\s*(.+)$/.exec(n)) && /^(?:anota |apunta |crea |a[nñ]ade )?(?:una )?nota\b/.test(n)) {
    const texto2 = t.slice(t.length - m[2].length);
    const tema = m[1] ? t.slice(n.indexOf(m[1]), n.indexOf(m[1]) + m[1].length - 1).trim() : '';
    return { tipo: 'nota', tema: tema ? mayus(tema) : '', texto: texto2 };
  }

  // ¿Enviar un correo?
  if (/\b(?:correo|email|e-?mail)\b/.test(n) && /\b(?:envi\w*|mand\w*|escrib\w*|redact\w*)\b/.test(n)) {
    const dest = (/[\w.+-]+@[\w-]+\.[\w.-]+/.exec(t) || [''])[0];
    const limpia = (x) => {
      const q = /["“«]([^"”»]{1,500})["”»]/.exec(x);
      if (q) return q[1].trim();
      return x
        .replace(/^[\s:,]+/, '')
        .replace(/^(?:de|es|que\s+diga|diciendo|con|y|del\s+correo)\s+/i, '')
        .replace(/\s+(?:y|e)\s+(?:en\s+)?(?:el|la)?\s*$/i, '')
        .replace(/[\s.,;]+$/, '')
        .trim();
    };
    const mA = /\basunto\b/.exec(n);
    const mC = /\b(?:cuerpo|mensaje|texto|contenido)\b/.exec(n);
    const finA = mA ? mA.index + mA[0].length : -1;
    const finC = mC ? mC.index + mC[0].length : -1;
    let asunto = '';
    let cuerpo = '';
    if (mA) asunto = limpia(t.slice(finA, mC && mC.index > finA ? mC.index : t.length));
    if (mC) cuerpo = limpia(t.slice(finC, mA && mA.index > finC ? mA.index : t.length));
    return { tipo: 'correo', para: dest, asunto, cuerpo };
  }

  // ¿Es cambiar la ubicación de una cita que ya existe? (no lleva hora: con hora se entiende que es una cita nueva)
  const palabraUb = /\b(?:ubicacion|lugar|sitio|direccion)\b/.test(n);
  const palabraCita = /\b(?:cita|evento|reunion)\b/.test(n);
  const VERBOS_UB = 'a[nñ]ad\\w*|pon\\w*|cambi\\w*|actualiz\\w*|met\\w*|asign\\w*|incorpor\\w*|inclu\\w*|agreg\\w*|indic\\w*';
  const palabraVerbo = new RegExp(`\\b(?:${VERBOS_UB})\\b`).test(n);
  // «la cita de X es en Y»: tambien es poner la ubicacion
  const esEn = /\b(?:cita|evento|reunion)\b.{2,80}?\bes\s+en\s+/.test(n);
  const hayHora = /\b(?:a\s+las?\s+\d|\d{1,2}[:]\d{2})/.test(n);
  if (palabraUb && palabraCita && (palabraVerbo || esEn) && !hayHora) {
    const trozo = (m, g) => {
      const pos = m[0].indexOf(m[g]);
      return t.slice(m.index + pos, m.index + pos + m[g].length);
    };
    const limpiar = (x) => x
      .replace(/^[\s:,]+|[\s.,;]+$/g, '')
      .replace(/^(?:en|es|a|de|del|de la)\s+/i, '')
      .replace(/^(?:el|la|los|las)\s+/i, '')
      .trim();
    // «a la cita de X … añade la ubicación Y»
    const p1 = /\b(?:cita|evento|reunion)\b\s*(?:de la\s+|del\s+|de\s+)?(.{2,60}?)\s+(?:hay que\s+)?\b(?:a[nñ]ad\w*|pon\w*|cambi\w*|actualiz\w*|met\w*|asign\w*)\b\s*(?:la\s+|el\s+|una\s+|un\s+)?\b(?:ubicacion|lugar|sitio|direccion)\b\s*(?::|en\s+|es\s+|a\s+)?\s*(.{2,})$/.exec(n);
    // «añade la ubicación Y a la cita de X»
    const p2 = /\b(?:ubicacion|lugar|sitio|direccion)\b\s*(?::|en\s+|es\s+)?\s*(.{2,}?)\s+(?:a|en|para)\s+(?:la\s+|el\s+)?(?:cita|evento|reunion)\b\s*(?:de la\s+|del\s+|de\s+)?(.{2,})$/.exec(n);
    // «cambia la ubicación de la cita X a Y»
    const p3 = /\b(?:ubicacion|lugar|sitio|direccion)\b\s*(?:de la|del|de)\s+(?:cita|evento|reunion)?\s*(.{2,60}?)\s+(?:a|por|es)\s+(.{2,})$/.exec(n);
    // «la cita (que hemos puesto) de X es en Y (incorpora la ubicación)»
    const p4 = /\b(?:cita|evento|reunion)\b\s*(?:que\s+(?:hemos|he|has|tengo|tenemos)\s+(?:puesto|creado|apuntado|metido)\s+)?(?:de la\s+|del\s+|de\s+|para\s+)?(.{2,60}?)\s+es\s+en\s+(.{2,})$/.exec(n);
    let busca = '';
    let donde = '';
    if (p1) { busca = trozo(p1, 1); donde = trozo(p1, 2); }
    else if (p2) { donde = trozo(p2, 1); busca = trozo(p2, 2); }
    else if (p3) { busca = trozo(p3, 1); donde = trozo(p3, 2); }
    else if (p4) { busca = trozo(p4, 1); donde = trozo(p4, 2); }
    const mc = /["“”«»]([^"“”«»]{2,80})["“”«»]/.exec(t);
    if (mc) busca = mc[1];
    // Quita del lugar la coletilla «incorpora/añade la ubicación…»
    donde = donde.replace(new RegExp(`[\\s,.;]+(?:y\\s+)?(?:${VERBOS_UB})\\b.*$`, 'i'), '');
    // La fecha que acompañe al nombre sirve para elegir la cita, no forma parte del nombre
    const fecha = parseSoloHoraFecha(busca, ahora).fecha || '';
    busca = busca
      .replace(/^(?:que\s+(?:hemos|he|has|tengo|tenemos)\s+(?:puesto|creado|apuntado|metido)\s+)?(?:de la\s+|del\s+|de\s+)?/i, '')
      .replace(/\s+(?:del?|el|para el|para)\s+(?:d[ií]a\s+)?(?:\d|hoy|ma[nñ]ana|pasado|lunes|martes|mi[eé]rcoles|jueves|viernes|s[aá]bado|domingo|pr[oó]xim).*$/i, '')
      .replace(/\s+(?:d[ií]a\s+)?\d{1,2}[\/.-]\d{1,2}(?:[\/.-]\d{2,4})?.*$/i, '');
    busca = limpiar(busca);
    donde = limpiar(donde);
    if (busca && donde.length > 2) return { tipo: 'ubicacion', busca, lugar: donde, fecha };
  }

  let tipo = 'tarea';
  // Cortesía y verbo de orden al principio: "quiero que me pongas", "añádeme", "crea"…
  buscar(/^(?:por favor,?\s*)?(?:(?:yo\s+)?(?:quiero|queria|necesito|me gustaria|puedes|podrias|hazme|haz)\s+)?(?:que\s+)?(?:me\s+)?(?:pon(?:er|gas|me|ga|le)?|a[nñ]ad(?:e|ir|as|eme|irme)|cre(?:a|ar|es|ame)|apunt(?:a|ar|es|ame)|met(?:e|er|as)|agend(?:a|ar|es|ame)|program(?:a|ar|es|ame)|guard(?:a|ar)|recuerdame|recuerda)\s+/);
  // Artículo suelto que quede delante ("un evento", "una cita")
  buscar(/^(?:un|una|el|la|lo|los|las)\s+/);

  // Lo que va entre comillas es el nombre, y nada más
  let tituloCitado = '';
  const mComillas = /["“”«»]([^"“”«»]{2,80})["“”«»]/.exec(t);
  if (mComillas) {
    tituloCitado = mComillas[1].trim();
    for (let i = mComillas.index; i < mComillas.index + mComillas[0].length; i++) usado[i] = true;
  }

  const kTarea = buscar(/^(?:en la lista\s+)?(tarea|pendiente|recordatorio)\b/);
  // "en el calendario", "en mi agenda"… y las palabras "cita" o "evento" en cualquier sitio
  const enCalendario = buscar(/\b(?:en|a|al)\s+(?:el\s+|la\s+|mi\s+)?(?:calendario|agenda)\b/);
  const kCita = buscar(/\b(?:una\s+|un\s+)?(?:cita|evento)\b/);
  // Estas sí forman parte del título, así que no se marcan como usadas
  const pistaCita = /\b(reunion|quedada|comida|cena|almuerzo|desayuno|cafe con|visita|dentista|medico|consulta|entrevista|boda|cumplea[nñ]os|partido|clase|revision medica|matrona|ecograf)\b/.test(n);
  if (!kTarea && (enCalendario || kCita)) tipo = 'cita';

  // --- prioridad ---
  let prioridad = 'normal';
  if (buscar(/\b(urgentisimo|urgente|prioridad alta|maxima prioridad|importante)\b/)) prioridad = 'alta';
  else if (buscar(/\b(prioridad baja|sin prisa|cuando pueda|poca prioridad)\b/)) prioridad = 'baja';

  // --- avisos (solo citas): "avisos 1 día antes, 2 horas antes" ---
  let avisos = [];
  // Coge también el enganche de delante: «…, y ponme un aviso una hora antes»
  const av = /(?:\s*[,.;]?\s*(?:y\s+)?(?:me\s+)?(?:pon(?:me|gas|er)?|a[nñ]ad(?:e|eme|ir)|quiero|con)?\s*(?:un|una|unos|dos|tres)?\s*)?\bavis\w*\b(.*)$/.exec(n);
  if (av) {
    const re = /(\d+(?:[.,]\d+)?|un|uno|una|dos|tres|cuatro|cinco|seis|media|medio)\s*(minutos?|min|horas?|h\b|dias?|d\b)/g;
    let x;
    while ((x = re.exec(av[1]))) avisos.push(aMinutos(x[1], x[2]));
    if (/\b(el\s+)?dia\s+(de\s+)?antes\b|\bla\s+vispera\b/.test(av[1])) avisos.push(1440);
    marcar(av);
    avisos = [...new Set(avisos)].filter((m) => m > 0).sort((a, b) => b - a);
  }

  // --- duración ---
  let duracion = null;
  const du = buscar(/\bdurante\s+(\d+(?:[.,]\d+)?)\s*(horas?|h|minutos?|min)\b/);
  if (du) duracion = aMinutos(du[1], du[2]);

  // --- fecha ---
  let fecha = null;
  const hoy = new Date(ahora.getFullYear(), ahora.getMonth(), ahora.getDate());
  let f;
  if ((f = buscar(/\bpasado\s+manana\b/))) fecha = sumarDias(hoy, 2);
  else if ((f = buscar(/\bmanana\b(?!\s+por la)/))) fecha = sumarDias(hoy, 1);
  else if ((f = buscar(/\bhoy\b/))) fecha = hoy;
  else if ((f = buscar(/\ben\s+(\d+)\s+dias?\b/))) fecha = sumarDias(hoy, parseInt(f[1], 10));
  else if ((f = buscar(/\b(?:la\s+)?(?:semana\s+que\s+viene|proxima\s+semana)\b/))) fecha = sumarDias(hoy, ((8 - hoy.getDay()) % 7) || 7);
  else if ((f = buscar(/\b(\d{1,2})\s+de\s+(enero|febrero|marzo|abril|mayo|junio|julio|agosto|septiembre|octubre|noviembre|diciembre)(?:\s+de\s+(\d{4}))?\b/))) {
    const mes = NOMBRES_MES.indexOf(f[2]);
    let anio = f[3] ? parseInt(f[3], 10) : hoy.getFullYear();
    let d = new Date(anio, mes, parseInt(f[1], 10));
    if (!f[3] && d < hoy) d = new Date(anio + 1, mes, parseInt(f[1], 10));
    fecha = d;
  } else if ((f = buscar(/\b(\d{1,2})[\/-](\d{1,2})(?:[\/-](\d{2,4}))?\b/))) {
    let anio = f[3] ? parseInt(f[3], 10) : hoy.getFullYear();
    if (anio < 100) anio += 2000;
    let d = new Date(anio, parseInt(f[2], 10) - 1, parseInt(f[1], 10));
    if (!f[3] && d < hoy) d = new Date(anio + 1, parseInt(f[2], 10) - 1, parseInt(f[1], 10));
    fecha = d;
  } else if ((f = buscar(/\b(?:el\s+|este\s+|proximo\s+|el\s+proximo\s+)?(lunes|martes|miercoles|jueves|viernes|sabado|domingo)\b/))) {
    const objetivo = NOMBRES_DIA.indexOf(f[1]);
    let dif = (objetivo - hoy.getDay() + 7) % 7;
    if (dif === 0) dif = 7;
    fecha = sumarDias(hoy, dif);
  } else if ((f = buscar(/\bel\s+(3[01]|[12]\d|[1-9])\b(?!\s*(?:[:.,]|mm|cm|m\b|%|€|eur|piezas|uds|min\b|h\b))/))) {
    // "el 28" a secas: ese día de este mes, o del mes que viene si ya pasó
    const dia = parseInt(f[1], 10);
    let d = new Date(hoy.getFullYear(), hoy.getMonth(), dia);
    if (d < hoy) d = new Date(hoy.getFullYear(), hoy.getMonth() + 1, dia);
    fecha = d;
  }

  // --- hora ---
  let horaIni = null;
  let horaFin = null;
  const ajustar = (hh, mm, franja) => {
    let H = hh;
    if ((franja === 'tarde' || franja === 'noche') && H < 12) H += 12;
    else if (!franja && H >= 1 && H <= 7) H += 12; // "a las 5" casi siempre es por la tarde
    return `${pad(H)}:${pad(mm)}`;
  };
  let r;
  if ((r = buscar(/\bde\s+(\d{1,2})(?:[:.h](\d{2}))?\s+a\s+(\d{1,2})(?:[:.h](\d{2}))?(?:\s*h(?:oras)?)?\b/))) {
    horaIni = ajustar(parseInt(r[1], 10), parseInt(r[2] || '0', 10));
    horaFin = ajustar(parseInt(r[3], 10), parseInt(r[4] || '0', 10));
  } else if ((r = buscar(/\b(?:a\s+las?|sobre\s+las?)\s+(\d{1,2})(?:[:.h](\d{2}))?(?:\s+(y media|y cuarto|menos cuarto))?(?:\s*horas?\b)?(?:\s+de\s+la\s+(manana|tarde|noche))?\b/))
    || (r = buscar(/\b(\d{1,2})[:.](\d{2})()(?:\s*h(?:oras)?\b)?(?:\s+de\s+la\s+(manana|tarde|noche))?\b/))) {
    let hh = parseInt(r[1], 10);
    let mm = parseInt(r[2] || '0', 10);
    if (r[3] === 'y media') mm = 30;
    else if (r[3] === 'y cuarto') mm = 15;
    else if (r[3] === 'menos cuarto') {
      hh -= 1;
      mm = 45;
    }
    horaIni = ajustar(hh, mm, r[4]);
  }
  if (horaIni && !horaFin && duracion) {
    const [hh, mm] = horaIni.split(':').map(Number);
    horaFin = horaDe(new Date(2000, 0, 1, hh, mm + duracion));
  }

  // Sin decir "cita" ni "calendario": si hay hora y el texto suena a cita, la tratamos como cita
  if (tipo === 'tarea' && !kTarea && horaIni && (pistaCita || /\bquedamos\b/.test(n))) tipo = 'cita';
  // --- ubicación (solo en citas): lo que sigue a «ubicación», «lugar», «sitio», «dirección» o «en» ---
  let lugar = '';
  if (tipo === 'cita') {
    const indices = [];
    let libre = '';
    for (let i = 0; i < t.length; i++) if (!usado[i]) { indices.push(i); libre += t[i]; }
    const nl = norm(libre);
    const mu = /(?:^|[\s,;.])(?:ubicacion|lugar|sitio|direccion)\s*:?\s*(?:en\s+|es\s+)?(.+)$/.exec(nl)
      || /(?:^|[\s,;.])en\s+(.+)$/.exec(nl);
    if (mu && mu[1].trim().length > 2) {
      const desde = mu.index + mu[0].length - mu[1].length;
      lugar = libre.slice(desde).trim()
        .replace(/^[«"'(]+|[»"').,;]+$/g, '')
        .replace(/^(?:el|la|los|las)\s+/i, '');
      for (let k = mu.index; k < libre.length; k++) usado[indices[k]] = true;
    }
  }

  // --- título ---
  let titulo = '';
  for (let i = 0; i < t.length; i++) if (!usado[i]) titulo += t[i];
  titulo = titulo
    .replace(/\b(?:el|la|los|las|para|en|a|de|del|por favor)\s*(?=$)/gi, '')
    .replace(/^[\s,:;.\-–]+|[\s,:;.\-–]+$/g, '')
    .replace(/^(?:de la|de|del|el|la|para|que|un|una)\s+/i, '')
    .replace(/\s{2,}/g, ' ')
    .trim();
  titulo = titulo.replace(/^[«"'¡¿(]+|[»"')!?.]+$/g, '').trim();
  if (tituloCitado) titulo = tituloCitado;
  titulo = mayus(titulo);

  if (tipo === 'cita' && !fecha) fecha = hoy;

  const color = colorPorTexto(titulo);
  return {
    tipo,
    titulo,
    prioridad,
    fecha: fecha ? iso(fecha) : '',
    horaIni,
    horaFin,
    avisos,
    lugar,
    color: color.id,
    colorClave: color.clave,
  };
}

// ---------- Búsqueda por texto (para borrar o completar) ----------
const PALABRAS_VACIAS = new Set(['de', 'del', 'la', 'el', 'las', 'los', 'un', 'una', 'y', 'a', 'en', 'con', 'para', 'por']);
export function coincide(titulo, busca) {
  const palabras = norm(busca).split(/\s+/).filter((p) => p && !PALABRAS_VACIAS.has(p));
  if (!palabras.length) return false;
  const nt = norm(titulo);
  return palabras.every((p) => nt.includes(p));
}

// ---------- Resumen del día ----------
function listaCitas(evs) {
  return evs.map((e) => (e.todoElDia ? `${e.titulo} (todo el día)` : `${e.titulo} a las ${horaDe(e.inicio)}`));
}

export function resumenDia({ ahora = new Date(), eventosHoy, eventosManana, tareas, noLeidos, sugerencias = 0, googleConectado }) {
  const lineas = [];
  lineas.push(`${saludo(ahora)}, ${NOMBRE}.`);
  const pendientesHoy = eventosHoy.filter((e) => e.todoElDia || e.fin >= ahora);
  if (googleConectado) {
    if (!pendientesHoy.length) lineas.push('No te quedan citas hoy.');
    else if (pendientesHoy.length === 1) lineas.push(`Hoy te queda una cita: ${listaCitas(pendientesHoy)[0]}.`);
    else lineas.push(`Hoy te quedan ${pendientesHoy.length} citas: ${listaCitas(pendientesHoy).join('; ')}.`);
    if (eventosManana.length) lineas.push(`Mañana: ${listaCitas(eventosManana).join('; ')}.`);
  } else {
    lineas.push('Conecta Google para ver aquí tus citas y tu correo.');
  }
  const abiertas = tareas.filter((t) => !t.hecha);
  const altas = abiertas.filter((t) => t.prioridad === 'alta');
  const hoy = hoyIso();
  const vencen = abiertas.filter((t) => t.fecha && t.fecha <= hoy);
  const partes = [];
  if (altas.length) partes.push(`${altas.length} de máxima prioridad`);
  if (vencen.length) partes.push(`${vencen.length} que ${vencen.length === 1 ? 'vence' : 'vencen'} hoy o ya ${vencen.length === 1 ? 'venció' : 'vencieron'}`);
  const una = abiertas.length === 1;
  lineas.push(abiertas.length ? `Tienes ${abiertas.length} ${una ? 'tarea pendiente' : 'tareas pendientes'}${partes.length ? ': ' + partes.join(' y ') : ''}.` : 'No tienes tareas pendientes.');
  if (googleConectado) {
    const sug = sugerencias === 1 ? ', y 1 parece una tarea o una cita' : sugerencias ? `, y ${sugerencias} parecen tareas o citas` : '';
    lineas.push(noLeidos ? `Tienes ${noLeidos} ${noLeidos === 1 ? 'correo sin leer' : 'correos sin leer'}${sug}.` : 'No tienes correos sin leer.');
  }
  return lineas;
}

// ---------- Correos que parecen tareas o citas ----------
export function analizarCorreo(c) {
  const texto = `${c.asunto} ${c.resumen}`;
  const n = norm(texto);
  const remitente = norm(`${c.de} ${c.deEmail}`);
  if (/no-?reply|noreply|newsletter|news@|marketing|notificacion|mailer|boletin|promo/.test(remitente)) return null;
  if (/oferta|descuento|% de dto|adviento|webinar|novedades|suscri/.test(n) && !/pedido|presupuesto/.test(n)) return null;
  const limpio = c.asunto.replace(/^((re|rv|fw|fwd|reenv)\s*:\s*)+/i, '').trim();
  if (/reunion|cita\b|quedamos|videollamada/.test(n) && /\d{1,2}[:.]\d{2}|a las \d/.test(n)) {
    const o = parseOrden(`${limpio} ${c.resumen}`.slice(0, 200));
    return { tipo: 'cita', titulo: limpio, orden: o };
  }
  if (/pedido|urgente|impresion|presupuesto|revisar|necesito|por favor|plazo|entrega|modificar|cambiar/.test(n)) {
    return { tipo: 'tarea', titulo: limpio, prioridad: /urgente|muy urgente/.test(n) ? 'alta' : 'normal' };
  }
  return null;
}


// ---------- Preguntas (chat) ----------
// Devuelve qué está preguntando, para que la app conteste con sus propios datos.
export function parsePregunta(texto, ahora = new Date()) {
  const n = norm(texto);
  const hoy = new Date(ahora.getFullYear(), ahora.getMonth(), ahora.getDate());
  const t = texto.trim();
  const interroga = t.startsWith('¿') || /\?\s*$/.test(t)
    || /^(que|qué|cuando|cuándo|cuanto|cuánto|cuantos|cuántos|cuantas|cuántas|quien|quién|donde|dónde|como|cómo|hay|tengo|queda|quedan|cual|cuál|dime|enseñame|muestrame|ensename)\b/.test(norm(t));

  if (/^(hola|buenas|buenos dias|buenas tardes|buenas noches|hey|que tal)\b/.test(n)) return { tipo: 'pregunta', sobre: 'saludo' };

  // Búsquedas en internet (sin que haga falta que sea pregunta)
  const original = texto.trim().replace(/^¿/, '').replace(/\?+\s*$/, '');
  const no = norm(original);
  const desde = (m) => original.slice(m.index + m[0].length).trim();
  const noEsAgenda = !/\b(correo|email|tarea|cita|evento|reunion|calendario|agenda)\b/.test(no);
  let mm;
  if (noEsAgenda && (mm = /^(?:busca(?:me)?|buscame|encuentra(?:me)?|donde esta|donde queda|dime donde esta|direccion de|la direccion de|ubicacion de)\s+(?:el\s+|la\s+|los\s+|las\s+)?(?:sitio\s+|lugar\s+|direccion\s+de\s+)?/.exec(no))) {
    const consulta = desde(mm);
    if (consulta.length > 2) return { tipo: 'pregunta', sobre: 'lugar', consulta };
  }
  if (/\b(tiempo hace|tiempo hara|que tiempo|el tiempo|llover|lluvia|llueve|llovera|temperatura|calor|frio|nevar|nevara|viento)\b/.test(no) && !/\b(tiempo libre|a tiempo|mucho tiempo|cuanto tiempo)\b/.test(no)) {
    const mEn = /\ben\s+([a-zñ][a-zñ\s-]{2,40})$/.exec(no.replace(/\b(hoy|manana|pasado manana|esta tarde|este fin de semana|el (lunes|martes|miercoles|jueves|viernes|sabado|domingo))\b/g, '').trim());
    let lugar = '';
    if (mEn) {
      const i = no.indexOf(mEn[1]);
      lugar = i >= 0 ? original.slice(i, i + mEn[1].length).trim() : mEn[1];
    }
    let f = hoy;
    if (/\bpasado manana\b/.test(no)) f = sumarDias(hoy, 2);
    else if (/\bmanana\b/.test(no)) f = sumarDias(hoy, 1);
    else {
      const d = /\b(lunes|martes|miercoles|jueves|viernes|sabado|domingo)\b/.exec(no);
      if (d) {
        let dif = (NOMBRES_DIA.indexOf(d[1]) - hoy.getDay() + 7) % 7;
        if (dif === 0) dif = 7;
        f = sumarDias(hoy, dif);
      }
    }
    return { tipo: 'pregunta', sobre: 'tiempo', consulta: lugar, fecha: iso(f) };
  }
  if ((mm = /^(?:que es|que son|que significa|quien es|quien fue|quienes son|que fue)\s+(?:el\s+|la\s+|los\s+|las\s+|un\s+|una\s+)?/.exec(no))) {
    const consulta = desde(mm);
    if (consulta.length > 1 && noEsAgenda) return { tipo: 'pregunta', sobre: 'saber', consulta };
  }
  if (/\b(ayuda|que puedes hacer|que sabes hacer|como funciona|que se puede|instrucciones|comandos)\b/.test(n)) return { tipo: 'pregunta', sobre: 'ayuda' };
  if (!interroga) return null;

  // ¿Qué día?
  let fecha = null;
  if (/\bpasado manana\b/.test(n)) fecha = sumarDias(hoy, 2);
  else if (/\bmanana\b/.test(n)) fecha = sumarDias(hoy, 1);
  else if (/\bhoy\b|\besta tarde\b|\besta manana\b/.test(n)) fecha = hoy;
  else {
    const d = /\b(lunes|martes|miercoles|jueves|viernes|sabado|domingo)\b/.exec(n);
    if (d) {
      const objetivo = NOMBRES_DIA.indexOf(d[1]);
      let dif = (objetivo - hoy.getDay() + 7) % 7;
      if (dif === 0) dif = 7;
      fecha = sumarDias(hoy, dif);
    }
  }

  if (/\b(proxim\w*|siguiente)\b.*\b(cita|evento|reunion)\b|\b(cita|evento)\b.*\b(proxim\w*|siguiente)\b|\bque viene ahora\b/.test(n)) return { tipo: 'pregunta', sobre: 'proxima' };
  if (/\b(correos?|emails?|mails?|bandeja)\b/.test(n)) return { tipo: 'pregunta', sobre: 'correo' };
  if (/\btareas?\b|\bpendientes?\b|\bque me queda\b|\bque tengo que hacer\b/.test(n)) return { tipo: 'pregunta', sobre: 'tareas', fecha: fecha ? iso(fecha) : '' };
  if (/\b(cita|citas|agenda|calendario|evento|eventos|plan|planes)\b/.test(n) || fecha) return { tipo: 'pregunta', sobre: 'agenda', fecha: fecha ? iso(fecha) : iso(hoy) };
  if (/\b(resumen|como va|que tal va|briefing|dia)\b/.test(n)) return { tipo: 'pregunta', sobre: 'resumen' };
  return { tipo: 'pregunta', sobre: 'nada' };
}

// Solo una hora o una fecha sueltas: sirve para completar lo que faltaba.
export function parseSoloHoraFecha(texto, ahora = new Date()) {
  const o = parseOrden('cita ' + texto, ahora);
  const n = norm(texto);
  const tieneFecha = /\b(hoy|manana|lunes|martes|miercoles|jueves|viernes|sabado|domingo|semana que viene|proxima semana)\b|\d{1,2}[\/-]\d{1,2}|\bel\s+\d{1,2}\b|\bde\s+(enero|febrero|marzo|abril|mayo|junio|julio|agosto|septiembre|octubre|noviembre|diciembre)\b|\ben\s+\d+\s+dias?\b/.test(n);
  return { fecha: tieneFecha ? o.fecha : '', horaIni: o.horaIni, horaFin: o.horaFin };
}

// ¿Está clara la orden para las reglas? Si no, se le puede pasar a la IA.
export function esClaro(texto) {
  const n = norm(texto).trim();
  if (/^(tarea|pendiente|recordatorio|apunta|anota|nota|cita|evento|reunion|hecha|hecho|marca|borra|elimina|quita|cancela|envia|manda|escribe|pon en el calendario|a la cita|al evento)\b/.test(n)) return true;
  if (/\b(en el calendario|en la agenda|en mi agenda|correo|email|ubicacion)\b/.test(n)) return true;
  const palabras = n.split(/\s+/).filter(Boolean).length;
  return palabras <= 5 && !/[?¿]/.test(texto);
}
