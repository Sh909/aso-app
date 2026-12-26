# Cómo se calculan las puntuaciones

Todas van de 0 a 100. Son estimaciones propias para comparar palabras entre sí; no predicen descargas ni posiciones. El código está en `packages/core/src/scoring.ts`.

## Popularidad estimada (≈)

Se mide cuántas letras hay que escribir para que la App Store sugiera la palabra. «gastos» aparece ya con «gas», señal de que se busca bastante.

`100 × 0,84^(letras − 1) × (1 − 0,02 × (puesto en la lista − 1))`, con mínimo 5.

- Penaliza las frases largas, que necesitan más letras.
- Si Apple nunca sugiere la palabra se muestra «sin señal». No significa que no se busque.
- No es la popularidad oficial de Apple Ads y no debe compararse con ella. No está calibrada con datos reales de búsquedas.

## Dificultad

Media de las diez primeras apps, en la que las primeras pesan más:

| Factor | Peso | Máximo |
|---|---|---|
| Valoraciones acumuladas (escala logarítmica) | 40 % | 1 millón |
| Usan la palabra en el nombre | 25 % | La frase exacta |
| Ritmo de valoraciones por día (logarítmica) | 20 % | Unas 300 al día |
| Nota media, si hay suficientes valoraciones | 10 % | 5 estrellas |
| Actualizadas en los últimos 90 días | 5 % | Todas |

Si hay menos de diez apps, baja en proporción.

## Oportunidad

`√(popularidad × (100 − dificultad))`. Se multiplica por 0,4 si ya estás entre los tres primeros. Sin popularidad no se calcula.

No mide si la palabra encaja con tu app: eso lo decides tú.

## Posible marca

Aviso cuando las palabras coinciden con el nombre o el vendedor de la primera app y casi ninguna otra app usa la primera de ellas. Es orientativo y puede fallar.
