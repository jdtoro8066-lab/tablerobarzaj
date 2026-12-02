# Barzaj · El Octavo Nombre

## Abrir en Windows

Extrae todo el ZIP y abre `Barzaj.exe` dentro de la carpeta Barzaj. Mantén los demás archivos junto al ejecutable. Esta versión portátil está destinada a Windows de 64 bits (x64) y no está firmada. Windows puede mostrar una alerta para archivos descargados.

El tablero se guarda automáticamente en `%APPDATA%\barzaj-tablero`. El programa copia allí los originales importados. Conserva ese directorio para respaldar tu tablero y sus recursos.

## Tablero y capas

- Arrastra el fondo para recorrer el lienzo. Usa la rueda o los botones de la esquina para hacer zoom.
- Crea secciones y notas. Puedes mover cada tarjeta desde su título, y cambiar su tamaño desde la esquina inferior derecha.
- Selecciona una capa para editarla, ordenar su posición o descargar su archivo original. Selecciona una capa y usa **Eliminar capa** o **Supr** (desbloquéala primero si corresponde). Ctrl+Z deshace cambios en la sesión.
- Los PSB y PSD se conservan completos. Para verlos en el lienzo, exporta un PNG en tu editor y usa **Adjuntar vista previa**. Las capas del tablero se controlan de forma independiente de las capas internas de Photoshop.

## IA

Abre **IA**, elige un proveedor y configura la URL base, el modelo y, si corresponde, la clave API. La clave se usa durante la sesión. El chat usa una API compatible con chat completions. La cuota, el costo y la disponibilidad dependen del proveedor y del modelo. Para uso local necesitas un servidor local compatible en ejecución.

- **Enviar** comparte la instrucción y el estado textual del tablero con el proveedor. Las acciones sugeridas pasan por **Aplicar cambios**.
- **Analizar referencia** comparte la vista previa seleccionada con el modelo visual y escribe una instrucción de generación con la paleta, el estilo y los rasgos visibles.
- **Generar imagen** usa un endpoint compatible con images/generations que devuelva b64_json. Usa el texto del cuadro, incluidos los detalles del análisis cuando corresponda. El resultado puede variar entre modelos.
- **Generar con Flow** usa la extensión incluida y añade las imágenes al tablero.
- Puedes llevar una copia textual del tablero a ChatGPT con **Copiar tablero**, y pegar de vuelta un plan JSON con **Pegar acciones**.

## Generar imágenes con AI Horde

Abre **Imágenes**, escribe tu instrucción y pulsa **Generar gratis con AI Horde**. Tu texto se envía a una red de equipos voluntarios mediante la clave anónima pública. La solicitud puede quedar en cola y se puede cancelar desde el panel. Cuando termina, la imagen se añade como capa. Esta opción no usa la cuenta de Flow, y la red puede limitar las solicitudes anónimas.

## Conectar Google Flow

1. Abre `chrome://extensions` en Chrome o `edge://extensions` en Edge. Activa **Modo de desarrollador**, elige **Cargar descomprimida** y selecciona la carpeta `flow-extension` que viene junto a `Barzaj.exe`.
2. En ese navegador, inicia sesión en Google Flow y abre la página principal de un proyecto. Selecciona el modo **Imagen** con un modelo Nano Banana y deja vacío el cuadro de instrucciones. Usa el navegador en una ventana abierta durante la generación.
3. En Barzaj, abre **Imágenes → Conectar Flow**. En la pestaña del proyecto, abre la extensión y pulsa **Conectar este proyecto**. La extensión toma el código del portapapeles al pulsar el botón. Puedes usar el proyecto de la cuenta de Google que tengas abierta en esa pestaña.
4. En Barzaj, pulsa **Recibir imágenes de Flow** y espera el estado de proyecto conectado. Después escribe y genera normalmente en Flow. Las imágenes nuevas detectadas durante la generación aparecen como capas. Mantén el proyecto y Barzaj abiertos. También puedes enviar una orden desde Barzaj con **Generar con Flow**.

Para elegir la flecha desde la extensión, pulsa **Calibrar flecha** y arrastra la mira sobre **Generar**. Se guarda el nombre del botón y se reutiliza al recargar o cambiar de proyecto.

El código de conexión es local y no es la contraseña de Google. La extensión usa la sesión que ya tengas abierta en el navegador. Se aplica la configuración de imágenes del proyecto y los límites de tu cuenta. Barzaj incorpora la imagen que se muestra en la tarjeta de Flow. Si Flow cambia su interfaz o solicita una verificación, abre el proyecto para revisar el aviso.

## Código y versiones

En el código fuente, usa `npm install` y `npm start` para ejecutar Electron en desarrollo.

Sube el contenido del ZIP de código a la raíz de un repositorio de GitHub, incluida la carpeta .github. Desde Actions puedes ejecutar **Barzaj Windows** manualmente para obtener un ZIP de prueba. Para distribuir una actualización, cambia la versión en package.json, confirma los cambios y publica un Release con la etiqueta correspondiente (por ejemplo v0.2.0). El flujo adjunta el ZIP de Windows a ese Release.

La edición portátil para Windows busca y descarga nuevas versiones del repositorio oficial en segundo plano. Comprueba la integridad del ZIP y aplica la actualización al cerrar Barzaj. Abre el mismo `Barzaj.exe` para usar la nueva versión. El tablero se guarda fuera de la carpeta del programa. En la carpeta superior se conserva una copia de la instalación anterior para recuperación.

Para incluir la extensión de Flow en las actualizaciones, cárgala una vez desde la carpeta `flow-extension` que está junto a `Barzaj.exe`. Una extensión cargada desde otro ZIP conserva sus propios archivos.


## Mejorar imágenes con NextGenUp

Abre [NextGenUp para Windows](https://github.com/riponcm/nextgenUp/releases/latest) y déjalo abierto. En Barzaj, selecciona una imagen, abre **Imágenes → Mejorar con NextGenUp** y elige **Mejorar sin cambiar el tamaño** o **Ampliar 2×**. Barzaj envía la imagen al motor local de NextGenUp y añade el PNG resultante como una capa nueva junto a la original. Para los tramos unidos de Barzaj, revisa las juntas antes de reemplazar los originales.
