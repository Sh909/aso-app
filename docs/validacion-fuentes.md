# Validación de las fuentes de posiciones

Fecha: 26-12-2026. 30 palabras por país, una sola medición por palabra. Se repite con `npm run validate`.

Se compara el top 10 de cada fuente con el de la web de la App Store (`apps.apple.com/<país>/iphone/search`).

| País | App Store (`MZStore`): orden idéntico | iTunes Search API: orden idéntico | Resultados por búsqueda (App Store / iTunes) |
|---|---|---|---|
| España | 30 de 30 | 21 de 30 | 240 / 182 |
| EE. UU. | 28 de 30 | 0 de 30 | 249 / 189 |
| México | 29 de 30 | 0 de 30 | 249 / 186 |

**Decisión:** `MZStore` es la fuente principal. La iTunes Search API queda como respaldo y nunca se mezcla en gráficas ni en cambios.

Las tres diferencias fueron «podcast» y «plants» en EE. UU. y «plants» en México, con 8 o 9 apps en común. No se ha investigado la causa.

**Límites:** la web solo enseña unos 12 puestos, así que del 13 en adelante no hay contraste. Tampoco se ha comparado con un iPhone real, donde además pueden aparecer anuncios.
