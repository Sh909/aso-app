import { type FormEvent, type ReactNode, useCallback, useEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import { type Change, type Lang, addDays, localDay } from "@aso/core";
import { AlertsView } from "./Alerts.tsx";
import { type Alert, type App, type ChangeRow, type Keyword, type Progress, type Top, call, countryName, formatDay, message, translated } from "./api.ts";
import { currentLang, dateLocale, setLang, t } from "./i18n.ts";
import { ChangesView, fieldName } from "./Changes.tsx";
import { RankChart } from "./Chart.tsx";
import { ImproveView } from "./Improve.tsx";
import { ReviewsView } from "./Reviews.tsx";
import { GapsView, ResearchView } from "./Research.tsx";
import "./style.css";

function ChangeCell({ change }: { change: Change }) {
  switch (change.kind) {
    case "none": return <span className="muted" title={t("Sin dato para comparar", "No data to compare with")}>—</span>;
    case "absent": return <span className="muted">{t("fuera", "not found")}</span>;
    case "entered": return <span className="up">▲ {t("entra", "new")}</span>;
    case "left": return <span className="down" title={t(`Estaba en el puesto ${change.from}`, `It ranked ${change.from}`)}>▼ {t("sale", "lost")}</span>;
    case "moved":
      if (change.places === 0) return <span className="muted">=</span>;
      return change.places > 0
        ? <span className="up" aria-label={t(`Sube ${change.places}`, `Up ${change.places}`)}>▲ {change.places}</span>
        : <span className="down" aria-label={t(`Baja ${-change.places}`, `Down ${-change.places}`)}>▼ {-change.places}</span>;
  }
}

function Position({ row }: { row: Keyword }) {
  if (!row.latest) return row.error ? <span className="down" title={translated(row.error)}>Error</span> : <span className="muted">{t("Pendiente", "Pending")}</span>;
  const stale = row.latest.day !== localDay(new Date());
  return (
    <>
      {row.latest.position === null ? <span className="muted">{t(`Fuera de los ${row.latest.depth}`, `Not in the top ${row.latest.depth}`)}</span> : <strong>{row.latest.position}</strong>}
      {row.latest.source === "itunes" && <span className="tag" title={t("Dato de la fuente de respaldo, que ordena distinto. No entra en los cambios ni en la gráfica.", "From the backup source, which sorts differently. Left out of changes and the chart.")}>{t("respaldo", "backup")}</span>}
      {stale && <span className="tag">{formatDay(row.latest.day)}</span>}
      {row.error && <span className="tag warn" title={t("El último intento falló: ", "The last attempt failed: ") + translated(row.error)}>⚠ {t("falló", "failed")}</span>}
    </>
  );
}

// Ordenar por posición deja al final las ausentes y las que no tienen dato.
const rank = (row: Keyword) => row.latest?.position ?? (row.latest ? 1000 : 2000);
const gain = (change: Change) => (change.kind === "moved" ? change.places : change.kind === "entered" ? 500 : change.kind === "left" ? -500 : null);
const SORTS: Record<string, (a: Keyword, b: Keyword) => number> = {
  term: (a, b) => a.term.localeCompare(b.term, currentLang()),
  position: (a, b) => rank(a) - rank(b),
  change7: (a, b) => (gain(b.change7) ?? -1000) - (gain(a.change7) ?? -1000),
};

function Detail({ row, appId, days, changes, onRemove }: { row: Keyword; appId: number; days: number; changes: ChangeRow[]; onRemove: () => void }) {
  const [top, setTop] = useState<Top | null>(null);
  const [error, setError] = useState("");
  const checkedAt = row.latest?.checkedAt;
  useEffect(() => {
    let current = true;
    setError("");
    call<Top>(`/keywords/${row.id}/top`).then((value) => current && setTop(value), (reason) => current && setError(message(reason)));
    return () => { current = false; };
  }, [row.id, checkedAt]);
  const since = addDays(localDay(new Date()), -days);
  const history = row.history.filter((check) => check.day > since);
  return (
    <section className="card detail" aria-label={t(`Detalle de ${row.term}`, `Details for ${row.term}`)}>
      <header>
        <h2>{row.term} <span className="muted">· {countryName(row.country)}</span></h2>
        <button className="danger" onClick={onRemove}>{t("Dejar de seguir", "Stop tracking")}</button>
      </header>
      <h3>{t("Posición por día", "Daily rank")}</h3>
      <RankChart history={history} marks={changes.filter((change) => change.country === row.country).map((change) => ({ day: change.day, text: change.fields.map((field) => fieldName(field.field)).join(", ") }))} />
      {history.length > 0 && (
        <details>
          <summary>{t("Ver como tabla", "View as table")}</summary>
          <table><thead><tr><th>{t("Día", "Day")}</th><th className="num">{t("Puesto", "Rank")}</th></tr></thead>
            <tbody>{history.toReversed().map((check) => <tr key={check.day}><td>{formatDay(check.day)}</td><td className="num">{check.position ?? t(`Fuera de los ${check.depth}`, `Not in the top ${check.depth}`)}</td></tr>)}</tbody></table>
        </details>
      )}
      <h3>{t("Diez primeras apps", "Top ten apps")}</h3>
      {error && <p className="error">{error}</p>}
      <ol className="top">
        {top?.apps.map((app) => (
          <li key={app.id} className={app.id === appId ? "own" : ""}>
            <span className="num">{app.position}</span>
            {app.icon ? <img src={app.icon} alt="" width={32} height={32} loading="lazy" /> : <span className="noicon" />}
            <a href={`https://apps.apple.com/${row.country}/app/id${app.id}`} target="_blank" rel="noreferrer">{app.name ?? `App ${app.id}`}</a>
            <span className="muted">{app.ratingCount === null ? "" : `${app.ratingCount.toLocaleString(dateLocale())} ${t("valoraciones", "ratings")}`}</span>
          </li>
        ))}
      </ol>
      {top?.apps.length === 0 && <p className="empty">{t("Todavía no hay resultados guardados.", "No saved results yet.")}</p>}
    </section>
  );
}

function AddKeywords({ app, storefronts, onAdded }: { app: App; storefronts: string[]; onAdded: () => Promise<void> }) {
  const [terms, setTerms] = useState("");
  const [countries, setCountries] = useState([app.country]);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      await call(`/apps/${app.id}/keywords`, "POST", { terms, countries });
      setTerms("");
      await onAdded();
    } catch (reason) {
      setError(message(reason));
    } finally {
      setBusy(false);
    }
  };
  return (
    <form className="card add" onSubmit={submit}>
      <label>{t("Palabras clave, separadas por comas o líneas", "Keywords, separated by commas or new lines")}
        <textarea rows={2} value={terms} onChange={(event) => setTerms(event.target.value)} placeholder={t("control de gastos, ahorro, presupuesto", "expense tracker, savings, budget")} required />
      </label>
      <div className="row">
        {countries.map((code) => (
          <button type="button" className="chip" key={code} onClick={() => setCountries(countries.filter((c) => c !== code))} aria-label={t(`Quitar ${countryName(code)}`, `Remove ${countryName(code)}`)}>{countryName(code)} ✕</button>
        ))}
        <select aria-label={t("Añadir país", "Add country")} value="" onChange={(event) => setCountries([...countries, event.target.value])}>
          <option value="" disabled>{t("Añadir país…", "Add country…")}</option>
          {storefronts.filter((code) => !countries.includes(code)).map((code) => <option key={code} value={code}>{countryName(code)}</option>)}
        </select>
        <button className="primary" disabled={busy || countries.length === 0}>{t("Seguir palabras", "Track keywords")}</button>
      </div>
      {error && <p className="error" role="alert">{error}</p>}
    </form>
  );
}

function AppView({ app, apps, storefronts, progress, startCheck, reloadApps }: { app: App; apps: App[]; storefronts: string[]; progress: Progress; startCheck: (body: object) => Promise<void>; reloadApps: () => Promise<void> }) {
  const [tab, setTab] = useState<"track" | "research" | "improve" | "changes" | "reviews" | "gaps">("track");
  const [rows, setRows] = useState<Keyword[] | null>(null);
  const [changes, setChanges] = useState<ChangeRow[]>([]);
  const [error, setError] = useState("");
  const [country, setCountry] = useState("");
  const [days, setDays] = useState(30);
  const [sort, setSort] = useState("position");
  const [selected, setSelected] = useState<number | null>(null);
  const load = useCallback(async () => {
    try {
      const [nextRows, nextChanges] = await Promise.all([call<Keyword[]>(`/apps/${app.id}/keywords`), call<ChangeRow[]>(`/apps/${app.id}/changes`)]);
      setRows(nextRows);
      setChanges(nextChanges);
      setError("");
    } catch (reason) {
      setError(message(reason));
    }
  }, [app.id]);
  useEffect(() => void load(), [load, tab, progress.done, progress.running]);

  const act = async (work: () => Promise<unknown>) => {
    try {
      await work();
      await Promise.all([load(), reloadApps()]);
    } catch (reason) {
      setError(message(reason));
    }
  };
  const countries = [...new Set(rows?.map((row) => row.country))];
  const filter = countries.includes(country) ? country : "";
  const visible = (rows ?? []).filter((row) => !filter || row.country === filter).sort(SORTS[sort]);
  const detail = visible.find((row) => row.id === selected);
  const header = (key: string, label: ReactNode, numeric = false) => (
    <th className={numeric ? "num" : ""} aria-sort={sort === key ? (key === "change7" ? "descending" : "ascending") : "none"}><button onClick={() => setSort(key)}>{label}{sort === key ? (key === "change7" ? " ↓" : " ↑") : ""}</button></th>
  );
  return (
    <>
      <header className="title">
        {app.icon && <img src={app.icon} alt="" width={48} height={48} />}
        <div><h1>{app.name}</h1><p className="muted">{app.seller}{app.rating !== null && ` · ★ ${app.rating.toFixed(1)} (${app.ratingCount?.toLocaleString(dateLocale())}) ${t("en", "in")} ${countryName(app.country)}`}</p></div>
        <label title={t("De los competidores solo se avisa cuando cambian la ficha", "For competitors, you are only alerted when their listing changes")}><input type="checkbox" checked={!app.own} onChange={(event) => { const own = !event.target.checked; void act(() => call(`/apps/${app.id}`, "PATCH", { own })); }} /> {t("Es de un competidor", "Competitor's app")}</label>
        <button disabled={progress.running || !rows?.length} onClick={() => act(() => startCheck({ appId: app.id, force: true }))}>{t("Comprobar ahora", "Check now")}</button>
        <a className="button" href={`/api/apps/${app.id}/export.csv?lang=${currentLang()}`}>{t("Exportar CSV", "Export CSV")}</a>
        <button className="danger" onClick={() => confirm(t(`¿Quitar ${app.name} de la lista? El historial de búsquedas se conserva.`, `Remove ${app.name} from the list? Its search history is kept.`)) && act(() => call(`/apps/${app.id}`, "DELETE"))}>{t("Quitar", "Remove")}</button>
      </header>
      <div className="tabs" role="group" aria-label={t("Secciones", "Sections")}>
        {([["track", t("Seguimiento", "Tracking")], ["research", t("Investigar", "Research")], ["improve", t("Mejorar", "Improve")], ["changes", t("Cambios", "Changes")], ["reviews", t("Reseñas", "Reviews")], ["gaps", t("Competidores", "Competitors")]] as const).map(([key, label]) => <button key={key} aria-pressed={tab === key} onClick={() => setTab(key)}>{label}</button>)}
      </div>
      {tab === "research" && <ResearchView app={app} storefronts={storefronts} reloadApps={reloadApps} />}
      {tab === "improve" && <ImproveView app={app} />}
      {tab === "changes" && <ChangesView changes={changes} />}
      {tab === "reviews" && <ReviewsView app={app} done={progress.done} />}
      {tab === "gaps" && <GapsView app={app} apps={apps} reloadApps={reloadApps} />}
      {tab === "track" && <>
      <AddKeywords app={app} storefronts={storefronts} onAdded={async () => { await startCheck({}).catch(() => undefined); await Promise.all([load(), reloadApps()]); }} />
      {error && <p className="error" role="alert">{error}</p>}
      {rows?.length === 0 && <p className="empty">{t("Añade las primeras palabras clave para empezar a medir.", "Add your first keywords to start tracking.")}</p>}
      {rows && rows.length > 0 && (
        <>
          <div className="row filters">
            <label>{t("Periodo", "Period")} <select value={days} onChange={(event) => setDays(Number(event.target.value))}><option value={7}>{t("7 días", "7 days")}</option><option value={30}>{t("30 días", "30 days")}</option><option value={90}>{t("90 días", "90 days")}</option></select></label>
            <label>{t("País", "Country")} <select value={filter} onChange={(event) => setCountry(event.target.value)}><option value="">{t("Todos", "All")}</option>{countries.map((code) => <option key={code} value={code}>{countryName(code)}</option>)}</select></label>
          </div>
          <div className="columns">
            <div className="card scroll">
              <table>
                <thead><tr>{header("term", t("Palabra", "Keyword"))}<th>{t("País", "Country")}</th>{header("position", t("Puesto", "Rank"), true)}<th className="num">{t("1 día", "1 day")}</th>{header("change7", t("7 días", "7 days"), true)}<th className="num">{t("30 días", "30 days")}</th></tr></thead>
                <tbody>
                  {visible.map((row) => (
                    <tr key={row.id} className={row.id === selected ? "selected" : ""} onClick={() => setSelected(row.id)}>
                      <td><button className="link" aria-expanded={row.id === selected}>{row.term}</button></td>
                      <td>{countryName(row.country)}</td><td className="num"><Position row={row} /></td>
                      <td className="num"><ChangeCell change={row.change1} /></td><td className="num"><ChangeCell change={row.change7} /></td><td className="num"><ChangeCell change={row.change30} /></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {detail
              ? <Detail key={detail.id} row={detail} appId={app.id} days={days} changes={changes} onRemove={() => act(() => call(`/apps/${app.id}/keywords/${detail.id}`, "DELETE"))} />
              : <p className="card empty">{t("Elige una palabra para ver su evolución y quién ocupa los primeros puestos.", "Choose a keyword to see its history and who holds the top spots.")}</p>}
          </div>
        </>
      )}
      </>}
    </>
  );
}

/** Tienda para un número de app sin país: la del navegador, si existe. */
const homeCountry = (storefronts: string[]): string => {
  if (currentLang() === "es") return "es";
  const region = new Intl.Locale(navigator.language).region?.toLowerCase();
  return region && storefronts.includes(region) ? region : "us";
};

const IDLE: Progress = { running: false, total: 0, done: 0, failed: 0, message: null };

function Root() {
  const [apps, setApps] = useState<App[] | null>(null);
  const [storefronts, setStorefronts] = useState<string[]>([]);
  const [current, setCurrent] = useState<number | null>(null);
  const [progress, setProgress] = useState(IDLE);
  const [alerts, setAlerts] = useState<Alert[]>([]);
  const [showAlerts, setShowAlerts] = useState(false);
  const [reference, setReference] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  // El idioma vive en i18n.ts; este estado solo hace que se vuelva a pintar todo sin perder lo escrito.
  const [lang, setLangState] = useState(currentLang());
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);

  const loadApps = useCallback(async () => setApps(await call<App[]>("/apps")), []);
  const loadAlerts = useCallback(async () => setAlerts(await call<Alert[]>("/alerts")), []);
  useEffect(() => void loadAlerts().catch(() => undefined), [loadAlerts, progress.running]);
  const poll = useCallback(async () => {
    clearTimeout(timer.current);
    try {
      const next = await call<Progress>("/check");
      setProgress(next);
      timer.current = setTimeout(poll, next.running ? 1500 : 15_000);
    } catch {
      timer.current = setTimeout(poll, 15_000);
    }
  }, []);
  useEffect(() => {
    loadApps().catch((reason) => setError(message(reason)));
    call<string[]>("/storefronts").then((codes) => setStorefronts(codes), () => undefined);
    void poll();
    return () => clearTimeout(timer.current);
  }, [loadApps, poll]);

  const startCheck = useCallback(async (body: object) => {
    try {
      await call("/check", "POST", body);
    } finally {
      await poll();
    }
  }, [poll]);
  const add = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      const added = await call<App>("/apps", "POST", { reference, country: homeCountry(storefronts) });
      setReference("");
      await loadApps();
      setCurrent(added.id);
      setShowAlerts(false);
    } catch (reason) {
      setError(message(reason));
    } finally {
      setBusy(false);
    }
  };
  const unread = alerts.filter((alert) => !alert.read).length;
  const open = (id: number) => { setCurrent(id); setShowAlerts(false); };
  const app = apps?.find((item) => item.id === current) ?? apps?.[0];
  const sortedStorefronts = storefronts.toSorted((a, b) => countryName(a).localeCompare(countryName(b), lang));
  return (
    <div className="layout">
      <nav>
        <p className="brand">ASO App</p>
        {!!apps?.length && <ul><li><button aria-current={showAlerts} onClick={() => setShowAlerts(true)}><span>{t("Avisos", "Alerts")}</span>{unread > 0 && <small className="badge" aria-label={t(`${unread} sin leer`, `${unread} unread`)}>{unread}</small>}</button></li></ul>}
        <ul>{apps?.map((item) => (
          <li key={item.id}><button aria-current={!showAlerts && item.id === app?.id} onClick={() => open(item.id)}>
            {item.icon && <img src={item.icon} alt="" width={28} height={28} />}<span>{item.name}</span><small>{item.keywordCount}</small>
          </button></li>
        ))}</ul>
        <form onSubmit={add}>
          <label>{t("Añadir app", "Add app")}
            <input value={reference} onChange={(event) => setReference(event.target.value)} placeholder="https://apps.apple.com/…" required />
          </label>
          <button className="primary" disabled={busy}>{busy ? t("Buscando…", "Searching…") : t("Añadir", "Add")}</button>
          {error && <p className="error" role="alert">{error}</p>}
        </form>
        <div className="status" role="status">
          {progress.running && <>{t(`Comprobando ${Math.min(progress.done + 1, progress.total)} de ${progress.total}`, `Checking ${Math.min(progress.done + 1, progress.total)} of ${progress.total}`)}<progress max={progress.total || 1} value={progress.done} /></>}
          {!progress.running && progress.message && translated(progress.message)}
          {!progress.running && !progress.message && progress.failed > 0 && t(`${progress.failed} comprobaciones fallaron`, `Failed checks: ${progress.failed}`)}
        </div>
        <label className="language">{t("Idioma", "Language")} <select value={lang} onChange={(event) => { const next = event.target.value as Lang; setLang(next); setLangState(next); }}><option value="en">English</option><option value="es">Español</option></select></label>
      </nav>
      <main>
        {showAlerts && <AlertsView alerts={alerts} reload={loadAlerts} onOpen={open} />}
        {app && !showAlerts && <AppView key={app.id} app={app} apps={apps ?? []} storefronts={sortedStorefronts} progress={progress} startCheck={startCheck} reloadApps={loadApps} />}
        {apps?.length === 0 && <div className="welcome"><h1>{t("Empieza por añadir una app", "Start by adding an app")}</h1><p>{t("Pega a la izquierda su enlace de la App Store. Puede ser tuya o de un competidor.", "Paste its App Store link on the left. It can be yours or a competitor's.")}</p></div>}
      </main>
    </div>
  );
}

createRoot(document.getElementById("root")!).render(<Root />);
