import { describe, expect, it } from "vitest";
import { type DayCheck, type Facts, LOCALES, type Listing, addDays, buildBrief, coverageOf, lintListing, localeOf, recommend, sizeOf, suggestKeywords } from "../src/index.ts";

const FULL = "presupuesto,factura,recibo,sueldo,cuenta,banco,tarjeta,inversion,hucha,economia,pareja,viajes";
const listing = (over: Partial<Listing> = {}): Listing => ({ title: "Monefy: Control de gastos", subtitle: "Ahorra dinero cada día del mes", keywords: null, ...over });
const codes = (value: Listing, brands?: string[]) => lintListing(value, brands).map((issue) => `${issue.field}:${issue.code}`);

it("las keywords se miden en bytes y lo demás en caracteres", () => {
  expect(sizeOf("keywords", "año,día")).toBe(9);
  expect(sizeOf("title", "año 👍")).toBe(5);
});

describe("lintListing", () => {
  it("acepta una ficha correcta", () => {
    expect(lintListing(listing({ keywords: FULL }))).toEqual([]);
  });
  it("detecta excesos, repeticiones, espacios, palabras cortas y espacio libre", () => {
    expect(codes(listing({ keywords: "ñ".repeat(51) }))).toEqual(["keywords:too-long"]);
    expect(codes(listing({ keywords: "gastos, tv" }))).toEqual(["keywords:too-short", "keywords:unused", "keywords:repeated", "keywords:spaces"]);
    expect(codes(listing({ title: "" }))).toContain("title:no-title");
    expect(codes(listing({ title: "IMG Medidas" }))).toEqual(["title:unused"]);
  });
  it("avisa de marcas ajenas solo como palabra completa", () => {
    expect(codes(listing({ subtitle: "Mejor que Spendee para gastar" }), ["spendee"])).toContain("subtitle:brand");
    expect(codes(listing({ subtitle: "Ahorra dinero cada día del mes" }), ["cada d"])).not.toContain("subtitle:brand");
  });
});

it("coverageOf combina campos, ignora partículas y dice qué falta", () => {
  const value = listing({ keywords: "mensual,家計簿" });
  expect(coverageOf("gastos control", value)).toEqual({ where: "title", missing: [] });
  expect(coverageOf("gastos mensual", value)).toEqual({ where: "combined", missing: [] });
  expect(coverageOf("control de facturas", value)).toEqual({ where: "missing", missing: ["facturas"] });
  expect(coverageOf("家計簿", value).where).toBe("keywords");
});

describe("suggestKeywords", () => {
  const candidate = (term: string, opportunity: number | null, brand = false) => ({ term, opportunity, brand });
  it("no repite, respeta los acentos, salta marcas y conserva lo que ya había", () => {
    const result = suggestKeywords(listing({ keywords: "hucha,gastos,spendee" }), [candidate("gastos diarios", 60), candidate("nómina", 40), candidate("spendee", 90, true), candidate("control gastos", 30)]);
    expect(result.field.split(",").sort()).toEqual(["diarios", "hucha", "nómina"]);
    expect(result.covered.sort()).toEqual(["control gastos", "gastos diarios", "nómina"]);
    expect(result.left).toEqual([]);
  });
  it("nunca pasa de 100 bytes y dice qué se queda fuera", () => {
    const many = Array.from({ length: 30 }, (_, i) => candidate(`años${String.fromCharCode(97 + i % 26)}${i}`, i));
    const result = suggestKeywords(listing(), many);
    expect(sizeOf("keywords", result.field)).toBeLessThanOrEqual(100);
    expect(result.covered.length + result.left.length).toBe(30);
    expect(result.left.length).toBeGreaterThan(0);
  });
});

it("cada país lleva a un idioma válido", () => {
  expect([localeOf("es"), localeOf("mx"), localeOf("ar"), localeOf("ca"), localeOf("us"), localeOf("xk")]).toEqual(["es-ES", "es-MX", "es-MX", "en-CA", "en-US", null]);
  for (const country of Object.values(LOCALES)) expect(localeOf(country)).not.toBeNull();
});

it("el encargo incluye los datos y excluye las marcas", () => {
  const text = buildBrief({ app: "Monefy", language: "español", listing: listing(), keywords: [{ term: "ahorro", opportunity: 50, brand: false, position: null }, { term: "spendee", opportunity: 90, brand: true, position: 3 }] });
  expect(text).toContain("ahorro | oportunidad: 50 | puesto actual: fuera");
  expect(text).not.toContain("spendee");
});

describe("recommend", () => {
  const today = "2026-12-26";
  /** `positions[0]` es hoy, `positions[1]` ayer… */
  const days = (...positions: (number | null)[]): DayCheck[] => positions.map((position, i) => ({ day: addDays(today, -i), position, depth: 250 })).reverse();
  const steady = (position: number | null, count = 15) => days(...Array<number | null>(count).fill(position));
  const full = listing({ keywords: FULL });
  const facts = (over: Partial<Facts> & { history?: DayCheck[]; term?: string; opportunity?: number; country?: string; brand?: boolean }): Facts => ({
    today, rivals: [], live: { "es-ES": { listing: full, since: "2026-01-01" } },
    keywords: [{ term: over.term ?? "nómina", country: over.country ?? "es", history: over.history ?? steady(5), opportunity: over.opportunity ?? 60, brand: over.brand ?? false }], ...over,
  });
  const rules = (value: Facts) => recommend(value).map((item) => item.rule);

  it("sin problemas no recomienda nada", () => expect(rules(facts({}))).toEqual([]));
  it("promueve palabras entre el 11 y el 30 que no están en el nombre", () => {
    expect(rules(facts({ history: steady(18) }))).toEqual(["promote"]);
    expect(rules(facts({ history: steady(18), term: "control gastos" }))).toEqual([]);
    expect(rules(facts({ history: steady(18), brand: true }))).toEqual([]);
    expect(rules(facts({ history: steady(31) }))).toEqual([]);
  });
  it("avisa de caídas mantenidas, no de un mal día", () => {
    expect(rules(facts({ history: days(20, 22, 21, 6, 5, 5, 6, 5, 5, 5) }))).toContain("drop");
    expect(rules(facts({ history: days(40, 5, 5, 5, 5, 5, 6, 5, 5, 5) }))).not.toContain("drop");
    expect(rules(facts({ history: days(null, null, null, 6, 5, 5, 6, 5, 5, 5) }))).toContain("drop");
  });
  it("detecta que un competidor te adelanta", () => {
    const rival = (history: DayCheck[]) => [{ id: 9, name: "Rival", history: () => history }];
    expect(rules(facts({ rivals: rival(days(3, 3, 3, 9, 9, 9, 9, 9, 9, 9)) }))).toEqual(["overtaken"]);
    expect(rules(facts({ rivals: rival(steady(3)) }))).toEqual([]);
    expect(rules(facts({ rivals: rival([]) }))).toEqual([]);
  });
  it("propone sustituir lo que no funciona tras 30 días", () => {
    const history = steady(null, 30);
    expect(rules(facts({ history, term: "hucha" }))).toEqual(["replace"]);
    expect(rules(facts({ history, term: "hucha", live: { "es-ES": { listing: full, since: "2026-12-10" } } }))).toEqual([]);
    expect(rules(facts({ history: steady(null, 5), term: "hucha" }))).toEqual([]);
  });
  it("propone crear la ficha de un idioma con oportunidades", () => {
    expect(recommend(facts({ country: "de", term: "ausgaben" })).map((item) => item.key)).toEqual(["localize:de-DE"]);
    expect(rules(facts({ country: "de", live: {} }))).toEqual([]);
  });
  it("no opina con datos antiguos", () => {
    expect(rules(facts({ history: [{ day: "2026-12-01", position: 18, depth: 250 }] }))).toEqual([]);
  });
});
