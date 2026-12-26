import { describe, expect, it } from "vitest";
import { type DayCheck, addDays, changeSince, csvCell, parseTerms } from "../src/index.ts";

const check = (day: string, position: number | null): DayCheck => ({ day, position, depth: 250 });

describe("changeSince", () => {
  it("es positivo cuando la app sube", () => {
    expect(changeSince([check("2026-12-01", 20), check("2026-12-08", 12)], 7)).toEqual({ kind: "moved", places: 8 });
  });
  it("distingue entrar, salir y seguir ausente", () => {
    expect(changeSince([check("2026-12-01", null), check("2026-12-08", 90)], 7)).toEqual({ kind: "entered", to: 90 });
    expect(changeSince([check("2026-12-01", 90), check("2026-12-08", null)], 7)).toEqual({ kind: "left", from: 90 });
    expect(changeSince([check("2026-12-01", null), check("2026-12-08", null)], 7)).toEqual({ kind: "absent" });
  });
  it("acepta un dato cercano, pero no uno demasiado antiguo", () => {
    expect(changeSince([check("2026-11-29", 5), check("2026-12-08", 5)], 7)).toEqual({ kind: "moved", places: 0 });
    expect(changeSince([check("2026-11-28", 5), check("2026-12-08", 5)], 7)).toEqual({ kind: "none" });
    expect(changeSince([check("2026-12-06", 5), check("2026-12-08", 5)], 1)).toEqual({ kind: "none" });
  });
  it("sin historial no inventa nada", () => {
    expect(changeSince([], 1)).toEqual({ kind: "none" });
    expect(changeSince([check("2026-12-08", 5)], 1)).toEqual({ kind: "none" });
  });
});

it("addDays cruza meses y cambios de hora", () => {
  expect(addDays("2026-03-01", -1)).toBe("2026-02-28");
  expect(addDays("2026-03-28", 2)).toBe("2026-03-30");
});
it("parseTerms limpia y conserva los acentos", () => {
  expect(parseTerms(" Meditación,  control  de gastos\nmeditación,, meditacion")).toEqual(["meditación", "control de gastos", "meditacion"]);
});
it("csvCell protege comillas y fórmulas", () => {
  expect(csvCell('a,"b"')).toBe('"a,""b"""');
  expect(csvCell("=1+1")).toBe("'=1+1");
  expect(csvCell(null)).toBe("");
});
