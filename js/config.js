// Identificadores públicos de Firebase (no son secretos: los datos los protegen
// el inicio de sesión de Google y las reglas de firestore.rules).
export const firebaseConfig = {
  apiKey: 'AIzaSyAA2VP9BPtDY1rt9lC4ZvD8xKNnIlMLkUw',
  authDomain: 'mi-asistente-pedro.firebaseapp.com',
  projectId: 'mi-asistente-pedro',
  storageBucket: 'mi-asistente-pedro.firebasestorage.app',
  messagingSenderId: '233520155242',
  appId: '1:233520155242:web:74881df90c92262131d813',
};

// Solo esta cuenta de Google puede usar la app.
export const EMAIL_PERMITIDO = 'pedroriera240@gmail.com';
export const NOMBRE = 'Pedro';
export const ZONA = 'Europe/Madrid';

// Permisos de Google que pide la app al entrar.
export const SCOPES = [
  'https://www.googleapis.com/auth/calendar.events',
  'https://www.googleapis.com/auth/gmail.readonly',
  'https://www.googleapis.com/auth/gmail.send',
];

// Remitentes que se ven siempre, aunque Gmail los meta en Promociones o Redes sociales.
export const REMITENTES_SIEMPRE = ['linkedin.com', 'instagram.com', 'amazon.es', 'amazon.com'];

// Colores de Google Calendar según el tipo de cita.
export const COLORES = { medico: '10', trabajo: '5', social: '3' };
