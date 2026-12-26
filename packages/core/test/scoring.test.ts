import { describe, expect, it } from "vitest";
import { type RankedApp, commonPhrases, difficulty, estimatePopularity, looksLikeBrand, opportunity, titleMatch } from "../src/index.ts";

const now = new Date("2026-12-26T12:00:00Z");
const app = (name: string, ratingCount: number, over: Partial<RankedApp> = {}): RankedApp =>
  ({ name, seller: "X", rating: 4.7, ratingCount, releasedAt: "2020-01-01", updatedAt: "2026-12-01", ...over });
const ten = (name: string, count: number, over = {}) => Array.from({ length: 10 }, () => app(name, count, over));

it("titleMatch ignora acentos y no confunde trozos de palabra", () => {
  expect(titleMatch("meditación", "Meditacion guiada")).toBe(1);
  expect(titleMatch("gastos control", "Control de gastos")).toBe(0.9);
  expect(titleMatch("art", "Smart Home")).toBe(0);
  expect(titleMatch("control gastos", "Control parental")).toBe(0.25);
  expect(titleMatch("家計簿", "かんたん家計簿アプリ")).toBe(1);
});

describe("difficulty", () => {
  it("crece con la fuerza de las rivales y con los títulos que usan la palabra", () => {
    const weak = difficulty("notas", ten("Otra cosa", 20), now).score;
    const targeted = difficulty("notas", ten("Notas", 20), now).score;
    const strong = difficulty("notas", ten("Notas", 500_000), now).score;
    expect(weak).toBeLessThan(targeted);
    expect(targeted).toBeLessThan(strong);
    expect(strong).toBeLessThanOrEqual(100);
  });
  it("los pesos suman 1 y admite datos ausentes", () => {
    const result = difficulty("x", [app("A", 0, { rating: null, ratingCount: null, releasedAt: null, updatedAt: "mal" })], now);
    expect(result.factors.reduce((sum, factor) => sum + factor.weight, 0)).toBeCloseTo(1);
    expect(result.score).toBe(0);
    expect(difficulty("x", [], now).score).toBe(0);
  });
});

it("la popularidad baja con las letras necesarias y nunca sale del rango", () => {
  expect(estimatePopularity(1, 1)).toBe(100);
  expect(estimatePopularity(3, 1)).toBeGreaterThan(estimatePopularity(6, 1));
  expect(estimatePopularity(3, 1)).toBeGreaterThan(estimatePopularity(3, 9));
  expect(estimatePopularity(60, 10)).toBe(5);
});

it("la oportunidad necesita ambos datos y descuenta lo ya conseguido", () => {
  expect(opportunity(null, 20, null)).toBeNull();
  expect(opportunity(80, 20, 1)!).toBeLessThan(opportunity(80, 20, 15)!);
  expect(opportunity(80, 20, null)!).toBeGreaterThan(opportunity(80, 70, null)!);
});

it("distingue marcas de términos genéricos", () => {
  const others = [app("Notas", 1, { seller: "B" }), app("Dinero", 1, { seller: "C" })];
  expect(looksLikeBrand("monefy", [app("Monefy: Control de gastos", 9), ...others])).toBe(true);
  expect(looksLikeBrand("control de gastos", [app("Monefy: Control de gastos", 9), ...others])).toBe(false);
  expect(looksLikeBrand("podcast", [app("Podcast", 9, { seller: "A" }), app("Podcast Go", 1, { seller: "B" }), app("Mi podcast", 1, { seller: "C" })])).toBe(false);
  // Caso real: la primera app se llama igual que una búsqueda genérica.
  const expenses = [app("Gastos diarios", 9, { seller: "A" }), app("Control de gastos", 1, { seller: "B" }), app("Gastos e ingresos", 1, { seller: "C" })];
  expect(looksLikeBrand("gastos diarios", expenses)).toBe(false);
  expect(looksLikeBrand("google maps", [app("Google Maps", 9), app("Offline Maps", 1, { seller: "B" }), app("Maps GPS", 1, { seller: "C" })])).toBe(true);
  expect(looksLikeBrand("x", [])).toBe(false);
});

it("commonPhrases encuentra frases repetidas sin partículas sueltas", () => {
  const phrases = commonPhrases(["Monefy: Control de gastos", "Control de Gastos - Soldi", "Spendee, control de gastos", "Presupuesto fácil", "Mi presupuesto", "Presupuesto"]);
  expect(phrases).toEqual(["control de gastos", "presupuesto"]);
});
