# Panel de vida

App instalable (PWA) con resumen del día, agenda (Google Calendar), tareas, correo (Gmail) y diario.
Los datos se guardan en Firebase (Firestore) y se sincronizan entre el PC, el portátil y el móvil.
No usa ningún servicio de IA de pago: las órdenes en español las interpreta un motor de reglas dentro del dispositivo.

- Publicación: GitHub Pages, https://rawling240.github.io/mi-asistente/
- Modo demo (sin cuentas): añadir `?demo=1` a la dirección.
- Seguridad: solo entra pedroriera240@gmail.com; las reglas están en `firestore.rules`.
- Los identificadores de `js/config.js` son públicos por diseño; no hay contraseñas ni claves secretas en el repositorio.
