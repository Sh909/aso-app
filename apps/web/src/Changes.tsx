import { useState } from "react";
import type { Impact, Text, TrackedField } from "@aso/core";
import { type ChangeRow, countryName, formatDay } from "./api.ts";
import { dateLocale, t } from "./i18n.ts";

const FIELD_NAMES: Record<TrackedField, Text> = {
  title: ["Nombre", "Name"], subtitle: ["Subtítulo", "Subtitle"], keywords: ["Keywords", "Keywords"], description: ["Descripción", "Description"],
  icon: ["Icono", "Icon"], screenshots: ["Capturas", "Screenshots"], price: ["Precio", "Price"], version: ["Versión", "Version"],
};
export const fieldName = (field: TrackedField): string => t(...FIELD_NAMES[field]);
const place = (value: number | null) => value ?? t("fuera", "not found");

function Result({ impact }: { impact: Impact }) {
  if (!impact.result) return null;
  const { rows, improved, worsened, same, visibilityBefore, visibilityAfter } = impact.result;
  const difference = Math.round((visibilityAfter - visibilityBefore) * 10) / 10;
  const format = (value: number) => value.toLocaleString(dateLocale());
  return (
    <>
      <p>{t("Visibilidad", "Visibility")}: <strong>{format(visibilityBefore)} → {format(visibilityAfter)}</strong> <span className={difference > 0 ? "up" : difference < 0 ? "down" : "muted"}>{difference > 0 ? "▲" : difference < 0 ? "▼" : "="} {format(Math.abs(difference))}</span> <span className="muted">· {t(`${improved} suben, ${worsened} bajan, ${same} igual`, `${improved} up, ${worsened} down, ${same} unchanged`)}</span></p>
      <div className="scroll"><table>
        <thead><tr><th>{t("Palabra", "Keyword")}</th><th className="num">{t("Antes", "Before")}</th><th className="num">{t("Después", "After")}</th><th>{t("Relación con el cambio", "Link to the change")}</th></tr></thead>
        <tbody>{rows.map((row) => (
          <tr key={row.term}><td>{row.term}</td><td className="num">{place(row.before)}</td><td className="num"><span className={(row.after ?? 999) < (row.before ?? 999) ? "up" : (row.after ?? 999) > (row.before ?? 999) ? "down" : ""}>{place(row.after)}</span></td><td className="muted">{row.touched ? t("Añadida o quitada", "Added or removed") : t("Sin relación directa", "No direct link")}</td></tr>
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
      {change.previousDay < change.day && <p className="small muted">{t(`Detectado este día; la versión anterior se vio por última vez el ${formatDay(change.previousDay)}.`, `Detected on this day; the previous version was last seen on ${formatDay(change.previousDay)}.`)}</p>}
      <dl>{change.fields.map((field) => (
        <div key={field.field}><dt>{fieldName(field.field)}</dt><dd>{field.field === "icon" ? t("Imagen nueva", "New image") : field.field === "description" ? t("Texto modificado", "Text edited") : field.field === "screenshots" ? (field.before === field.after ? t(`${field.after} capturas, alguna distinta`, `${field.after} screenshots, some different`) : t(`De ${field.before} a ${field.after} capturas`, `From ${field.before} to ${field.after} screenshots`)) : <><del>{field.before || t("vacío", "empty")}</del> → <ins>{field.after || t("vacío", "empty")}</ins></>}</dd></div>
      ))}</dl>
      {ready.length > 0 && <div className="tabs" role="group" aria-label={t("Plazo", "Time frame")}>{ready.map((impact) => <button key={impact.days} aria-pressed={impact === shown} onClick={() => setDays(impact.days)}>{t(`A los ${impact.days} días`, `After ${impact.days} days`)}</button>)}</div>}
      {shown && <Result impact={shown} />}
      {shown && others.length > 0 && <p className="small down">⚠ {t(`Hubo otros cambios cerca (${others.map(formatDay).join(", ")}): no se puede saber cuál causó el efecto.`, `There were other changes close by (${others.map(formatDay).join(", ")}), so it is impossible to tell which one had the effect.`)}</p>}
      {next ? <p className="small muted">{t(`Próximo resultado, a los ${next.days} días: ${formatDay(next.readyOn)}.`, `Next result, after ${next.days} days: ${formatDay(next.readyOn)}.`)}</p> : ready.length === 0 && <p className="small muted">{t("Faltan mediciones de antes o de después para comparar.", "There are not enough checks before or after the change to compare.")}</p>}
    </section>
  );
}

export function ChangesView({ changes }: { changes: ChangeRow[] }) {
  if (changes.length === 0) return <p className="empty">{t("Todavía no se ha detectado ningún cambio. La ficha pública se revisa cada día; los cambios del campo de keywords aparecen al registrarlos en «Mejorar».", "No changes detected yet. The public listing is checked daily; keyword field changes appear once you save them under “Improve”.")}</p>;
  return (
    <>
      <p className="small muted">{t("Compara el puesto habitual de la semana anterior con el de los tres últimos días de cada plazo. Que las posiciones se muevan después de un cambio no demuestra que el cambio sea la causa: fíjate en si las palabras relacionadas se mueven más que las demás.", "Compares the usual rank in the week before with the last three days of each time frame. Ranks moving after a change does not prove the change caused it: look at whether the linked keywords move more than the rest.")}</p>
      {changes.map((change) => <Change key={`${change.country}${change.day}`} change={change} />)}
    </>
  );
}
