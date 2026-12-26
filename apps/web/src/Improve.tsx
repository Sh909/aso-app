import { useCallback, useEffect, useState } from "react";
import { type Coverage, type Field, LIMITS, LOCALES, type Listing, type Recommendation, type Text, buildBrief, coverageOf, lintListing, localeOf, sizeOf, suggestKeywords } from "@aso/core";
import { type App, type Keyword, type Listings, type ResearchProgress, call, countryName, formatDay, localeName, message, translated } from "./api.ts";
import { ConnectPanel } from "./Connect.tsx";
import { currentLang, t } from "./i18n.ts";

const EMPTY: Listing = { title: "", subtitle: "", keywords: null };
const WHERE: Record<Coverage["where"], Text> = { title: ["nombre", "name"], subtitle: ["subtítulo", "subtitle"], keywords: ["keywords", "keywords"], combined: ["varios campos", "several fields"], missing: ["", ""] };
const LABELS: Record<Field, Text> = { title: ["Nombre", "Name"], subtitle: ["Subtítulo", "Subtitle"], keywords: ["Palabras clave (campo privado)", "Keywords (private field)"] };

export function ImproveView({ app }: { app: App }) {
  const [listings, setListings] = useState<Listings | null>(null);
  const [keywords, setKeywords] = useState<Keyword[]>([]);
  const [advice, setAdvice] = useState<Recommendation[]>([]);
  const [progress, setProgress] = useState<ResearchProgress | null>(null);
  const [locale, setLocale] = useState(localeOf(app.country) ?? "en-US");
  /** Cambios sin guardar, por idioma: cambiar de idioma no los pierde. */
  const [edits, setEdits] = useState<Record<string, Listing>>({});
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const running = progress?.running ?? false;
  const lang = currentLang();

  const load = useCallback(async () => {
    const [nextListings, nextKeywords, nextAdvice, research] = await Promise.all([
      call<Listings>(`/apps/${app.id}/listings`), call<Keyword[]>(`/apps/${app.id}/keywords`),
      call<Recommendation[]>(`/apps/${app.id}/recommendations?lang=${lang}`), call<{ progress: ResearchProgress }>("/research"),
    ]);
    setListings(nextListings);
    setKeywords(nextKeywords);
    setAdvice(nextAdvice);
    setProgress(research.progress);
  }, [app.id, lang]);
  useEffect(() => void load().catch((reason) => setError(message(reason))), [load]);
  useEffect(() => {
    if (!running) return;
    const timer = setInterval(() => void load().catch(() => undefined), 3000);
    return () => clearInterval(timer);
  }, [running, load]);

  const act = async (work: () => Promise<string>) => {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      setNotice(await work());
    } catch (reason) {
      setError(message(reason));
    } finally {
      setBusy(false);
    }
  };

  const saved = listings?.[locale];
  const listing = edits[locale] ?? saved?.draft ?? saved?.live?.listing ?? EMPTY;
  const edit = (change: Partial<Listing>) => setEdits({ ...edits, [locale]: { ...listing, ...change } });
  const relevant = keywords.filter((keyword) => localeOf(keyword.country) === locale);
  const candidates = relevant.map((keyword) => ({ term: keyword.term, opportunity: keyword.opportunity, brand: keyword.evaluation?.brand ?? false, position: keyword.latest?.position ?? null }));
  const brands = keywords.filter((keyword) => keyword.evaluation?.brand).map((keyword) => keyword.term);
  const issues = lintListing(listing, brands, lang);
  const empty = !listing.title && !listing.subtitle && !listing.keywords;
  const unscored = keywords.filter((keyword) => !keyword.evaluation).length;

  const save = (kind: "draft" | "live") => act(async () => {
    await call(`/apps/${app.id}/listings/${locale}`, "PUT", { ...listing, kind });
    const { [locale]: _, ...rest } = edits;
    setEdits(rest);
    await load();
    return kind === "draft" ? t("Borrador guardado.", "Draft saved.") : t("Guardada como la ficha publicada. Esto no cambia nada en la App Store.", "Saved as the live listing. This changes nothing on the App Store.");
  });
  const fetchPublic = () => act(async () => {
    const page = await call<{ title: string; subtitle: string }>(`/apps/${app.id}/listings/${locale}/public`);
    edit(page);
    const store = countryName(LOCALES[locale]!);
    return t(`Nombre y subtítulo traídos de la tienda de ${store}. Si tu app no está en este idioma, Apple enseña otro. El campo de keywords es privado: cópialo de App Store Connect.`, `Name and subtitle fetched from this store: ${store}. If your app is not available in this language, Apple shows another one. The keyword field is private: copy it from App Store Connect.`);
  });
  const suggest = () => act(async () => {
    const result = suggestKeywords(listing, candidates);
    edit({ keywords: result.field });
    const left = result.left.join(", ");
    return t(`Propuesta aplicada: cubre ${result.covered.length} de tus palabras.`, `Suggestion applied: it covers ${result.covered.length} of your keywords.`) + (left && t(` No caben: ${left}.`, ` These don't fit: ${left}.`));
  });
  const copyBrief = () => act(async () => {
    await navigator.clipboard.writeText(buildBrief({ app: app.name, language: localeName(locale), listing, keywords: candidates }, lang));
    return t("Encargo copiado. Pégalo en Claude y trae aquí la versión que más te guste.", "Prompt copied. Paste it into Claude and bring back the version you like best.");
  });

  const locales = Object.keys(LOCALES).sort((a, b) => Number(!!listings?.[b]) - Number(!!listings?.[a]) || localeName(a).localeCompare(localeName(b), lang));
  const counter = (field: Field) => {
    const size = sizeOf(field, listing[field] ?? "");
    return <span className={`count ${size > LIMITS[field] ? "down" : ""}`}>{size} / {LIMITS[field]}{field === "keywords" ? " bytes" : ""}</span>;
  };
  return (
    <>
      <section className="card">
        <h2>{t("Qué hacer ahora", "What to do next")}</h2>
        {unscored > 0 && <p className="small muted">{t(`${unscored} de tus palabras no están puntuadas y no cuentan para todas las recomendaciones.`, `${unscored} of your keywords have no score, so some recommendations ignore them.`)} <button disabled={running || busy} onClick={() => act(async () => { await call(`/apps/${app.id}/evaluate`, "POST"); await load(); return ""; })}>{running ? t(`Puntuando ${progress?.done ?? 0} de ${progress?.total ?? 0}…`, `Scoring ${progress?.done ?? 0} of ${progress?.total ?? 0}…`) : t("Puntuarlas", "Score them")}</button></p>}
        {!running && progress?.message && <p className="error">{translated(progress.message)}</p>}
        {advice.length === 0
          ? <p className="empty">{Object.values(listings ?? {}).some((entry) => entry.live) ? t("Nada pendiente con los datos actuales. Algunas reglas necesitan una o más semanas de historial.", "Nothing to do with the current data. Some rules need a week or more of history.") : t("Guarda abajo tu ficha publicada para recibir recomendaciones.", "Save your live listing below to get recommendations.")}</p>
          : <ul className="recs">{advice.map((item) => (
            <li key={item.key}><div><strong>{item.title}</strong><p className="muted">{item.detail}</p></div>
              {item.locale && <button className="tag" onClick={() => setLocale(item.locale!)}>{localeName(item.locale)}</button>}
              <button onClick={() => act(async () => { await call(`/apps/${app.id}/recommendations/dismiss`, "POST", { key: item.key }); await load(); return ""; })}>{t("Descartar", "Dismiss")}</button></li>
          ))}</ul>}
      </section>
      <div className="row filters">
        <label>{t("Idioma", "Language")} <select value={locale} onChange={(event) => { setLocale(event.target.value); setNotice(""); setError(""); }}>{locales.map((code) => <option key={code} value={code}>{listings?.[code] ? "● " : ""}{localeName(code)}</option>)}</select></label>
        <span className="muted small">{edits[locale] ? t("Cambios sin guardar", "Unsaved changes") : saved?.draft ? t("Borrador guardado", "Draft saved") : saved?.live ? t(`Publicada, registrada el ${formatDay(saved.live.since)}`, `Live, saved on ${formatDay(saved.live.since)}`) : t("Sin ficha guardada", "No saved listing")}</span>
      </div>
      <div className="columns even">
        <section className="card fields" aria-label={t("Editor de la ficha", "Listing editor")}>
          {(["title", "subtitle"] as const).map((field) => <label key={field}>{t(...LABELS[field])} {counter(field)}<input value={listing[field]} onChange={(event) => edit({ [field]: event.target.value })} /></label>)}
          <label>{t(...LABELS.keywords)} {counter("keywords")}<textarea rows={3} value={listing.keywords ?? ""} placeholder={t("separadas,por,comas,sin,espacios", "separated,by,commas,without,spaces")} onChange={(event) => edit({ keywords: event.target.value.replace(/\n/g, "") || null })} /></label>
          <div className="row">
            <button disabled={busy} onClick={fetchPublic}>{t("Traer de la App Store", "Fetch from the App Store")}</button>
            <button disabled={busy || relevant.length === 0} onClick={suggest} title={t("Rellena el campo con tus palabras de más oportunidad", "Fills the field with your highest-opportunity keywords")}>{t("Proponer keywords", "Suggest keywords")}</button>
            <button disabled={busy || empty} onClick={copyBrief}>{t("Copiar encargo para Claude", "Copy prompt for Claude")}</button>
          </div>
          <div className="row">
            <button disabled={busy || empty} onClick={() => save("draft")}>{t("Guardar borrador", "Save draft")}</button>
            <button className="primary" disabled={busy || !listing.title.trim()} onClick={() => save("live")} title={t("Regístrala cuando sea la que ya está en la App Store", "Save it once it is the one on the App Store")}>{t("Es la ficha publicada", "This is the live listing")}</button>
          </div>
          {notice && <p className="small" role="status">{notice}</p>}
          {error && <p className="error" role="alert">{error}</p>}
          {!empty && (issues.length === 0 ? <p className="up">✓ {t("Sin problemas.", "No problems found.")}</p> : <ul className="issues">{issues.map((issue) => <li key={issue.field + issue.code + issue.text} className={issue.level === "error" ? "down" : ""}>{issue.level === "error" ? "✕" : "•"} {issue.text}</li>)}</ul>)}
        </section>
        <section className="card scroll" aria-label={t("Palabras cubiertas", "Covered keywords")}>
          {relevant.length === 0 ? <p className="empty">{t("No sigues palabras en países con este idioma.", "You are not tracking keywords in any country with this language.")}</p> : (
            <table>
              <thead><tr><th>{t("Palabra", "Keyword")}</th><th className="num">{t("Oportunidad", "Opportunity")}</th><th className="num">{t("Puesto", "Rank")}</th><th>{t("En la ficha", "In listing")}</th></tr></thead>
              <tbody>{relevant.toSorted((a, b) => (b.opportunity ?? -1) - (a.opportunity ?? -1)).map((keyword) => {
                const { where, missing } = coverageOf(keyword.term, listing);
                return <tr key={keyword.id}><td>{keyword.term}{keyword.evaluation?.brand && <span className="tag warn">⚠ {t("posible marca", "possible brand")}</span>}</td><td className="num">{keyword.opportunity ?? "—"}</td><td className="num">{keyword.latest ? (keyword.latest.position ?? t("fuera", "not found")) : "—"}</td>
                  <td>{where === "missing" ? <span className="down">✕ {t("falta", "missing")} {missing.join(", ")}</span> : <span className="up">✓ {t(...WHERE[where])}</span>}</td></tr>;
              })}</tbody>
            </table>
          )}
        </section>
      </div>
      {app.own && <ConnectPanel key={locale} app={app} locale={locale} listing={listing} blocked={empty || issues.some((issue) => issue.level === "error" && issue.code !== "brand")} onUse={(texts) => edit(texts)} />}
    </>
  );
}
