import { useCallback, useEffect, useState } from "react";
import { type Coverage, type Field, LIMITS, LOCALES, type Listing, type Recommendation, buildBrief, coverageOf, lintListing, localeOf, sizeOf, suggestKeywords } from "@aso/core";
import { type App, type Keyword, type Listings, type ResearchProgress, call, countryName, formatDay, localeName, message } from "./api.ts";

const EMPTY: Listing = { title: "", subtitle: "", keywords: null };
const WHERE: Record<Coverage["where"], string> = { title: "nombre", subtitle: "subtítulo", keywords: "keywords", combined: "varios campos", missing: "" };
const LABELS: Record<Field, string> = { title: "Nombre", subtitle: "Subtítulo", keywords: "Palabras clave (campo privado)" };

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

  const load = useCallback(async () => {
    const [nextListings, nextKeywords, nextAdvice, research] = await Promise.all([
      call<Listings>(`/apps/${app.id}/listings`), call<Keyword[]>(`/apps/${app.id}/keywords`),
      call<Recommendation[]>(`/apps/${app.id}/recommendations`), call<{ progress: ResearchProgress }>("/research"),
    ]);
    setListings(nextListings);
    setKeywords(nextKeywords);
    setAdvice(nextAdvice);
    setProgress(research.progress);
  }, [app.id]);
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
  const issues = lintListing(listing, brands);
  const empty = !listing.title && !listing.subtitle && !listing.keywords;
  const unscored = keywords.filter((keyword) => !keyword.evaluation).length;

  const save = (kind: "draft" | "live") => act(async () => {
    await call(`/apps/${app.id}/listings/${locale}`, "PUT", { ...listing, kind });
    const { [locale]: _, ...rest } = edits;
    setEdits(rest);
    await load();
    return kind === "draft" ? "Borrador guardado." : "Guardada como la ficha publicada. Esto no cambia nada en la App Store.";
  });
  const fetchPublic = () => act(async () => {
    const page = await call<{ title: string; subtitle: string }>(`/apps/${app.id}/listings/${locale}/public`);
    edit(page);
    return `Nombre y subtítulo traídos de la tienda de ${countryName(LOCALES[locale]!)}. Si tu app no está en este idioma, Apple enseña otro. El campo de keywords es privado: cópialo de App Store Connect.`;
  });
  const suggest = () => act(async () => {
    const result = suggestKeywords(listing, candidates);
    edit({ keywords: result.field });
    return `Propuesta aplicada: cubre ${result.covered.length} de tus palabras.${result.left.length ? ` No caben: ${result.left.join(", ")}.` : ""}`;
  });
  const copyBrief = () => act(async () => {
    await navigator.clipboard.writeText(buildBrief({ app: app.name, language: localeName(locale), listing, keywords: candidates }));
    return "Encargo copiado. Pégalo en Claude y trae aquí la versión que más te guste.";
  });

  const locales = Object.keys(LOCALES).sort((a, b) => Number(!!listings?.[b]) - Number(!!listings?.[a]) || localeName(a).localeCompare(localeName(b), "es"));
  const counter = (field: Field) => {
    const size = sizeOf(field, listing[field] ?? "");
    return <span className={`count ${size > LIMITS[field] ? "down" : ""}`}>{size} / {LIMITS[field]}{field === "keywords" ? " bytes" : ""}</span>;
  };
  return (
    <>
      <section className="card">
        <h2>Qué hacer ahora</h2>
        {unscored > 0 && <p className="small muted">{unscored} de tus palabras no están puntuadas y no cuentan para todas las recomendaciones. <button disabled={running || busy} onClick={() => act(async () => { await call(`/apps/${app.id}/evaluate`, "POST"); await load(); return ""; })}>{running ? `Puntuando ${progress?.done ?? 0} de ${progress?.total ?? 0}…` : "Puntuarlas"}</button></p>}
        {!running && progress?.message && <p className="error">{progress.message}</p>}
        {advice.length === 0
          ? <p className="empty">{Object.values(listings ?? {}).some((entry) => entry.live) ? "Nada pendiente con los datos actuales. Algunas reglas necesitan una o más semanas de historial." : "Guarda abajo tu ficha publicada para recibir recomendaciones."}</p>
          : <ul className="recs">{advice.map((item) => (
            <li key={item.key}><div><strong>{item.title}</strong><p className="muted">{item.detail}</p></div>
              {item.locale && <button className="tag" onClick={() => setLocale(item.locale!)}>{localeName(item.locale)}</button>}
              <button onClick={() => act(async () => { await call(`/apps/${app.id}/recommendations/dismiss`, "POST", { key: item.key }); await load(); return ""; })}>Descartar</button></li>
          ))}</ul>}
      </section>
      <div className="row filters">
        <label>Idioma <select value={locale} onChange={(event) => { setLocale(event.target.value); setNotice(""); setError(""); }}>{locales.map((code) => <option key={code} value={code}>{listings?.[code] ? "● " : ""}{localeName(code)}</option>)}</select></label>
        <span className="muted small">{edits[locale] ? "Cambios sin guardar" : saved?.draft ? "Borrador guardado" : saved?.live ? `Publicada, registrada el ${formatDay(saved.live.since)}` : "Sin ficha guardada"}</span>
      </div>
      <div className="columns even">
        <section className="card fields" aria-label="Editor de la ficha">
          {(["title", "subtitle"] as const).map((field) => <label key={field}>{LABELS[field]} {counter(field)}<input value={listing[field]} onChange={(event) => edit({ [field]: event.target.value })} /></label>)}
          <label>{LABELS.keywords} {counter("keywords")}<textarea rows={3} value={listing.keywords ?? ""} placeholder="separadas,por,comas,sin,espacios" onChange={(event) => edit({ keywords: event.target.value.replace(/\n/g, "") || null })} /></label>
          <div className="row">
            <button disabled={busy} onClick={fetchPublic}>Traer de la App Store</button>
            <button disabled={busy || relevant.length === 0} onClick={suggest} title="Rellena el campo con tus palabras de más oportunidad">Proponer keywords</button>
            <button disabled={busy || empty} onClick={copyBrief}>Copiar encargo para Claude</button>
          </div>
          <div className="row">
            <button disabled={busy || empty} onClick={() => save("draft")}>Guardar borrador</button>
            <button className="primary" disabled={busy || !listing.title.trim()} onClick={() => save("live")} title="Regístrala cuando sea la que ya está en la App Store">Es la ficha publicada</button>
          </div>
          {notice && <p className="small" role="status">{notice}</p>}
          {error && <p className="error" role="alert">{error}</p>}
          {!empty && (issues.length === 0 ? <p className="up">✓ Sin problemas.</p> : <ul className="issues">{issues.map((issue) => <li key={issue.field + issue.code + issue.text} className={issue.level === "error" ? "down" : ""}>{issue.level === "error" ? "✕" : "•"} {issue.text}</li>)}</ul>)}
        </section>
        <section className="card scroll" aria-label="Palabras cubiertas">
          {relevant.length === 0 ? <p className="empty">No sigues palabras en países con este idioma.</p> : (
            <table>
              <thead><tr><th>Palabra</th><th className="num">Oportunidad</th><th className="num">Puesto</th><th>En la ficha</th></tr></thead>
              <tbody>{relevant.toSorted((a, b) => (b.opportunity ?? -1) - (a.opportunity ?? -1)).map((keyword) => {
                const { where, missing } = coverageOf(keyword.term, listing);
                return <tr key={keyword.id}><td>{keyword.term}{keyword.evaluation?.brand && <span className="tag warn">⚠ posible marca</span>}</td><td className="num">{keyword.opportunity ?? "—"}</td><td className="num">{keyword.latest ? (keyword.latest.position ?? "fuera") : "—"}</td>
                  <td>{where === "missing" ? <span className="down">✕ falta {missing.join(", ")}</span> : <span className="up">✓ {WHERE[where]}</span>}</td></tr>;
              })}</tbody>
            </table>
          )}
        </section>
      </div>
    </>
  );
}
