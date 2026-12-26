import { createPublicKey, generateKeyPairSync, verify } from "node:crypto";
import { beforeEach, expect, test } from "vitest";
import { Connect, connectToken, parseReviews } from "../src/index.ts";

const pair = generateKeyPairSync("ec", { namedCurve: "P-256" });
const key = { keyId: "ABC1234567", issuerId: "issuer-1", privateKey: pair.privateKey.export({ type: "pkcs8", format: "pem" }).toString() };

test("firma un token como pide Apple", () => {
  const token = connectToken(key, new Date(1_700_000_000_500));
  const [head, body, signature] = token.split(".") as [string, string, string];
  const decode = (text: string) => JSON.parse(Buffer.from(text, "base64url").toString());
  expect(decode(head)).toEqual({ alg: "ES256", kid: "ABC1234567", typ: "JWT" });
  expect(decode(body)).toEqual({ iss: "issuer-1", iat: 1_700_000_000, exp: 1_700_000_600, aud: "appstoreconnect-v1" });
  expect(verify("sha256", Buffer.from(`${head}.${body}`), { key: createPublicKey(key.privateKey), dsaEncoding: "ieee-p1363" }, Buffer.from(signature, "base64url"))).toBe(true);
});

/** App Store Connect de mentira, con una versión publicada y otra en preparación. */
let state: { next: string; info: Record<string, string>; words: Record<string, string>; patches: { path: string; body: unknown }[]; failWords: boolean };
const fake = (async (input: string, init: RequestInit) => {
  const url = new URL(input);
  const json = (data: unknown, status = 200) => new Response(JSON.stringify(status === 200 ? { data } : data), { status });
  expect((init.headers as Record<string, string>).Authorization).toMatch(/^Bearer /);
  if (init.method === "PATCH") {
    const { data } = JSON.parse(String(init.body)) as { data: { type: string; id: string; attributes: Record<string, string> } };
    expect(url.pathname).toBe(`/v1/${data.type}/${data.id}`);
    if (data.type === "appStoreVersionLocalizations" && state.failWords) return json({ errors: [{ title: "Conflict", detail: "Not now" }] }, 409);
    state.patches.push({ path: url.pathname, body: data.attributes });
    Object.assign(data.type === "appInfoLocalizations" ? state.info : state.words, data.attributes);
    return json(data);
  }
  if (url.pathname.includes("Localizations")) expect(url.searchParams.get("filter[locale]")).toBe("es-ES");
  switch (url.pathname) {
    case "/v1/apps/7/appInfos": return json([{ id: "i1", attributes: { state: "READY_FOR_DISTRIBUTION" } }, { id: "i2", attributes: { state: state.next } }]);
    case "/v1/apps/7/appStoreVersions": return json([{ id: "v2", attributes: { appVersionState: state.next, versionString: "2.0" } }, { id: "v1", attributes: { appVersionState: "READY_FOR_DISTRIBUTION", versionString: "1.0" } }]);
    case "/v1/appInfos/i1/appInfoLocalizations": return json([{ id: "il1", attributes: { name: "Viejo", subtitle: null } }]);
    case "/v1/appInfos/i2/appInfoLocalizations": return json([{ id: "il2", attributes: { ...state.info } }]);
    case "/v1/appStoreVersions/v1/appStoreVersionLocalizations": return json([{ id: "vl1", attributes: { keywords: "uno,dos" } }]);
    case "/v1/appStoreVersions/v2/appStoreVersionLocalizations": return json([{ id: "vl2", attributes: { ...state.words } }]);
  }
  return json({ errors: [{ title: "No existe" }] }, 404);
}) as typeof fetch;
const connect = new Connect(key, fake);
beforeEach(() => { state = { next: "PREPARE_FOR_SUBMISSION", info: { name: "Viejo", subtitle: "Algo" }, words: { keywords: "uno,dos" }, patches: [], failWords: false }; });

test("lee lo publicado y lo que está en preparación", async () => {
  expect(await connect.read(7, "es-ES")).toEqual({
    live: { title: "Viejo", subtitle: "", keywords: "uno,dos" }, editable: { title: "Viejo", subtitle: "Algo", keywords: "uno,dos" }, version: "2.0",
  });
});

test("envía solo lo que cambia y solo a la versión en preparación", async () => {
  const { editable } = await connect.read(7, "es-ES");
  const after = await connect.write(7, "es-ES", { title: "Nuevo", subtitle: "Algo", keywords: "tres" }, editable);
  expect(state.patches).toEqual([{ path: "/v1/appInfoLocalizations/il2", body: { name: "Nuevo" } }, { path: "/v1/appStoreVersionLocalizations/vl2", body: { keywords: "tres" } }]);
  expect(after.editable).toEqual({ title: "Nuevo", subtitle: "Algo", keywords: "tres" });
  await expect(connect.write(7, "es-ES", { title: "Nuevo", subtitle: "Algo", keywords: "tres" }, after.editable)).rejects.toThrow("nada que enviar");
});

test("no pisa un cambio hecho en App Store Connect tras comparar", async () => {
  const { editable } = await connect.read(7, "es-ES");
  state.info.subtitle = "Editado allí";
  await expect(connect.write(7, "es-ES", { title: "Nuevo", subtitle: "", keywords: "" }, editable)).rejects.toThrow("ha cambiado");
  expect(state.patches).toEqual([]);
});

test("no escribe si la versión está en revisión", async () => {
  state.next = "IN_REVIEW";
  const { editable, version } = await connect.read(7, "es-ES");
  expect({ editable, version }).toEqual({ editable: { title: null, subtitle: null, keywords: null }, version: null });
  await expect(connect.write(7, "es-ES", { title: "Nuevo", subtitle: "", keywords: "" }, editable)).rejects.toThrow("nada que enviar");
  expect(state.patches).toEqual([]);
});

test("explica un envío a medias y los errores de Apple", async () => {
  const { editable } = await connect.read(7, "es-ES");
  state.failWords = true;
  await expect(connect.write(7, "es-ES", { title: "Nuevo", subtitle: "Algo", keywords: "tres" }, editable)).rejects.toThrow("Se guardaron el nombre y el subtítulo, pero no las keywords: App Store Connect respondió HTTP 409: Not now");
  await expect(new Connect(key, (async () => new Response("{}", { status: 401 })) as typeof fetch).test()).rejects.toThrow("no acepta la clave");
});

test("lee las reseñas del RSS, también cuando hay una o ninguna", () => {
  const entry = (id: string, rating = "1") => ({ id: { label: id }, "im:rating": { label: rating }, title: { label: "T" }, content: { label: "C" }, "im:version": { label: "2.0" }, updated: { label: "2026-12-25T05:29:58-07:00" }, author: { name: { label: "Alguien" } } });
  expect(parseReviews(JSON.stringify({ feed: {} }))).toEqual([]);
  expect(parseReviews(JSON.stringify({ feed: { entry: entry("1") } }))).toEqual([{ id: "1", rating: 1, title: "T", body: "C", version: "2.0", writtenAt: "2026-12-25T05:29:58-07:00" }]);
  expect(parseReviews(JSON.stringify({ feed: { entry: [entry("1"), entry("2")] } }))).toHaveLength(2);
  expect(() => parseReviews(JSON.stringify({ feed: { entry: entry("1", "9") } }))).toThrow("Formato inesperado");
  expect(() => parseReviews("{}")).toThrow("Formato inesperado");
});
