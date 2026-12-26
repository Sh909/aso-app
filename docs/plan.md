# Plan: herramienta de ASO para la App Store

Fecha: 26-12-2026. Estado: fases 1 a 5 construidas y publicadas en la versión 0.2.0. Faltan las métricas de App Store Connect, y probar el envío de borradores con una cuenta real: ambas cosas necesitan una clave; la popularidad es estimada hasta conectar Apple Ads. Fase 0 pendiente solo del contraste con un iPhone. Proyecto personal, de código abierto con licencia MIT.

## 1. Qué vamos a construir

Una aplicación local (se ejecuta en el propio ordenador y se abre en el navegador) que cierra este ciclo:

1. **Rastrear**: posición diaria de tus apps por palabra clave y país.
2. **Ver**: historial, competidores, valoraciones y reseñas.
3. **Mejorar**: qué palabras atacar y qué título, subtítulo y campo de keywords usar.
4. **Medir**: qué pasó con las posiciones tras cada cambio.

Casi todos los proyectos analizados hacen bien el punto 1. El valor diferencial está en unir el 3 y el 4: una recomendación concreta y la comprobación posterior de si funcionó.

## 2. Qué hay en GitHub

Se revisaron los resultados de 8 búsquedas y se clonaron 14 proyectos. En los marcados con ● se leyeron partes del código; en el resto, README, licencia y servicios de Apple que usan. Las estrellas son de la fecha del plan.

| Proyecto | ★ | Licencia | Tecnología | Qué aporta como referencia |
|---|---|---|---|---|
| [aso-tracker](https://github.com/dsm5e/aso-tracker) ● | 152 | MIT | TypeScript | Límite de peticiones adaptativo; refresco nocturno que prioriza lo importante |
| [ranklark](https://github.com/hmqiwtCode/ranklark) ● | 2 | MIT | TypeScript | Fórmulas simples y explicadas; subtítulo de cualquier app; visibilidad y oportunidad |
| [aso-cli](https://github.com/hristo2612/aso-cli) ● | 20 | MIT | JavaScript | Detección de marcas ajenas; revisión de metadatos; skills para agentes |
| [App-Store-Optimization-CLI](https://github.com/semihcihan/App-Store-Optimization-CLI) ● | 153 | MIT | TypeScript | Dificultad que considera el ritmo de valoraciones, no solo el total |
| [OpenASO](https://github.com/hubab1/OpenASO) | 205 | MIT | Swift | Uso de la API oficial de Apple Ads; herramientas MCP |
| [Local-ASO](https://github.com/GabrielRw/Local-ASO) | 2 | MIT | Python | Auditoría por país; exportación a fastlane |
| [keywordista](https://github.com/bootuz/keywordista) | 33 | Apache 2.0 | Swift + Svelte | Avisos de entrada y salida en los rankings de categoría |
| [aso](https://github.com/facundoolano/aso) y [app-store-scraper](https://github.com/facundoolano/app-store-scraper) | 881 / 1460 | MIT | JavaScript | Referencia histórica; `aso` no se actualiza desde 2023 |
| [aso-workbench](https://github.com/mustafakendiguzel/aso-workbench) ● | 122 | MIT + Commons Clause | Swift | *Solo ideas*: cada número indica su origen; «no encontrada» ≠ «puesto 201» |
| [asobeast](https://github.com/AsoBeast/asobeast) ● | 287 | AGPL 3.0 | TypeScript | *Solo ideas*: recomendaciones por reglas fijas; impacto a 7, 14 y 28 días |
| [respectaso](https://github.com/respectlytics/respectaso) ● | 562 | AGPL 3.0 | Python | *Solo ideas*: dificultad separada para top 5, 10 y 20 |
| [app-agent](https://github.com/ngo275/app-agent) | 188 | AGPL 3.0 | TypeScript | *Solo ideas*: publicación en App Store Connect |
| [appdoctor](https://github.com/appdoctor-dev/appdoctor) | 2 | AGPL 3.0 | Rust | *Solo ideas* |

**Licencias.** De los MIT y Apache se puede reutilizar código conservando su aviso. De los AGPL y Commons Clause no se copia código, porque sus condiciones no son compatibles con publicar este proyecto como MIT.

**¿Por qué no usar uno ya hecho?** Para seguir solo posiciones, OpenASO o aso-tracker ya sirven. Este proyecto busca el ciclo completo: investigar, cambiar la ficha y medir el resultado.

## 3. De dónde salen los datos

Los cinco servicios públicos se probaron el 26-12-2026 y todos respondieron sin clave.

| Dato | Fuente | Clave | Notas |
|---|---|---|---|
| Posiciones (hasta unas 250) | Búsqueda interna de la App Store (`MZStore`) | No | **Fuente principal.** No documentada |
| Posiciones (hasta 200) | iTunes Search API | No | Oficial; respaldo |
| Primeros 11-13 puestos | Página web de la App Store | No | Para contrastar |
| Sugerencias de búsqueda | Autocompletado (`MZSearchHints`) | No | No documentada |
| Reseñas | RSS de iTunes | No | 50 por página |
| Popularidad 1-100 | Apple Ads Platform API | Sí | Oficial |
| Impresiones, visitas y descargas | App Store Connect, Analytics Reports | Sí | Solo tus apps |
| Leer y editar metadatos | App Store Connect API | Sí | Solo tus apps |

### Lo que limita el diseño

- **Las fuentes no dan el mismo orden.** En 90 búsquedas (España, EE. UU. y México), el top 10 de `MZStore` fue idéntico al de la web en 87; el de la iTunes Search API, en 21, todas en España. Detalle en [validacion-fuentes.md](validacion-fuentes.md). Cada posición guarda su fuente y nunca se mezclan en una misma gráfica.
- **Velocidad.** Apple documenta unas 20 llamadas por minuto para su Search API. Con ese ritmo, 100 palabras en 3 países son 300 consultas, unos 15 minutos al día.
- **La popularidad oficial es parcial.** Apple publica los términos más buscados de cada categoría y país; según el código de respectaso, unos 500 por categoría. Para el resto mostraremos una estimación marcada como tal.
- **API de Apple Ads.** Usaremos la nueva Platform API. [Mobile Action](https://www.mobileaction.co/glossary/what-is-the-apple-ads-platform-api/) afirma que la anterior se apaga el 26-01-2027; no está confirmado con Apple. Evitamos también el método de varios proyectos de reutilizar las cookies de tu sesión de Apple Ads: caducan y ponen en riesgo tu cuenta.
- **Servicios no documentados.** Pueden cambiar sin aviso. Cada fuente irá en un módulo intercambiable. Antes de cualquier uso comercial hay que revisar las condiciones de Apple.

## 4. Tecnología

**TypeScript de principio a fin, aplicación web local.**

| Pieza | Elección | Motivo |
|---|---|---|
| Servidor | Node + Hono | Ligero y sin compilar el servidor |
| Base de datos | SQLite (`node:sqlite`) | Un archivo; sin instalar nada |
| Interfaz | React + Vite | Adecuado para tablas y gráficas |
| Tarea diaria | `launchd` de macOS | Funciona sin tener la app abierta |
| IA (opcional) | Claude mediante servidor MCP | Lo usas desde Claude Code; la app funciona sin IA |
| Pruebas | Vitest con respuestas de Apple grabadas | No dependen de la red |

Se descarta Swift nativo para empezar: obligaría a tener Xcode completo, y los proyectos MIT más aprovechables están en TypeScript y JavaScript. Más adelante se puede empaquetar como app de Mac.

```
apps/server      API, tarea diaria, servidor MCP
apps/web         interfaz
packages/core    fórmulas y reglas (sin red ni base de datos)
packages/apple   una fuente de datos por módulo + control de velocidad
```

### Datos principales

- `apps`: propias y competidoras.
- `keywords`: término + país + dispositivo, con etiquetas.
- `searches`: cada consulta, con fecha, fuente, estado y la lista completa de resultados. De ahí se calcula la posición de cualquier app.
- `popularity`: valor, origen (`apple` o `estimado`) y periodo.
- `listings`: versiones de título, subtítulo, keywords y capturas.
- `changes`: qué cambió y cuándo.
- `ratings`, `reviews`, `recommendations`.

Una sola búsqueda guarda la lista completa, así que añadir competidores no cuesta más peticiones.

## 5. Cómo se calculan las puntuaciones

Todas de 0 a 100, con su desglose visible.

- **Dificultad**: fuerza del top 10 según número y ritmo de valoraciones, cuántas llevan el término en el título, antigüedad y nota media.
- **Oportunidad**: mucha popularidad y poca dificultad; baja si ya estás en el top 3.
- **Relevancia**: la confirmas tú o la propone la IA. Sin ella, las otras dos llevan a palabras que no convierten.
- **Visibilidad**: suma de tus posiciones ponderada por popularidad. Es la cifra para seguir la evolución.

Son estimaciones para ordenar prioridades. No predicen descargas.

### Reglas de recomendación (primera versión)

1. Palabra en los puestos 11-30 con buena oportunidad que no está en el título ni en el subtítulo.
2. Palabra repetida entre título, subtítulo y campo de keywords (espacio perdido).
3. Campo de keywords con caracteres sin usar.
4. Caída brusca de posición mantenida varios días.
5. Un competidor te adelanta en una palabra importante.
6. Palabra sin posición tras 30 días en los metadatos: sustituirla.
7. País con popularidad y poca competencia sin localizar.
8. Marca ajena en tus keywords: riesgo de rechazo.

Las reglas son fijas y comprobables. La IA redacta propuestas y explica, pero no decide qué es prioritario.

## 6. Fases

Cada fase termina con algo utilizable.

### Fase 0. Validar los datos (falta el contraste con un iPhone)
Comparar las fuentes con 30 palabras en 3 países y contrastar una muestra con un iPhone.
**Hecho cuando:** sabemos qué fuente refleja mejor la App Store real en España.

### Fase 1. Rastrear (construida; falta la prueba de 7 días)
Añadir apps por enlace, palabras y países; búsqueda con control de velocidad; historial; tarea diaria; tabla con cambios a 1, 7 y 30 días; exportar CSV.
**Hecho cuando:** funciona 7 días seguidos sola y un fallo de red nunca aparece como caída de posición.

### Fase 2. Investigar (construida, con popularidad estimada)
Sugerencias de palabras, dificultad, oportunidad, popularidad (Apple o estimada), detección de marcas, competidores y palabras que ellos tienen y tú no.
**Hecho cuando:** de una palabra inicial sale una lista ordenada y explicada.

### Fase 3. Mejorar (construida; la IA se usa copiando un encargo)
Editor de título (30 caracteres), subtítulo (30 caracteres) y keywords (100 bytes, según la [documentación de Apple](https://developer.apple.com/help/app-store-connect/reference/app-information/platform-version-information)) con contador, cobertura y duplicados; auditoría de la ficha; las 8 reglas; propuestas con IA por idioma.
**Hecho cuando:** genera una ficha completa y válida para una de tus apps.

### Fase 4. Medir (construida; faltan las métricas de App Store Connect)
Detección automática de cambios en fichas, marcas en las gráficas, comparación antes/después a 7, 14 y 28 días, métricas de App Store Connect.
**Hecho cuando:** cada cambio tiene su informe, con aviso de que coincidir en el tiempo no demuestra la causa.

### Fase 5. Publicar y ampliar (construida; el envío a App Store Connect, sin probar con una cuenta real)
Enviar borradores a App Store Connect con tu confirmación y sin mandar a revisión; servidor MCP; alertas; análisis de reseñas.

**Fuera por ahora:** Google Play, varios usuarios, versión en la nube, generador de capturas, gestión de campañas de Apple Ads.

## 7. Riesgos

| Riesgo | Respuesta |
|---|---|
| Apple cambia o cierra un servicio no documentado | Módulos intercambiables, respaldo oficial y comprobación diaria con una palabra de control |
| Bloqueo temporal por exceso de peticiones | Empezar a 20 por minuto; ante un 403 o 429, reducir a la mitad y pausar 5 minutos |
| Mac apagado a la hora prevista | Recuperar al encender; los días perdidos quedan como hueco, no se inventan |
| Claves de Apple expuestas | Guardarlas en el Llavero de macOS; servidor accesible solo desde tu Mac |
| Teorías de ASO sin confirmar | Marcarlas como hipótesis. Ejemplo: [AppTweak](https://www.apptweak.com/en/aso-blog/app-store-ranking-factors) no ve prueba concluyente de que Apple indexe el texto de las capturas |

## 8. Decisiones

- **Tomada:** uso personal, código abierto con licencia MIT. No se copia código de los proyectos AGPL ni Commons Clause.
- **Pendiente:** conexión con Apple Ads, para la popularidad oficial, y con App Store Connect, para las métricas de la fase 4.

## 9. Por dónde seguir

1. Probar el envío a App Store Connect con una cuenta real, empezando por un cambio pequeño. Si va bien, quitar el aviso de los README; si falla, corregirlo en una 0.2.1.
2. Probar el servidor MCP dentro de Claude Code.
3. Dejar la tarea diaria siete días seguidos (`npm run schedule:install`) y contrastar una muestra de posiciones con un iPhone. Con eso se cierran las fases 0 y 1.
4. Revisar el informe de cambios y los umbrales de los avisos con historial real: hasta ahora solo se han visto con datos simulados.
5. Métricas de App Store Connect (impresiones y descargas). Necesitan una clave con rol Admin.
6. Popularidad oficial con Apple Ads. Necesita una cuenta.
