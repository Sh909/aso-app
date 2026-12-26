import { type FormEvent, useCallback, useEffect, useState } from "react";
import type { Factor, Text } from "@aso/core";
import { type App, type Evaluation, type GapRow, type ResearchItem, type ResearchProgress, type ResearchRow, call, countryName, message, translated } from "./api.ts";
import { dateLocale, t } from "./i18n.ts";

const FACTORS: Record<Factor["key"], Text> = {
  strength: ["Valoraciones acumuladas", "Total ratings"],
  pace: ["Ritmo de valoraciones", "Rating pace"],
  titles: ["Usan la palabra en el nombre", "Use the keyword in their name"],
  quality: ["Nota media", "Average score"],
  activity: ["Actualizadas hace poco", "Recently updated"],
};
const ORIGINS: Record<ResearchRow["origin"], Text> = { seed: ["inicial", "starting word"], hint: ["autocompletado", "autocomplete"], title: ["nombres de apps", "app names"] };
const noSignal = () => t("La App Store no la sugiere al escribirla: no hay señal para estimarla", "The App Store does not suggest it as you type, so there is no signal to estimate from");

function Scores({ evaluation, opportunity }: { evaluation: Evaluation | null; opportunity: number | null }) {
  if (!evaluation) return <><td className="num muted">—</td><td className="num muted">—</td><td className="num muted">—</td></>;
  return (
    <>
      <td className="num"><strong>{opportunity ?? <span className="muted" title={noSignal()}>—</span>}</strong></td>
      <td className="num">{evaluation.popularity === null ? <span className="muted" title={noSignal()}>{t("sin señal", "no signal")}</span> : <span title={t("Estimación a partir del autocompletado", "Estimated from autocomplete")}>{evaluation.popularitySource === "estimate" ? "≈" : ""}{evaluation.popularity}</span>}</td>
      <td className="num">{evaluation.difficulty}</td>
    </>
  );
}

function Track({ row, app, onTracked }: { row: { term: string; country: string; tracked: boolean }; app: App; onTracked: () => Promise<void> }) {
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  if (row.tracked) return <span className="muted">✓ {t("Seguida", "Tracked")}</span>;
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
    }}>{error ? t("⚠ Reintentar", "⚠ Retry") : t("Seguir", "Track")}</button>
  );
}

const Heads = () => (
  <>
    <th className="num" title={t("Mucha demanda y poca competencia", "High demand and low competition")}>{t("Oportunidad", "Opportunity")}</th>
    <th className="num" title={t("≈ estimada con el autocompletado de la App Store", "≈ estimated from App Store autocomplete")}>{t("Popularidad", "Popularity")}</th>
    <th className="num" title={t("Fuerza de las diez primeras apps", "Strength of the top ten apps")}>{t("Dificultad", "Difficulty")}</th>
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
          <label className="grow">{t("Palabra o frase de partida", "Starting word or phrase")}<input value={seed} onChange={(event) => setSeed(event.target.value)} placeholder={t("gastos", "budget")} maxLength={100} required /></label>
          <label>{t("País", "Country")}<br /><select value={country} onChange={(event) => setCountry(event.target.value)}>{storefronts.map((code) => <option key={code} value={code}>{countryName(code)}</option>)}</select></label>
          <button className="primary" disabled={running}>{t("Investigar", "Research")}</button>
        </div>
        <p className="muted small">{t("Busca hasta 20 variantes y las puntúa. Tarda unos minutos porque respeta el ritmo de Apple; puedes seguir usando la app.", "Finds up to 20 variants and scores them. It takes a few minutes to stay within Apple's rate limit; you can keep using the app.")}</p>
        {running && progress && <div className="small" role="status">{progress.total === 0 ? t("Buscando variantes…", "Finding variants…") : t(`Puntuando ${Math.min(progress.done + 1, progress.total)} de ${progress.total}`, `Scoring ${Math.min(progress.done + 1, progress.total)} of ${progress.total}`)}<progress max={progress.total || 1} value={progress.done} /></div>}
        {!running && progress?.message && <p className="error" role="alert">{translated(progress.message)}</p>}
        {error && <p className="error" role="alert">{error}</p>}
      </form>
      {current && (
        <div className="row filters">
          <label>{t("Investigación", "Research")} <select value={current.id} onChange={(event) => setChosen(Number(event.target.value))}>{items.map((item) => <option key={item.id} value={item.id}>{item.seed} · {countryName(item.country)} · {new Date(item.createdAt).toLocaleDateString(dateLocale())}</option>)}</select></label>
          <button className="danger" disabled={running && progress?.researchId === current.id} onClick={() => remove(current.id)}>{t("Borrar", "Delete")}</button>
        </div>
      )}
      {sorted.length > 0 && (
        <div className="card scroll">
          <table>
            <thead><tr><th>{t("Palabra", "Keyword")}</th><Heads /><th className="num">{t("Tu puesto", "Your rank")}</th><th>{t("Origen", "Source")}</th><th /></tr></thead>
            {sorted.map((row) => (
              <tbody key={row.id}>
                <tr>
                  <td><button className="link" aria-expanded={open === row.id} onClick={() => setOpen(open === row.id ? null : row.id)}>{row.term}</button>
                    {row.evaluation?.brand && <span className="tag warn" title={t("Parece el nombre de otra app. Usar marcas ajenas puede causar un rechazo.", "It looks like another app's name. Using other brands can get your app rejected.")}>⚠ {t("posible marca", "possible brand")}</span>}
                    {row.error && !row.evaluation && <span className="tag warn" title={translated(row.error)}>⚠ {t("falló", "failed")}</span>}</td>
                  <Scores evaluation={row.evaluation} opportunity={row.opportunity} />
                  <td className="num">{row.position ?? <span className="muted">{row.evaluation ? t("fuera", "not found") : "—"}</span>}</td>
                  <td className="muted">{t(...ORIGINS[row.origin])}</td>
                  <td className="num"><Track row={row} app={app} onTracked={async () => { await Promise.all([loadRows(), reloadApps()]); }} /></td>
                </tr>
                {open === row.id && row.evaluation && (
                  <tr><td colSpan={7}><p className="small muted">{t(`Por qué la dificultad es ${row.evaluation.difficulty}, según las diez primeras apps:`, `Why the difficulty is ${row.evaluation.difficulty}, based on the top ten apps:`)}</p>
                    <ul className="factors">{row.evaluation.factors.map((factor) => <li key={factor.key}><span>{t(...FACTORS[factor.key])}</span><meter min={0} max={1} value={factor.value} aria-label={t(...FACTORS[factor.key])} /><span className="num">{Math.round(factor.value * 100)}</span><span className="muted">{t(`pesa ${Math.round(factor.weight * 100)} %`, `${Math.round(factor.weight * 100)}% weight`)}</span></li>)}</ul></td></tr>
                )}
              </tbody>
            ))}
          </table>
        </div>
      )}
      {items.length === 0 && <p className="empty">{t("Escribe una palabra relacionada con tu app para descubrir otras y saber cuáles merecen la pena.", "Enter a word related to your app to discover others and see which are worth targeting.")}</p>}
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
  if (!rival) return <p className="empty">{t(`Añade la app de un competidor con el formulario de la izquierda para compararla con ${app.name}.`, `Add a competitor's app with the form on the left to compare it with ${app.name}.`)}</p>;
  return (
    <>
      <div className="row filters"><label>{t("Competidor", "Competitor")} <select value={rival.id} onChange={(event) => setChosen(Number(event.target.value))}>{others.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label></div>
      <p className="muted small">{t(`Palabras en las que ${rival.name} está entre los 50 primeros y por delante de ti. Sale de las búsquedas de los últimos 30 días: cuantas más palabras sigas o investigues, más completa será.`, `Keywords where ${rival.name} is in the top 50 and ahead of you. Based on searches from the last 30 days: the more keywords you track or research, the more complete it gets.`)}</p>
      {error && <p className="error" role="alert">{error}</p>}
      {rows?.length === 0 && <p className="empty">{t("No hay ninguna con los datos actuales.", "None with the current data.")}</p>}
      {rows && rows.length > 0 && (
        <div className="card scroll"><table>
          <thead><tr><th>{t("Palabra", "Keyword")}</th><th>{t("País", "Country")}</th><th className="num">{t("Su puesto", "Their rank")}</th><th className="num">{t("Tu puesto", "Your rank")}</th><Heads /><th /></tr></thead>
          <tbody>{rows.map((row) => (
            <tr key={row.id}><td>{row.term}{row.evaluation?.brand && <span className="tag warn">⚠ {t("posible marca", "possible brand")}</span>}</td><td>{countryName(row.country)}</td><td className="num">{row.theirs}</td><td className="num">{row.mine ?? <span className="muted">{t("fuera", "not found")}</span>}</td>
              <Scores evaluation={row.evaluation} opportunity={row.opportunity} />
              <td className="num"><Track row={row} app={app} onTracked={async () => { await Promise.all([load(), reloadApps()]); }} /></td></tr>
          ))}</tbody>
        </table></div>
      )}
    </>
  );
}
