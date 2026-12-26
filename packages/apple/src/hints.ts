import { fetchApple } from "./gate.ts";
import { storefrontHeader } from "./storefronts.ts";

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };
const decode = (text: string): string =>
  text.replace(/&(#x[\da-f]+|#\d+|\w+);/gi, (whole, code: string) => {
    if (!code.startsWith("#")) return ENTITIES[code] ?? whole;
    const point = code[1]?.toLowerCase() === "x" ? parseInt(code.slice(2), 16) : Number(code.slice(1));
    return point <= 0x10ffff ? String.fromCodePoint(point) : whole;
  });

export function parseHints(xml: string): string[] {
  if (!/<key>hints<\/key>/.test(xml)) throw new Error("Formato inesperado en el autocompletado de la App Store");
  return [...xml.matchAll(/<key>term<\/key>\s*<string>([^<]*)<\/string>/g)].map((match) => decode(match[1]!));
}

/** Hasta diez búsquedas que la App Store sugiere al escribir `prefix`. */
export async function searchHints(prefix: string, country: string): Promise<string[]> {
  const query = new URLSearchParams({ clientApplication: "Software", term: prefix });
  return parseHints(
    await fetchApple(`https://search.itunes.apple.com/WebObjects/MZSearchHints.woa/wa/hints?${query}`, {
      "X-Apple-Store-Front": storefrontHeader(country),
    }),
  );
}
