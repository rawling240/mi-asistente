// Carga Firebase solo cuando hace falta (en modo demo no se descarga nada).
import { firebaseConfig } from './config.js';

const VERSION = '10.14.1';
const BASE = `https://www.gstatic.com/firebasejs/${VERSION}/`;
let promesa = null;

export function cargarFirebase() {
  if (!promesa) {
    promesa = (async () => {
      const [App, Auth, Fs] = await Promise.all([
        import(BASE + 'firebase-app.js'),
        import(BASE + 'firebase-auth.js'),
        import(BASE + 'firebase-firestore.js'),
      ]);
      const app = App.initializeApp(firebaseConfig);
      const auth = Auth.getAuth(app);
      // Caché local: la app abre y funciona sin conexión y sincroniza al volver.
      const db = Fs.initializeFirestore(app, {
        localCache: Fs.persistentLocalCache({ tabManager: Fs.persistentMultipleTabManager() }),
      });
      return { app, auth, db, Auth, Fs };
    })().catch((e) => {
      promesa = null;
      throw e;
    });
  }
  return promesa;
}
