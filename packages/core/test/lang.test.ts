import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "vitest";
import { addDays, buildBrief, langOf, lintListing, recommend, translateMessage } from "../src/index.ts";

const SPANISH = /[áéíóúñ¿¡«»]|\b(el|la|los|las|de|que|en|por|una|puesto|ficha)\b/i;
const root = join(import.meta.dirname, "../../..");

test("todos los mensajes del servidor tienen traducción", () => {
  // Los errores de tools.ts los lee el asistente, no la persona: van en inglés.
  const files = ["packages/apple/src", "apps/server/src"].flatMap((dir) => readdirSync(join(root, dir)).filter((name) => name.endsWith(".ts") && name !== "tools.ts").map((name) => join(root, dir, name)));
  const pattern = /(?:fail\(\d+, |new Error\(|super\(|error: |message: |progress\.message = )(?:"([^"]+)"|`((?:[^`$]|\$\{[^}]*\})+)`)/g;
  const messages = files.flatMap((file) => [...readFileSync(file, "utf8").matchAll(pattern)].map((match) => match[1] ?? match[2]!.replace(/\$\{[^}]*\}/g, "XX")));
  expect(messages.length).toBeGreaterThan(40);
  expect(messages.filter((text) => translateMessage(text, "en") === text)).toEqual([]);
});

test("traduce mensajes con datos y mensajes encadenados", () => {
  expect(translateMessage("Comprobación detenida: itunes.apple.com está en pausa por límite de peticiones hasta las 9:05:00", "en"))
    .toBe("Check stopped: itunes.apple.com is paused by the request limit until 9:05:00");
  expect(translateMessage("La App Store devolvió una lista vacía; respaldo: itunes.apple.com respondió HTTP 503", "en"))
    .toBe("The App Store returned an empty list; backup: itunes.apple.com returned HTTP 503");
  expect(translateMessage("Ruta no encontrada", "es")).toBe("Ruta no encontrada");
  expect(translateMessage("fetch failed", "en")).toBe("fetch failed");
});

test("elige el idioma según el del navegador", () => {
  expect(["es", "es-MX", "en-US", "fr", "est"].map(langOf)).toEqual(["es", "es", "en", "en", "en"]);
});

test("la revisión, las recomendaciones y el encargo salen enteros en inglés", () => {
  const listing = { title: "Moneta Budget", subtitle: "Budget", keywords: "ab, money,rival app" };
  const issues = lintListing(listing, ["rival app"], "en");
  expect(new Set(issues.map((issue) => issue.code))).toEqual(new Set(["unused", "repeated", "spaces", "too-short", "brand"]));
  const long = lintListing({ title: "", subtitle: "x".repeat(31), keywords: null }, [], "en");
  expect(long.map((issue) => issue.code)).toEqual(["no-title", "too-long"]);

  const today = "2026-12-26";
  const days = (from: number, to: number, position: (ago: number) => number | null) =>
    Array.from({ length: from - to + 1 }, (_, i) => ({ day: addDays(today, -(from - i)), position: position(from - i), depth: 200 }));
  const facts = {
    today, live: { "en-US": { listing, since: "2026-10-01" } },
    rivals: [{ id: 2, name: "Other", history: () => days(12, 0, (ago) => (ago > 5 ? 60 : 3)) }],
    keywords: [
      { term: "expense tracker", country: "us", history: days(14, 0, (ago) => (ago > 4 ? 12 : 25)), opportunity: 60, brand: false },
      { term: "money", country: "us", history: days(30, 0, () => null), opportunity: 20, brand: false },
      { term: "budget app", country: "gb", history: days(3, 0, () => 5), opportunity: 70, brand: false },
    ],
  };
  const advice = recommend(facts, "en");
  expect(new Set(advice.map((item) => item.rule))).toEqual(new Set(["promote", "drop", "overtaken", "replace", "fix-listing", "localize"]));
  // Las descartadas se recuerdan por su clave: no puede depender del idioma.
  expect(advice.map((item) => item.key)).toEqual(recommend(facts, "es").map((item) => item.key));

  const brief = buildBrief({ app: "Moneta", language: "English", listing, keywords: [{ term: "money", opportunity: null, brand: false, position: null }] }, "en");
  for (const text of [...issues, ...long].map((issue) => issue.text).concat(advice.flatMap((item) => [item.title, item.detail]), brief.replace("(á, ñ, ü take 2)", ""))) expect(text).not.toMatch(SPANISH);
});
