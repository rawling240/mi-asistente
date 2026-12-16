// Tareas iniciales (las que había en el Panel de vida de Claude el 15/12/2026).
// Los identificadores fijos hacen que importarlas dos veces no las duplique.
const creada = '2026-12-15T21:45:00+01:00';
const t = (id, titulo, prioridad, fecha = '', origen = '') => ({
  id,
  titulo,
  prioridad,
  fecha,
  origen,
  hecha: false,
  creada,
  completada: '',
});

export const TAREAS_INICIALES = [
  t('t01', 'Crear nuevos ajustes de Stuart: la pisada se ha movido 4 mm', 'alta', '2026-12-16'),
  t('t02', 'Pedido 3D AJ-1585 Repetto: 3 pares en resina 3D con su tapa para forrado; tacón totalmente plano, sin concavado; pala con el mismo grosor que la muestra', 'alta', '', 'Correo de Pedro - Tecnotac, 14/12 17:07'),
  t('t03', 'Revisar precio del molde de los ahorros de respeto', 'alta'),
  t('t04', 'Introducir cambio de porta en FFØ0.5 BX-500', 'alta'),
  t('t05', 'Cambiar los bebederos de las tapas de clavo a prof. 7 mm', 'normal', '2026-12-18'),
  t('t06', 'Calcular precios de Kombat line del casquillo grabado sin inyección', 'normal', '2026-12-18'),
  t('t07', 'Incluir condiciones de ranurado a la fresa FsØ8 en las máquinas BX-500 y Gentiger 5Ax', 'normal'),
  t('t08', 'Actualización de las brocas del almacén', 'normal'),
  t('t09', 'Postprocesador ONA', 'normal'),
];
