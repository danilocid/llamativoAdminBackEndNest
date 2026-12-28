<p align="center">
  <a href="http://nestjs.com/" target="blank"><img src="https://nestjs.com/img/logo-small.svg" width="200" alt="Nest Logo" /></a>
</p>

[circleci-image]: https://img.shields.io/circleci/build/github/nestjs/nest/master?token=abc123def456
[circleci-url]: https://circleci.com/gh/nestjs/nest

  <p align="center">A progressive <a href="http://nodejs.org" target="_blank">Node.js</a> framework for building efficient and scalable server-side applications.</p>
    <p align="center">
<a href="https://www.npmjs.com/~nestjscore" target="_blank"><img src="https://img.shields.io/npm/v/@nestjs/core.svg" alt="NPM Version" /></a>
<a href="https://www.npmjs.com/~nestjscore" target="_blank"><img src="https://img.shields.io/npm/l/@nestjs/core.svg" alt="Package License" /></a>
<a href="https://www.npmjs.com/~nestjscore" target="_blank"><img src="https://img.shields.io/npm/dm/@nestjs/common.svg" alt="NPM Downloads" /></a>
<a href="https://circleci.com/gh/nestjs/nest" target="_blank"><img src="https://img.shields.io/circleci/build/github/nestjs/nest/master" alt="CircleCI" /></a>
<a href="https://coveralls.io/github/nestjs/nest?branch=master" target="_blank"><img src="https://coveralls.io/repos/github/nestjs/nest/badge.svg?branch=master#9" alt="Coverage" /></a>
<a href="https://discord.gg/G7Qnnhy" target="_blank"><img src="https://img.shields.io/badge/discord-online-brightgreen.svg" alt="Discord"/></a>
<a href="https://opencollective.com/nest#backer" target="_blank"><img src="https://opencollective.com/nest/backers/badge.svg" alt="Backers on Open Collective" /></a>
<a href="https://opencollective.com/nest#sponsor" target="_blank"><img src="https://opencollective.com/nest/sponsors/badge.svg" alt="Sponsors on Open Collective" /></a>
  <a href="https://paypal.me/kamilmysliwiec" target="_blank"><img src="https://img.shields.io/badge/Donate-PayPal-ff3f59.svg"/></a>
    <a href="https://opencollective.com/nest#sponsor"  target="_blank"><img src="https://img.shields.io/badge/Support%20us-Open%20Collective-41B883.svg" alt="Support us"></a>
  <a href="https://twitter.com/nestframework" target="_blank"><img src="https://img.shields.io/twitter/follow/nestframework.svg?style=social&label=Follow"></a>
</p>
  <!--[![Backers on Open Collective](https://opencollective.com/nest/backers/badge.svg)](https://opencollective.com/nest#backer)
  [![Sponsors on Open Collective](https://opencollective.com/nest/sponsors/badge.svg)](https://opencollective.com/nest#sponsor)-->

# Llamativo Admin - Backend

Backend de administración para Llamativo, desarrollado con NestJS 11. API REST con integración a Mercado Libre, sistema de logging con Google Cloud y gestión completa de inventario, ventas y compras.

## Versión Actual

**v2.0.37** - Ver [CHANGELOG.md](CHANGELOG.md) para detalles de cambios.

## Tecnologías

- **NestJS**: 11.1.19
- **TypeScript**: 6.0.2
- **TypeORM**: 0.3.28
- **MySQL**: 8.x (con mysql2 3.22.0)
- **JWT**: Para autenticación
- **Google Cloud Logging**: Sistema de logging centralizado
- **@nestjs/axios**: Comunicación HTTP con Mercado Libre y WooCommerce
- **bcryptjs**: 3.0.3
- **Jest**: 30.3.0
- **ESLint**: 10.2.0

## Características Principales

- Autenticación JWT con guards de seguridad
- Gestión completa de productos e inventario
- Módulos de ventas, compras y recepciones
- **Finanzas**: cuentas, movimientos y categorías, cobro automático de ventas directas, ventas pendientes de pago, liberaciones de dinero de Mercado Libre y resumen mensual
- Sistema de reportes y estadísticas
- **Conteo aleatorio de inventario** con ajuste automático de stock
- Integración con Mercado Libre (OAuth2, sincronización de productos)
- **Validación de publicaciones activas de ML**: al sincronizar stock se verifica inversamente que todo producto marcado como publicado tenga realmente una publicación activa, y se corrige el flag si la publicación se cayó
- **Revisión de stocks hacia WooCommerce**: dentro del job que sincroniza ventas ML y valida artículos inactivos se recorren los productos de la base de datos (la fuente de verdad) y se iguala el stock en WooCommerce. Detecta además productos con `publicado_ps = true` que ya no existen en la tienda. La sincronización automática también aplica precio y stock desde la base de datos, y puede pedirse solo la comparación con `GET /woocommerce/products?sincronizar=false`. Ambas rutas notifican un único resumen que reemplaza al anterior, para no acumular avisos repetidos
- **Ventas de Mercado Libre**: sincronización de órdenes, listado y detalle, y asociación o vinculación con ventas del sistema
- Logging centralizado con Google Cloud Platform
- Sistema de notificaciones
- Sincronización del RCV del SII mediante el servicio de scraping independiente `llamativoAdminRcvScrapp` (el backend solo recibe los registros)
- Suite completa de pruebas unitarias (355 tests)
- Soporte para productos deprecados
- Resúmenes de inventario con cálculos de rentabilidad

## Requisitos Previos

- Node.js >= 22.13.0 (el Dockerfile usa Node 24)
- pnpm 11 (gestor de paquetes del proyecto; no usar npm)
- MySQL 8.x
- Cuenta de Google Cloud Platform (para logging)

## Instalación

```bash
# Instalar dependencias
pnpm install
```

## Configuración

### Variables de Entorno

Crea un archivo `.env` en la raíz del proyecto:

```env
# Base de datos
DB_HOST=localhost
DB_PORT=3306
DB_USER=tu_usuario
DB_PASS=tu_contraseña
DB_NAME=nombre_db

# Conexión a la base de datos (opcionales, con estos valores por defecto)
DB_POOL_SIZE=10          # conexiones simultáneas del pool
DB_CONNECT_TIMEOUT=30000 # ms de espera por cada intento de conexión
DB_IDLE_TIMEOUT=60000    # ms antes de descartar una conexión ociosa del pool
```

Los reintentos al iniciar la aplicación (60 intentos cada 5 s, es decir unos 5
minutos de margen) están fijados en `src/common/config/database.module.ts`.

# JWT
JWT_SECRET=tu_secreto_jwt
JWT_EXPIRATION=24h

# Google Cloud Logging
GOOGLE_APPLICATION_CREDENTIALS=./credentials.json
GOOGLE_CLOUD_PROJECT_ID=tu_proyecto_gcp

# Mercado Libre
ML_CLIENT_ID=tu_client_id
ML_CLIENT_SECRET=tu_client_secret
ML_REDIRECT_URI=tu_redirect_uri

# Servicio de scraping del RCV (llamativoAdminRcvScrapp)
# Solo recibe los registros: el scraping se dispara desde el propio servicio

# QZ Tray (opcionales): firma de la impresión directa de etiquetas
# PEM, PEM con 
 escapados, o el PEM codificado en base64 (recomendado en Cloud Run)
QZ_CERTIFICATE=certificado_publico
QZ_PRIVATE_KEY=llave_privada
```

### Credenciales de Google Cloud

1. Descarga el archivo de credenciales desde Google Cloud Console
2. Guárdalo como `credentials.json` en la raíz del proyecto
3. Asegúrate de que el proyecto tenga habilitada la API de Cloud Logging

## Ejecución

```bash
# Desarrollo con watch mode
pnpm run start:dev

# Producción
pnpm run start:prod

# Debug mode
pnpm run start:debug
```

La API estará disponible en `http://localhost:3000`

## Testing

```bash
# Ejecutar todos los tests
pnpm test

# Tests en modo watch
pnpm run test:watch

# Coverage de tests
pnpm run test:cov

# Tests end-to-end
pnpm run test:e2e

# Lint sin corregir (el que corre Cloud Build)
pnpm run lint:ci
```

Cloud Build (`cloudbuild.yaml`) corre `lint:ci`, `pnpm test` y `pnpm run test:e2e` antes de construir la imagen: si alguno falla, el push no se despliega. Las e2e usan mocks y no necesitan base de datos.

**Cobertura Actual:**

- **AuthService**: 4 tests (login, validaciones, JWT)
- **ProductsService**: 31 tests (CRUD, inventario, deprecados, revisión de stocks en el job y proyección de la boleta 1000)
- **PurchasesService**: 17 tests (CRUD, reporte, importación RCV)
- **InventoryService**: 37 tests (listado, guardado, ajustes, conteos, reporte mensual y lookup por SKU)
- **NotificationsService**: 13 tests (listado, creación, límite de 30 y marcado de leídas)
- **GoogleLoggingService**: 7 tests (severidad, método/servicio por defecto y fallo de envío)
- **ListWoocommerceProductsDto**: 13 tests (flag `sincronizar`, paginación y validación de `status`)
- **ProductSyncService**: 17 tests (validación, SKU, lotes, publicaciones activas de ML)
- **MercadoLibreService**: 15 tests (sincronización, variaciones, validación de publicaciones y búsqueda por paquete)
- **MercadoLibreAuthService**: 9 tests (token y refresh)
- **MercadoLibreController**: 5 tests
- **WoocommerceService**: 19 tests (catálogo, sync ML, revisión de stocks, resumen anti-acumulación, sincronización)
- **WoocommerceController**: 3 tests (listProducts con flag de sincronización y delegación)
- **TimestampsSubscriber**: 5 tests
- **Finanzas**: cuentas y movimientos, ventas por cobrar, liberaciones de Mercado Libre y resumen mensual
- **Total**: 355 tests unitarios en 30 suites

## Estructura del Proyecto

```
src/
├── common/
│   ├── config/              # Configuración de base de datos
│   ├── dto/                 # DTOs compartidos (paginación, respuestas)
│   ├── exceptions/          # Filtros de excepciones HTTP
│   ├── guards/              # Guards de autenticación JWT
│   ├── jwt/                 # Servicio JWT personalizado
│   └── services/            # Google Cloud Logging
├── modules/
│   ├── auth/               # Autenticación y autorización
│   ├── common/             # Endpoints comunes
│   ├── entities/           # Gestión de entidades (clientes, proveedores)
│   ├── finances/           # Cuentas, movimientos, ventas por cobrar y liberaciones de ML
│   ├── inventory/          # Control de inventario
│   ├── mercado-libre/      # Integración con Mercado Libre
│   ├── notifications/      # Sistema de notificaciones
│   ├── products/           # CRUD de productos (27 tests)
│   ├── products-movements/ # Movimientos de inventario
│   ├── purchases/          # Registro de compras + importación RCV
│   ├── receptions/         # Recepciones de mercancía
│   ├── reports/            # Reportes y estadísticas
│   ├── sales/              # Ventas y transacciones
│   └── settings/           # Configuraciones del sistema + avisos por Telegram
└── main.ts                 # Punto de entrada de la aplicación
```

## Endpoints Principales

### Autenticación

- `POST /auth/login` - Inicio de sesión (genera JWT)

### Productos

- `GET /products` - Listar productos (con filtros y paginación)
- `GET /products/:id` - Obtener producto por ID
- `POST /products` - Crear producto
- `PUT /products` - Actualizar producto
- `GET /products/inventory` - Resumen de inventario (incluye `data.boleta` con la proyección de llegada a la boleta 1000)
- `GET /products/inactive` - Marcar productos sin stock como inactivos (parámetro `skipNoPublicadoNotification` para omitir notificación)
- `POST /products/set-active` - Activar productos con stock

### Entidades

- `GET /entities` - Listar entidades
- `GET /entities/providers` - Listar proveedores (dropdown)
- `POST /entities` - Crear entidad
- `PUT /entities/:id` - Actualizar entidad

### Compras

- `GET /purchases` - Listar compras
- `POST /purchases/import` - Recibe los registros extraídos del RCV por el servicio de scraping y los persiste (JWT)
- `POST /purchases/create` - Registrar compra manual
- `PUT /purchases/:id` - Actualizar compra

### Flujo de sincronización RCV

1. El scraping se dispara fuera del backend: `GET /rcv/sincronizar?mes=&anio=` del servicio `llamativoAdminRcvScrapp` (endpoint sin autenticación; desde la Pi: `pnpm run sync` o `curl`).
2. El servicio de scraping se autentica en el SII, descarga el RCV y envía los registros a `POST /purchases/import` (JWT).
3. El backend dedupe, crea proveedores faltantes y registra las compras; si algo falla se crea una notificación.

### Configuraciones (tabla `settings`)

- `GET /settings` - Listar todos los parámetros (`id`, `name`, `parameter`, `createdAt`, `updatedAt`)
- `POST /settings` - Crear un parámetro
- `PUT /settings/:name` - Actualizar el valor de un parámetro (lo crea si no existe)
- `DELETE /settings/:name` - Eliminar un parámetro
- `POST /settings/telegram/test` - Enviar un mensaje de prueba al chat de Telegram

Parámetros de Telegram usados por los avisos:

- `telegram_bot_token` - Token del bot (obtenido de @BotFather)
- `telegram_chat_id` - Chat ID de la conversación de destino

Cuando ambos tienen valor, cada **nueva venta de Mercado Libre** y cada
**nueva compra registrada desde el RCV** genera también un mensaje en el chat.

### Impresión (QZ Tray)

- `GET /print/certificate` - Certificado público que el frontend entrega a QZ Tray
- `POST /print/sign` - Firma (SHA512/RSA) el texto que entrega QZ Tray (`{ request }`)

Requieren `QZ_CERTIFICATE` y `QZ_PRIVATE_KEY`; sin ellas responden 503 y el
frontend imprime en modo anónimo (QZ Tray pide confirmación en cada impresión).

### Ventas

- `GET /sales` - Listar ventas (parámetros: `page`, `param`, `order`, `sort`, y `filtro=sin_ml` para excluir las que ya tienen venta ML asociada)
- `POST /sales` - Registrar venta. Registra su cobro en Finanzas si el medio de pago tiene una cuenta asignada; con `pendiente_pago: true` la deja por cobrar
- `GET /sales/:id` - Obtener detalle de venta (incluye su estado de pago en `payment`)
- `GET /sales/extra-costs` - Listar tipos de costos extra
- `GET /sales/extra-costs/last/:productId` - Obtener últimos costos extra por producto

### Finanzas

Todos requieren JWT.

- `GET /finances/accounts`, `POST /finances/accounts`, `PUT /finances/accounts/:id` - Cuentas de dinero con su saldo actual (`?active=true` para solo las activas)
- `GET /finances/categories`, `POST /finances/categories`, `PUT /finances/categories/:id` - Categorías de ingresos y egresos
- `GET /finances/movements`, `POST /finances/movements`, `PUT /finances/movements/:id`, `DELETE /finances/movements/:id` - Movimientos de dinero (filtros por cuenta, tipo, categoría y fechas)
- `GET /finances/payment-methods`, `PUT /finances/payment-methods/:id` - Cuenta que recibe las ventas de cada medio de pago
- `GET /finances/receivables` - Ventas directas pendientes de pago
- `POST /finances/receivables/:saleId/payment` - Registrar el pago de una venta pendiente
- `GET /finances/ml-releases/pending` - Ventas de Mercado Libre por liberar (`?includeOlder=true` incluye las anteriores a la cuenta MercadoPago)
- `POST /finances/ml-releases` - Registrar el dinero liberado de una venta
- `GET /finances/summary/:month/:year` - Saldos por cuenta e ingresos y egresos por categoría del mes

> Eliminar el ingreso de un pago o de una liberación deja la venta otra vez por cobrar o por liberar. El cobro automático de una venta no se puede eliminar.

### Mercado Libre

> **Autenticación**: todos los endpoints de esta sección requieren `Authorization: Bearer <JWT>`, excepto el callback OAuth (los servidores de Mercado Libre redirigen el navegador a esa URL sin token).

- `GET /mercado-libre` - Callback OAuth de Mercado Libre (recibe `code` o `error` de la redirección de ML; sin JWT por ser el redirect de autorización)
- `GET /mercado-libre/list-products` - Listar las publicaciones activas del vendedor según Mercado Libre
- `GET /mercado-libre/list-sales` - Listar las últimas 25 órdenes del vendedor según Mercado Libre
- `GET /mercado-libre/sync-sales` - Sincronizar órdenes desde Mercado Libre (genera notificaciones)
- `GET /mercado-libre/ventas-ml` - Listar ventas de Mercado Libre (filtros `page`, `limit`, `estado`, `asociada` y `paquete` por número de envío, con coincidencia parcial)
- `GET /mercado-libre/ventas-ml/:id` - Detalle de venta ML (órdenes, productos, comisión y envío)
- `POST /mercado-libre/ventas-ml/asociar` - Crear una venta del sistema desde una venta ML (acepta `producto_mapping` para productos sin SKU)
- `POST /mercado-libre/ventas-ml/vincular` - Vincular una venta ML a una venta ya existente del sistema

> Al asociar o vincular se crean los costos extra "Envío ML" y "Comisión ML" cuando sus montos son mayores a cero.

## Google Cloud Logging

El sistema utiliza Google Cloud Logging para registrar eventos importantes:

- **INFO**: Operaciones exitosas (CreatedAt, updates, deletes)
- **WARNING**: Situaciones que requieren atención
- **ERROR**: Errores de aplicación

Todos los logs incluyen:

- Timestamp
- Severidad
- Método/función ejecutada
- Módulo de origen
- Datos contextuales

## Convenciones de Código

- **Nomenclatura**: camelCase para variables, PascalCase para clases
- **DTOs**: Validación con class-validator
- **Respuestas**: Formato estandarizado con `serverResponseCode`, `serverResponseMessage`, `data`
- **Errores**: Uso de excepciones de NestJS (`NotFoundException`, `BadRequestException`, etc.)
- **Guards**: Protección de rutas con `@UseGuards(JwtAuthGuard)`

## Mejores Prácticas Implementadas

1. **Inyección de Dependencias**: Uso consistente del contenedor IoC de NestJS
2. **Repository Pattern**: TypeORM con repositorios para acceso a datos
3. **DTOs**: Validación y transformación de datos de entrada
4. **Exception Filters**: Manejo centralizado de errores
5. **Logging**: Registro detallado de operaciones con Google Cloud
6. **Testing**: Suite de tests unitarios para lógica de negocio crítica
7. **Guards**: Protección JWT en endpoints privados

## Versionado

El proyecto sigue [Versionado Semántico](https://semver.org/lang/es/):

- **MAJOR**: Cambios incompatibles (breaking changes)
- **MINOR**: Nueva funcionalidad compatible
- **PATCH**: Correcciones de bugs

Ver [CHANGELOG.md](CHANGELOG.md) para historial detallado de cambios.

## Contribución

Para contribuir al proyecto:

1. Asegúrate de que el código pase todas las pruebas (`pnpm test`)
2. Sigue las convenciones de código de NestJS
3. Documenta los cambios en CHANGELOG.md
4. Actualiza el README si agregas nuevas funcionalidades

## Documentación Adicional

- [NestJS Documentation](https://docs.nestjs.com/)
- [TypeORM Documentation](https://typeorm.io/)
- [Google Cloud Logging](https://cloud.google.com/logging/docs)

## Licencia

Propietario - Todos los derechos reservados

## Contacto

Danilo Cid - Desarrollador Principal
