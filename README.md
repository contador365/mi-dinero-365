# Mi Dinero 365 — actualización para el esquema existente

Esta versión se conecta a las tablas de los ocho bloques SQL de Mi Dinero 365. Usa el proyecto Supabase configurado en la versión publicada. El cambio se instala actualizando los archivos de GitHub.

## Subir la corrección

1. Descomprime el ZIP y abre la carpeta `mi-dinero-365-compatible`.
2. En el repositorio **contador365/mi-dinero-365**, abre la rama **main**. Usa **Add file → Upload files** para subir el contenido de esa carpeta a la raíz. Debes ver `index.html`, `data.js`, `app.js` y `sw.js` juntos. Confirma los reemplazos y guarda con **Commit changes**.
3. Espera que **Actions → pages build and deployment** aparezca en verde. Cierra la pestaña anterior, abre la app y vuelve a entrar con un código.
4. Prueba primero con datos ficticios. La corrección utiliza las tablas de tus bloques. El archivo SQL inicial que se entregó con la primera versión era para una base vacía.

[Repositorio](https://github.com/contador365/mi-dinero-365) · [Estado del despliegue](https://github.com/contador365/mi-dinero-365/actions) · [Abrir la app](https://contador365.github.io/mi-dinero-365/)

## Qué cambia

- Usa `advisor_access`, la lista de asesores activos y la función original de revocación. Los permisos de lectura se aplican por módulo. Cada acceso puede tener vencimiento. Los recibos se comparten si el titular lo autoriza expresamente y la app los descarga con la sesión del usuario.
- Lee las vistas existentes `budget_progress`, `savings_goal_progress` y `debt_progress`. Si la cuenta CPA solo tiene acceso a los presupuestos o metas, la app muestra el límite o el objetivo y oculta el progreso que depende de transacciones.
- Registra los ahorros como movimientos y permite vincularlos a una meta. Distingue gastos por necesidad, deseo o impulso. Respeta la moneda de la cuenta personal. En cuentas compartidas, muestra importes sin asignarles automáticamente la moneda del asesor.
- Los nuevos pagos se registran en **Plan → Deudas**. El saldo de deuda se calcula en Supabase. El disponible mensual resta gastos, ahorros y pagos que carecen de un movimiento vinculado. Para pagos ya vinculados, el movimiento financiero cuenta en su propia fecha. Registra cada pago una sola vez para mantener el saldo correcto.
- Recibos en JPG, PNG o WebP, hasta 5 MB. Usa la tabla de recibos y el almacenamiento privado existente. El modo sin conexión guarda solo la interfaz pública.
- La sección **Reflexiones** usa el contenido bíblico y la preferencia de la cuenta. Los bloques compartidos contienen un catálogo de lecturas. El diario de notas personales queda pendiente de un almacenamiento privado específico.

## Prueba inicial

1. Accede por correo y abre **Resumen**. Confirma que reconozca la moneda de tu cuenta.
2. Guarda un gasto ficticio con categoría y tipo de gasto. Adjunta una imagen de prueba y vuelve a descargarla.
3. Registra un ahorro vinculado a una meta y comprueba que aparezca en el progreso.
4. Crea una deuda ficticia de 500 y registra un pago de 100. Confirma que la deuda quede en 400 y el disponible disminuya en 100 una sola vez.
5. Con una cuenta asesora activa de prueba, autoriza solo un módulo. Comprueba que los demás datos queden fuera de esa vista. Revoca el permiso y verifica que la cuenta compartida se cierre al volver a consultarla.
6. Antes de usar datos reales, prueba también la navegación y la instalación desde tu teléfono.

## Ejecutar las pruebas locales

`node --test tests/*.test.js`

`node tests/browser.js RUTA/playwright-core/index.mjs RUTA/AL/NAVEGADOR`

La prueba de navegador usa respuestas ficticias para Supabase. El bloque 8 revisa tablas, vistas y seguridad declarada. Los controles de acceso con distintas cuentas se verifican aparte en Supabase antes de usar datos reales.

