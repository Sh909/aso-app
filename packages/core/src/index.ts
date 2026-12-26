/** Resultado de una comprobación de una palabra en un día concreto. */
export interface DayCheck {
  /** Fecha local, AAAA-MM-DD. */
  day: string;
  /** Puesto (1 = primero) o null si la app no está entre los resultados. */
  position: number | null;
  /** Cuántas apps devolvió la búsqueda. */
  depth: number;
}

export type Change =
  | { kind: "none" }
  | { kind: "moved"; places: number }
  | { kind: "entered"; to: number }
  | { kind: "left"; from: number }
  | { kind: "absent" };

/** Texto comparable: sin espacios sobrantes y en minúsculas. Conserva los acentos: cambian la búsqueda. */
export const normalizeTerm = (term: string): string => term.normalize("NFC").trim().replace(/\s+/g, " ").toLowerCase();

/** Separa por comas o líneas y elimina duplicados. */
export const parseTerms = (text: string): string[] => [...new Set(text.split(/[,\n;]/).map(normalizeTerm).filter(Boolean))];

export const localDay = (date: Date): string =>
  `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;

export function addDays(day: string, amount: number): string {
  const date = new Date(`${day}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + amount);
  return date.toISOString().slice(0, 10);
}

/**
 * Cambio frente a hace `days` días. Si ese día no hay dato usa uno anterior cercano;
 * si tampoco existe, no inventa la comparación.
 * `checks` debe ir en orden de fecha y contener solo comprobaciones válidas de la misma fuente.
 */
export function changeSince(checks: readonly DayCheck[], days: number): Change {
  const latest = checks.at(-1);
  if (!latest) return { kind: "none" };
  const target = addDays(latest.day, -days);
  const oldest = addDays(target, -Math.floor(days / 3));
  const past = checks.findLast((check) => check.day <= target && check.day >= oldest);
  if (!past) return { kind: "none" };
  if (latest.position === null) return past.position === null ? { kind: "absent" } : { kind: "left", from: past.position };
  if (past.position === null) return { kind: "entered", to: latest.position };
  return { kind: "moved", places: past.position - latest.position };
}

/** Celda CSV segura: entrecomilla y evita que una hoja de cálculo ejecute el texto como fórmula. */
export function csvCell(value: string | number | null): string {
  if (value === null) return "";
  if (typeof value === "number") return String(value);
  const text = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
  return /[",\n\r]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
}
export * from "./lang.ts";
export * from "./scoring.ts";
export * from "./locales.ts";
export * from "./listing.ts";
export * from "./recommendations.ts";
export * from "./impact.ts";
export * from "./reviews.ts";
export * from "./alerts.ts";
