# ASO App

[English](README.md) · **Español**

Herramienta local y gratuita para seguir y mejorar la visibilidad de apps en la App Store. Se ejecuta en tu Mac: sin cuentas, sin servidor externo y sin telemetría.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/es/tracking-dark.png">
  <img src="docs/images/es/tracking.png" alt="Pantalla de seguimiento: tabla de palabras con su puesto y gráfica de posición con la fecha de un cambio de nombre marcada">
</picture>

<sub>Las capturas son de `npm run demo`: las apps, los puestos y las valoraciones son inventados.</sub>

La interfaz está en español e inglés: sigue el idioma del navegador y se cambia al pie de la barra lateral. Lo pendiente está en el [plan](docs/plan.md).

## Qué hace

- Sigue el puesto de tus apps, o de un competidor, por palabra clave y país en la búsqueda de iPhone.
- Muestra el cambio a 1, 7 y 30 días y una gráfica de hasta 90 días.
- Enseña las diez primeras apps de cada búsqueda.
- **Investiga palabras:** a partir de una, encuentra hasta 20 variantes y las ordena por oportunidad, con popularidad estimada y dificultad explicada.
- **Mejora la ficha:** editor de nombre, subtítulo y keywords por idioma, con límites reales, repeticiones y palabras cubiertas; propone el campo de keywords y recomienda qué hacer con [reglas fijas](docs/recomendaciones.md).
- **Mide cada cambio:** detecta a diario cambios de nombre, subtítulo, descripción, icono, capturas, precio y versión, tuyos o de competidores, y [compara las posiciones](docs/impacto.md) a los 7, 14 y 28 días.
- **Compara con competidores:** en qué palabras van por delante de ti.
- **Lee tus reseñas:** nota por periodo y versión, y lo que se repite en las malas y en las buenas.
- **Avisa** de caídas mantenidas, entradas y salidas de las diez primeras, reseñas malas y cambios de ficha de competidores. [Cuándo salta cada aviso](docs/avisos.md).
- **Se conecta con Claude** mediante un servidor MCP.
- **Envía borradores a App Store Connect**, siempre con tu confirmación y sin mandar nada a revisión.
- Se actualiza sola cada día y exporta el historial a CSV.

## Uso

Necesita Node.js 24 o posterior.

```bash
npm install
npm start
```

Abre <http://localhost:4600>, pega el enlace de una app y añade palabras clave.

### Probarla sin configurar nada

```bash
npm run demo
```

Abre <http://localhost:4601> con apps y datos inventados. No se conecta a Apple ni toca tus datos.

### Actualización diaria (macOS)

```bash
npm run schedule:install   # comprueba a las 9, 13, 18 y 22 h
npm run schedule:remove
```

Cada ejecución solo consulta lo que aún falte ese día, así que se recupera de un fallo de red o de tener el Mac apagado. El registro queda en `data/daily.log`. En otros sistemas, programa `npm run check`.

### Usarla desde Claude

Desde la carpeta del proyecto:

```bash
claude mcp add aso-app -- node "$PWD/apps/server/src/mcp.ts"
```

Claude puede leer posiciones, reseñas y recomendaciones, comprobar una ficha con los límites de Apple, guardar borradores y añadir palabras. Trabaja con la base local: no consulta a Apple ni toca App Store Connect. Lo que lea, incluidas las reseñas, se envía a Anthropic como el resto de la conversación.

### Conectar App Store Connect (opcional)

Crea una clave de equipo con el rol **Gestor de apps** en Usuarios y acceso → Integraciones, y ejecuta:

```bash
npm run asc:connect -- AuthKey_XXXXXXXXXX.p8 ISSUER_ID   # npm run asc:remove la borra
```

La clave se guarda en el Llavero de macOS. En otros sistemas, usa las variables `ASC_KEY_ID`, `ASC_ISSUER_ID` y `ASC_KEY_FILE`. Después, en «Mejorar» puedes traer tu ficha publicada, con sus keywords, compararla y enviar los cambios a la versión en preparación.

**Aviso:** el envío sigue la especificación oficial de Apple, pero solo se ha probado con un servidor simulado, no con una cuenta real. Comprueba el resultado en App Store Connect.

## Cómo leer los datos

- **Fuera de los N**: la app no estaba entre los N resultados devueltos. No significa «puesto N + 1».
- **—**: no hay un dato cercano con el que comparar.
- **respaldo**: la fuente principal falló y se usó la iTunes Search API, que ordena distinto. No entra en los cambios ni en la gráfica.
- **⚠ falló**: el último intento dio error. Se conserva el dato anterior.
- **≈**: popularidad estimada con el autocompletado, no la oficial de Apple. [Cómo se calcula cada puntuación](docs/puntuaciones.md).
- **sin señal**: Apple no sugiere esa palabra, así que no se estima.
- Los huecos de la gráfica son días sin medir o fuera de los resultados.

Los datos se guardan en `data/aso.sqlite`. La variable `ASO_DB` permite usar otra ruta y `PORT`, otro puerto.

## Limitaciones

- La fuente principal es la búsqueda interna de la App Store, que **Apple no documenta** y puede cambiar sin aviso. Revisa las condiciones de Apple antes de darle un uso comercial.
- Se hacen como máximo 20 consultas por minuto a cada servidor: 100 palabras en 3 países tardan unos 15 minutos.
- Solo mide iPhone.
- No envía nada a revisión: eso lo haces tú en App Store Connect.
- Guarda hasta las 200 reseñas más recientes de cada país, y las que lleguen después.

## Desarrollo

```bash
npm run dev        # servidor con recarga
npm run dev:web    # interfaz con recarga
npm test
npm run typecheck
npm run validate   # compara las fuentes de Apple (unos 5 minutos)
```

## Licencia

[MIT](LICENSE). Avisos de terceros en [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md). Proyecto independiente, sin relación con Apple.
