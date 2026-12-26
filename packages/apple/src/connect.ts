import { createPrivateKey, sign } from "node:crypto";

/** Clave de equipo de App Store Connect. La clave privada nunca sale de este equipo. */
export interface ConnectKey { keyId: string; issuerId: string; privateKey: string }
export interface ConnectListing { title: string; subtitle: string; keywords: string }
export interface ConnectState {
  /** Lo publicado en la App Store, o null si aún no hay ninguna versión publicada en este idioma. */
  live: ConnectListing | null;
  /** Lo que hay en la versión en preparación. Null en un campo si ahora no se puede editar. */
  editable: { title: string | null; subtitle: string | null; keywords: string | null };
  version: string | null;
}

const BASE = "https://api.appstoreconnect.apple.com";
const LIVE = "READY_FOR_DISTRIBUTION";
/** Estados en los que Apple deja cambiar los textos. */
const EDITABLE = new Set(["PREPARE_FOR_SUBMISSION", "DEVELOPER_REJECTED", "REJECTED", "METADATA_REJECTED", "INVALID_BINARY"]);

const base64 = (value: string | Buffer): string => Buffer.from(value).toString("base64url");

export function connectToken(key: ConnectKey, now: Date): string {
  const at = Math.floor(now.getTime() / 1000);
  const text = `${base64(JSON.stringify({ alg: "ES256", kid: key.keyId, typ: "JWT" }))}.${base64(JSON.stringify({ iss: key.issuerId, iat: at, exp: at + 600, aud: "appstoreconnect-v1" }))}`;
  return `${text}.${base64(sign("sha256", Buffer.from(text), { key: createPrivateKey(key.privateKey), dsaEncoding: "ieee-p1363" }))}`;
}

interface Resource { id: string; attributes: Record<string, unknown> }
interface Found { state: ConnectState; infoId: string | null; versionId: string | null }

/** Lee y edita los textos de una app propia. No crea versiones, no crea idiomas y no envía nada a revisión. */
export class Connect {
  readonly #key: ConnectKey;
  readonly #fetch: typeof fetch;
  constructor(key: ConnectKey, fetcher: typeof fetch = fetch) {
    this.#key = key;
    this.#fetch = fetcher;
  }

  async #request(path: string, patch?: { type: string; id: string; attributes: Record<string, string> }): Promise<unknown> {
    const response = await this.#fetch(BASE + path, {
      method: patch ? "PATCH" : "GET",
      headers: { Authorization: `Bearer ${connectToken(this.#key, new Date())}`, ...(patch && { "Content-Type": "application/json" }) },
      ...(patch && { body: JSON.stringify({ data: patch }) }),
      signal: AbortSignal.timeout(30_000),
    });
    const json = (await response.json().catch(() => null)) as { errors?: { title?: string; detail?: string }[] } | null;
    if (response.ok && json) return json;
    if (response.status === 401) throw new Error("App Store Connect no acepta la clave. Revisa que siga activa y vuelve a conectarla");
    const reasons = json?.errors?.map((error) => error.detail || error.title).filter(Boolean).join(" ");
    throw new Error(`App Store Connect respondió HTTP ${response.status}: ${reasons || "sin detalles"}`);
  }

  async #list(path: string, query: Record<string, string>): Promise<Resource[]> {
    return ((await this.#request(`${path}?${new URLSearchParams(query)}`)) as { data: Resource[] }).data;
  }

  /** Comprueba que la clave funciona. */
  async test(): Promise<void> {
    await this.#list("/v1/apps", { limit: "1" });
  }

  async #find(appId: number, locale: string): Promise<Found> {
    const [infos, versions] = await Promise.all([
      this.#list(`/v1/apps/${appId}/appInfos`, { limit: "50" }),
      this.#list(`/v1/apps/${appId}/appStoreVersions`, { "filter[platform]": "IOS", limit: "50" }),
    ]);
    const info = async (item: Resource | undefined) => (item ? (await this.#list(`/v1/appInfos/${item.id}/appInfoLocalizations`, { "filter[locale]": locale }))[0] : undefined);
    const words = async (item: Resource | undefined) => (item ? (await this.#list(`/v1/appStoreVersions/${item.id}/appStoreVersionLocalizations`, { "filter[locale]": locale }))[0] : undefined);
    const next = versions.find((item) => EDITABLE.has(String(item.attributes.appVersionState)));
    const [liveInfo, liveWords, nextInfo, nextWords] = await Promise.all([
      info(infos.find((item) => item.attributes.state === LIVE)), words(versions.find((item) => item.attributes.appVersionState === LIVE)),
      info(infos.find((item) => EDITABLE.has(String(item.attributes.state)))), words(next),
    ]);
    const text = (item: Resource | undefined, field: string) => (typeof item?.attributes[field] === "string" ? (item.attributes[field] as string) : "");
    return {
      infoId: nextInfo?.id ?? null, versionId: nextWords?.id ?? null,
      state: {
        live: liveInfo || liveWords ? { title: text(liveInfo, "name"), subtitle: text(liveInfo, "subtitle"), keywords: text(liveWords, "keywords") } : null,
        editable: { title: nextInfo ? text(nextInfo, "name") : null, subtitle: nextInfo ? text(nextInfo, "subtitle") : null, keywords: nextWords ? text(nextWords, "keywords") : null },
        version: next ? text(next, "versionString") : null,
      },
    };
  }

  async read(appId: number, locale: string): Promise<ConnectState> {
    return (await this.#find(appId, locale)).state;
  }

  /**
   * Escribe los campos que cambian en la versión en preparación. `expected` es lo que se enseñó
   * al pedir confirmación: si alguien lo ha cambiado entre tanto, no escribe nada.
   */
  async write(appId: number, locale: string, listing: ConnectListing, expected: ConnectState["editable"]): Promise<ConnectState> {
    const { state, infoId, versionId } = await this.#find(appId, locale);
    const fields = ["title", "subtitle", "keywords"] as const;
    if (fields.some((field) => state.editable[field] !== expected[field])) throw new Error("La ficha ha cambiado en App Store Connect desde que la comparaste. Vuelve a compararla");
    const changed = fields.filter((field) => state.editable[field] !== null && state.editable[field] !== listing[field]);
    if (changed.length === 0) throw new Error("No hay nada que enviar: los campos editables ya son iguales");
    const info = { ...(changed.includes("title") && { name: listing.title }), ...(changed.includes("subtitle") && { subtitle: listing.subtitle }) };
    if (infoId && Object.keys(info).length > 0) await this.#request(`/v1/appInfoLocalizations/${infoId}`, { type: "appInfoLocalizations", id: infoId, attributes: info });
    if (versionId && changed.includes("keywords")) {
      try {
        await this.#request(`/v1/appStoreVersionLocalizations/${versionId}`, { type: "appStoreVersionLocalizations", id: versionId, attributes: { keywords: listing.keywords } });
      } catch (error) {
        if (Object.keys(info).length === 0) throw error;
        throw new Error(`Se guardaron el nombre y el subtítulo, pero no las keywords: ${error instanceof Error ? error.message : String(error)}`);
      }
    }
    const after = (await this.#find(appId, locale)).state;
    if (changed.some((field) => after.editable[field] !== listing[field])) throw new Error("App Store Connect aceptó el envío, pero los textos no coinciden al volver a leerlos. Revísalos allí");
    return after;
  }
}
