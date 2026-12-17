# 🚀 Guía de Despliegue en Producción - Sistema Nancy

Esta guía describe cómo desplegar el **Sistema Nancy** a la nube para que Nancy y su equipo puedan acceder desde cualquier teléfono móvil o computadora sin depender de tener la PC local encendida.

---

## 1. Arquitectura de Producción

* **Frontend y Backend**: [Vercel](https://vercel.com) (Plan Hobby Gratuito con SSL automático HTTPS).
* **Base de Datos**: [Turso](https://turso.tech) (SQLite/libSQL en la nube). La conexión se configura con `DATABASE_URL` (`libsql://...`) y el token en la URL o en `TURSO_AUTH_TOKEN`.
* **Notificaciones**: Enlaces directos a WhatsApp Web / Móvil (`wa.me`).
* **Impresión**: Tickets térmicos compatibles con impresoras POS estándar (58mm y 80mm).

---

## 2. Pasos para Publicar en Vercel (En 2 Minutos)

### Paso 1: Subir tus Cambios a GitHub
Abre la terminal en la carpeta del proyecto y ejecuta:

```bash
git add .
git commit -m "Sistema Nancy listo para producción - Fases 1 a 6 completadas"
git push origin main
```

### Paso 2: Importar el Proyecto en Vercel
1. Ingresa a [https://vercel.com](https://vercel.com) e inicia sesión con tu cuenta de GitHub.
2. Haz clic en el botón **"Add New..."** -> **"Project"**.
3. Selecciona tu repositorio: `sistema-nancy`.

### Paso 3: Configurar las Variables de Entorno
En la pantalla de configuración de Vercel, despliega la sección **"Environment Variables"** y añade:

| Nombre | Valor |
| --- | --- |
| `DATABASE_URL` | La URL de conexión de tu base de datos (cópiala del panel de tu proveedor). |
| `SESSION_SECRET` | Una cadena aleatoria de al menos 32 caracteres (ver abajo). **Obligatoria**: sin ella la app no arranca en producción. |
| `ADMIN_INITIAL_USERNAME` | *(Opcional)* Usuario del primer administrador. Por defecto `nancy`. |
| `ADMIN_INITIAL_PASSWORD` | Contraseña del primer administrador (mínimo 8 caracteres). Solo se usa si la base de datos no tiene usuarios. |
| `CRON_SECRET` | Una cadena aleatoria de al menos 16 caracteres. **Obligatoria** para la tarea diaria que genera el interés mensual de los préstamos (ver abajo). |

Para generar `SESSION_SECRET` o `CRON_SECRET`:

```bash
node -e "console.log(require('crypto').randomBytes(48).toString('base64url'))"
```

> ⚠️ **Nunca escribas contraseñas ni URLs de conexión con credenciales en archivos del repositorio.** Configúralas solo como variables de entorno en Vercel o en tu `.env` local (que está ignorado por git).

#### Tarea diaria de intereses mensuales
El interés mensual de los préstamos (cada 30 días) lo genera una tarea programada de Vercel
(`schedules` en `vercel.json`) que corre todos los días a las 00:05 UTC (19:05 en Lima) y llama a
`/api/cron/intereses-mensuales`. Vercel envía `CRON_SECRET` en la cabecera `Authorization`; sin esa
variable la tarea responde 401 y **no se generan intereses**. Puedes ver sus ejecuciones o lanzarla a
mano desde el proyecto en Vercel → **Schedules** → **Run Schedule**.

### Paso 4: Desplegar
Haz clic en **"Deploy"**. Vercel se encargará automáticamente de:
1. Instalar dependencias (`npm install`).
2. Generar el cliente de base de datos (`prisma generate`).
3. Compilar la aplicación Next.js.
4. Asignarte una URL pública y segura (ejemplo: `https://sistema-nancy.vercel.app`).

---

## 3. Acceso desde Celulares (PWA / App Móvil)

Una vez desplegado en Vercel:
1. Abre la URL en el navegador de tu celular (Chrome o Safari).
2. Toca el menú de opciones del navegador (los 3 puntos o el icono de compartir).
3. Selecciona **"Agregar a la pantalla principal"** o **"Instalar aplicación"**.
4. ¡El Sistema Nancy aparecerá como una app en tu pantalla de inicio!

---

## 4. Respaldos Periódicos de la Base de Datos

Tu base de datos en Turso cuenta con restauración a un punto en el tiempo según tu plan:
* Puedes exportar un respaldo manual con la CLI de Turso:
  `turso db shell <nombre-de-la-base> .dump > respaldo.sql`.
* O descargar todos los datos en formato Excel desde el módulo **Reportes & Excel** (`/reportes`).
