# Reglas de recomendación

Son fijas: con los mismos datos, el resultado es siempre el mismo. Solo analizan la ficha que marcas como publicada. El código está en `packages/core/src/recommendations.ts` y `listing.ts`.

| Recomendación | Cuándo aparece |
|---|---|
| Llevar una palabra al nombre o al subtítulo | Puesto 11-30, oportunidad de 40 o más y no está completa entre los dos |
| Corregir la ficha | Se pasa del límite, falta el nombre, hay palabras de dos letras o menos, o una posible marca ajena |
| Aprovechar mejor la ficha | Palabras repetidas, espacios junto a las comas o espacio libre |
| Has caído | Las tres últimas mediciones son peores que la mediana de la semana anterior, al menos 5 puestos y un 30 % |
| Un competidor te adelanta | Hace una semana ibas por delante, entre los 50 primeros, y ahora no. Solo con apps que hayas añadido |
| Sustituir una palabra | Más de 30 días en la ficha y ninguna aparición en al menos 10 mediciones |
| Crear la ficha de un idioma | Hay palabras con oportunidad de 50 o más en un país sin ficha registrada |

## Supuestos

- Los límites y la prohibición de usar marcas ajenas son de la [documentación de Apple](https://developer.apple.com/help/app-store-connect/reference/app-information/platform-version-information). El campo de keywords se mide en bytes: una letra con acento ocupa dos.
- Que la búsqueda combine palabras de los tres campos, y que repetirlas no aporte, es práctica habitual en ASO. Apple no lo detalla.
- Al comparar se ignoran los acentos, pero no se unen singular y plural: «área» y «áreas» cuentan como palabras distintas.
- Los umbrales son criterio propio, no están ajustados con resultados reales.
