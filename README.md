# Cielo Gris VTT

El frontend existente está en `vvt-front` y la API NestJS en `vvt-back`. Sin variables Vite, el front abre el tablero local de IndexedDB. Con Supabase y la API configurados, abre la pantalla de acceso y conserva los datos del tablero por cuenta en PostgreSQL.

## Arquitectura del backend

Monolito modular NestJS con puertos y adaptadores en los flujos de personajes, mapas y combates.

| Ruta | Responsabilidad |
|---|---|
| `src/app.module.ts` y `src/main.ts` | Composición, arranque, CORS, Swagger y adaptación de errores a HTTP. |
| `src/modules/*/presentation/` | Controladores, DTO y validación de entrada. |
| `src/modules/*/application/` | Casos de uso y contratos para persistencia e integraciones. |
| `src/modules/*/domain/` | Reglas puras, como estadísticas de fichas y datos de combatientes vinculados. |
| `src/modules/*/infrastructure/` | Adaptadores Prisma, Supabase Auth y pdf-lib. |
| `src/infrastructure/` | Conexión Prisma y almacenamiento de archivos compartido. |
| `src/shared/` y `src/config/` | Contratos transversales, validación HTTP y configuración. |
| `prisma/` y `supabase/` | Esquema, migraciones y SQL operativo. |

El dominio consume tipos y reglas de otros dominios mediante contratos explícitos. Los casos de uso llaman a sus puertos. Los módulos de Nest inyectan los adaptadores. Los controladores delegan en los casos de uso. Usuarios y campañas mantienen una estructura corta para sus operaciones actuales.

Mapas y combates comparten el contrato de campaña personal. El adaptador de combates ejecuta en una sola transacción las escrituras del combate, sus fichas y la escala del mapa cuando corresponde. Para vincular personajes, consulta una proyección de los datos que necesita dentro de esa transacción. La edición de fichas conserva la revisión optimista y el adaptador PDF conserva la lectura de fichas con un cierre duplicado.

Para incorporar, por ejemplo, una iniciativa, definí las reglas y las pruebas en el dominio de combates. Agregá un caso de uso, ajustá el puerto si hay datos que persistir y conectá el cambio desde el controlador. El adaptador Prisma concentra los cambios de almacenamiento.

## 1. Instalar en Windows

Desde `Tablero Virtual`, en PowerShell, usá Node.js 22.13 o posterior.

```powershell
cd .\vvt-back
npm.cmd install
Copy-Item .env.example .env

cd ..\vvt-front
npm.cmd install
Copy-Item .env.example .env
```

Si ya tenés un archivo `.env`, editá el existente. Los ejemplos solamente contienen nombres y valores públicos de desarrollo.

## 2. Preparar Supabase

1. Dentro de tu proyecto Free, abrí **Connect**. En el `.env` del backend, configurá `DATABASE_URL` con el **Transaction pooler** (6543) y `DIRECT_URL` con **Session pooler** (5432, apto para IPv4) o una conexión directa alcanzable. Para el pooler por transacción, agregá `pgbouncer=true&connection_limit=3&sslmode=require` como parámetros de la URL. Para el de sesión, usá `sslmode=require`. Codificá los caracteres especiales de la contraseña al escribir la URL.
2. Copiá **Project URL** y **Publishable key** desde el panel de Supabase al backend y al frontend. En el navegador solo van `VITE_SUPABASE_URL` y `VITE_SUPABASE_PUBLISHABLE_KEY`. Copiá la **Secret key** únicamente al `.env` de `vvt-back`. Las claves aparecen en **Settings → API Keys** o en el diálogo **Connect**.
3. En **Authentication → URL Configuration**, configurá `http://localhost:5173` como Site URL de desarrollo y permití el mismo origen como redirect. Si probás con `npm run preview`, usá el puerto 4173 tanto en Supabase como en `FRONTEND_URL`. En **Authentication → Providers**, habilitá Email. Con la confirmación activa, confirmá cada cuenta antes de entrar. El servicio de correo predeterminado de Supabase tiene restricciones de destinatarios y de frecuencia. Si no entrega a tu grupo, probá registrando e invitando usuarios desde el panel según la configuración de Auth y cerrá el registro público después del alta.
4. Para ver uso de archivos desde la aplicación, copiá tu UUID desde **Authentication → Users** a `APP_ADMIN_USER_IDS` en el backend. El contador incluye los archivos administrados por Cielo Gris, incluidos los pendientes de limpieza. El panel de Supabase muestra el total del proyecto.
5. Para restringir el acceso a tu grupo, configurá `APP_ALLOWED_EMAILS` en el backend con los correos autorizados separados por comas. Con el valor vacío, cualquier cuenta confirmada del proyecto puede entrar a su propio espacio.

La campaña personal se crea con el primer mapa o combate. Cada cuenta administra sus propios recursos. Las tablas tienen RLS y carecen de permisos directos para `anon` y `authenticated`. La API verifica el JWT con Supabase Auth y filtra cada recurso por usuario. Los miembros y roles están modelados para una futura colaboración.

[Conexiones Prisma en Supabase](https://supabase.com/docs/guides/database/prisma) · [Claves de API](https://supabase.com/docs/guides/getting-started/api-keys) · [Correo para Auth](https://supabase.com/docs/guides/auth/auth-smtp)

## 3. Aplicar el esquema y crear los buckets

**Ruta principal.** Desde `vvt-back`, con el `.env` completo:

```powershell
npm.cmd run db:deploy
```

**Ruta alternativa para una base nueva.** Ejecutá `supabase/01-initial.sql` en **SQL Editor** y registrá la migración equivalente para que Prisma no vuelva a ejecutarla:

```powershell
npm.cmd run db:resolve -- --applied 202612030001_initial
npm.cmd run db:deploy
```

Elegí solo una ruta. Para futuras migraciones usá `npm.cmd run db:deploy`. La inicialización contiene una transacción y no borra tablas. Para aplicar migraciones, usá una conexión con permisos DDL en el esquema. La conexión de ejecución de Nest debe poder leer y escribir los datos protegidos por RLS (por ejemplo, el rol Prisma con los permisos que indica la guía de Supabase).

Con cualquiera de las dos rutas, ejecutá `supabase/02-storage.sql` en **SQL Editor**. Podés repetir este script. Crea o reconfigura los buckets privados `character-images` (5 MiB), `character-sheets` (10 MiB) y `battle-maps` (20 MiB). Si cambiás sus nombres en el entorno, actualizá el SQL y su política restrictiva para esos mismos buckets. El guardado comprime imágenes a WebP y conserva el PDF original. Los archivos desvinculados quedan en espera antes de limpiarse. El proceso se ejecuta con la API activa.

## 4. Levantar el proyecto

En una terminal en `vvt-back`:

```powershell
npm.cmd run build
npm.cmd run dev
```

API en [http://localhost:3000/health](http://localhost:3000/health) y Swagger en [http://localhost:3000/docs](http://localhost:3000/docs). Swagger requiere un token válido para invocar rutas privadas. `npm.cmd start` usa la salida compilada.

En otra terminal en `vvt-front`:

```powershell
npm.cmd run dev
```

Abrí [http://localhost:5173](http://localhost:5173). Si el entorno restringe a Vite el acceso a directorios padre, usá `npm.cmd run build` seguido de `npm.cmd run preview`. Si también ejecutás la API, ajustá su origen CORS y la configuración Auth a `http://localhost:4173`.

## 5. Verificar los flujos

Desde cada proyecto ejecutá `npm.cmd test`. En el backend, para incluir la ficha adjunta de cinco páginas, guardala localmente y configurá su ruta antes de la prueba:

```powershell
$env:VTT_TEST_PDF = 'C:\ruta\Ficha de personaje vacia(2).pdf'
npm.cmd test
```

Para la integración real, usá dos cuentas. Registrá un personaje como primera cuenta, abrí las cinco páginas, editá velocidad y un desplegable del PDF y volvé a cargar. Descargá la ficha y abrila en un lector de PDF para comprobar valores y campos editables. Desde la segunda cuenta, los identificadores de la primera deben devolver 404 tanto en las rutas del recurso como en las de archivos. Creá un mapa, calibrá dos puntos, agregá el personaje al combate, movelo y reabrí el combate. Cambiá el PDF y el retrato, comprobá que se actualicen los accesos y que los objetos anteriores se limpien cuando dejen de estar referenciados. Verificá el modo oscuro y la apariencia original con la ficha real.

`npm.cmd run test:integration` automatiza el flujo REST con una ficha sintética. Usa `VTT_TEST_TOKEN` y `VTT_TEST_OTHER_TOKEN` de dos cuentas de prueba configuradas mediante variables locales, y `VTT_TEST_API` si la API no está en localhost:3000. La prueba crea y elimina únicamente sus propios recursos.

**Importar tablero local** copia el último combate guardado en IndexedDB. Usá el navegador, perfil y puerto donde se guardó. Las copias se conservan separadas. Si el mapa o una imagen faltan, la importación informa el problema y los datos locales quedan disponibles. Una importación puede dejar un mapa en la biblioteca si falla después de subirlo.

## 6. Despliegue futuro gratuito

- **Cloudflare Pages**. Proyecto `vvt-front`, compilación `npm run build`, salida `dist`. Cargá solamente las tres variables públicas Vite y configurá la URL publicada como origen y redirect en Supabase.
- **Render**. Un Web Service Free en `vvt-back`, comando de compilación `npm install && npm run build`, inicio `npm start`, health check `/health`. Configurá las variables del backend, incluido `NODE_ENV=production` y `FRONTEND_URL` con el origen Cloudflare. Aplicá las migraciones antes del primer despliegue. El primer acceso tras inactividad puede demorar porque Render suspende la instancia gratuita después de 15 minutos.
- **Supabase Free**. La cuota publicada es de 500 MB de base de datos, 1 GB de archivos y 5 GB mensuales de egreso más 5 GB de egreso en caché. Los proyectos gratuitos pueden pausarse tras una semana sin actividad. Verificá el uso desde el panel y conservá el plan Free.

[Cloudflare Pages](https://developers.cloudflare.com/pages/configuration/build-configuration/) · [Render Free](https://render.com/docs/free) · [Supabase Pricing](https://supabase.com/pricing) · [Cuotas de egreso](https://supabase.com/kb/faqs/platform/egress-cost)

## Decisiones y alcance

- PDF.js renderiza el documento original. Los campos HTML ocupan los rectángulos de los widgets AcroForm. El filtro de la página afecta solo a la pantalla. La apariencia original vuelve a mostrar los colores del PDF. Los PDF válidos sin AcroForm se pueden consultar en modo lectura. Los formularios XFA, los PDF cifrados, los campos de firma y las acciones JavaScript quedan fuera del editor.
- PostgreSQL guarda valores de campos y una revisión. El visor acumula cambios durante 700 ms, los reintenta a pedido y confirma el guardado antes de cerrar o exportar. El PDF actualizado se genera al descargar. La tipografía usada para regenerar la apariencia de campos editados depende de PDF-LIB y puede limitar algunos caracteres Unicode.
- Encuentros y fichas del tablero tienen relación con candidatos registrados por la cuenta. El campo `Speed` de la ficha persistida es la fuente de la velocidad vinculada cuando contiene un valor en pies. El nombre del personaje registrado se usa como nombre de tablero. El ajuste de escala y la cuadrícula visual opcional se guardan con el combate.
- El sistema queda en un monolito modular con REST. La sincronización en tiempo real, permisos compartidos de campaña, turnos y automatizaciones de combate se podrán agregar sobre estas entidades.

## Archivo de referencia

La extracción de texto del adjunto identificó cinco páginas. La primera incluye la ficha principal y valores existentes en `Background`, `Race`, `Alignment` y `ExperiencePoints`. La segunda contiene el trasfondo y descripción, la tercera la lista de conjuros y las dos últimas sus descripciones y el trasfondo. La prueba binaria y la comparación en navegador requieren acceso al PDF original.
