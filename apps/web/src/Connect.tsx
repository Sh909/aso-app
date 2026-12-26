import { useEffect, useState } from "react";
import type { Listing } from "@aso/core";
import { type App, call, localeName, message } from "./api.ts";
import { t } from "./i18n.ts";

interface Texts { title: string; subtitle: string; keywords: string }
interface State { live: Texts | null; editable: { [K in keyof Texts]: string | null }; version: string | null }
const FIELDS = ["title", "subtitle", "keywords"] as const;

/** Compara la ficha del editor con App Store Connect y, si se confirma, la envía a la versión en preparación. */
export function ConnectPanel({ app, locale, listing, blocked, onUse }: { app: App; locale: string; listing: Listing; blocked: boolean; onUse: (texts: Texts) => void }) {
  const [connected, setConnected] = useState<boolean | null>(null);
  const [state, setState] = useState<State | null>(null);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => void call<{ connected: boolean }>("/connect").then((value) => setConnected(value.connected), () => undefined), []);
  const path = `/apps/${app.id}/connect/${locale}`;
  const act = async (work: () => Promise<void>) => {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await work();
    } catch (reason) {
      setError(message(reason));
    } finally {
      setBusy(false);
    }
  };
  const names = { title: t("Nombre", "Name"), subtitle: t("Subtítulo", "Subtitle"), keywords: "Keywords" };
  const next = { title: listing.title.trim(), subtitle: listing.subtitle.trim(), keywords: listing.keywords?.trim() ?? null };
  const changes = state ? FIELDS.filter((field) => state.editable[field] !== null && next[field] !== null && state.editable[field] !== next[field]) : [];
  const locked = state !== null && FIELDS.every((field) => state.editable[field] === null);
  const empty = <span className="muted">{t("vacío", "empty")}</span>;
  if (connected === null) return null;
  return (
    <section className="card change" aria-label="App Store Connect">
      <div className="row"><h2>App Store Connect</h2>{connected && <button className="primary" disabled={busy} onClick={() => act(async () => setState(await call<State>(path)))}>{state ? t("Volver a comparar", "Compare again") : t("Comparar", "Compare")}</button>}</div>
      {!connected && <p className="small muted">{t("Conéctalo para traer tus keywords reales y enviar borradores. Crea una clave de equipo con el rol Gestor de apps en Usuarios y acceso → Integraciones, y ejecuta en la carpeta del proyecto:", "Connect it to fetch your real keywords and send drafts. Create a team key with the App Manager role under Users and Access → Integrations, then run this in the project folder:")}<br /><code>npm run asc:connect -- AuthKey_XXXXXXXXXX.p8 ISSUER_ID</code></p>}
      {connected && !state && <p className="small muted">{t("Compara el editor con lo que hay en App Store Connect. No se envía nada hasta que lo confirmes.", "Compare the editor with what is in App Store Connect. Nothing is sent until you confirm.")}</p>}
      {state && (
        <>
          {locked
            ? <p>{t(`Ahora no se puede editar la ficha en ${localeName(locale)}: crea una versión nueva en App Store Connect, o añade este idioma, y vuelve a comparar.`, `The ${localeName(locale)} listing can't be edited right now: create a new version in App Store Connect, or add this language, and compare again.`)}</p>
            : <div className="scroll"><table className="compare"><thead><tr><th /><th>{state.version ? t(`Versión ${state.version}`, `Version ${state.version}`) : "App Store Connect"}</th><th>{t("Tu texto", "Your text")}</th></tr></thead>
              <tbody>{FIELDS.map((field) => <tr key={field}><th>{names[field]}</th><td>{state.editable[field] === null ? <span className="muted">{t("no editable ahora", "not editable now")}</span> : changes.includes(field) ? <del>{state.editable[field] || t("vacío", "empty")}</del> : (state.editable[field] || empty)}</td>
                <td>{changes.includes(field) ? <ins>{next[field] || t("vacío", "empty")}</ins> : <span className="muted">{state.editable[field] === null ? "—" : t("sin cambios", "no changes")}</span>}</td></tr>)}</tbody></table></div>}
          <div className="row">
            {state.live && <button disabled={busy} onClick={() => { onUse(state.live!); setNotice(t("Ficha publicada copiada al editor, con sus keywords. Pulsa «Es la ficha publicada» para registrarla.", "Live listing copied to the editor, keywords included. Select “This is the live listing” to save it.")); }}>{t("Copiar la publicada al editor", "Copy the live one to the editor")}</button>}
            {!locked && <button className="primary" disabled={busy || blocked || changes.length === 0} onClick={() => act(async () => {
              if (!confirm(t(`¿Cambiar ${changes.map((field) => names[field]).join(", ")} en App Store Connect (${localeName(locale)})? No se envía a revisión.`, `Change ${changes.map((field) => names[field]).join(", ")} in App Store Connect (${localeName(locale)})? It is not submitted for review.`))) return;
              setState(await call<State>(path, "PUT", { listing: next, expected: state.editable }));
              setNotice(t("Guardado en App Store Connect. Falta que lo envíes a revisión allí.", "Saved in App Store Connect. You still need to submit it for review there."));
            })}>{t("Enviar los cambios", "Send changes")}</button>}
          </div>
          {blocked && !locked && <p className="small down">{t("Corrige los errores del editor antes de enviar.", "Fix the errors in the editor before sending.")}</p>}
        </>
      )}
      {notice && <p className="small" role="status">{notice}</p>}
      {error && <p className="error" role="alert">{error}</p>}
    </section>
  );
}
