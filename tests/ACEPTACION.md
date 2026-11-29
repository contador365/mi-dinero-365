# Aceptación en Supabase de pruebas

Ejecuta estos pasos en un proyecto de pruebas aislado. Usa tres buzones que controles, un archivo sintético y ningún dato financiero real. Registra fecha, navegador y resultado de cada paso.

| Prueba | Acción | Resultado esperado |
|---|---|---|
| Migración | Ejecuta la migración y después `tests/rls.sql` desde SQL Editor. | Devuelve «Pruebas SQL completadas con datos ficticios». |
| OTP | Solicita código desde una cuenta nueva y otra existente. Introduce primero un código incorrecto y luego el correcto. Repite con un código vencido. | Llega el correo con el código. Solo el código vigente permite entrar. |
| Persistencia | Crea categoría, ingreso de 700, gasto de 100, presupuesto de 200, una meta y una reflexión. Sal de la app, inicia sesión y comprueba los registros. | La cuenta recupera los datos. El presupuesto usa 100. |
| Deuda | Crea una deuda de 500 y un pago de 120 con interés de 20 dentro del mismo mes. Edita el pago y vuelve a dejarlo en su valor original. | Ingresos 700, gastos con intereses 120, capital pagado 100, saldo del mes 480 y deuda pendiente 400. |
| Recibo | Adjunta un JPG/PNG de prueba al gasto. Descarga, reemplaza y descarga otra vez. Prueba otro usuario y una ventana sin sesión. | El titular recibe el archivo correcto. Los otros accesos quedan bloqueados. |
| Autorización | Desde la cuenta CPA, copia el UUID. El titular lo autoriza. Desde el CPA, abre la cuenta compartida. | Puede consultar movimientos y vistas financieras. Carece de permisos de escritura sobre esa cuenta y de lectura de recibos y reflexiones. |
| Revocación | Con la cuenta CPA abierta, revoca desde el titular. Intenta volver a cargar con la sesión de CPA que ya estaba abierta. | Las nuevas consultas dejan de devolver datos del titular. La vista se limpia al volver o al siguiente refresco. El tercero permanece aislado. |
| Sin conexión | Instala la app en iPhone/Android. Completa el flujo en línea, sal y vuelve a abrir sin conexión. Revisa Cache Storage desde las herramientas del navegador. | La interfaz de entrada abre. La caché solo contiene archivos públicos de la PWA. |
| Eliminación | Quita un recibo. Sube otro y elimina el movimiento. Revisa el bucket en el panel de pruebas. | Se elimina el objeto asociado. El gasto y el presupuesto se recalculan. |

Al finalizar, elimina las cuentas y archivos de prueba. Registra los resultados de OTP, Storage HTTP, instalación y Pages antes de habilitar el uso con datos reales.

