# Mi Dinero 365

**Administra con propósito.** PWA móvil en español para registrar ingresos, gastos, recibos privados, categorías, presupuestos, metas, deudas y reflexiones. Incluye acceso de lectura revocable para un contador autorizado (CPA).

## Probar en tu equipo

Necesitas Node.js 20 o posterior. Desde esta carpeta:

```sh
node --test tests/*.test.js
node tests/server.js
```

Abre `http://127.0.0.1:4173/mi-dinero-365/`. La URL de pruebas reproduce la ruta de GitHub Pages. La app usa la configuración pública de `supabase.js`. Para hacer pruebas con cuentas ficticias en un proyecto aislado, cambia temporalmente la URL y la clave publicable por las de ese proyecto.

La sesión permanece en memoria. Al recargar o salir de la página se vuelve a pedir un código. La interfaz de entrada puede abrirse sin conexión tras instalarse y cachear sus archivos públicos. Iniciar sesión, consultar y guardar requieren internet. En Android, usa el menú de instalación del navegador. En iPhone, abre Safari y elige **Compartir → Agregar a inicio**.

## Configurar Supabase

1. Usa primero un proyecto de pruebas vacío con Auth y Storage habilitados. Esta migración requiere PostgreSQL 15+ por las vistas `security_invoker`.
2. Ejecuta `supabase/migrations/20261129000100_initial.sql` en el SQL Editor de ese proyecto. Ejecuta el archivo completo. El historial accesible del proyecto solo documentaba Auth y GitHub. El SQL de este paquete es una base nueva. En un proyecto con tablas o un bucket `receipts` existentes, exporta únicamente el DDL, compara tablas, columnas, políticas y vistas y prepara una migración de reconciliación antes de aplicar cambios. Una colisión de esquema aborta la transacción inicial.
3. En **Authentication → Email Templates**, configura los correos de acceso y confirmación con `{{ .Token }}`. La app solicita el código y lo valida con el tipo `email`. Habilita el proveedor Email y el registro si quieres que las familias creen su cuenta. Mantén deshabilitado el inicio anónimo. Configura el SMTP y sus credenciales desde el panel. [Guía oficial de OTP por email](https://supabase.com/docs/guides/auth/auth-email-passwordless)
4. Establece **Site URL** en la URL HTTPS de tu aplicación cuando esté disponible. La configuración de esta app contiene únicamente la URL del proyecto y la clave publicable. Mantén las credenciales SMTP, la contraseña de la base y las claves `service_role` o `sb_secret` fuera del repositorio.
5. Ejecuta `tests/rls.sql` en el SQL Editor del proyecto de pruebas y sigue [la guía de aceptación](tests/ACEPTACION.md) con tres cuentas ficticias. El script SQL usa una transacción con reversión. Las pruebas HTTP de Auth y Storage requieren cuentas registradas por OTP en el entorno de pruebas.

## Subir a contador365/mi-dinero-365

Descomprime el ZIP. Copia **el contenido** de la carpeta del ZIP en la raíz del repositorio, incluyendo `.nojekyll` y `.gitignore`. El `README.md` de esta versión reemplaza el README inicial cuando confirmes que contiene lo que quieres conservar. Revisa los cambios desde una rama nueva:

```sh
git clone https://github.com/contador365/mi-dinero-365.git
cd mi-dinero-365
git switch -c mi-dinero-365-v1
# Copia los archivos descomprimidos a esta carpeta.
git add .
git diff --cached --stat
git commit -m "Agrega primera versión PWA de Mi Dinero 365"
git push -u origin mi-dinero-365-v1
```

Abre una solicitud de incorporación a `main`. Después de verificar el entorno de pruebas, configura **Settings → Pages → Deploy from a branch → main → /(root)**. GitHub mostrará la URL publicada. El destino esperado es `https://contador365.github.io/mi-dinero-365/`. Si GitHub Pages ya despliega automáticamente desde `main`, verifica antes de fusionar. [Guía de publicación de GitHub Pages](https://docs.github.com/en/pages/getting-started-with-github-pages/configuring-a-publishing-source-for-your-github-pages-site)

## Reglas financieras y acceso

- Todos los importes se muestran en bolivianos (BOB). El dashboard muestra el flujo del mes seleccionado, sin acumular saldos anteriores.
- En un pago de deuda de Bs 120 con Bs 20 de interés, el flujo de caja baja Bs 120, el gasto sube Bs 20 y el capital adeudado baja Bs 100. El desembolso de un préstamo se registra por separado si hubo ingreso de efectivo. El capital inicial es una referencia de la deuda.
- Las metas reflejan el monto ahorrado declarado. Por sí solas no crean movimientos. Los presupuestos suman los gastos de su categoría en el mes. El interés de deuda integra el gasto total del dashboard.
- El CPA comparte su identificador de cuenta con el titular. El titular autoriza y revoca desde **CPA**. El permiso abarca movimientos, categorías, presupuestos, metas y deudas, con solo lectura, y aplica a todo el historial. Recibos y reflexiones son del titular. Las vistas ejecutan con los permisos de quien consulta. La revocación bloquea nuevas consultas y la interfaz del CPA vuelve a validar cuando recupera el foco y cada 30 segundos en primer plano. Una copia ya descargada o capturada queda bajo control de quien la realizó. [Políticas por fila y vistas en Supabase](https://supabase.com/docs/guides/database/postgres/row-level-security)
- Cada recibo es un archivo privado asociado a un movimiento. La aplicación descarga con el JWT de la sesión y omite enlaces firmados. Al eliminar un movimiento desde la app, primero se elimina el archivo. Si el segundo paso falla, el movimiento sigue disponible y se puede reintentar o reponer el recibo. El service worker solo cachea las rutas exactas de los archivos públicos de la interfaz. [Descargas autenticadas de Supabase Storage](https://supabase.com/docs/guides/storage/serving/downloads)

## Verificación

- `node --test tests/*.test.js` ejecuta pruebas de importes, OTP con transporte simulado, renovación de sesión, paginación, reintentos y archivos permitidos en la caché de la PWA.
- `tests/rls.sql` verifica cálculo de deuda y presupuesto, aislamiento, acceso CPA y revocación. También se puede ejecutar de forma local en un PostgreSQL emulado por PGlite: instala `@electric-sql/pglite@0.3.14` fuera del código de la app y ejecuta `node tests/pglite.js RUTA_A_PGLITE/dist/index.js`. El arnés simula las tablas y funciones mínimas de Auth y Storage. [Documentación de PGlite](https://pglite.dev/docs/)
- Para repetir el flujo de navegador con datos ficticios, instala `playwright-core@1.58.2` y ejecuta `node tests/browser.js RUTA_A_PLAYWRIGHT/index.mjs RUTA_AL_NAVEGADOR_CHROMIUM`. La prueba levanta su propio servidor, intercepta todas las solicitudes de Supabase y verifica OTP, alta de un movimiento, solo lectura del CPA, revocación y reapertura sin conexión a 390 px. [Documentación de Playwright](https://playwright.dev/docs/api/class-browsertype)

- El proyecto Supabase remoto queda pendiente de verificación. La entrega SMTP, la integración de Storage HTTP y el despliegue público requieren la validación de aceptación.

