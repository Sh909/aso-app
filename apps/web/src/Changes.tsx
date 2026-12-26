import { useState } from "react";
import type { Impact, TrackedField } from "@aso/core";
import { type ChangeRow, countryName, formatDay } from "./api.ts";

export const FIELD_NAMES: Record<TrackedField, string> = {
  title: "Nombre", subtitle: "Subtítulo", keywords: "Keywords", description: "Descripción", icon: "Icono", screenshots: "Capturas", price: "Precio", version: "Versión",
};
const place = (value: number | null) => value ?? "fuera";

function Result({ impact }: { impact: Impact }) {
  if (!impact.result) return null;
  const { rows, improved, worsened, same, visibilityBefore, visibilityAfter } = impact.result;
  const difference = Math.round((visibilityAfter - visibilityBefore) * 10) / 10;
  const format = (value: number) => value.toLocaleString("es-ES");
  return (
    <>
      <p>Visibilidad: <strong>{format(visibilityBefore)} → {format(visibilityAfter)}</strong> <span className={difference > 0 ? "up" : difference < 0 ? "down" : "muted"}>{difference > 0 ? "▲" : difference < 0 ? "▼" : "="} {format(Math.abs(difference))}</span> <span className="muted">· {improved} suben, {worsened} bajan, {same} igual</span></p>
      <div className="scroll"><table>
        <thead><tr><th>Palabra</th><th className="num">Antes</th><th className="num">Después</th><th>Relación con el cambio</th></tr></thead>
        <tbody>{rows.map((row) => (
          <tr key={row.term}><td>{row.term}</td><td className="num">{place(row.before)}</td><td className="num"><span className={(row.after ?? 999) < (row.before ?? 999) ? "up" : (row.after ?? 999) > (row.before ?? 999) ? "down" : ""}>{place(row.after)}</span></td><td className="muted">{row.touched ? "Añadida o quitada" : "Sin relación directa"}</td></tr>
        ))}</tbody>
      </table></div>
    </>
  );
}

function Change({ change }: { change: ChangeRow }) {
  const ready = change.impact.filter((impact) => impact.result);
  const [days, setDays] = useState<number | null>(null);
  const shown = ready.find((impact) => impact.days === days) ?? ready.at(-1);
  // Un cambio posterior al plazo mostrado no pudo influir en él.
  const others = [...new Set(change.others)].filter((day) => shown && day <= shown.readyOn).sort();
  const today = new Date().toLocaleDateString("sv-SE");
  const next = change.impact.find((impact) => impact.readyOn > today);
  return (
    <section className="card change">
      <h2>{formatDay(change.day)} <span className="muted">· {countryName(change.country)}</span></h2>
      {change.previousDay < change.day && <p className="small muted">Detectado este día; la versión anterior se vio por última vez el {formatDay(change.previousDay)}.</p>}
      <dl>{change.fields.map((field) => (
        <div key={field.field}><dt>{FIELD_NAMES[field.field]}</dt><dd>{field.field === "icon" ? "Imagen nueva" : field.field === "description" ? "Texto modificado" : field.field === "screenshots" ? (field.before === field.after ? `${field.after} capturas, alguna distinta` : `De ${field.before} a ${field.after} capturas`) : <><del>{field.before || "vacío"}</del> → <ins>{field.after || "vacío"}</ins></>}</dd></div>
      ))}</dl>
      {ready.length > 0 && <div className="tabs" role="group" aria-label="Plazo">{ready.map((impact) => <button key={impact.days} aria-pressed={impact === shown} onClick={() => setDays(impact.days)}>A los {impact.days} días</button>)}</div>}
      {shown && <Result impact={shown} />}
      {shown && others.length > 0 && <p className="small down">⚠ Hubo otros cambios cerca ({others.map(formatDay).join(", ")}): no se puede saber cuál causó el efecto.</p>}
      {next ? <p className="small muted">Próximo resultado, a los {next.days} días: {formatDay(next.readyOn)}.</p> : ready.length === 0 && <p className="small muted">Faltan mediciones de antes o de después para comparar.</p>}
    </section>
  );
}

export function ChangesView({ changes }: { changes: ChangeRow[] }) {
  if (changes.length === 0) return <p className="empty">Todavía no se ha detectado ningún cambio. La ficha pública se revisa cada día; los cambios del campo de keywords aparecen al registrarlos en «Mejorar».</p>;
  return (
    <>
      <p className="small muted">Compara el puesto habitual de la semana anterior con el de los tres últimos días de cada plazo. Que las posiciones se muevan después de un cambio no demuestra que el cambio sea la causa: fíjate en si las palabras relacionadas se mueven más que las demás.</p>
      {changes.map((change) => <Change key={`${change.country}${change.day}`} change={change} />)}
    </>
  );
}
