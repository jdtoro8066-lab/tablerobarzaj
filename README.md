# Barzaj · El Octavo Nombre

## Abrir en Windows

Extrae todo el ZIP y abre `Barzaj.exe` dentro de la carpeta Barzaj. Mantén los demás archivos junto al ejecutable. Esta versión portátil está destinada a Windows de 64 bits (x64) y no está firmada. Windows puede mostrar una alerta para archivos descargados.

El tablero se guarda automáticamente en `%APPDATA%\barzaj-tablero`. El programa copia allí los originales importados. Conserva ese directorio para respaldar tu tablero y sus recursos.

## Tablero y capas

- Arrastra el fondo para recorrer el lienzo. Usa la rueda o los botones de la esquina para hacer zoom.
- Crea secciones y notas. Puedes mover cada tarjeta desde su título, y cambiar su tamaño desde la esquina inferior derecha.
- Selecciona una capa para editarla, ordenar su posición o descargar su archivo original. Ctrl+Z deshace cambios en la sesión.
- Los PSB y PSD se conservan completos. Para verlos en el lienzo, exporta un PNG en tu editor y usa **Adjuntar vista previa**. Las capas del tablero se controlan de forma independiente de las capas internas de Photoshop.

## IA

Abre **IA**, elige un proveedor y configura la URL base, el modelo y, si corresponde, la clave API. La clave se usa durante la sesión. El chat usa una API compatible con chat completions. La cuota, el costo y la disponibilidad dependen del proveedor y del modelo. Para uso local necesitas un servidor local compatible en ejecución.

- **Enviar** comparte la instrucción y el estado textual del tablero con el proveedor. Las acciones sugeridas pasan por **Aplicar cambios**.
- **Analizar referencia** comparte la vista previa seleccionada con el modelo visual y escribe una instrucción de generación con la paleta, el estilo y los rasgos visibles.
- **Generar imagen** usa un endpoint compatible con images/generations que devuelva b64_json. Usa el texto del cuadro, incluidos los detalles del análisis cuando corresponda. El resultado puede variar entre modelos.
- **Google Flow** abre el servicio externo. Descarga allí tu resultado y usa **Importar archivo** para incorporarlo.
- Puedes llevar una copia textual del tablero a ChatGPT con **Copiar tablero**, y pegar de vuelta un plan JSON con **Pegar acciones**.

## Código y versiones

En el código fuente, usa `npm install` y `npm start` para ejecutar Electron en desarrollo.

Sube el contenido del ZIP de código a la raíz de un repositorio de GitHub, incluida la carpeta .github. Desde Actions puedes ejecutar **Barzaj Windows** manualmente para obtener un ZIP de prueba. Para distribuir una actualización, cambia la versión en package.json, confirma los cambios y publica un Release con la etiqueta correspondiente (por ejemplo v0.2.0). El flujo adjunta el ZIP de Windows a ese Release.

Desde Barzaj, **Buscar actualizaciones** consulta los Releases de un repositorio público con el formato usuario/repositorio. Si hay una versión posterior, abre su página de descarga. Extrae la versión nueva en su propia carpeta y ábrela. La información del tablero se guarda por separado.
