import { describe, expect, it } from "vitest";
import { AppleHttpError, Gate, PAUSE_MS, RateLimitedError, parseAppPage, parseAppReference, parseAppStoreSearch, parseHints, parseItunesSearch, parseLookupState, parseWebSearch, storefrontHeader } from "../src/index.ts";

function fakeClock() {
  let time = 1_000_000;
  return { now: () => time, sleep: async (ms: number) => void (time += ms), advance: (ms: number) => void (time += ms) };
}

describe("Gate", () => {
  it("separa las peticiones según el ritmo", async () => {
    const clock = fakeClock();
    const gate = new Gate("x", clock);
    const times = await Promise.all([1, 2, 3].map(() => gate.run(async () => clock.now())));
    expect(times.map((t) => t - times[0]!)).toEqual([0, 3000, 6000]);
  });
  it("ante un 429 baja el ritmo, pausa y luego se recupera", async () => {
    const clock = fakeClock();
    const gate = new Gate("x", clock);
    await expect(gate.run(async () => { throw new AppleHttpError(429, "x"); })).rejects.toBeInstanceOf(RateLimitedError);
    expect(gate.perMinute).toBe(10);
    let called = false;
    await expect(gate.run(async () => { called = true; })).rejects.toBeInstanceOf(RateLimitedError);
    expect(called).toBe(false);
    clock.advance(PAUSE_MS);
    await expect(gate.run(async () => "ok")).resolves.toBe("ok");
  });
  it("un error corriente no provoca pausa", async () => {
    const gate = new Gate("x", fakeClock());
    await expect(gate.run(async () => { throw new AppleHttpError(500, "x"); })).rejects.toBeInstanceOf(AppleHttpError);
    await expect(gate.run(async () => 1)).resolves.toBe(1);
  });
});

describe("lectura de respuestas", () => {
  it("App Store: orden de la lista y datos incluidos", () => {
    const body = JSON.stringify({
      pageData: { bubbles: [{ name: "software", results: [{ id: "20", entity: "software" }, { id: "10", entity: "software" }] }] },
      storePlatformData: { "native-search-lockup": { results: { 10: { id: "10", name: "Diez", artistName: "Ana", userRating: { value: 4.5, ratingCount: 7 } } } } },
    });
    expect(parseAppStoreSearch(body)).toEqual({ source: "appstore", ids: [20, 10], apps: [{ id: 10, name: "Diez", seller: "Ana", icon: null, rating: 4.5, ratingCount: 7 }] });
  });
  it("App Store: un formato desconocido es un error, no una lista vacía", () => {
    expect(() => parseAppStoreSearch("{}")).toThrow();
    expect(() => parseAppStoreSearch('{"pageData":{"bubbles":[{"name":"otra"}]}}')).toThrow();
    expect(() => parseAppStoreSearch('{"pageData":{"bubbles":[{"name":"software","results":[{}]}]}}')).toThrow();
    expect(parseAppStoreSearch('{"pageData":{"bubbles":[]}}').ids).toEqual([]);
  });
  it("autocompletado: descodifica y distingue vacío de formato roto", () => {
    const xml = (items: string) => `<dict><key>title</key><string>S</string><key>hints</key><array>${items}</array></dict>`;
    expect(parseHints(xml("<dict><key>term</key>\n<string>q&amp;a &#241;</string><key>url</key><string>x</string></dict>"))).toEqual(["q&a ñ"]);
    expect(parseHints(xml(""))).toEqual([]);
    expect(() => parseHints("<html>error</html>")).toThrow();
  });
  it("página de la app: nombre y subtítulo, solo de la app pedida", () => {
    const page = (lockup: object) => `<script type="application/json" id="serialized-server-data">${JSON.stringify({ data: [{ data: { lockup } }] })}</script>`;
    expect(parseAppPage(page({ adamId: "7", title: "Uno & dos", subtitle: "Tres" }), 7)).toEqual({ title: "Uno & dos", subtitle: "Tres" });
    expect(parseAppPage(page({ adamId: "7", title: "Uno" }), 7).subtitle).toBe("");
    expect(() => parseAppPage(page({ adamId: "8", title: "Otra" }), 7)).toThrow();
    expect(() => parseAppPage("<html></html>", 7)).toThrow();
  });
  it("estado de la ficha: la imagen no cambia por el servidor o el tamaño", () => {
    const state = (host: string, size: string) => parseLookupState(JSON.stringify({ results: [{ version: "1", description: "d", artworkUrl512: `https://${host}/v4/aa/icon.png/${size}`, screenshotUrls: [`https://${host}/v4/bb/uno.png/${size}`], formattedPrice: "Gratis" }] }));
    expect(state("is1.mzstatic.com", "512x512bb.jpg")).toEqual(state("is5.mzstatic.com", "100x100bb.png"));
    expect(state("x", "y")).toMatchObject({ icon: "/v4/aa/icon.png", screenshots: ["/v4/bb/uno.png"] });
    expect(parseLookupState('{"results":[]}')).toBeNull();
    expect(() => parseLookupState('{"results":[{}]}')).toThrow();
  });
  it("iTunes", () => {
    expect(parseItunesSearch('{"results":[{"trackId":5,"trackName":"A"}]}').ids).toEqual([5]);
    expect(() => parseItunesSearch("{}")).toThrow();
  });
  it("web: ignora los artículos editoriales", () => {
    const link = (path: string) => `<a href="https://apps.apple.com/es/${path}">`;
    expect(parseWebSearch(link("app/uno/id11") + link("iphone/story/id99") + link("app/uno/id11") + link("app/dos/id22"))).toEqual([11, 22]);
  });
});

it("reconoce enlaces y números de app", () => {
  expect(parseAppReference("https://apps.apple.com/es/app/x-y/id1510997753?l=en")).toEqual({ id: 1510997753, country: "es" });
  expect(parseAppReference("https://apps.apple.com/app/id1510997753")).toEqual({ id: 1510997753, country: null });
  expect(parseAppReference("1510997753")).toEqual({ id: 1510997753, country: null });
  expect(parseAppReference("https://evil.com/es/app/id1510997753")).toBeNull();
  expect(parseAppReference("hola")).toBeNull();
});
it("cabecera de tienda", () => {
  expect(storefrontHeader("es")).toBe("143454,29");
  expect(() => storefrontHeader("zz")).toThrow();
});
