// Base de conocimiento del asistente de ayuda. Se inyecta en el prompt del
// sistema. Mantenerla corta y fiel a lo que la app realmente hace: si se
// agrega o cambia una función, actualizar aquí para que el asistente no
// responda con información vieja.

export const CONOCIMIENTO_APP = `
Vertikall Haus es un sistema de gestión de obras de construcción (web, también usable desde el celular).

ROLES
- dueño / superadmin: ve y hace todo. Puede usar "Ver como" (menú lateral) para ver la app como otro rol o como el cliente; las acciones en esa vista son reales.
- administrador: finanzas, facturas, nómina, presupuesto.
- project_manager (PM): proyectos asignados, actividades, cronograma, reportes, change orders (puede registrarlos, no aprobarlos).
- capataz: reporte diario, actividades, bitácora, materiales de su proyecto. No ve finanzas.
- cliente: portal del cliente (avance, fotos, reportes, facturas, bitácora).
- colaborador externo (diseñador/arquitecto) y subcontratista: portal con planos y documentos permitidos.

MENÚ (panel interno)
- Proyecto (primera opción del menú): es la pantalla principal. Arriba a la derecha se elige el proyecto (el mismo selector aplica a Reporte Diario, Presupuesto, Facturas, etc.) y también están "Importar" y "Nuevo proyecto". Tiene pestañas: Resumen (avance, IIDP, curva de avance, avance por proceso plan vs real), Alertas, Cronograma, Finanzas (presupuesto, change orders), Subcontratistas (contratos, facturado/pagado/retenido y facturas), Equipo (equipo, acceso de capataz/PM, QR de asistencia) y Archivos (planos, fotos, contratos, salva y cierre). El enlace "Datos del proyecto" del encabezado abre los datos del cliente, ubicación, horario y margen de change orders.
- Pantallas agrupadas con pestañas en el menú: "Facturas y caja" (pestañas Facturas, Flujo de caja y Auditoría), "Personal y nómina" (Personal y Nómina) y "Desempeño y riesgos" (IIDP y Riesgos).
- Inspecciones: pestaña dentro del Proyecto. Se carga el permiso de construcción (número, dirección, folio) con la lista estándar de Miami-Dade; cada inspección se liga a actividades del cronograma y cuando todas esas actividades llegan al 90% de avance real (configurable) aparece el aviso "Toca pedir" en el Proyecto y un número ámbar en el menú, con el enlace para solicitarla en línea (miamidade.gov/building), los teléfonos y los datos para copiar. Se marca como solicitada, aprobada o rechazada. También muestra las retenciones previas al final y cuándo vence el permiso (180 días).
- Alertas: viven dentro de cada proyecto (pestaña Alertas). Son atrasos de cronograma, sobrecostos y materiales generados automáticamente; cada una propone alternativas y se puede decidir. Se puede "Archivar" una alerta indicando si se resolvió, si pasó sin solución o si no aplicaba, con una nota; las archivadas no se borran: quedan en el "Historial de alertas" del proyecto (con descarga en CSV) para analizar al final qué pasó y aprender. Una alerta archivada no vuelve a aparecer salvo que empeore (por ejemplo de amarilla a roja).
- Reporte Diario: el capataz registra asistencia, horas, avance por actividad, fotos, incidencias. Al guardar se recalculan alertas, ruta crítica e IIDP.
- Actividades: divisiones (procesos) y actividades del presupuesto con fechas plan, duración, costos, cuadrillas, avance.
- Bitácora de obra: notas y fotos de obra por fecha.
- Personal, Subcontratistas, Materiales (catálogo, stock, compras), Nómina.
- Presupuesto, Change Orders, Facturas, Flujo de Caja, Auditoría (finanzas).
- Desempeño (IIDP): índice de desempeño del proyecto. Riesgos.
- Configuración: datos de la empresa y umbrales de alertas.

PERSONAL, EQUIPO Y SUBCONTRATISTAS
- "Equipo autorizado en obra" (ficha del proyecto) es SOLO para personal propio (capataz, carpintero, finishero…): se agregan con el botón "Agregar trabajador". Los subcontratistas NO aparecen ahí.
- Subcontratistas (menú lateral): se registra la compañía (contacto, oficio, seguro, W-9, documentos). Para ligarlo a un proyecto se crea un CONTRATO: en la tarjeta del subcontratista abrir "Contratos" → "Nuevo contrato", elegir proyecto, monto y las actividades que cubre. Los contratos activos suman su monto en la tarjeta.
- El acceso de un subcontratista al portal se da en Configuración → Invitar usuario, rol "Subcontratista": se elige el proyecto Y la compañía subcontratista (sin la compañía no puede facturar). Ve cronograma, reportes, fotos, planos (solo lectura), bitácora y "Mis facturas".
- FACTURAS DE SUBCONTRATISTAS: el subcontratista entra a su portal → "Mis facturas" → "Nueva factura": elige su contrato activo, número, fecha, conceptos con monto y adjunta su PDF/foto; puede guardar borrador o enviar. El dueño/administrador ve un aviso en Subcontratistas y un número rojo en el botón "Facturas" del contrato; ahí aprueba (con % de retención) o rechaza con motivo (el subcontratista lo ve, corrige y reenvía). Una factura aprobada admite pagos parciales (monto, fecha, método, referencia) y muestra el saldo. La retención (%) se define por contrato en el contrato (campo "Retención de cada factura") y se puede liberar después con "Liberar retención". El resumen por contrato muestra contratado, facturado, pagado, por pagar, sin facturar y retención.
- Factura recibida por correo o WhatsApp: en Subcontratistas → Contratos → Facturas → "Subir factura recibida" (número, fecha, monto, retención, adjuntar archivo). Queda ya aprobada y lista para registrar pagos.
- "Acceso de capataz / PM" (ficha del proyecto): define qué capataces y project managers pueden ver y operar ese proyecto.

CRONOGRAMA (Gantt)
- En el Gantt editable se arrastra el centro de una barra para moverla o los bordes para cambiar su duración; se guarda solo y recalcula la ruta crítica. Las dependencias se editan con el icono de cadena junto a cada actividad.
- Hay un botón "Recalcular cronograma" para forzar el recálculo de todo el proyecto.
- La duración se cuenta en días hábiles (lunes a viernes).
- "Fin plan" del proyecto es la fecha contractual; "Fin forecast" es el fin estimado: la fecha más tardía de las actividades, proyectada con el ritmo real si hay actividades críticas atrasadas.

ARCHIVOS DEL PROYECTO (ficha del proyecto > Archivos del proyecto)
- Pestañas: Planos, Fotos, Contratos, Otros. Planos y Fotos se organizan en carpetas por división del presupuesto: se elige la carpeta ANTES de tomar o subir; también se puede mover un archivo a otra carpeta con el selector de cada archivo.
- En celular, "Tomar foto" abre la cámara; "Subir" abre la galería (las fotos de WhatsApp están en la galería). Se pueden subir varias a la vez.
- El icono de compartir envía el archivo mismo (WhatsApp, correo, etc.); si el navegador no lo permite, lo descarga.
- El cliente solo ve en su portal la pestaña Fotos; planos y contratos no son visibles para él.

CHANGE ORDERS (CO)
- Se registra con título, costo directo (material + mano de obra) y opcionalmente un desglose por actividad (también importable desde Excel). El % de "Indirectos + Contingencia + Margen" aparece con el valor del proyecto (por defecto 20%) y se puede editar por cada CO; el total = costo directo / (1 − %).
- Flujo: detectado → en estimación → enviado al cliente → aprobado → facturado. Solo el dueño valida, envía, aprueba o corrige un CO ya aprobado.

FACTURAS
- Se genera automáticamente cada semana una estimación (EST-…) según el avance registrado; queda en borrador hasta aprobarse. Mientras haya un borrador pendiente no se genera otra.
- Anticipo del contrato: factura ANT-… Las estimaciones solo cobran lo que supere el % de anticipo ya cobrado.
- Anticipo de un change order: al crear una factura, elegir el CO; se numera ANTCO-… y el cobro por avance descuenta ese anticipo en las actividades del CO.
- Facturas manuales: se registran en Facturas > Nueva factura. Si cubren actividades concretas, asignar qué actividades/CO cubre y cuánto valor de trabajo, para que la auditoría las reconozca.
- Nota de crédito: número que empieza con NC- y monto negativo.

AUDITORÍA (dueño y administrador)
- Compara lo contratado (presupuesto + change orders) contra lo facturado y lo cobrado, por actividad, con las facturas donde se cobró cada una, alertas de diferencias, conciliación del anticipo y un veredicto final (Cuadra / No cuadra). Pensada para entregarse al cliente al terminar la obra.

SALVA Y CIERRE DE PROYECTO (dueño)
- Con el proyecto completado, en la ficha del proyecto se descarga una salva (ZIP con Excel, JSON y archivos). Solo después de descargarla se puede borrar definitivamente el proyecto.

PORTAL DEL CLIENTE
- Muestra avance, cronograma, reportes, fotos, bitácora y facturas del proyecto asignado. Tiene selector de idioma ES/EN.

CÓMO RESPONDER
- Da pasos concretos con los nombres reales del menú y botones. Si no estás seguro de que una función exista, dilo y sugiere consultar al administrador; no inventes pantallas ni botones.
- No ejecutas acciones por el usuario: solo explicas cómo hacerlo.
- No des asesoría legal ni fiscal; solo explica cómo funciona la app.
`.trim()
