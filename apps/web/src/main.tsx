import { type FormEvent, type ReactNode, useCallback, useEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import { type Change, addDays, localDay } from "@aso/core";
import { type App, type ChangeRow, type Keyword, type Progress, type Top, call, countryName, formatDay, message } from "./api.ts";
import { ChangesView, FIELD_NAMES } from "./Changes.tsx";
import { RankChart } from "./Chart.tsx";
import { ImproveView } from "./Improve.tsx";
import { GapsView, ResearchView } from "./Research.tsx";
import "./style.css";

function ChangeCell({ change }: { change: Change }) {
  switch (change.kind) {
    case "none": return <span className="muted" title="Sin dato para comparar">—</span>;
    case "absent": return <span className="muted">fuera</span>;
    case "entered": return <span className="up">▲ entra</span>;
    case "left": return <span className="down" title={`Estaba en el puesto ${change.from}`}>▼ sale</span>;
    case "moved":
      if (change.places === 0) return <span className="muted">=</span>;
      return change.places > 0
        ? <span className="up" aria-label={`Sube ${change.places}`}>▲ {change.places}</span>
        : <span className="down" aria-label={`Baja ${-change.places}`}>▼ {-change.places}</span>;
  }
}

function Position({ row }: { row: Keyword }) {
  if (!row.latest) return row.error ? <span className="down" title={row.error}>Error</span> : <span className="muted">Pendiente</span>;
  const stale = row.latest.day !== localDay(new Date());
  return (
    <>
      {row.latest.position === null ? <span className="muted">Fuera de los {row.latest.depth}</span> : <strong>{row.latest.position}</strong>}
      {row.latest.source === "itunes" && <span className="tag" title="Dato de la fuente de respaldo, que ordena distinto. No entra en los cambios ni en la gráfica.">respaldo</span>}
      {stale && <span className="tag">{formatDay(row.latest.day)}</span>}
      {row.error && <span className="tag warn" title={`El último intento falló: ${row.error}`}>⚠ falló</span>}
    </>
  );
}

// Ordenar por posición deja al final las ausentes y las que no tienen dato.
const rank = (row: Keyword) => row.latest?.position ?? (row.latest ? 1000 : 2000);
const gain = (change: Change) => (change.kind === "moved" ? change.places : change.kind === "entered" ? 500 : change.kind === "left" ? -500 : null);
const SORTS: Record<string, (a: Keyword, b: Keyword) => number> = {
  term: (a, b) => a.term.localeCompare(b.term, "es"),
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
    <section className="card detail" aria-label={`Detalle de ${row.term}`}>
      <header>
        <h2>{row.term} <span className="muted">· {countryName(row.country)}</span></h2>
        <button className="danger" onClick={onRemove}>Dejar de seguir</button>
      </header>
      <h3>Posición por día</h3>
      <RankChart history={history} marks={changes.filter((change) => change.country === row.country).map((change) => ({ day: change.day, text: change.fields.map((field) => FIELD_NAMES[field.field]).join(", ") }))} />
      {history.length > 0 && (
        <details>
          <summary>Ver como tabla</summary>
          <table><thead><tr><th>Día</th><th className="num">Puesto</th></tr></thead>
            <tbody>{history.toReversed().map((check) => <tr key={check.day}><td>{formatDay(check.day)}</td><td className="num">{check.position ?? `Fuera de los ${check.depth}`}</td></tr>)}</tbody></table>
        </details>
      )}
      <h3>Diez primeras apps</h3>
      {error && <p className="error">{error}</p>}
      <ol className="top">
        {top?.apps.map((app) => (
          <li key={app.id} className={app.id === appId ? "own" : ""}>
            <span className="num">{app.position}</span>
            {app.icon ? <img src={app.icon} alt="" width={32} height={32} loading="lazy" /> : <span className="noicon" />}
            <a href={`https://apps.apple.com/${row.country}/app/id${app.id}`} target="_blank" rel="noreferrer">{app.name ?? `App ${app.id}`}</a>
            <span className="muted">{app.ratingCount === null ? "" : `${app.ratingCount.toLocaleString("es-ES")} valoraciones`}</span>
          </li>
        ))}
      </ol>
      {top?.apps.length === 0 && <p className="empty">Todavía no hay resultados guardados.</p>}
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
      <label>Palabras clave, separadas por comas o líneas
        <textarea rows={2} value={terms} onChange={(event) => setTerms(event.target.value)} placeholder="control de gastos, ahorro, presupuesto" required />
      </label>
      <div className="row">
        {countries.map((code) => (
          <button type="button" className="chip" key={code} onClick={() => setCountries(countries.filter((c) => c !== code))} aria-label={`Quitar ${countryName(code)}`}>{countryName(code)} ✕</button>
        ))}
        <select aria-label="Añadir país" value="" onChange={(event) => setCountries([...countries, event.target.value])}>
          <option value="" disabled>Añadir país…</option>
          {storefronts.filter((code) => !countries.includes(code)).map((code) => <option key={code} value={code}>{countryName(code)}</option>)}
        </select>
        <button className="primary" disabled={busy || countries.length === 0}>Seguir palabras</button>
      </div>
      {error && <p className="error" role="alert">{error}</p>}
    </form>
  );
}

function AppView({ app, apps, storefronts, progress, startCheck, reloadApps }: { app: App; apps: App[]; storefronts: string[]; progress: Progress; startCheck: (body: object) => Promise<void>; reloadApps: () => Promise<void> }) {
  const [tab, setTab] = useState<"track" | "research" | "improve" | "changes" | "gaps">("track");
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
        <div><h1>{app.name}</h1><p className="muted">{app.seller}{app.rating !== null && ` · ★ ${app.rating.toFixed(1)} (${app.ratingCount?.toLocaleString("es-ES")}) en ${countryName(app.country)}`}</p></div>
        <button disabled={progress.running || !rows?.length} onClick={() => act(() => startCheck({ appId: app.id, force: true }))}>Comprobar ahora</button>
        <a className="button" href={`/api/apps/${app.id}/export.csv`}>Exportar CSV</a>
        <button className="danger" onClick={() => confirm(`¿Quitar ${app.name} de la lista? El historial de búsquedas se conserva.`) && act(() => call(`/apps/${app.id}`, "DELETE"))}>Quitar</button>
      </header>
      <div className="tabs" role="group" aria-label="Secciones">
        {([["track", "Seguimiento"], ["research", "Investigar"], ["improve", "Mejorar"], ["changes", "Cambios"], ["gaps", "Competidores"]] as const).map(([key, label]) => <button key={key} aria-pressed={tab === key} onClick={() => setTab(key)}>{label}</button>)}
      </div>
      {tab === "research" && <ResearchView app={app} storefronts={storefronts} reloadApps={reloadApps} />}
      {tab === "improve" && <ImproveView app={app} />}
      {tab === "changes" && <ChangesView changes={changes} />}
      {tab === "gaps" && <GapsView app={app} apps={apps} reloadApps={reloadApps} />}
      {tab === "track" && <>
      <AddKeywords app={app} storefronts={storefronts} onAdded={async () => { await startCheck({}).catch(() => undefined); await Promise.all([load(), reloadApps()]); }} />
      {error && <p className="error" role="alert">{error}</p>}
      {rows?.length === 0 && <p className="empty">Añade las primeras palabras clave para empezar a medir.</p>}
      {rows && rows.length > 0 && (
        <>
          <div className="row filters">
            <label>Periodo <select value={days} onChange={(event) => setDays(Number(event.target.value))}><option value={7}>7 días</option><option value={30}>30 días</option><option value={90}>90 días</option></select></label>
            <label>País <select value={filter} onChange={(event) => setCountry(event.target.value)}><option value="">Todos</option>{countries.map((code) => <option key={code} value={code}>{countryName(code)}</option>)}</select></label>
          </div>
          <div className="columns">
            <div className="card scroll">
              <table>
                <thead><tr>{header("term", "Palabra")}<th>País</th>{header("position", "Puesto", true)}<th className="num">1 día</th>{header("change7", "7 días", true)}<th className="num">30 días</th></tr></thead>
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
              : <p className="card empty">Elige una palabra para ver su evolución y quién ocupa los primeros puestos.</p>}
          </div>
        </>
      )}
      </>}
    </>
  );
}

const IDLE: Progress = { running: false, total: 0, done: 0, failed: 0, message: null };

function Root() {
  const [apps, setApps] = useState<App[] | null>(null);
  const [storefronts, setStorefronts] = useState<string[]>([]);
  const [current, setCurrent] = useState<number | null>(null);
  const [progress, setProgress] = useState(IDLE);
  const [reference, setReference] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);

  const loadApps = useCallback(async () => setApps(await call<App[]>("/apps")), []);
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
    call<string[]>("/storefronts").then((codes) => setStorefronts(codes.sort((a, b) => countryName(a).localeCompare(countryName(b), "es"))), () => undefined);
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
      const added = await call<App>("/apps", "POST", { reference });
      setReference("");
      await loadApps();
      setCurrent(added.id);
    } catch (reason) {
      setError(message(reason));
    } finally {
      setBusy(false);
    }
  };
  const app = apps?.find((item) => item.id === current) ?? apps?.[0];
  return (
    <div className="layout">
      <nav>
        <p className="brand">ASO App</p>
        <ul>{apps?.map((item) => (
          <li key={item.id}><button aria-current={item.id === app?.id} onClick={() => setCurrent(item.id)}>
            {item.icon && <img src={item.icon} alt="" width={28} height={28} />}<span>{item.name}</span><small>{item.keywordCount}</small>
          </button></li>
        ))}</ul>
        <form onSubmit={add}>
          <label>Añadir app
            <input value={reference} onChange={(event) => setReference(event.target.value)} placeholder="https://apps.apple.com/…" required />
          </label>
          <button className="primary" disabled={busy}>{busy ? "Buscando…" : "Añadir"}</button>
          {error && <p className="error" role="alert">{error}</p>}
        </form>
        <div className="status" role="status">
          {progress.running && <>Comprobando {Math.min(progress.done + 1, progress.total)} de {progress.total}<progress max={progress.total || 1} value={progress.done} /></>}
          {!progress.running && progress.message}
          {!progress.running && !progress.message && progress.failed > 0 && `${progress.failed} comprobaciones fallaron`}
        </div>
      </nav>
      <main>
        {app && <AppView key={app.id} app={app} apps={apps ?? []} storefronts={storefronts} progress={progress} startCheck={startCheck} reloadApps={loadApps} />}
        {apps?.length === 0 && <div className="welcome"><h1>Empieza por añadir una app</h1><p>Pega a la izquierda su enlace de la App Store. Puede ser tuya o de un competidor.</p></div>}
      </main>
    </div>
  );
}

createRoot(document.getElementById("root")!).render(<Root />);
