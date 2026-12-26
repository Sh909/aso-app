import { type Lang, langOf } from "@aso/core";

const KEY = "aso-lang";
const stored = (): string | null => {
  try {
    return localStorage.getItem(KEY);
  } catch {
    return null; // Sin almacenamiento (navegación privada) se usa el idioma del navegador.
  }
};
const saved = stored();
let lang: Lang = saved === "es" || saved === "en" ? saved : langOf(navigator.language);
document.documentElement.lang = lang;

/** Texto en el idioma elegido. Llámalo al pintar, no al cargar el módulo: el idioma puede cambiar. */
export const t = (es: string, en: string): string => (lang === "en" ? en : es);
export const currentLang = (): Lang => lang;
export const dateLocale = (): string => (lang === "en" ? "en-US" : "es-ES");

export function setLang(next: Lang): void {
  lang = next;
  document.documentElement.lang = next;
  try {
    localStorage.setItem(KEY, next);
  } catch {
    // Vale solo hasta recargar.
  }
}
