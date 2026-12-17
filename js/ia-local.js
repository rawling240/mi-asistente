// IA pequeña que funciona dentro del propio dispositivo, sin coste y sin enviar nada fuera.
// - En el PC, si Chrome la trae, usa Gemini Nano (Prompt API).
// - Si no, descarga una vez un modelo pequeño (Qwen2.5) y lo ejecuta con WebLLM sobre la gráfica (WebGPU).
// Solo traduce la frase a una acción; las fechas y las horas las calcula después el motor de reglas.

const WEBLLM = 'https://cdn.jsdelivr.net/npm/@mlc-ai/web-llm@0.2.89/+esm';
const MODELOS = {
  rapida: { base: 'Qwen2.5-0.5B-Instruct', nombre: 'Rápida', tamano: 'unos 400 MB' },
  lista: { base: 'Qwen2.5-1.5B-Instruct', nombre: 'Más lista', tamano: 'unos 900 MB' },
};
const CLAVE_PREF = 'pv_ia';

const ACCIONES = ['tarea', 'cita', 'correo', 'nota', 'pregunta_agenda', 'pregunta_tareas', 'pregunta_correo', 'buscar_lugar', 'tiempo', 'saber', 'charla'];
const ESQUEMA = {
  type: 'object',
  properties: {
    accion: { type: 'string', enum: ACCIONES },
    titulo: { type: 'string' },
    cuando: { type: 'string' },
    hora: { type: 'string' },
    lugar: { type: 'string' },
    para: { type: 'string' },
    asunto: { type: 'string' },
    cuerpo: { type: 'string' },
    consulta: { type: 'string' },
    prioridad: { type: 'string', enum: ['alta', 'normal'] },
    respuesta: { type: 'string' },
  },
  required: ['accion'],
};

const SISTEMA = `Eres el asistente de agenda de Pedro, que trabaja en un taller de moldes. Conviertes lo que escribe en UNA sola acción en JSON. No inventes datos: si algo no aparece en la frase, déjalo vacío.
Acciones:
- tarea: algo que tiene que hacer. Campos: titulo (corto, empieza por verbo), cuando (el día tal como lo dice: "mañana", "el viernes", "22/12"), prioridad: "alta" SOLO si dice urgente, importante, cuanto antes o sin falta; en cualquier otro caso "normal".
- cita: un evento con día y hora para el calendario. Campos: titulo, cuando, hora ("14:30"), lugar.
- correo: enviar un email. Campos: para (dirección), asunto, cuerpo.
- nota: apuntar un dato para recordar. Campos: titulo (tema), cuerpo (el dato).
- pregunta_agenda: pregunta por sus citas o planes. Campo: cuando.
- pregunta_tareas: pregunta por sus tareas pendientes.
- pregunta_correo: pregunta por sus correos.
- buscar_lugar: quiere saber dónde está un sitio o su dirección. Campo: consulta (el sitio y el pueblo si lo dice).
- tiempo: pregunta por el tiempo, la lluvia o la temperatura. Campos: consulta (el pueblo, si lo dice), cuando.
- saber: pregunta qué es algo o quién es alguien. Campo: consulta (el tema en pocas palabras).
- charla: saludo, agradecimiento o conversación sin acción. Campo: respuesta (una frase breve y amable en español).
Responde solo con el JSON.`;

const EJEMPLOS = [
  ['acuérdate de que el viernes tengo que llevar el coche al taller a primera hora', { accion: 'tarea', titulo: 'Llevar el coche al taller', cuando: 'el viernes', prioridad: 'normal' }],
  ['es urgente que llame a Stuart por lo de los ajustes', { accion: 'tarea', titulo: 'Llamar a Stuart por los ajustes', cuando: '', prioridad: 'alta' }],
  ['el martes que viene comemos con los de Repetto a las dos y media en el Bar Antonio', { accion: 'cita', titulo: 'Comida con Repetto', cuando: 'el martes', hora: '14:30', lugar: 'Bar Antonio' }],
  ['¿dónde está el restaurante Krokante de San Juan?', { accion: 'buscar_lugar', consulta: 'Restaurante Krokante San Juan' }],
  ['¿va a llover mañana en Elda?', { accion: 'tiempo', consulta: 'Elda', cuando: 'mañana' }],
  ['¿qué es el acero inoxidable 316?', { accion: 'saber', consulta: 'acero inoxidable 316' }],
  ['muchas gracias, eres un crack', { accion: 'charla', respuesta: '¡De nada! Aquí estoy para lo que necesites.' }],
];

let motor = null; // { tipo: 'nano' | 'webllm', sesion | engine }
let cargando = null;

export const MODELOS_IA = MODELOS;
export const preferencia = () => localStorage.getItem(CLAVE_PREF) || 'off';
export const guardarPreferencia = (v) => localStorage.setItem(CLAVE_PREF, v);
export const activa = () => preferencia() !== 'off';
export const cargada = () => !!motor;

// ¿Qué hay disponible en este dispositivo?
export async function comprobar() {
  const res = { nano: 'no', webgpu: false, f16: false };
  try {
    if (typeof LanguageModel !== 'undefined') {
      res.nano = await LanguageModel.availability({
        expectedInputs: [{ type: 'text', languages: ['es'] }],
        expectedOutputs: [{ type: 'text', languages: ['es'] }],
      });
    }
  } catch { /* no disponible */ }
  try {
    if (navigator.gpu) {
      const adaptador = await navigator.gpu.requestAdapter();
      if (adaptador) {
        res.webgpu = true;
        res.f16 = adaptador.features.has('shader-f16');
      }
    }
  } catch { /* sin WebGPU */ }
  return res;
}

// pref: 'nano' | 'rapida' | 'lista'. alProgreso(texto, fraccion)
export async function cargar(pref = preferencia(), alProgreso = () => {}) {
  if (motor && motor.pref === pref) return motor;
  if (cargando) return cargando;
  cargando = (async () => {
    try {
      if (navigator.storage && navigator.storage.persist) await navigator.storage.persist();
      if (pref === 'nano') {
        const sesion = await LanguageModel.create({
          initialPrompts: [
            { role: 'system', content: SISTEMA },
            ...EJEMPLOS.flatMap(([u, a]) => [{ role: 'user', content: u }, { role: 'assistant', content: JSON.stringify(a) }]),
          ],
          expectedInputs: [{ type: 'text', languages: ['es'] }],
          expectedOutputs: [{ type: 'text', languages: ['es'] }],
          monitor(m) {
            m.addEventListener('downloadprogress', (e) => alProgreso('Descargando la IA de Chrome…', e.loaded));
          },
        });
        motor = { tipo: 'nano', pref, sesion };
      } else {
        const disp = await comprobar();
        if (!disp.webgpu) throw new Error('Este navegador no tiene WebGPU, que hace falta para la IA local.');
        const m = MODELOS[pref] || MODELOS.rapida;
        const modelo = `${m.base}-${disp.f16 ? 'q4f16_1' : 'q4f32_1'}-MLC`;
        const webllm = await import(WEBLLM);
        const progreso = (p) => {
          const t = String(p.text || '');
          const texto = /cache|fetch/i.test(t) && !/finish|loading model from cache/i.test(t) ? 'Descargando la IA…' : 'Cargando la IA…';
          alProgreso(texto, p.progress || 0);
        };
        // En algunos móviles la caché normal del navegador falla con archivos grandes:
        // se reintenta guardando el modelo en IndexedDB y, si no, en OPFS.
        let ultimoError = null;
        const guardado = localStorage.getItem('pv_ia_cache');
        const orden = [...new Set([guardado, 'cache', 'indexeddb', 'opfs'].filter(Boolean))];
        for (const cacheBackend of orden) {
          try {
            const engine = await webllm.CreateMLCEngine(modelo, {
              appConfig: { ...webllm.prebuiltAppConfig, cacheBackend },
              initProgressCallback: progreso,
            });
            motor = { tipo: 'webllm', pref, engine, modelo, cacheBackend };
            localStorage.setItem('pv_ia_cache', cacheBackend);
            break;
          } catch (err) {
            ultimoError = err;
            const msg = String((err && err.message) || err);
            if (!/cache|network|quota|storage|fetch|opfs|indexeddb/i.test(msg)) throw err;
            alProgreso('La descarga ha fallado; lo intento de otra forma…', 0);
          }
        }
        if (!motor) throw ultimoError || new Error('No se ha podido descargar la IA');
      }
      return motor;
    } finally {
      cargando = null;
    }
  })();
  return cargando;
}

export async function descargar() {
  if (motor && motor.tipo === 'webllm') await motor.engine.unload();
  motor = null;
}

function limpiarJSON(texto) {
  const i = texto.indexOf('{');
  const j = texto.lastIndexOf('}');
  if (i < 0 || j < i) throw new Error('La IA no ha devuelto una respuesta válida');
  const o = JSON.parse(texto.slice(i, j + 1));
  if (!ACCIONES.includes(o.accion)) throw new Error('La IA no ha reconocido la acción');
  for (const k of Object.keys(o)) if (typeof o[k] === 'string') o[k] = o[k].trim();
  return o;
}

// Devuelve la acción entendida: { accion, titulo, cuando, hora, … }
export async function interpretar(texto, alProgreso) {
  const m = await cargar(preferencia(), alProgreso);
  if (m.tipo === 'nano') {
    const s = await m.sesion.clone();
    try {
      const r = await s.prompt(texto, { responseConstraint: ESQUEMA });
      return limpiarJSON(r);
    } finally {
      s.destroy();
    }
  }
  const mensajes = [
    { role: 'system', content: SISTEMA },
    ...EJEMPLOS.flatMap(([u, a]) => [{ role: 'user', content: u }, { role: 'assistant', content: JSON.stringify(a) }]),
    { role: 'user', content: texto },
  ];
  const r = await m.engine.chat.completions.create({
    messages: mensajes,
    temperature: 0.1,
    max_tokens: 160,
    response_format: { type: 'json_object', schema: JSON.stringify(ESQUEMA) },
  });
  await m.engine.resetChat();
  return limpiarJSON(r.choices[0].message.content || '');
}
