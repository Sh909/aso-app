import { useEffect, useState } from "react";
import { type Average, type Review, type ReviewSummary, type Topic, buildReviewBrief } from "@aso/core";
import { type App, call, countryName, formatDay, message } from "./api.ts";
import { currentLang, dateLocale, t } from "./i18n.ts";

interface Data { countries: string[]; summary: ReviewSummary; reviews: Review[] }
const PAGE = 20;
/** Con menos reseñas, una sola cambia mucho el resumen. */
const FEW = 20;

function Score({ label, value }: { label: string; value: Average }) {
  return <div><dt>{label}</dt><dd><strong>{value.average === null ? "—" : `${value.average.toLocaleString(dateLocale(), { minimumFractionDigits: 1, maximumFractionDigits: 1 })} ★`}</strong> <span className="muted">({value.count.toLocaleString(dateLocale())})</span></dd></div>;
}

function Topics({ title, topics, chosen, onChoose }: { title: string; topics: Topic[]; chosen: string; onChoose: (phrase: string) => void }) {
  return (
    <div><h3>{title}</h3>
      {topics.length === 0 ? <p className="muted small">{t("Nada se repite lo suficiente.", "Nothing comes up often enough.")}</p>
        : <div className="row">{topics.map((topic) => <button className="chip" key={topic.phrase} aria-pressed={chosen === topic.phrase} onClick={() => onChoose(chosen === topic.phrase ? "" : topic.phrase)}>{topic.phrase} <span className="muted">{topic.count}</span></button>)}</div>}
    </div>
  );
}

export function ReviewsView({ app, done }: { app: App; done: number }) {
  const [data, setData] = useState<Data | null>(null);
  const [country, setCountry] = useState("");
  const [rating, setRating] = useState(0);
  const [phrase, setPhrase] = useState("");
  const [shown, setShown] = useState(PAGE);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  useEffect(() => {
    let current = true;
    call<Data>(`/apps/${app.id}/reviews${country ? `?country=${country}` : ""}`).then((value) => { if (current) { setData(value); setError(""); } }, (reason) => current && setError(message(reason)));
    return () => { current = false; };
  }, [app.id, country, done]);
  if (error) return <p className="error" role="alert">{error}</p>;
  if (!data) return null;
  if (data.countries.length === 0) return <p className="empty">{t("Todavía no hay reseñas guardadas. Se consultan una vez al día en el país de la app y en los de sus palabras; puede que aún no tenga ninguna.", "No saved reviews yet. They are fetched once a day for the app's country and those of its keywords; it may not have any.")}</p>;
  const { summary } = data;
  const reviews = data.reviews.filter((review) => (!rating || review.rating === rating) && (!phrase || `${review.title}\n${review.body}`.normalize("NFC").toLowerCase().includes(phrase)));
  const most = Math.max(1, ...summary.stars);
  const choose = (value: string) => { setPhrase(value); setShown(PAGE); };
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(buildReviewBrief(app.name, data.reviews, currentLang()));
      setNotice(t("Encargo copiado con las reseñas malas y las más recientes. Pégalo en Claude.", "Prompt copied with the bad reviews and the most recent ones. Paste it into Claude."));
    } catch (reason) {
      setNotice(message(reason));
    }
  };
  return (
    <>
      <div className="row filters">
        <label>{t("País", "Country")} <select value={country} onChange={(event) => { setCountry(event.target.value); choose(""); }}><option value="">{t("Todos", "All")}</option>{data.countries.map((code) => <option key={code} value={code}>{countryName(code)}</option>)}</select></label>
        <button disabled={data.reviews.length === 0} onClick={copy}>{t("Copiar encargo para Claude", "Copy prompt for Claude")}</button>
        {notice && <span className="small" role="status">{notice}</span>}
      </div>
      <div className="columns even">
        <section className="card" aria-label={t("Notas", "Ratings")}>
          <dl className="scores"><Score label={t("Guardadas", "Saved")} value={summary.total} /><Score label={t("Últimos 30 días", "Last 30 days")} value={summary.recent} /><Score label={t("30 anteriores", "Previous 30")} value={summary.previous} /></dl>
          <ul className="stars">{[5, 4, 3, 2, 1].map((stars) => <li key={stars}><button className="link" aria-pressed={rating === stars} onClick={() => { setRating(rating === stars ? 0 : stars); setShown(PAGE); }}>{stars} ★</button><span className="bar"><span style={{ width: `${(100 * summary.stars[stars - 1]!) / most}%` }} /></span><span className="num">{summary.stars[stars - 1]}</span></li>)}</ul>
          {summary.versions.length > 0 && <p className="small muted">{t("Por versión", "By version")}: {summary.versions.map((item) => `${item.version} → ${item.average!.toLocaleString(dateLocale(), { maximumFractionDigits: 1 })} ★ (${item.count})`).join(" · ")}</p>}
          <p className="small muted">{t("Solo cuentan las reseñas con texto que se han guardado. No es la nota que enseña la App Store.", "Only saved written reviews count. This is not the rating shown on the App Store.")}</p>
        </section>
        <section className="card topics" aria-label={t("Temas", "Topics")}>
          <Topics title={t("Se repite en las malas", "Common in bad reviews")} topics={summary.complaints} chosen={phrase} onChoose={choose} />
          <Topics title={t("Se repite en las buenas", "Common in good reviews")} topics={summary.praise} chosen={phrase} onChoose={choose} />
          <p className="small muted">{t("Palabras que aparecen mucho más en un grupo que en el otro. Pulsa una para leer las reseñas.", "Words that appear far more in one group than the other. Select one to read the reviews.")}{summary.total.count < FEW && ` ${t("Hay pocas reseñas: tómalo con cautela.", "There are few reviews, so read this with caution.")}`}</p>
        </section>
      </div>
      {(rating > 0 || phrase) && <p className="small">{t(`${reviews.length} reseñas con este filtro.`, `Reviews matching this filter: ${reviews.length}.`)} <button className="link" onClick={() => { setRating(0); choose(""); }}>{t("Quitar filtro", "Clear filter")}</button></p>}
      <ul className="reviews">{reviews.slice(0, shown).map((review) => (
        <li key={review.id} className="card"><p><span role="img" aria-label={t(`${review.rating} de 5 estrellas`, `${review.rating} out of 5 stars`)}>{"★".repeat(review.rating)}<span className="muted">{"☆".repeat(5 - review.rating)}</span></span> <strong>{review.title}</strong></p>
          <p className="body">{review.body}</p>
          <p className="small muted">{formatDay(review.day)} · {countryName(review.country)}{review.version && ` · ${t("versión", "version")} ${review.version}`}</p></li>
      ))}</ul>
      {reviews.length > shown && <button onClick={() => setShown(shown + PAGE)}>{t("Ver más", "Show more")}</button>}
    </>
  );
}
