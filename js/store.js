// Datos de la app: tareas, diario y notas.
// Modo "local" (demo): se guardan en este dispositivo.
// Modo "nube": se guardan en Firestore, en users/<uid>/<colección>, y se sincronizan al instante.
import { cargarFirebase } from './firebase.js';

let modo = 'local';
let uid = null;
const oyentesLocales = {};

const claveLocal = (c) => `pv_${c}`;
const leerLocal = (c) => {
  try {
    return JSON.parse(localStorage.getItem(claveLocal(c)) || '{}');
  } catch {
    return {};
  }
};
const escribirLocal = (c, obj) => localStorage.setItem(claveLocal(c), JSON.stringify(obj));
const lista = (obj) => Object.entries(obj).map(([id, d]) => ({ id, ...d }));

export function usarLocal() {
  modo = 'local';
  uid = null;
}
export function usarNube(nuevoUid) {
  modo = 'nube';
  uid = nuevoUid;
}
export const modoActual = () => modo;

export function nuevoId() {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
}

// Se suscribe a una colección; devuelve una función para cancelar.
export function suscribir(coleccion, cb) {
  if (modo === 'local') {
    const aviso = () => cb(lista(leerLocal(coleccion)));
    (oyentesLocales[coleccion] ||= new Set()).add(aviso);
    const enOtraPestana = (e) => e.key === claveLocal(coleccion) && aviso();
    window.addEventListener('storage', enOtraPestana);
    aviso();
    return () => {
      oyentesLocales[coleccion].delete(aviso);
      window.removeEventListener('storage', enOtraPestana);
    };
  }
  let cancelar = () => {};
  let cancelado = false;
  cargarFirebase().then(({ db, Fs }) => {
    if (cancelado) return;
    cancelar = Fs.onSnapshot(
      Fs.collection(db, 'users', uid, coleccion),
      (snap) => cb(snap.docs.map((d) => ({ id: d.id, ...d.data() }))),
      (err) => console.error('Firestore', coleccion, err)
    );
  });
  return () => {
    cancelado = true;
    cancelar();
  };
}

export async function guardar(coleccion, id, datos) {
  if (modo === 'local') {
    const obj = leerLocal(coleccion);
    obj[id] = { ...(obj[id] || {}), ...datos };
    escribirLocal(coleccion, obj);
    (oyentesLocales[coleccion] || []).forEach((f) => f());
    return;
  }
  const { db, Fs } = await cargarFirebase();
  await Fs.setDoc(Fs.doc(db, 'users', uid, coleccion, id), datos, { merge: true });
}

export async function borrar(coleccion, id) {
  if (modo === 'local') {
    const obj = leerLocal(coleccion);
    delete obj[id];
    escribirLocal(coleccion, obj);
    (oyentesLocales[coleccion] || []).forEach((f) => f());
    return;
  }
  const { db, Fs } = await cargarFirebase();
  await Fs.deleteDoc(Fs.doc(db, 'users', uid, coleccion, id));
}
