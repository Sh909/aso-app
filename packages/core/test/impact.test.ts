import { describe, expect, it } from "vitest";
import { type DayCheck, type ListingChange, addDays, measureImpact, visibility } from "../src/index.ts";

const change: ListingChange = { country: "es", day: "2026-12-01", previousDay: "2026-11-30", fields: [{ field: "title", before: "Medidas", after: "Medidas: medir con foto" }] };
/** Puesto `before` hasta el cambio y `after` desde entonces. */
const history = (before: number | null, after: number | null, from = -10, to = 28): DayCheck[] =>
  Array.from({ length: to - from + 1 }, (_, i) => ({ day: addDays(change.day, from + i), position: from + i < 0 ? before : after, depth: 250 }));
const keyword = (term: string, checks: DayCheck[], country = "es") => ({ term, country, popularity: 50, history: checks });

it("visibilidad: 100 si todo es primero, 0 si no aparece", () => {
  expect(visibility([{ position: 1, popularity: 80 }, { position: 1, popularity: null }])).toBe(100);
  expect(visibility([{ position: null, popularity: 80 }, { position: 101, popularity: 5 }])).toBe(0);
  expect(visibility([])).toBe(0);
  expect(visibility([{ position: 1, popularity: 90 }, { position: null, popularity: 10 }])).toBe(90);
});

describe("measureImpact", () => {
  it("compara antes y después y separa las palabras tocadas", () => {
    const [week] = measureImpact(change, [keyword("medir foto", history(40, 12)), keyword("regla", history(5, 9)), keyword("nivel", history(7, 7)), keyword("medir", history(null, 80))], "2026-12-29");
    expect(week!.result).toMatchObject({ improved: 2, worsened: 1, same: 1 });
    expect(week!.result!.rows).toEqual([
      { term: "medir", before: null, after: 80, touched: true },
      { term: "medir foto", before: 40, after: 12, touched: true },
      { term: "nivel", before: 7, after: 7, touched: false },
      { term: "regla", before: 5, after: 9, touched: false },
    ]);
  });
  it("espera a que se cumpla cada plazo", () => {
    const impact = measureImpact(change, [keyword("medir", history(40, 12))], "2026-12-09");
    expect(impact.map((item) => [item.days, item.readyOn, item.result !== null])).toEqual([[7, "2026-12-08", true], [14, "2026-12-15", false], [28, "2026-12-29", false]]);
  });
  it("sin mediciones previas o de otro país no concluye nada", () => {
    expect(measureImpact(change, [keyword("medir", history(1, 12, 0))], "2026-12-29")[0]!.result).toBeNull();
    expect(measureImpact(change, [keyword("medir", history(40, 12), "us")], "2026-12-29")[0]!.result).toBeNull();
  });
  it("un mal día no decide el resultado", () => {
    const checks = history(10, 10).map((check) => (check.day === "2026-12-08" ? { ...check, position: 90 } : check));
    expect(measureImpact(change, [keyword("medir", checks)], "2026-12-29")[0]!.result).toMatchObject({ same: 1 });
  });
});
