# Cómo se mide el efecto de un cambio

La comprobación diaria guarda la ficha pública de cada app en su país y en los países de las palabras que sigue. Si algo difiere de la última versión guardada, lo registra. El campo de keywords es privado: sus cambios se toman de las fichas que marcas como publicadas en «Mejorar».

Para cada palabra que ya seguías en ese país:

- **Antes:** mediana de los puestos en los 7 días que terminan el último día en que se vio la versión anterior. Hacen falta al menos 2 mediciones.
- **Después:** mediana de los 3 días que terminan al cumplirse 7, 14 y 28 días.
- **Visibilidad (0-100):** suma de `1 / log2(puesto + 1)` por palabra, ponderada por popularidad. Es 0 a partir del puesto 101. Una palabra sin popularidad conocida pesa 20.
- **Relación con el cambio:** indica si el cambio añadió o quitó alguna de sus palabras.

## Qué no demuestra

Las posiciones también cambian por competidores, valoraciones, descargas, temporada o ajustes de Apple. Un resultado es más creíble si se mueven las palabras relacionadas y no las demás, y si no hubo otros cambios cerca; la app avisa cuando los hubo.
