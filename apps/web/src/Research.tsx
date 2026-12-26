import { type FormEvent, useCallback, useEffect, useState } from "react";
import type { Factor } from "@aso/core";
import { type App, type Evaluation, type GapRow, type ResearchItem, type ResearchProgress, type ResearchRow, call, countryName, message } from "./api.ts";

const FACTORS: Record<Factor["key"], string> = {
  strength: "Valoraciones acumuladas",
  pace: "Ritmo de valoraciones",
  titles: "Usan la palabra en el nombre",
  quality: "Nota media",
  activity: "Actualizadas hace poco",
};
const ORIGINS = { seed: "inicial", hint: "autocompletado", title: "nombres de apps" };
const NO_SIGNAL = "La App Store no la sugiere al escribirla: no hay señal para estimarla";

function Scores({ evaluation, opportunity }: { evaluation: Evaluation | null; opportunity: number | null }) {
  if (!evaluation) return <><td className="num muted">—</td><td className="num muted">—</td><td className="num muted">—</td></>;
  return (
    <>
      <td className="num"><strong>{opportunity ?? <span className="muted" title={NO_SIGNAL}>—</span>}</strong></td>
      <td className="num">{evaluation.popularity === null ? <span className="muted" title={NO_SIGNAL}>sin señal</span> : <span title="Estimación a partir del autocompletado">{evaluation.popularitySource === "estimate" ? "≈" : ""}{evaluation.popularity}</span>}</td>
      <td className="num">{evaluation.difficulty}</td>
    </>
  );
}

function Track({ row, app, onTracked }: { row: { term: string; country: string; tracked: boolean }; app: App; onTracked: () => Promise<void> }) {
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  if (row.tracked) return <span className="muted">✓ Seguida</span>;
  return (
    <button disabled={busy} title={error} onClick={async () => {
      setBusy(true);
      try {
        await call(`/apps/${app.id}/keywords`, "POST", { terms: row.term, countries: [row.country] });
        await onTracked();
      } catch (reason) {
        setError(message(reason));
      } finally {
        setBusy(false);
      }
    }}>{error ? "⚠ Reintentar" : "Seguir"}</button>
  );
}

const Heads = () => (
  <>
    <th className="num" title="Mucha demanda y poca competencia">Oportunidad</th>
    <th className="num" title="≈ estimada con el autocompletado de la App Store">Popularidad</th>
    <th className="num" title="Fuerza de las diez primeras apps">Dificultad</th>
  </>
);

export function ResearchView({ app, storefronts, reloadApps }: { app: App; storefronts: string[]; reloadApps: () => Promise<void> }) {
  const [items, setItems] = useState<ResearchItem[]>([]);
  const [progress, setProgress] = useState<ResearchProgress | null>(null);
  const [chosen, setChosen] = useState<number | null>(null);
  const [rows, setRows] = useState<ResearchRow[]>([]);
  const [open, setOpen] = useState<number | null>(null);
  const [seed, setSeed] = useState("");
  const [country, setCountry] = useState(app.country);
  const [error, setError] = useState("");
  const current = items.find((item) => item.id === chosen) ?? items[0];
  const currentId = current?.id;
  const running = progress?.running ?? false;

  const loadItems = useCallback(async () => {
    const next = await call<{ items: ResearchItem[]; progress: ResearchProgress }>("/research");
    setItems(next.items);
    setProgress(next.progress);
  }, []);
  const loadRows = useCallback(async () => {
    setRows(currentId === undefined ? [] : await call<ResearchRow[]>(`/research/${currentId}?app=${app.id}`));
  }, [currentId, app.id]);
  useEffect(() => void loadItems().catch((reason) => setError(message(reason))), [loadItems]);
  useEffect(() => void loadRows().catch((reason) => setError(message(reason))), [loadRows, progress?.done, running]);
  useEffect(() => {
    if (!running) return;
    const timer = setInterval(() => void loadItems().catch(() => undefined), 2000);
    return () => clearInterval(timer);
  }, [running, loadItems]);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setError("");
    try {
      const { id } = await call<{ id: number }>("/research", "POST", { seed, country });
      setChosen(id);
      setSeed("");
      await loadItems();
    } catch (reason) {
      setError(message(reason));
    }
  };
  const remove = async (id: number) => {
    try {
      await call(`/research/${id}`, "DELETE");
      setChosen(null);
      await loadItems();
    } catch (reason) {
      setError(message(reason));
    }
  };
  const sorted = rows.toSorted((a, b) => (b.opportunity ?? -1) - (a.opportunity ?? -1));
  return (
    <>
      <form className="card add" onSubmit={submit}>
        <div className="row">
          <label className="grow">Palabra o frase de partida<input value={seed} onChange={(event) => setSeed(event.target.value)} placeholder="gastos" maxLength={100} required /></label>
          <label>País<br /><select value={country} onChange={(event) => setCountry(event.target.value)}>{storefronts.map((code) => <option key={code} value={code}>{countryName(code)}</option>)}</select></label>
          <button className="primary" disabled={running}>Investigar</button>
        </div>
        <p className="muted small">Busca hasta 20 variantes y las puntúa. Tarda unos minutos porque respeta el ritmo de Apple; puedes seguir usando la app.</p>
        {running && progress && <div className="small" role="status">{progress.total === 0 ? "Buscando variantes…" : `Puntuando ${Math.min(progress.done + 1, progress.total)} de ${progress.total}`}<progress max={progress.total || 1} value={progress.done} /></div>}
        {!running && progress?.message && <p className="error" role="alert">{progress.message}</p>}
        {error && <p className="error" role="alert">{error}</p>}
      </form>
      {current && (
        <div className="row filters">
          <label>Investigación <select value={current.id} onChange={(event) => setChosen(Number(event.target.value))}>{items.map((item) => <option key={item.id} value={item.id}>{item.seed} · {countryName(item.country)} · {new Date(item.createdAt).toLocaleDateString("es-ES")}</option>)}</select></label>
          <button className="danger" disabled={running && progress?.researchId === current.id} onClick={() => remove(current.id)}>Borrar</button>
        </div>
      )}
      {sorted.length > 0 && (
        <div className="card scroll">
          <table>
            <thead><tr><th>Palabra</th><Heads /><th className="num">Tu puesto</th><th>Origen</th><th /></tr></thead>
            {sorted.map((row) => (
              <tbody key={row.id}>
                <tr>
                  <td><button className="link" aria-expanded={open === row.id} onClick={() => setOpen(open === row.id ? null : row.id)}>{row.term}</button>
                    {row.evaluation?.brand && <span className="tag warn" title="Parece el nombre de otra app. Usar marcas ajenas puede causar un rechazo.">⚠ posible marca</span>}
                    {row.error && !row.evaluation && <span className="tag warn" title={row.error}>⚠ falló</span>}</td>
                  <Scores evaluation={row.evaluation} opportunity={row.opportunity} />
                  <td className="num">{row.position ?? <span className="muted">{row.evaluation ? "fuera" : "—"}</span>}</td>
                  <td className="muted">{ORIGINS[row.origin]}</td>
                  <td className="num"><Track row={row} app={app} onTracked={async () => { await Promise.all([loadRows(), reloadApps()]); }} /></td>
                </tr>
                {open === row.id && row.evaluation && (
                  <tr><td colSpan={7}><p className="small muted">Por qué la dificultad es {row.evaluation.difficulty}, según las diez primeras apps:</p>
                    <ul className="factors">{row.evaluation.factors.map((factor) => <li key={factor.key}><span>{FACTORS[factor.key]}</span><meter min={0} max={1} value={factor.value} aria-label={FACTORS[factor.key]} /><span className="num">{Math.round(factor.value * 100)}</span><span className="muted">pesa {Math.round(factor.weight * 100)} %</span></li>)}</ul></td></tr>
                )}
              </tbody>
            ))}
          </table>
        </div>
      )}
      {items.length === 0 && <p className="empty">Escribe una palabra relacionada con tu app para descubrir otras y saber cuáles merecen la pena.</p>}
    </>
  );
}

export function GapsView({ app, apps, reloadApps }: { app: App; apps: App[]; reloadApps: () => Promise<void> }) {
  const others = apps.filter((item) => item.id !== app.id);
  const [chosen, setChosen] = useState<number | null>(null);
  const [rows, setRows] = useState<GapRow[] | null>(null);
  const [error, setError] = useState("");
  const rival = others.find((item) => item.id === chosen) ?? others[0];
  const rivalId = rival?.id;
  const load = useCallback(async () => {
    if (rivalId === undefined) return;
    try {
      setRows(await call<GapRow[]>(`/apps/${app.id}/gaps?competitor=${rivalId}`));
      setError("");
    } catch (reason) {
      setError(message(reason));
    }
  }, [app.id, rivalId]);
  useEffect(() => void load(), [load]);
  if (!rival) return <p className="empty">Añade la app de un competidor con el formulario de la izquierda para compararla con {app.name}.</p>;
  return (
    <>
      <div className="row filters"><label>Competidor <select value={rival.id} onChange={(event) => setChosen(Number(event.target.value))}>{others.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label></div>
      <p className="muted small">Palabras en las que {rival.name} está entre los 50 primeros y por delante de ti. Sale de las búsquedas de los últimos 30 días: cuantas más palabras sigas o investigues, más completa será.</p>
      {error && <p className="error" role="alert">{error}</p>}
      {rows?.length === 0 && <p className="empty">No hay ninguna con los datos actuales.</p>}
      {rows && rows.length > 0 && (
        <div className="card scroll"><table>
          <thead><tr><th>Palabra</th><th>País</th><th className="num">Su puesto</th><th className="num">Tu puesto</th><Heads /><th /></tr></thead>
          <tbody>{rows.map((row) => (
            <tr key={row.id}><td>{row.term}{row.evaluation?.brand && <span className="tag warn">⚠ posible marca</span>}</td><td>{countryName(row.country)}</td><td className="num">{row.theirs}</td><td className="num">{row.mine ?? <span className="muted">fuera</span>}</td>
              <Scores evaluation={row.evaluation} opportunity={row.opportunity} />
              <td className="num"><Track row={row} app={app} onTracked={async () => { await Promise.all([load(), reloadApps()]); }} /></td></tr>
          ))}</tbody>
        </table></div>
      )}
    </>
  );
}
