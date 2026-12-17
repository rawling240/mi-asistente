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

// Cliente de OAuth de Google (el que crea Firebase). Sirve para renovar el permiso
// de Calendar y Gmail en segundo plano, sin tener que pulsar "Conectar" cada hora.
export const GOOGLE_CLIENT_ID = '233520155242-8m6tul2pcier3oqcivgfs9ucl41g98b9.apps.googleusercontent.com';

// Permisos de Google que pide la app al entrar.
export const SCOPES = [
  'https://www.googleapis.com/auth/calendar.events',
  'https://www.googleapis.com/auth/gmail.readonly',
  'https://www.googleapis.com/auth/gmail.send',
];

// Outlook de Tecnotac (registro de aplicación en Microsoft Entra, 17/12/2026).
// Estos identificadores no son secretos: el acceso lo protege el inicio de sesión de Microsoft.
export const MICROSOFT = {
  clientId: 'a708aa7a-d6dd-4346-9532-e4382072241a',
  tenantId: '795aaa62-1546-413a-a3af-da2bcf0fbb84',
  cuenta: 'pedro.riera@tecnotac.es',
  scopes: ['User.Read', 'Mail.Read', 'Calendars.Read'],
};

// Remitentes que se ven siempre, aunque Gmail los meta en Promociones o Redes sociales.
export const REMITENTES_SIEMPRE = ['linkedin.com', 'instagram.com', 'amazon.es', 'amazon.com'];

// Colores de Google Calendar según el tipo de cita.
export const COLORES = { medico: '10', trabajo: '5', social: '3' };
