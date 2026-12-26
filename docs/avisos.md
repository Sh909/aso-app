# Cuándo salta cada aviso

Se buscan novedades al terminar cada comprobación. En macOS, la tarea diaria muestra además una notificación con los nuevos. El código está en `packages/core/src/alerts.ts`.

| Aviso | Cuándo |
|---|---|
| Entras entre las diez primeras | Las dos últimas mediciones están entre las diez primeras y mejoran en 3 puestos o más el habitual de las dos semanas anteriores, que estaba fuera |
| Sales de las diez primeras | Lo mismo, al revés |
| Caída | Las tres últimas mediciones son peores que la mediana de la semana anterior, al menos 5 puestos y un 30 % |
| Reseñas malas | Han llegado reseñas de 1 o 2 estrellas escritas en la última semana. La primera consulta de cada país no avisa |
| Un competidor cambia su ficha | Cualquier cambio visible, salvo que solo suba de versión |
| Apple no responde | Todas las consultas de hoy han fallado y ayer tampoco hubo ningún dato |

- Los tres primeros y las reseñas son para tus apps; el cambio de ficha, para las marcadas como «Es de un competidor».
- El mismo asunto no se repite en 14 días.
- Los umbrales son criterio propio, no están ajustados con resultados reales.

## Reseñas

Salen del RSS público de Apple. No se guarda quién las escribió. Los temas son palabras o frases de hasta tres palabras que aparecen en al menos tres reseñas de un grupo (malas: 1-2 estrellas; buenas: 4-5) y al menos el doble que en el otro. Se cuentan palabras, no significados: «no se cierra» y «se cierra» suman igual.
