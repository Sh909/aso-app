/** Idiomas de ficha de App Store Connect y la tienda principal de cada uno. */
export const LOCALES: Record<string, string> = {
  "ar-SA": "sa", ca: "es", cs: "cz", da: "dk", "de-DE": "de", el: "gr", "en-AU": "au", "en-CA": "ca", "en-GB": "gb", "en-US": "us",
  "es-ES": "es", "es-MX": "mx", fi: "fi", "fr-CA": "ca", "fr-FR": "fr", he: "il", hi: "in", hr: "hr", hu: "hu", id: "id", it: "it",
  ja: "jp", ko: "kr", ms: "my", "nl-NL": "nl", no: "no", pl: "pl", "pt-BR": "br", "pt-PT": "pt", ro: "ro", ru: "ru", sk: "sk",
  sv: "se", th: "th", tr: "tr", uk: "ua", vi: "vn", "zh-Hans": "cn", "zh-Hant": "tw",
};

const SHARED: Record<string, string> = {
  ...Object.fromEntries("ar bo cl co cr do ec gt hn ni pa pe py sv uy ve".split(" ").map((country) => [country, "es-MX"])),
  ...Object.fromEntries("ie in nz sg za ph".split(" ").map((country) => [country, "en-GB"])),
  at: "de-DE", ch: "de-DE", cy: "el", hk: "zh-Hant", ca: "en-CA", es: "es-ES",
};

/** Idioma principal de la ficha que se ve en un país, o null si Apple usa el idioma por defecto de la app. */
export function localeOf(country: string): string | null {
  return SHARED[country] ?? Object.keys(LOCALES).find((locale) => LOCALES[locale] === country) ?? null;
}
