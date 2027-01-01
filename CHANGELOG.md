# Changelog

Todos los cambios notables en este proyecto serán documentados en este archivo.

El formato está basado en [Keep a Changelog](https://keepachangelog.com/es-ES/1.0.0/),
y este proyecto adhiere al [Versionado Semántico](https://semver.org/lang/es/).

## [Unreleased]

## [2.0.39] - 2027-01-01

### Added
- Reporte anual: total de impuestos pagados de cada año (`taxesPaid`), sumado de los datos mensuales "Impuestos Pagados".

## [2.0.38] - 2026-12-28

### Added
- **Reporte anual** (`GET /reports/annual/:year`): totales del año pedido y de los dos anteriores (ventas, documentos por tipo, compras, recepciones, ajustes de inventario y finanzas). Si las finanzas fallan, el resto del reporte se entrega igual.

### Fixed
- Reporte mensual: la ganancia neta acumulada del año anterior restaba sus compras a las ventas del año en curso; ahora usa las ventas de su propio año.

## [2.0.37] - 2026-12-27

### Added
- **Módulo de Finanzas** (`/finances`): cuentas de dinero con saldo inicial a una fecha, categorías, movimientos (ingresos, egresos y transferencias) y resumen mensual con saldos por cuenta y totales por categoría.
- **Cobro automático de ventas directas**: cada medio de pago puede tener una cuenta asignada (`/finances/payment-methods`) y `POST /sales` registra ahí el ingreso, en la misma transacción. La respuesta incluye `id` y `collectionAccount`.
- **Ventas pendientes de pago**: `POST /sales` acepta `pendiente_pago: true` y no registra el cobro. `GET /finances/receivables` lista lo que falta cobrar y `POST /finances/receivables/:saleId/payment` registra el pago, una sola vez y por el total. `GET /sales/:id` incluye el estado de pago en `payment`.
- **Liberaciones de Mercado Libre**: `GET /finances/ml-releases/pending` lista las ventas pagadas cuyo dinero no se ha recibido, con el monto estimado (total menos comisión y envío), y `POST /finances/ml-releases` registra lo realmente recibido.
- Migraciones `CreateFinanceTables`, `LinkSalesToFinances`, `AddVentaMlIdToFinancialMovements` y `CreateSalesOnCredit`. Crean tablas nuevas (`cuentas_financieras`, `categorias_movimiento`, `movimientos_financieros`, `cuentas_por_medio_pago`, `ventas_a_credito`) y dejan sembradas las cuentas BancoEstado, MercadoPago y Efectivo con saldo 0 desde el día en que se aplican.
- Script `dev`, equivalente a `start:dev`.

### Changed
- Vincular una venta directa a una de Mercado Libre le quita su cobro o su pendiente de pago en Finanzas: ese dinero llega con la liberación.

### Notes
- Ni el pago de una venta ni una liberación aceptan fechas futuras o anteriores a la venta.
- Si faltan las tablas de finanzas, las ventas se siguen registrando, pero sin cobro.

## [2.0.36] - 2026-12-17

### Added
- Cloud Build corre el lint, los tests unitarios y las e2e antes de construir la imagen. Si alguno falla, el build se detiene y no se despliega (antes se desplegaba cualquier push sin verificar).
- Script `lint:ci`: el mismo lint sin `--fix`, para que en Cloud Build falle en vez de corregir.

## [2.0.35] - 2026-12-17

### Fixed
- Los productos con variante que la revisión de publicaciones activas marcó como no publicados por error (antes de la 2.0.34) no se volvían a marcar: la sincronización los encuentra por el id de variante y solo marcaba `publicado` cuando los encontraba por SKU. Ahora, si un producto aparece en una publicación activa y figura como no publicado, se marca como publicado.

## [2.0.34] - 2026-12-17

### Fixed
- Mercado Libre entrega el id de variante como número y `articulos.id_variante_ml` es texto: la revisión de publicaciones activas nunca los hacía coincidir y en cada corrida marcaba como no publicados los productos con variante ("la variación X ya no existe"). Ahora los ids se comparan como texto.
- Los parámetros de `/reports` (mes, año, id, activo) se convierten al tipo que esperan los métodos; antes llegaban como texto. `GET /reports/data-types?activo=true` también filtra los activos (antes solo `activo=1`).
- Los conteos de inventario sin usuario en el token quedan a nombre del usuario sistema, como las ventas, en vez de fallar.

### Changed
- Sin `any` explícitos en el código: tipos para las respuestas de Mercado Libre (`mercado-libre.types.ts`) y WooCommerce (`woocommerce.types.ts`), para `req.user` (`common/types/usuario-jwt.ts`) y para `ResponseDto`. Los errores capturados son `unknown` y se leen con `common/utils/errores.util.ts`.

### Removed
- `JwtAuthService` (`common/jwt`), registrado en `AuthModule` y sin uso.

## [2.0.33] - 2026-12-16

### Changed
- TypeScript con `strictNullChecks`. `strictPropertyInitialization` queda apagado porque entidades y DTOs los llenan TypeORM y el ValidationPipe.
- Las columnas que aceptan NULL quedan tipadas como `T | null` en las entidades (`articulos`, `ventas`, `ventas_ml`, `notifications`, `settings`). `notifications.readedAt` declara `type: 'datetime'`, el mismo tipo que ya usaba.

### Fixed
- Si falta en la base el tipo de movimiento `venta` o `recepcion`, la API responde 500 con el motivo en vez de guardar movimientos sin tipo.
- Editar una compra con un tipo de compra inexistente responde 404 (antes dejaba el tipo vacío). En el RCV, si falta el tipo "Recibido", el registro queda como fallido.
- La carga de datos de reporte valida todos los tipos antes de guardar (antes un tipo inválido podía dejar la carga a medias).
- La notificación de ventas de ML ya no falla si una orden no tiene su registro guardado.
- Si falta `JWT_SECRET`, la app avisa con un error claro al arrancar.

## [2.0.32] - 2026-12-16

### Fixed
- La app no levantaba si fallaba una migración: `migrationsRun` era `true` en `DatabaseModule`, así que el error cortaba la conexión y agotaba los reintentos. Ahora las migraciones las corre solo `main.ts`, que registra el error y deja arrancar la app.
- La migración del índice único `UQ_ventas_documento_tipo` ya no falla cuando el usuario de la base no tiene el permiso `INDEX` (el caso del hosting). Deja un aviso en el log con el SQL para crear el índice desde phpMyAdmin.

## [2.0.31] - 2026-12-16

### Fixed
- Asociar una venta de Mercado Libre ahora guarda `ventas.venta_ml_id`. Asociar o vincular dos veces la misma venta responde 409.

### Changed
- La creación de ventas está unificada en `registrarVenta` (`sales/registrar-venta.ts`), que usan la venta manual y la asociación de ventas de ML. Descuenta el stock de forma atómica y registra los movimientos en la misma transacción.
- `MercadoLibreService` se dividió en tres servicios: `MercadoLibreService` (publicaciones), `SincronizacionVentasMlService` (sincronización de órdenes) y `VentasMlService` (listar, ver, asociar y vincular). Se eliminaron 4 métodos sin uso.
- `WoocommerceService` se dividió en `WoocommerceApiService` (cliente HTTP y autenticación), `WoocommerceDesdeMlService` (crea en Woo los productos de ML) y `woocommerce.utils.ts`. Las rutas de la API no cambian.
- Formato estándar `{ serverResponseCode, serverResponseMessage, data }` en:
  - `POST /sales` y `POST /receptions`, que devuelven `data: { id }`;
  - `GET /receptions` y `GET /receptions/:id`, cuyo detalle va en `data: { reception, details }`;
  - los listados de productos y ventas de ML y los endpoints de WooCommerce.
- TypeScript con `noImplicitAny`, `strictBindCallApply`, `noFallthroughCasesInSwitch` y `forceConsistentCasingInFileNames`. Se agregaron tipos explícitos en reportes y en la sincronización de Woo y de ML.

## [2.0.30] - 2026-12-16

### Fixed
- Reportes: enero se compara con diciembre del año anterior (antes con noviembre) y las compras del mes anterior se buscan en el año correcto (antes siempre en el año pasado).
- Editar una compra calcula neto = round(total / 1,19) e IVA = total − neto (estaban invertidos).
- Ajustes de inventario: los totales de la cabecera se recalculan desde el detalle (costo unitario × unidades); si la salida supera el stock se registra solo la salida real, igual en detalle, movimiento y cabecera.
- Conteo aleatorio: costo de la cabecera = costo unitario × diferencia. Conteo masivo: detalle con costo unitario y tipo de movimiento "Ajuste" (usaba el id 1, que es "Recepción").
- Un ítem de Mercado Libre con error ya no corta la revisión de las demás publicaciones; las fallidas se informan en el log y en una notificación. El job de `/products/inactive` sigue con ventas ML y stocks de WooCommerce aunque falle la revisión de ML.
- Filtro de excepciones: captura cualquier error, usa el status real (`getStatus()`) y responde siempre `{ serverResponseCode, serverResponseMessage, data }`; los errores no HTTP responden 500 genérico sin exponer el detalle. Recepción inexistente → 404.
- Venta duplicada (mismo documento y tipo) → 409 en vez de 404, también con dos peticiones simultáneas.
- Las ventas (manuales y asociadas a ML) guardan el usuario del JWT en vez del usuario 1.
- Proveedores creados desde el RCV quedan sin teléfono ni correo (antes datos personales fijos).

### Added
- Migración `AddUniqueDocumentoToVentas`: índice único `ventas(documento, tipo_documento)`. Si hay duplicados no se crea y se avisa en el log.
- `ML_REDIRECT_URI` (opcional) para la redirect URI del refresh de Mercado Libre.

### Security
- Parámetro `order` de los listados (productos, ventas, entidades): solo columnas de una lista blanca y `sort` ASC/DESC (antes se interpolaba en el SQL).
- WooCommerce: las claves se envían por Basic auth en vez de en el query string (si el servidor responde 401, se vuelve al query string automáticamente).
- La imagen Docker corre como usuario `node` y `.dockerignore` excluye `.env*`, `credentials.json`, `*.pem` y `*.b64`.

### Changed
- Cloud Run: concurrencia 10 y 1Gi (antes 1 y 4Gi, heredado del scraping con Chromium).
- E2E del backend: prueba la capa HTTP sin base de datos (guard JWT, ValidationPipe y filtro global).

## [2.0.29] - 2026-12-13

### Fixed
- Importación del RCV (`POST /purchases/import`): una compra se considera duplicada solo si coinciden folio, tipo de documento y RUT del proveedor. Antes, una factura de otro proveedor con el mismo folio se descartaba sin aviso.
- Importación del RCV: los registros que no se pueden guardar (tipo de documento inexistente, sin RUT, error de base de datos) se informan en la respuesta (`duplicados`, `fallidos`) y en una notificación, en vez de quedar solo en el log con una respuesta de éxito.
- El body JSON acepta hasta 5 MB (antes 100 KB), para que un mes con muchos documentos del RCV no reciba 413.

## [2.0.28] - 2026-12-13

### Fixed
- Mercado Libre: la sincronización de publicaciones recorre todas las páginas (de a 100) en vez de leer solo las primeras 50. Si falla una página intermedia se corta la sincronización, y si el listado queda incompleto (más de 1.000 publicaciones) no se despublica ningún producto.
- Mercado Libre: la sincronización de ventas revisa todas las órdenes de los últimos 14 días (paginadas de a 50) en vez de solo las 5 más recientes, para no perder ventas ni cambios de estado entre corridas del job.
- Mercado Libre: se eliminan los tokens con más de 7 días al guardar uno nuevo (nunca el vigente); antes se acumulaban sin límite.
- Mercado Libre: el token refrescado se guarda con `await`.

### Security
- Los endpoints de WooCommerce (`GET /woocommerce/products` y `POST /woocommerce/products/sync-from-mercado-libre`) exigen JWT.
- El access y el refresh token de Mercado Libre ya no se envían a Cloud Logging.

### Changed
- El ID del vendedor de Mercado Libre para listar publicaciones se toma de `ML_SELLER_ID` (con el valor anterior por defecto).
- `per_page` de `GET /woocommerce/products` se limita a 100, el máximo de la API de WooCommerce.

## [2.0.27] - 2026-12-11

### Fixed
- **Líneas de venta, recepción y ajuste validadas**: los DTOs (`CreateSaleDto`, `CreateReceptionDto`, `SaveInventoryDto`) validan cada línea con `@ValidateNested`: cantidad/unidades entera ≥ 1, entradas/salidas enteras ≥ 0 y montos ≥ 0. Antes una venta con cantidad negativa sumaba stock
- **Stock en transacciones y sin pisarse**: ventas, recepciones, ajustes, conteos (aleatorio y múltiple) y la asociación de ventas de Mercado Libre corren en `dataSource.transaction()`, así que un error no deja registros a medias
  - Ventas y recepciones cambian el stock con un UPDATE relativo (`stock = stock ± n`, con `stock >= n` al descontar) en `common/utils/stock.util.ts`: dos ventas simultáneas del último artículo ya no pasan las dos
  - Ajustes y conteos bloquean la fila del producto (`SELECT ... FOR UPDATE`) mientras calculan el nuevo stock
  - Los syncs de Mercado Libre/WooCommerce y la (in)activación de productos usan `update()` solo con las columnas que cambian, en vez de `save()` de una entidad leída antes, que podía reescribir un stock viejo
- Producto inexistente en una venta, recepción o ajuste responde 404 sin guardar nada (antes: 500 con la cabecera ya guardada)
- Una venta ML no puede asociarse dos veces aunque lleguen dos solicitudes simultáneas

### Changed
- Venta sin stock o con producto deprecado responde 400 (antes 404), con un mensaje que indica el producto y el stock disponible
- Ajuste con un tipo de movimiento inexistente responde 404 en vez de guardarse sin tipo

### Added
- Tests de `SalesService`, `ReceptionsService` y `stock.util`

## [2.0.26] - 2026-12-02

### Added
- Módulo `print` para firmar las solicitudes de QZ Tray (impresión directa de etiquetas desde el frontend): `GET /print/certificate` y `POST /print/sign` (SHA512/RSA, con JWT)
- Variables de entorno opcionales `QZ_CERTIFICATE` y `QZ_PRIVATE_KEY` (PEM o PEM en base64); sin ellas los endpoints responden 503 y el frontend imprime en modo anónimo

## [2.0.25] - 2026-11-30

### Fixed

- **Errores con código HTTP real**: ningún endpoint responde ya `200` con el error dentro del cuerpo (`serverResponseCode` 4xx/5xx), que el front tomaba como éxito. Ahora lanzan la excepción correspondiente y el `HttpExceptionFilter` responde con ese código:
  - `GET /inventories/:id`: ajuste inexistente → `404 'Ajuste de inventario no encontrado.'`
  - `POST /purchases/edit/:id`: compra inexistente → `404 'Compra no encontrada.'`; fallo al guardar → `400 'Error al actualizar la compra.'` (antes devolvía el objeto de error de la BD en `data`)
  - `PATCH /reports/data-types/:id`: tipo de dato inexistente → `404 'Tipo de dato de reporte no encontrado.'`
  - `GET /inventories/random-count`: sin productos pendientes → `404 'No hay productos con stock pendiente de contar.'`
  - `POST /inventories/random-count`: producto inexistente → `404 'Producto no encontrado.'`; sin tipo de movimiento "ajuste" en la BD → `500` (falta de configuración, no error del usuario)
  - `GET /inventories/lookup-sku`: SKU vacío → `400 'El SKU es obligatorio.'`; sin producto activo → `404 'Producto no encontrado.'`
  - `POST /products` y `PUT /products`: código repetido → `400 'Ya existe un producto con ese código interno o código de barras.'` (antes: 200 con `'Producto ya existe.'`)
  - `POST /notifications/readed/:id`: notificación inexistente → `404 'Notificación no encontrada.'`
  - `GET /mercado-libre/ventas-ml/:id`: venta inexistente → `404 'Venta ML no encontrada.'`
  - `GET /mercado-libre/sync-sales`: Mercado Libre no entrega el ID del vendedor → `502 BadGateway`; error al sincronizar → `500 'Error al sincronizar ventas: …'`. La llamada interna desde el job de artículos inactivos ya estaba en `try/catch`, así que el job no se interrumpe
- **Desplegar primero el front** que maneja estos códigos (avisos "Sin productos" / "No encontrado" en conteos, notificaciones ya borradas, etc.). Con el front anterior (≤ 1.0.7) esos casos mostrarían alertas de error genéricas, y al hacer clic en una notificación que ya no existe no se navegaría a su enlace

### Changed

- **Todos los mensajes de respuesta en español**: `Inventory fetched successfully` / `Inventory created` → `Ajuste(s) de inventario obtenido(s)/creado.`; `Purchases fetched successfully`, `Purchases types fetched successfully`, `Purchase updated successfully`, `Report fetched successfully` → `Compras obtenidas.`, `Tipos de compra obtenidos.`, `Compra actualizada.`, `Reporte de compras obtenido.`; en recepciones `Entity not found` / `Document type not found` → `Proveedor no encontrado.` / `Tipo de documento no encontrado.`
- Descripciones de Swagger traducidas al español (entidades, notificaciones, reportes, compras y paginación)
- Tests actualizados para verificar las excepciones (inventario, compras, productos, notificaciones); nuevos tests de `getVentaMlById` y `reports.service.spec.ts` (`updateReportDataType`)

## [2.0.24] - 2026-11-30

### Removed

- **Módulo Google Drive** (`src/modules/google-drive/`): se eliminan los endpoints `/google-drive/*` (upload, list, folders, get y delete por id), que estaban expuestos **sin autenticación** y solo los usaba una pantalla del front que ya estaba oculta. El almacenamiento de imágenes se hará en el futuro con un bucket de GCP
- Dependencias `googleapis` y `@types/multer` (solo las usaba ese módulo)
- Variables `GOOGLE_DRIVE_CLIENT_EMAIL`, `GOOGLE_DRIVE_PRIVATE_KEY` y `GOOGLE_DRIVE_FOLDER_ID` de `.env.example` (ya no se leen; se pueden quitar del servicio de Cloud Run)

## [2.0.23] - 2026-11-26

### Changed

- **Gestor de paquetes: pnpm** — se elimina `package-lock.json`; `pnpm-lock.yaml` es el único lockfile. `package.json` declara `packageManager: pnpm@11.1.3` y `engines.node >= 22.13.0` (requisito de pnpm 11)
- **Dockerfile**: imagen base `node:20-slim` → `node:24-slim` (LTS); instala pnpm 11.1.3 y construye con `pnpm install --frozen-lockfile` + `pnpm run build`
- Dependencias actualizadas dentro de su rango semver: `@nestjs/common|core|platform-express|testing` 11.2.12, `@nestjs/swagger` 11.4.8, `axios` 1.21.1, `mysql2` 3.24.6, `eslint` 10.15.0, `@typescript-eslint/*` 8.74.0, `prettier` 3.10.1, `ts-jest` 29.4.15, `supertest` 7.3.2 y tipos
- README: comandos con pnpm y requisito de Node >= 22.13

### Fixed

- Vulnerabilidades en dependencias de producción: de 30 (2 críticas, 9 altas) a 3 moderadas (`uuid` vía `@google-cloud/logging`, que requiere su versión mayor 12; `glob`/`minimatch`). Corregidas, entre otras: `protobufjs`, `proxy-addr`, `multer`, `body-parser`, `axios`, `follow-redirects`, `form-data`, `@grpc/grpc-js`
- `@jest/globals` declarado como devDependency: los tests lo importaban sin declararlo y con pnpm no se resuelve

## [2.0.22] - 2026-11-23

### Changed

- **Proyección de llegada a la boleta 1000 por rango de fecha**: el ritmo de emisión ahora se promedia sobre las boletas electrónicas de los **últimos 365 días** (antes: las últimas 100 boletas sin límite de tiempo, que podían mezclar varios años de ritmos distintos). La ventana se calcula con agregados SQL (`MIN/MAX/COUNT` de `fecha`, sin traer todas las filas ni LIMIT de muestra) y si dentro del año hay menos de 2 boletas no se estima fecha (la tarjeta del dashboard muestra "Sin datos")

## [2.0.21] - 2026-11-13

### Added

- **Color de criticidad en las notificaciones** — nueva columna `color` en `notifications` (migración `1794589425244-AddColorToNotifications`, idempotente) con 4 niveles: `success` (verde, no crítica), `warning` (amarillo, más crítica), `danger` (rojo, crítica) e `info` (celeste, exclusiva de las nuevas ventas de Mercado Libre). El valor lo asigna automáticamente `NotificationsColorSubscriber` (`beforeInsert`) en todas las vías de creación, respeta un `color` explícito (`POST /notifications` ahora lo acepta opcional, validado con `IsIn`), y `GET /notifications` lo incluye en la respuesta

## [2.0.20] - 2026-11-04

### Fixed

- **Notificaciones duplicadas: ya no se acumulan** — nuevo `NotificationsDedupSubscriber` (`src/modules/notifications/notifications-dedup.subscriber.ts`, registrado como subscriber de TypeORM en `DatabaseModule`): en cada creación de notificación se eliminan las anteriores con el mismo título y descripción (texto exacto byte a byte, comparación `BINARY` porque la colación de MySQL no distingue mayúsculas), conservando solo la más reciente (`id < :id`). Aplica a todas las vías de creación: `notifications.service`, `products.service`, `purchases.service`, `mercado-libre.service` y `product-sync.service`

## [2.0.19] - 2026-10-27

### Added

- **Módulo de Configuraciones (`/settings`)** — nueva tabla `settings` (`id`, `name`, `parameter`, `createdAt`, `updatedAt`, nombre de tabla en inglés) con migración `1793059200000-CreateSettingsTable` que además siembra `telegram_bot_token` y `telegram_chat_id`. Endpoints: `GET /settings`, `POST /settings`, `PUT /settings/:name` (upsert), `DELETE /settings/:name` y `POST /settings/telegram/test`, todos con JWT
- **Avisos por Telegram de ventas ML y compras** — nuevo `TelegramService` que envía `sendMessage` al chat configurado (`telegram_bot_token` + `telegram_chat_id` desde la BD, sin variables de entorno). Se dispara al registrar una nueva compra desde el RCV (`purchases.service`) y al crear una notificación de venta de Mercado Libre (`mercado-libre.service`). Los fallos se loguean y nunca interrumpen el flujo de negocio

## [2.0.18] - 2026-10-24

### Fixed

- **Seguridad: los endpoints de Mercado Libre ahora exigen JWT** — el módulo respondía sin token: `GET /mercado-libre/ventas-ml` y `GET /mercado-libre/ventas-ml/:id` exponían ventas con datos de compradores, y `GET /mercado-libre/sync-sales`, `POST /mercado-libre/ventas-ml/asociar` y `POST /mercado-libre/ventas-ml/vincular` permitían escribir sin autenticación. Se añadió `@UseGuards(JwtAuthGuard)` a los 7 endpoints de datos (`list-products`, `list-sales`, `sync-sales`, `ventas-ml`, `ventas-ml/:id`, `ventas-ml/asociar` y `ventas-ml/vincular`)
- `GET /mercado-libre` (callback OAuth) queda sin guard de forma deliberada: los servidores de Mercado Libre redirigen el navegador a esa URL sin JWT. Como mejora pendiente debería validar el parámetro `state`

## [2.0.17] - 2026-10-13

### Added

- **Buscador por número de paquete en la lista de ventas de Mercado Libre**: nuevo query param `paquete` en `GET /mercado-libre/ventas-ml` que filtra por `id_envio_ml` con coincidencia parcial. En el frontend es un campo de texto que se puede enviar con Enter o con el botón de búsqueda
- **Proyección de llegada a la boleta 1000 en el resumen del dashboard**: `GET /products/inventory` devuelve ahora `data.boleta` con el número de boleta actual, las que faltan, el promedio de días entre las últimas 100 boletas electrónicas, los días restantes y la fecha estimada

### Changed

- `getInventoryResume` consulta la tabla `ventas` para proyectar la fecha, usando el tipo de documento **39** (boleta electrónica) y `MAX(documento)` como número actual, el mismo criterio que el formulario de venta usa para sugerir el siguiente número

## [2.0.16] - 2026-10-13

### Added

- **Suite de `NotificationsService`** (13 tests): listado, creación, límite de 30 notificaciones, purga de las de más de una semana y marcado como leída con su 404
- **Suite de `GoogleLoggingService`** (7 tests): severidad `INFO` por defecto, método y servicio por defecto, ruta de desarrollo en consola y fallo de envío a Google Cloud
- **Suite de `ListWoocommerceProductsDto`** (13 tests): valida el flag `sincronizar` con los valores reales del query string (`'false'`, `'true'`, ausente) además de paginación y `status`
- **Ampliación de `InventoryService`** de 15 a 37 tests: `getAllInventory`, `getInventoryById`, `saveInventory`, `getInventoryReportByMonth`, `lookupBySku` y `submitBulkCount`

### Changed

- Cobertura de tests unitarios de **60.53% a 69.93%** de sentencias (38.88% a 48.71% de funciones), de 131 a **186 tests en 14 suites**
- `InventoryService`, `NotificationsService` y `GoogleLoggingService` quedan al **100%** de sentencias, branch y funciones

## [2.0.15] - 2026-10-12

### Added

- **Flag `sincronizar` en `GET /woocommerce/products`**, activado por defecto. Controla si la sincronización aplica los cambios de precio y stock a WooCommerce, tomando la base de datos como fuente de verdad. Con `?sincronizar=false` se obtiene solo la comparación, sin escribir en la tienda

### Changed

- **La sincronización automática vuelve a aplicar los cambios.** `syncForNotifications()` ya no fuerza el modo solo lectura: vuelve a empujar precio y stock desde la base de datos hacia WooCommerce
- **Los cambios de la sincronización se notifican como un único resumen** en vez de una notificación por producto. Se juntan los cambios de todas las páginas procesadas y se avisa una sola vez al final, reemplazando a la notificación no leída anterior del mismo título
  - `listProducts()` ya no notifica por producto: devuelve los cambios en `cambios` y notifica quien lo invoca (`syncForNotifications()` o el endpoint)

## [2.0.14] - 2026-10-12

### Added

- **Revisión de stocks desde la base de datos hacia WooCommerce** (`WoocommerceService.revisarStocksDesdeBaseDeDatos()`), ejecutada **únicamente por el job** que sincroniza ventas de Mercado Libre y valida artículos inactivos (`setInactive`)
  - Recorre los productos no deprecados de la base de datos (la fuente de verdad) y exige que el stock de WooCommerce sea igual, empujando el valor real de la BD
  - Detecta productos que la base de datos da por publicados (`publicado_ps = true`) pero que ya no existen en la tienda: se marcan como no publicados y se notifica conservando `id_ps` y `enlace_ps`
  - El producto se localiza en WooCommerce por `id_ps` o por SKU (`cod_interno` / `cod_barras`)
  - Los productos con gestión de stock desactivada en WooCommerce quedan fuera de la comparación
  - Si WooCommerce no devuelve ningún producto se omite la revisión (con WARNING) para no dar de baja a todo el catálogo por una respuesta vacía
  - Cada actualización tiene su try/catch y el bloque completo está protegido para no romper el job

### Fixed

- **Las notificaciones de la revisión de stocks ya no se acumulan en cada corrida del job.** El job corre con mucha frecuencia y `syncSales()` cambia el stock de la BD justo antes de la revisión, por lo que cada corrida generaba **una notificación por producto**; como `deleteReadedNotifications()` solo elimina las ya leídas, las no leídas se acumulaban sin límite
  - Ahora los cambios se juntan y se emite **un único resumen** por tipo de novedad, que **reemplaza** a la notificación no leída anterior del mismo título
  - El resumen solo se emite si hubo cambios reales, y su detalle se corta para caber en el `varchar(255)` del campo `description`

### Changed

- **La sincronización automática de WooCommerce ya no modifica la tienda.** `syncForNotifications()` ahora llama a `listProducts()` en modo solo lectura (`{ soloLectura: true }`): sigue comparando y reportando diferencias de precio y stock, pero no escribe en WooCommerce ni genera notificaciones de actualización
  - `listProducts()` acepta la opción `opciones.soloLectura` para omitir por completo el bloque de escritura

## [2.0.13] - 2026-10-10

### Added

- **Validación de que las publicaciones de Mercado Libre sigan activas** durante la sincronización de stock (`GET /mercado-libre/products` / `setInactive`).
  - Nuevo método `ProductSyncService.validarPublicacionesActivas()`, que hace el recorrido inverso al de la sincronización: parte de los productos con `publicado = true` en la base de datos y verifica contra las publicaciones activas que ML reporta
  - Detecta tres casos: producto sin `id_ml` asociado, publicación `id_ml` que ya no está activa y variación `id_variante_ml` que ya no existe dentro de una publicación activa
  - El producto se marca como `publicado = false` y se notifica enlazando al artículo; `id_ml` y `enlace_ml` se conservan para poder identificar y reactivar la publicación
  - El problema que resolvía: la sincronización solo recorre las publicaciones activas de ML, por lo que un producto cuya publicación se cayó **nunca se visitaba** y seguía quedando como publicado en la base de datos
  - Si ML no devuelve ninguna publicación activa se omite la validación (con log de WARNING) para no despublicar todo el catálogo por una respuesta vacía

### Fixed

- `listProducts()` ya no lanza `TypeError` cuando ML responde sin `results` (ahora usa `response.data?.results?.length`)

## [2.0.12] - 2026-10-08

### Changed

- **Sincronización de ventas ML: no genera notificaciones si no hay novedad.**
  - Eliminado el aviso "Sincronización ML sin novedad" que se creaba en cada pasada del cron cuando `nuevas === 0 && actualizadas === 0`
  - La notificación por orden ahora se genera **solo para las órdenes que cambiaron** en la corrida; antes recorría todas las órdenes desde la fecha de corte y repetía los mismos avisos en cada ejecución, reemplazando siempre la lista (el límite de 30 hacía que se reescribiera por completo)

## [2.0.11] - 2026-10-08

### Changed

- Conexión a la base de datos resistente a timeouts (`connect ETIMEDOUT` al conectar con el servidor):
  - **Reintentos al iniciar:** de 9 intentos cada 3 s (≈27 s) a **60 intentos cada 5 s (≈5 minutos)**, para dar margen si el servicio de BD no está disponible al arrancar
  - **Espera por intento (`connectTimeout`):** de 10 000 ms a **30 000 ms**
  - **Keep-alive:** `keepAliveInitialDelay` de 0 a 10 000 ms, para que MySQL o un NAT/firewall no corten en silencio las conexiones ociosas
  - **Limpieza del pool:** `maxIdle < poolSize` activa la tarea de mysql2 que descarta conexiones muertas; con el default (`maxIdle = connectionLimit`) esa tarea nunca corría y una conexión caída quedaba en el pool y fallaba al reutilizarse
  - **Cola del pool:** `waitForConnections` y `queueLimit: 0` explícitos, para encolar consultas en vez de fallar cuando el pool está lleno
- Errores permanentes (`ER_ACCESS_DENIED_ERROR`, `ER_DBACCESS_DENIED_ERROR`, `ER_BAD_DB_ERROR`) **no** se reintentan, para fallar rápido y mostrar el motivo real en el log

### Added

- Variables de entorno opcionales `DB_POOL_SIZE`, `DB_CONNECT_TIMEOUT` y `DB_IDLE_TIMEOUT`
- Corregidos los nombres de las variables de entorno de base de datos en el README (`DB_USER` / `DB_PASS` / `DB_NAME`, antes documentadas como `DB_USERNAME` / `DB_PASSWORD` / `DB_DATABASE`)

## [2.0.10] - 2026-10-08

### Fixed

- Error `QueryFailedError: Unknown column 'Sales.venta_ml_id' in 'field list'` al consultar las ventas del sistema: la columna `venta_ml_id` de la tabla `ventas` estaba declarada en la entidad `Sales` pero nunca se creó con una migración
- Nueva migración `1791417600000-AddVentaMlIdToVentas` que agrega `venta_ml_id INT NULL` a `ventas`; es idempotente (consulta `information_schema` antes de agregar o eliminar la columna), por lo que también sirve si la columna ya se creó a mano para desbloquear el error

## [2.0.9] - 2026-10-07

### Added

- La sincronización de ventas ML ahora también se ejecuta al validar los artículos inactivos (`GET /products/inactive`, proceso disparado por el cron), con logging de éxito o error y sin interrumpir el resto del proceso si falla

### Changed

- `GET /mercado-libre/sync-sales` solo importa órdenes creadas a partir del **07/10/2026** (inclusive); las anteriores se descartan sin generar notificaciones, y el resumen "sin novedad" reporta las órdenes efectivamente revisadas

### Fixed

- `mercado-libre.service.spec.ts`: agregados los repositorios que faltaban en el módulo de tests (`VentaMl`, `DetalleVentaMl`, `Sales`, `SalesDetails`, `SalesExtraCosts`, `SalesExtraCostDetails`, `Entities`, `DocumentType`, `PaymentMethod`, `ProductMovementDetail`, `ProductMovementType`), que impedían que 10 tests se ejecutaran por dependencia no resuelta

## [2.0.8] - 2026-10-07

### Changed

- TypeORM ejecuta las migraciones pendientes automáticamente al iniciar: `migrationsRun: true` en `DatabaseModule`, en conjunto con el `runMigrations()` del bootstrap

## [2.0.7] - 2026-10-07

### Added

- **Ventas de Mercado Libre**
  - Entidades `VentaMl` y `DetalleVentaMl` (`ventas_ml` y `detalles_ventas_ml`), con las órdenes agrupadas por `id_envio_ml`
  - `GET /mercado-libre/sync-sales` para sincronizar órdenes desde Mercado Libre
  - `GET /mercado-libre/ventas-ml` y `GET /mercado-libre/ventas-ml/:id` para listado y detalle (órdenes, productos, comisión y envío)
  - `POST /mercado-libre/ventas-ml/asociar` para crear una venta del sistema a partir de una venta ML
  - `POST /mercado-libre/ventas-ml/vincular` para vincular una venta ML a una venta ya existente del sistema
  - Soporte de `producto_mapping` en `POST /mercado-libre/ventas-ml/asociar`, para asociar productos de ML sin SKU con productos del sistema
  - Costos extra "Envío ML" y "Comisión ML" al asociar o vincular una venta ML
  - Filtro `sin_ml` en `GET /sales` para listar ventas sin venta ML asociada
  - Relación `venta_ml` incluida en `GET /sales/:id`
  - Notificaciones al sincronizar ventas ML: una por cada orden procesada e informativa cuando no hay ventas nuevas; enlazan a la venta asociada o al detalle de la venta ML y respetan el tope de 30
- **Migraciones de base de datos**
  - `src/data-source.ts` y scripts `migration:generate`, `migration:run` y `migration:revert`
  - Las migraciones se ejecutan automáticamente al iniciar la aplicación (`runMigrations` en el bootstrap)
  - Migración inicial `1725000000000-CreateVentasMlTables` para `ventas_ml` y `detalles_ventas_ml`
  - Variable de entorno `DB_SYNCHRONIZE` para habilitar `synchronize` de TypeORM (default: desactivado)

### Changed

- La sincronización de ventas ML solo actualiza registros cuando los datos cambiaron (estado, comprador, comisión y costo de envío); `costo_envio` se sobrescribe en cada sincronización en lugar de acumularse
- Los parámetros de `GET /mercado-libre/ventas-ml` quedan documentados como opcionales en Swagger

### Technical

- Entorno de desarrollo: `docker-compose.dev.yml` y `pnpm-workspace.yaml`, junto a ajustes de CORS y de puerto para el despliegue con Portainer

## [2.0.6] - 2026-10-04

### Removed

- `Dockerfile.pi` del backend: era idéntico a `Dockerfile` y solo existía por el scraping del RCV, hoy en `llamativoAdminRcvScrapp`; `docker-compose.yml` ahora construye con `Dockerfile`

## [2.0.5] - 2026-10-04

### Added

- **`createdAt`/`updatedAt` siempre se guardan en hora de Chile**
  - Subscriber global `TimestampsSubscriber` (`src/common/subscribers/timestamps.subscriber.ts`, registrado en `DatabaseModule`): en cada `save()` asigna `createdAt` (solo si falta) y `updatedAt` con la hora actual del proceso Node, eliminando la dependencia de `DEFAULT`/`ON UPDATE CURRENT_TIMESTAMP` del servidor MySQL (cuya zona horaria no se controla)
  - Tests unitarios del subscriber (5 casos)

### Changed

- Docker (`Dockerfile`, `Dockerfile.pi`) y `docker-compose.yml`: `TZ=America/Santiago` — con mysql2 en `timezone: 'local'`, todas las fechas se serializan en hora chilena y el DST (-03/-04) se resuelve automáticamente

## [2.0.4] - 2026-09-30

### Added

- **Migración del scraping del RCV a un servicio independiente (`llamativoAdminRcvScrapp`)**
  - Endpoint `POST /purchases/import`: recibe los registros crudos del RCV extraídos por el servicio de scraping y los persiste (dedupe, auto-creación de proveedores, notificaciones)
  - El scraping se dispara desde el propio servicio de scraping (`GET /rcv/sincronizar`, sin autenticación), no desde el backend

### Changed

- `POST /purchases/import` aplica el tope de **30 notificaciones** (`NotificationsService.limitNotifications`) después de crear las notificaciones del período importado
- Docker: `Dockerfile` y `Dockerfile.pi` usan `node:20-slim` sin Chromium; se elimina `shm_size` del `docker-compose.yml`

### Removed

- Servicio `SiiScraperService` y la dependencia `playwright`: el scraping del RCV ahora vive en `llamativoAdminRcvScrapp`
- `ScraperClientService`, el endpoint `GET /purchases/sincronizar` y la variable de entorno `RCV_SCRAPER_URL` (`.env.example`, `docker-compose.yml`): el backend solo recibe los registros en `POST /purchases/import`
- `HttpModule` del módulo de compras (solo lo usaba `ScraperClientService`)
- Variables de entorno `SII_RUT`, `SII_PASSWORD` y `CHROME_BIN`
- Script auxiliar `test-scraper.js`

### Fixed

- `package-lock.json`: eliminada la entrada stale `node_modules/playwright/node_modules/fsevents` (quedó como `extraneous` sin `optional: true` al desinstalar Playwright) que rompía `npm ci` en Linux con `EBADPLATFORM` durante el build de Cloud Build

## [2.0.3] - 2026-08-17

### Added

- Endpoint `GET /sales/extra-costs/last/:productId` para obtener los últimos costos extra de una venta que contuvo un producto específico
- Límite de 30 notificaciones máximo, eliminando las más antiguas en orden cronológico

### Changed

- Endpoint `GET /products/inactive` ahora acepta parámetro `skipNoPublicadoNotification` para omitir la notificación de "producto no publicado" manteniendo la sincronización

### Fixed

- Conteo aleatorio ahora excluye productos deprecados e inactivos

## [2.0.2] - 2026-07-29

### Removed

- Eliminada notificación de "Producto ya existe en WooCommerce" (actualización de enlace)

## [2.0.1] - 2026-07-28

### Added

- **WooCommerce: notificaciones para cada acción**
  - Notificación cuando se actualiza precio en WooCommerce
  - Notificación cuando se actualiza stock en WooCommerce
  - Notificación cuando producto ya existe en WooCommerce (enlace actualizado)
  - Notificación cuando se crea producto nuevo en WooCommerce

- **Productos: activación automática con stock**
  - En `setInactive`, se activan productos con stock > 0 y no deprecados

- **MercadoLibre: validación de publicación activa**
  - En `validateStockAndPrice`, se verifica que la publicación esté activa antes de validar stock y precio
  - Si no está activa, se crea notificación y se salta la validación

- **Backend: versión en logs**
  - Se imprime la versión de `package.json` al iniciar el servidor

## [2.1.0] - 2026-06-26

### Agregado

- **Reportes mensuales: acumulado año anterior y ganancia neta**
  - Nuevo método `getPurchasesTotal()` que suma el costo de facturas de compras por mes
  - Nuevo método `getPurchasesYearlyAccumulated()` para acumulado anual de compras
  - Campo `purchasesCurrentMonth`, `purchasesPreviousMonth`, `purchasesPreviousYear`, `purchasesYear`, `purchasesYearPrev` en respuesta
  - Campo `netProfitCurrentMonth`, `netProfitPreviousMonth`, `netProfitPreviousYear`, `netProfitYear`, `netProfitYearPrev` (Ventas - Compras)
  - Repositorio `Purchases` inyectado en `ReportsModule`

## [2.0.0] - 2026-06-22

### Agregado

- **Scraper Playwright para el Registro de Compras y Ventas (RCV) del SII**
  - Nuevo servicio `SiiScraperService` que utiliza Playwright y Chromium para acceder al portal del SII
  - Login automático en `zeusr.sii.cl` con credenciales de variables de entorno
  - Navegación directa a `https://www4.sii.cl/consdcvinternetui` (app AngularJS del RCV)
  - Selección automática de período (mes/año) en los selects del formulario
  - Extracción de datos desde la tabla resumen y tabla de detalle `#tableCompra`
  - Creación automática de proveedores (entidades) cuando no existen en la base de datos
  - Screenshots y HTML de debug guardados en `debug-screenshots/` para diagnóstico
  - Manejo robusto de errores: el servicio no se detiene si falla un scraping individual
  - Endpoint `GET /purchases/sincronizar` con parámetros opcionales `mes` y `anio` (default: mes/año actual)
  - Scraping asíncrono en segundo plano (retorna 202 Accepted)
  - Sistema de notificaciones para creación de compras, sin datos y errores

### Eliminado

- **API de BaseAPI para compras del SII** (breaking change)
  - Eliminado método `createPurchaseFromApi()` del `PurchasesService`
  - Eliminado método `syncCurrentMonthPurchases()` del `PurchasesService`
  - Eliminado endpoint `GET /purchases/api`
  - Eliminado endpoint `POST /purchases/sync-current-month`
  - Eliminada dependencia de `axios` en el módulo de compras
  - Eliminadas interfaces `BaseApiPurchaseResponse`, `ResumenPorTipo` y `PurchaseApiResponse`
  - Eliminada variable de entorno `BASE_API_KEY`
  - Eliminados 7 tests unitarios del API anterior (createPurchaseFromApi, syncCurrentMonthPurchases)

### Técnico

- Dependencia `playwright` agregada con Chromium instalado
- Tests unitarios: 17 tests para `PurchasesService` (CRUD, reporte, scraping)
- Build y linter sin errores

## [1.7.0] - 2026-04-21

### Agregado

- **`WoocommerceModule`: sincronización de productos con la base de datos**
  - `ListWoocommerceProductsDto`: `status` ahora tiene default `'any'` (devuelve todos los estados) y valida valores permitidos: `any`, `publish`, `draft`, `pending`, `private`
  - `WoocommerceService`: inyecta repositorio `Products` para relacionar cada producto de WooCommerce con la BD por `sku` → `cod_interno` o `cod_barras` (con `TRIM`)
  - Objeto `sync` en cada producto de la respuesta con: `found_in_db`, `db_id`, `price_match`, `woo_price`, `db_price`, `stock_match`, `woo_stock`, `db_stock`
  - Actualización automática en WooCommerce de precio (`regular_price`) y stock (`stock_quantity`) cuando no coinciden con la BD
  - Requests de escritura enviados como `POST` con header `X-HTTP-Method-Override: PUT` para compatibilidad con servidores Apache que bloquean el método PUT
  - Logs con `Logger` de NestJS en cada paso: consulta, SKUs buscados, productos encontrados, desincronizaciones, actualizaciones y resumen final
- **`WoocommerceModule`**: importa `TypeOrmModule.forFeature([Products])`

## [1.6.0] - 2026-04-13

### Agregado

- **Módulo de conteo aleatorio de inventario**
  - Endpoint `GET /inventories/random-count`: obtiene el próximo producto a contar (el de menor `last_cont`)
  - Endpoint `POST /inventories/random-count`: registra el conteo físico, crea ajuste de inventario si hay diferencia
  - Campo `last_cont: Date` actualizado en la entidad `Products` tras cada conteo
  - Pantalla frontend "Conteo Aleatorio" bajo el módulo de Inventario
  - Enlace en sidebar agregado bajo Inventario → Conteo Aleatorio
- **Reporte mensual: sección de ajustes de inventario**
  - Endpoint `GET /inventories/report/:month/:year`: totales de ajustes del mes
  - Tarjeta en el reporte mensual con: cantidad de ajustes, ingresos (u.), egresos (u.), costo neto, IVA y costo total
  - Sección incluida en el PDF del reporte mensual

### Corregido

- **Orden de rutas en `InventoryController`**: `GET random-count` y `GET report/:month/:year` movidos antes de `GET :id` para evitar que la ruta parametrizada capture rutas estáticas (error 404)
- **Interfaz `Product` (frontend)**: propiedad `last_cont: Date` faltante agregada a `product.model.ts`

### Actualizado

- **Dependencias (major bumps):**
  - `@types/node`: 22.19.15 → 25.6.0
  - `class-validator`: 0.14.4 → 0.15.1
  - `bcryptjs`: 2.4.3 → 3.0.3
  - `typescript`: 5.9.3 → 6.0.2
- **Dependencias (minor/patch):**
  - NestJS (`common`, `core`, `platform-express`, `testing`): 11.1.17 → 11.1.19
  - `@nestjs/cli`: 11.0.16 → 11.0.19
  - `@nestjs/config`: 4.0.3 → 4.0.4
  - `@nestjs/schematics`: 11.0.9 → 11.0.10
  - `@nestjs/swagger`: 11.2.6 → 11.2.7
  - `@nestjs/typeorm`: 11.0.0 → 11.0.1
  - `axios`: 1.13.6 → 1.15.0
  - `mysql2`: 3.20.0 → 3.22.0
  - `eslint`: 10.1.0 → 10.2.0
  - `prettier`: 3.8.1 → 3.8.2
  - `ts-jest`: 29.4.6 → 29.4.9
  - `ts-loader`: 9.5.4 → 9.5.7
  - `@typescript-eslint/*`: 8.57.2 → 8.58.2

### Técnico

- `tsconfig.build.json`: agregado `"rootDir": "./src"` (requerido por TypeScript 6)
- `tsconfig.json`: `ignoreDeprecations` actualizado a `"6.0"` (silencia advertencia de `baseUrl`)
- Bloques `catch` en `mercado-libre.service.ts` y `product-sync.service.ts` tipados como `(error: any)` (TypeScript 6 estricto con tipo `unknown`)

## [1.5.1] - 2026-04-07

### Agregado

- **Tests unitarios para `PurchasesService`** (24 tests, cobertura completa)
  - `getTypes`: retorno de tipos ordenados
  - `getAllPurchases`: filtro por mes y año
  - `editPurchase`: compra no encontrada, actualización exitosa, error de BD
  - `getReport`: totales mes actual/anterior, rollback a diciembre
  - `createPurchase`: validaciones de proveedor, tipo documento, tipo compra, duplicado y creación exitosa
  - `createPurchaseFromApi`: error axios, API failure, lista vacía, tipo doc no encontrado, ya existe, creación exitosa
  - `syncCurrentMonthPurchases`: todos los flujos de notificaciones

### Corregido

- `PurchasesService`: 3 ocurrencias de `error.message` en bloques `catch` tipados como `unknown` → `(error as any).message`
- `tsconfig.json`: `ignoreDeprecations` actualizado a `"5.0"` (TypeScript 5.9.3)

## [1.5.0] - 2026-03-25

### Agregado

- **Endpoint de sincronización automática de compras del SII**
  - Nuevo endpoint `POST /purchases/sync-current-month` sin autenticación
  - Obtiene automáticamente el mes y año actual (no requiere parámetros)
  - Crea una notificación por cada compra sincronizada con detalles (N° factura, proveedor, monto)
  - Crea notificación informativa cuando no hay compras nuevas
  - Crea notificación de error si falla la sincronización
  - Ideal para ejecución automática mediante cron jobs o webhooks
- **Sistema de notificaciones automáticas para compras**
  - Integración del repositorio de notificaciones en `PurchasesModule`
  - Notificaciones con formato amigable:
    - Nueva compra sincronizada
    - Sin compras nuevas
    - Error en sincronización
  - Enlaces directos a la sección de compras en cada notificación

### Modificado

- Método `createPurchaseFromApi()` ahora retorna datos estructurados:
  - `success`: indicador de éxito
  - `count`: número de compras creadas
  - `totalRegistros`: total de registros en la API
  - `purchases`: array de compras creadas
- Tracking de compras creadas para generar notificaciones individuales
- Mejor manejo de errores con notificaciones de respaldo

### Técnico

- Inyección de `notificationRepository` en `PurchasesService`
- Agregada entidad `Notification` a `PurchasesModule`
- Total de tests continúa en 63/63 pasando
- Build y linter sin errores

## [1.4.0] - 2026-03-25

### Agregado

- Suite completa de pruebas unitarias para módulo de Mercado Libre (36 tests)
  - `mercado-libre.controller.spec.ts` (8 tests): Tests para endpoints y manejo de códigos de autorización
  - `mercado-libre-auth.service.spec.ts` (10 tests): Tests para autenticación, refresh de tokens y persistencia
  - `mercado-libre.service.spec.ts` (9 tests): Tests para sincronización de productos, manejo de variaciones y notificaciones
  - `product-sync.service.spec.ts` (9 tests): Tests para validación y sincronización de productos con/sin variaciones
- Configuración `cross-env` para manejo multiplataforma de variables de entorno
- Migración a ESLint 10 con flat config (`eslint.config.js`)
- Archivo `.env.example` con todas las variables de entorno necesarias
- Nueva integración con BaseAPI para obtención de compras del SII
  - Endpoint: `https://api.baseapi.cl/api/v1/sii/rcv/{year}-{month}/compra`
  - Autenticación mediante API Key en header `x-api-key`
  - Formato de respuesta actualizado con nuevas interfaces TypeScript

### Actualizado

- **API de Compras del SII:**
  - Migrado de SimpleAPI a BaseAPI para mejor confiabilidad
  - Método HTTP: POST con body `{ rut, password }`
  - Mejoras en parseo de fechas (DD/MM/YYYY → Date)
  - Conversión de strings numéricos a tipos correctos
  - Mejor manejo de errores y logging detallado
  - Variables de entorno: `BASE_API_KEY`, `SII_RUT`, `SII_PASSWORD` (reemplazan las anteriores de SimpleAPI)

- **Interfaces de datos:**
  - Nueva interfaz `BaseApiPurchaseResponse` con estructura completa de respuesta
  - Nueva interfaz `PurchaseApiData` con campos de la API de BaseAPI
  - Nueva interfaz `ResumenPorTipo` para totales por tipo de documento
  - Interfaz anterior `PurchaseApiResponse` marcada como deprecated

- **Dependencias principales:**
  - NestJS: 11.1.12 → 11.1.17
  - @nestjs/config: 4.0.2 → 4.0.3
  - @nestjs/swagger: 11.2.5 → 11.2.6
  - axios: 1.13.2 → 1.13.6
  - mysql2: 3.16.1 → 3.20.0
  - class-validator: 0.14.3 → 0.14.4
- **Herramientas de desarrollo:**
  - ESLint: 9.39.2 → 10.1.0 (migración a flat config)
  - Jest: 29.7.0 → 30.3.0
  - @types/jest: 29.5.14 → 30.0.0
  - @types/node: 22.19.7 → 22.19.15
  - @types/supertest: 6.0.3 → 7.2.0
  - @typescript-eslint/\*: 8.53.1 → 8.57.2

- **Engine de Node.js:** Actualizado de >=18.0.0 a >=20.0.0

### Mejorado

- Silenciadas advertencias de deprecación del módulo `punycode` mediante `NODE_OPTIONS`
- Scripts de test configurados con `cross-env` para compatibilidad Windows/Linux/macOS
- Reglas de ESLint ajustadas para permitir variables no usadas con prefijo `_`
- Cambio de `console.log` a `console.warn` en `GoogleLoggingService` para cumplir reglas de linting
- Eliminado import no usado de `Logger` en `ReportsService`

### Técnico

- Total de tests en el proyecto: 63/63 pasando en 6 suites
- Cobertura de código mejorada para módulo de Mercado Libre
- Build exitoso sin errores de TypeScript
- Linter ejecuta sin errores ni warnings
- Configuración ESLint migrada a formato flat (compatibilidad v10+)

## [1.3.3] - 2026-03-12

### Mejorado

- Sincronizacion de productos sin variante en Mercado Libre ahora incluye busqueda por SKU en `validateAndSyncProduct`
  - Cuando un producto no existe en la base de datos y no es variante, se busca el campo `SELLER_SKU` en `productDetails.data.attributes`
  - Si se encuentra coincidencia por `cod_barras`, se actualiza `id_ml`, `enlace_ml` y `publicado` automaticamente
  - Logs diferenciados para el flujo variante (`Buscando producto por SKU (variant)`) y no variante (`Buscando producto por SKU (no variant)`)
  - Logs del servicio sin acentos ni caracteres especiales en todos los mensajes

### Agregado

- Suite de pruebas unitarias para `ProductSyncService` (12 tests)
  - Producto encontrado en BD: retorna directamente por `id_variante_ml` o `id_ml`
  - Caso variante sin producto en BD: busca por SKU en `variation.attributes`, actualiza y retorna
  - Caso variante: retorna `null` si SKU no tiene coincidencia, si no hay `attributes`, o si no hay `SELLER_SKU`
  - Caso no variante sin producto en BD: busca por SKU en `productDetails.data.attributes`, actualiza `id_ml` y `enlace_ml` sin tocar `id_variante_ml`
  - Caso no variante: retorna `null` si SKU no tiene coincidencia, si no hay `attributes`, o si no hay `SELLER_SKU`

### Tecnico

- Total de tests en el proyecto: 39 (23 ProductsService + 4 AuthService + 12 ProductSyncService)
- Todos los tests pasan: 39/39 en 3 suites

## [1.3.2] - 2026-03-03

### Agregado

- Suite de pruebas unitarias para `AuthService` (4 tests)
  - Validación de inicio de sesión con usuario inexistente
  - Validación de contraseña incorrecta
  - Generación exitosa de token JWT
  - Verificación de existencia del servicio

### Corregido

- Error "Empty criteria(s) are not allowed for the delete method" al eliminar todas las notificaciones
  - Reemplazado `delete({})` por `clear()` en `NotificationsService.deleteAllNotifications()`
  - Ahora el endpoint `/products/inactive?clearNotifications=true` funciona correctamente

### Mejorado

- Cobertura de tests incrementada con 4 tests adicionales
- Total de tests en el proyecto: 27 (23 ProductsService + 4 AuthService)

## [1.3.1] - 2026-03-01

### Agregado

- Nuevo endpoint `GET /entities/providers` para obtener listado de proveedores (tipos P y B) para dropdowns
- Método `getProviders()` en `EntitiesService` con selección optimizada de campos (`rut`, `nombre`) y ordenamiento alfabético

### Técnico

- Endpoint protegido con autenticación JWT (`@UseGuards(JwtAuthGuard)`)
- Consulta optimizada con filtro por tipo de entidad y selección específica de columnas

## [1.3.0] - 2026-01-25

### Agregado

- Suite completa de pruebas unitarias para el servicio de productos (23 tests)
- Configuración de `moduleNameMapper` en Jest para resolver paths de TypeScript
- Validación en `UpdateProductDto` para generar código de barras automáticamente cuando está vacío
- Endpoint `POST /purchases/create` para creación manual de compras con validaciones completas
- DTO `CreatePurchaseDto` con validaciones de proveedor, tipo de documento, montos y observaciones
- Soporte para productos deprecados en la gestión de productos y ventas
- Campo `deprecado` en la entidad de productos y DTOs correspondientes
- Integración de Google Cloud Logging en `PurchasesService` y `ReportsService`

### Modificado

- **Actualización mayor a NestJS v11** (desde v10)
  - @nestjs/common, core, platform-express, testing: 10.4.4 → 11.1.12
  - @nestjs/config: 3.2.3 → 4.0.2
  - @nestjs/jwt: 10.2.0 → 11.0.2
  - @nestjs/passport: 10.0.3 → 11.0.5
  - @nestjs/swagger: 7.4.2 → 11.2.5
  - @nestjs/typeorm: 10.0.2 → 11.0.0
  - @nestjs/cli, schematics: v10 → v11

- Actualización completa de dependencias del proyecto:
  - axios: 1.7.7 → 1.13.2
  - class-validator: 0.14.1 → 0.14.3
  - typeorm: 0.3.20 → 0.3.28
  - mysql2: 3.11.3 → 3.16.1
  - prettier: 3.3.3 → 3.8.1
  - typescript: 5.6.2 → 5.9.3
  - eslint: 9.12.0 → 9.39.2
  - @typescript-eslint/eslint-plugin, parser: 8.8.0 → 8.53.1
  - eslint-config-prettier: 9.1.0 → 10.1.8
  - @types/express: 4.17.21 → 5.0.6
  - @types/node: 22.7.4 → 22.19.7
  - Y más actualizaciones menores

- Generación automática de código de barras cuando está vacío (ID + 50000) en método `updateProduct`
- Lógica de notificaciones de productos no publicados para excluir productos deprecados
- `GoogleLoggingService` ajustado para enviar logs a Google Cloud solo en entornos no-dev

### Mejorado

- Reducción de vulnerabilidades de seguridad de 10 a 3 (todas moderadas)
- Testing con cobertura completa del servicio de productos
- Compatibilidad con las últimas versiones de Node.js
- Performance general con dependencias actualizadas
- Validaciones robustas en creación de compras (proveedor, tipo documento, tipo compra, duplicados)
- Trazabilidad completa con Google Cloud Logging en operaciones de compras y reportes

### Corregido

- Configuración de Jest para resolver correctamente los imports con alias `src/`
- Mocks en pruebas unitarias para query builders de TypeORM

### Técnico

- Implementación de mocks completos para repositorios y servicios en tests
- Configuración mejorada de Jest con mapeo de módulos TypeScript
- Migración exitosa a NestJS 11 sin breaking changes
- Todas las pruebas unitarias pasando (23/23)
- Build exitoso con las nuevas versiones
- `GoogleLoggingService` registrado como provider en `PurchasesModule` y `ReportsModule`
- Validación de duplicados en compras por documento, tipo de documento y proveedor

### Seguridad

- Reducción significativa de vulnerabilidades: de 10 a 3 vulnerabilidades moderadas
- Las 3 restantes son de lodash (dependencia transitiva de @nestjs/config y @nestjs/swagger)
- Actualización de paquetes con vulnerabilidades conocidas
- Mejoras generales de seguridad con dependencias actualizadas

## [1.2.2] - 2025-08-16

### Modificado

- Actualización completa de dependencias del proyecto a sus versiones más recientes y estables
- Reorganización de dependencias moviendo herramientas de desarrollo a `devDependencies`
- Reemplazo de `mysql` por `mysql2` para mejor soporte y performance
- Actualización de todas las dependencias de NestJS a la versión 10.4.4

### Mejorado

- Performance mejorada con dependencias actualizadas
- Mejor compatibilidad con Node.js 18+
- Eliminación de dependencias duplicadas y mal organizadas
- Actualización de herramientas de desarrollo (ESLint, TypeScript, Jest)

### Técnico

- Migración de `mysql` a `mysql2` (versión 3.11.3)
- Actualización de `@nestjs/*` packages a versiones 10.4.x
- Actualización de TypeScript a versión 5.6.2
- Reorganización completa del package.json para mejor mantenimiento
- Actualización de herramientas de testing y linting

### Dependencias Actualizadas

- `@nestjs/common`: ^10.4.4
- `@nestjs/core`: ^10.4.4
- `@nestjs/platform-express`: ^10.4.4
- `@nestjs/swagger`: ^7.4.2
- `axios`: ^1.7.7
- `mysql2`: ^3.11.3
- `typescript`: ^5.6.2
- `reflect-metadata`: ^0.2.2

## [1.2.1] - 2025-07-29

### Modificado

- Reemplazados todos los `console.log` y `console.warn` por logs de Google Cloud en `ProductsService`
- Optimización completa del logging en todas las operaciones de productos
- Mejora en la trazabilidad de operaciones críticas como creación, actualización y gestión de inventario

### Mejorado

- Logging más detallado en operaciones de inventario y resumen de productos
- Mejor contextualización de logs con información específica por operación
- Manejo consistente de logs de advertencia para casos edge
- Mayor visibilidad en operaciones de activación/desactivación de productos

### Técnico

- Implementación completa de Google Cloud Logging en el módulo de productos
- Standardización del formato de logging en todo el servicio ProductsService
- Adición de logs informativos y de advertencia contextualizados

## [1.2.0] - 2025-07-28

### Agregado

- Nuevo servicio `ProductSyncService` para manejar la sincronización de productos de Mercado Libre
- Implementación de transacciones en lotes para operaciones de base de datos (`syncProductBatch`)
- Método optimizado `findProductByMLId` con selección específica de campos
- Validación mejorada de diferencias entre productos (stock, precio, enlace)
- Sistema de retorno estructurado para validaciones con detalles de diferencias
- Logging contextual mejorado con información específica por operación

### Modificado

- Refactorización del método `validateProductExistAndDetails` movido a `ProductSyncService`
- Refactorización del método `validateProductStockAndPrice` movido a `ProductSyncService`
- Optimización del método `createProductNotification` con mejor manejo de errores
- Separación de responsabilidades entre `MercadoLibreService` y `ProductSyncService`
- Mejora en la estructura de logging con contextos más específicos

### Mejorado

- Mejor separación de responsabilidades en el código
- Mayor testabilidad mediante servicios independientes
- Manejo más robusto de errores en operaciones de sincronización
- Performance mejorada con consultas optimizadas a la base de datos
- Reutilización de código mediante servicios especializados

### Técnico

- Implementación de transacciones de TypeORM para operaciones en lote
- Optimización de consultas con selección específica de campos
- Mejor arquitectura modular con servicios especializados
- Logging más granular y contextual por operación

## [1.1.0] - 2025-06-30

### Agregado

- Módulo de logging con Google Cloud Logging para centralizar el registro de eventos
- Servicio `GoogleLoggingService` para manejar logs con diferentes niveles de severidad
- Método `deleteAllNotifications()` en `NotificationsService` para eliminar todas las notificaciones
- Parámetro opcional `clearNotifications` en el endpoint `GET /products/inactive` para eliminar notificaciones

### Modificado

- Reemplazados todos los `console.log` por logs de Google Cloud en `MercadoLibreService`
- Reemplazados todos los `console.log` por logs de Google Cloud en `MercadoLibreAuthService`
- Optimizada la cantidad de logs para reducir el ruido, usando un log por función/iteración
- Mejorado el manejo de errores en `getTokenFromDb` para evitar el error "You must provide selection conditions"

### Mejorado

- Documentación Swagger para el nuevo parámetro `clearNotifications`
- Manejo centralizado de logs con información contextual (método, módulo, severidad)
- Integración entre ProductsService y NotificationsService para funcionalidades combinadas

### Técnico

- Agregada dependencia `@google-cloud/logging` para integración con Google Cloud
- Configuración de credenciales de Google Cloud mediante variable de entorno `GOOGLE_APPLICATION_CREDENTIALS`
- Implementación de logging estructurado con metadatos adicionales

## [1.0.0] - 2025-06-01

### Agregado

- Implementación inicial del backend con NestJS
- Módulo de autenticación con JWT
- Integración con API de Mercado Libre
- Sistema de gestión de productos e inventarios
- Sistema de notificaciones
- Documentación Swagger/OpenAPI
- Configuración de TypeORM con MySQL

### Características Iniciales

- CRUD completo para productos
- Sincronización con catálogo de Mercado Libre
- Sistema de autenticación y autorización
- Manejo de excepciones centralizado
- Validación de DTOs con class-validator
- Configuración mediante variables de entorno
