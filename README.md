# Suipacha — Gestor de Pedidos

Aplicación web **local** (single-user) para reemplazar el anotado manual de
pedidos del local. Corre en la computadora del mostrador (`localhost`), guarda
todo en una base **SQLite** propia y exporta a un **Excel mensual** con una
hoja por día.

## Requisitos

- Python 3.10+

## Instalación y arranque

### Windows (recomendado en el mostrador)

**La primera vez**, hacé doble clic en `iniciar_app.bat` (en la raíz del
proyecto). Ese archivo:

- Detecta Python (`python` o el lanzador `py`).
- Instala las dependencias (`requirements.txt`).
- **Busca actualizaciones en GitHub** (`updater.py`) y se actualiza solo si hay
  una versión nueva (los datos nunca se tocan). Si el repo es privado, guardá
  un token de GitHub con permiso de lectura en
  `%LOCALAPPDATA%\SuipachaLoader\github_token.txt`.
- Crea el acceso directo **"Suipacha Loader"** con el ícono de la app, tanto en
  esta misma carpeta como en el Escritorio (un `.bat` no puede tener ícono
  propio, por eso el acceso directo).
- Levanta el servidor y **abre el navegador automáticamente** en
  `http://127.0.0.1:8000/`.

**De ahí en adelante**, abrí la app desde el acceso directo **"Suipacha
Loader"** que quedó en tu Escritorio (con el ícono) — no hace falta volver a
tocar `iniciar_app.bat` directamente.

Para cerrar la app, cerrá la ventana negra que queda abierta.

### Cualquier sistema (un solo comando)

```bash
pip install -r requirements.txt
python run.py
```

`run.py` levanta el servidor en `http://127.0.0.1:8000/` y abre el navegador
automáticamente. Al arrancar:

- Crea la base `carabelas.db` si no existe y siembra la Carta inicial. Los
  datos viven **fuera de la carpeta de la app** — en
  `%LOCALAPPDATA%\SuipachaLoader` (Windows) o `~/.suipachaloader` — así las
  actualizaciones nunca los pierden. Si existe una base vieja en `data/`, se
  migra sola la primera vez.
- Hace un **backup automático** de la base en `backups/carabelas_<fecha>.db`
  dentro de esa misma carpeta de datos (conserva los últimos 30, sin
  intervención manual).

## Qué hace

- **Carta:** catálogo de platos con **doble precio** (efectivo / lista),
  alta/baja/edición y **aumento masivo** (sumar $X a todos de una vez).
- **Carga rápida de pedido:** cliente con autocompletado (nombre — dirección),
  ítems con precio autocompletado según método de pago (editable), envío por
  defecto $3000 con toggle "no cobrar", descuento por cliente, **total siempre
  autocalculado** (ítems + envío − descuento).
- **Pegar mensaje de WhatsApp** (oculto: se muestra u oculta tocando 10 veces
  seguidas el botón de modo oscuro). Pensado para contactos agendados como
  `Nombre (nota) // Dirección y aclaraciones`: toma nombre y dirección del
  contacto, separa los mensajes del local de los del cliente, se queda con la
  última decisión de pago y "paga con", anota la hora pedida en Notas, avisa lo
  que no está en la Carta y compara el precio que le pasaste con el total.
  Al parsear, el panel se vacía y se repliega para el próximo pedido; el
  resumen de lo que tomó queda a la vista hasta guardar o cancelar.
  Pegás el mensaje del cliente (también sirve
  pegar el **chat exportado**, con los `[hora, fecha] Nombre:` de cada línea) y
  se **prellena** el formulario (cliente, dirección, teléfono, ítems y medio de
  pago) con reglas contra la Carta (sin IA). Separa las **aclaraciones** (piso, depto,
  timbre, instrucciones de entrega…) de la dirección y las manda a Indicaciones.
  Si el nombre detectado coincide con un cliente ya cargado, **completa
  teléfono/dirección/indicaciones faltantes con los de su ficha** (marcado en
  el resumen para revisar). Muestra un resumen de lo detectado y avisa lo que
  falta (nombre, medio de pago, dirección, teléfono). Acierta lo evidente; se
  revisa y corrige antes de guardar (y al guardar avisa si faltan datos
  críticos). El cliente nuevo se da de alta solo al guardar.
- **Ticket combinado por repartidor:** cuando un repartidor lleva varios
  pedidos, genera **una sola imagen** y **un solo mensaje de contacto** con los
  datos de todos, desde el botón "Ticket por repartidor" o desde cada grupo de
  "Optimizar rutas" (con el orden óptimo y el link de la ruta).
- **Orden de entrega a mano:** el orden que propone "Optimizar rutas" es una
  sugerencia; las paradas se reacomodan con ↑/↓ o arrastrándolas, tanto en cada
  grupo de rutas como en el ticket del repartidor. La imagen (numerada 1, 2,
  3…), los contactos copiados y el link de la ruta en Maps salen siempre en ese
  orden, así se le manda al repartidor tal como los tiene que entregar. El
  orden confirmado con "Confirmar y asignar todo" se guarda por repartidor y
  se recupera al abrir su ticket, incluso después de recargar la página. Los
  ajustes manuales posteriores en el ticket se mantienen durante la sesión.
  Con dos o más pedidos, "Copiar contactos" agrega al final el enlace de la
  ruta completa en ese mismo orden, saliendo desde la dirección del local y
  volviendo al mismo local como punto final.
- **Mensaje para el cliente:** el botón "💬 Copiar mensaje" (al lado del total
  del formulario) y el 💬 de cada fila copian un texto listo para pegar en
  WhatsApp: los ítems con su precio (y el valor por unidad si son 2 o más), el
  envío si se cobra, el descuento, el total en negrita y el medio de pago. Con
  transferencia agrega el alias y que se aguarda el comprobante; en efectivo
  sin "Paga con" cargado pregunta si paga justo o necesita cambio.
- **Imagen del día (opcional):** en Configuración → Temas se activa una
  imagen al azar de Imgur que queda fija todo el día, en un lugar también al
  azar (en la barra de arriba, al costado del menú, o en el margen si la
  pantalla es ancha). Antes de mostrarla pasa por un filtro automático de
  contenido para adultos (NSFWJS, en el navegador) muy estricto, que reduce el
  riesgo pero no es infalible. Necesita internet; clic para agrandarla u
  ocultarla hasta el día siguiente.
- **Tabla del día** editable inline (repartidor, hora de salida, facturado,
  notas), filtros rápidos y navegación entre días.
- **Salida programada:** un envío puede quedar cargado con una hora prevista de
  salida. Hasta esa hora sigue visible pero no se marca demorado, no aparece
  entre los pendientes de despacho, no entra en "Ver todos en Maps", tickets
  combinados ni optimización/asignación de rutas. Al llegar la hora entra
  automáticamente al flujo normal y la demora empieza a contarse desde ahí.
- **Alertas de demora:** pedidos sin salir pasados X minutos y sin facturar
  después de la hora configurada; aviso de pendientes de días anteriores.
- **Pedidos para el día siguiente** (fecha futura) y **reservas** para
  retirar por el local (se marcan con el botón "Reservado", no con "Salió").
- **Anulación** de pedidos (nunca se borran; no suman ni alertan).
- **Resumen de caja** del día por método de pago.
- **Cuentas de clientes:** desde la pestaña Cuentas se pueden abrir cuentas de
  platos prepagados (cargar cantidad pagada en Bistro, anotar qué plato retira
  cada día y ver cuántos quedan) o de facturación semanal (registrar pedidos
  con varios platos, agregados y precios de lista precargados desde la Carta
  (editables); cerrar los pendientes hasta una fecha, copiar el resumen y marcar
  un cierre o todos los cierres cobrados). El saldo suma lo aún sin facturar y
  lo facturado sin cobrar; llega a cero cuando se registran todos los cobros.
  Las cuentas son registros
  operativos independientes: no crean pedidos en la tabla del día, tickets,
  rutas, entradas de caja ni facturas en Bistro. Para una entrega que también
  necesite ticket o ruta, hay que cargarla como pedido del día por separado.
- **Facturación de fin del día:** menú con la cantidad vendida de cada ítem
  (platos, ensaladas, bebidas) **más los envíos**, en una columna por método
  de pago (efectivo y transferencia; QR / Posnet ya no se ofrecen al cargar,
  pero siguen apareciendo si quedaron en pedidos viejos). Así se
  facturan juntos todos los pedidos en efectivo y, por separado, los de
  transferencia.
- **Exportación a Excel** mensual (`Suipacha_Pedidos_-_<Mes>_<Año>.xlsx`),
  una hoja por día (`Suipacha- DDMM`), regenerable sin duplicar hojas.
- **Exportación de la hoja del día** (`Suipacha_DD-MM-AAAA.xlsx`): un archivo
  con solo la hoja de ese día, con el mismo nombre de hoja que en el mensual,
  para pegarla al final del día en el Excel que junta todos los días del mes.
- **Configuración** de todos los parámetros sin tocar código.

## Estructura

```
iniciar_app.bat        # motor de arranque (crea el acceso directo con ícono)
updater.py             # actualizador automático desde GitHub
VERSION                # número de versión de la app
run.py                 # arranque en un comando (server + navegador)
app/
  main.py              # FastAPI + montaje del frontend
  database.py          # SQLite / SQLAlchemy
  models.py            # Cliente, Plato, Pedido, PedidoItem, Config
  schemas.py           # validación de entrada/salida
  totales.py           # cálculo del total (nunca manual)
  backup.py            # respaldo diario automático
  excel_export.py      # exportación mensual con openpyxl
  seed.py              # Carta inicial (derivada del ranking real)
  config.py            # parámetros configurables
  routers/             # endpoints REST
static/                # frontend (HTML + JS liviano)
```

Los datos (base SQLite, `backups/` y `exports/`) se guardan en
`%LOCALAPPDATA%\SuipachaLoader` (Windows) o `~/.suipachaloader`.

## Notas

- Los precios sembrados en la Carta son **orientativos**: ajustalos desde la
  pantalla *Carta* con los valores reales del local.
- El Excel de referencia que se usó para el layout venía con celdas
  combinadas rotas (`H1:A1`); la exportación de esta app genera archivos
  limpios, sin fórmulas ni ese desorden.

### Rutas de reparto

La optimización consulta tiempos de viaje por calles a OSRM y calcula el
recorrido completo: local → entregas → local. Respeta costos distintos según
el sentido de circulación, sin tráfico en vivo ni tiempo de entrega. Para
hasta 12 paradas por ruta obtiene el orden mínimo exacto. Con dos repartidores
y hasta 12 pedidos compara también todas las distribuciones y prioriza reducir
el tiempo total de recorrido; desempata por la ruta más larga. Así evita
separar destinos cercanos sólo para equilibrar a los repartidores. Para
volúmenes mayores o más repartidores utiliza mejoras heurísticas, sin
garantizar el óptimo global.

Si no puede consultar OSRM, usa distancias geográficas e informa que el resultado
es aproximado. Si no puede ubicar el local, muestra un aviso para revisar su
dirección. Los minutos estimados sólo se muestran cuando se consultaron calles.

“Ver todos en Maps” ofrece primero un enlace con todas las direcciones; “Ver por
tramos” queda como alternativa desplegable. Google Maps puede limitar las paradas
según el dispositivo, por lo que los tramos siguen disponibles si omite alguna.
