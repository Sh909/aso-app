import { alertText } from "@aso/core";
import { type Alert, call, formatDay } from "./api.ts";
import { currentLang, t } from "./i18n.ts";

export function AlertsView({ alerts, reload, onOpen }: { alerts: Alert[]; reload: () => Promise<void>; onOpen: (appId: number) => void }) {
  const unread = alerts.some((alert) => !alert.read);
  return (
    <>
      <header className="title">
        <div><h1>{t("Avisos", "Alerts")}</h1><p className="muted">{t("De los últimos 60 días. Las posiciones se avisan cuando se confirman en varias mediciones, no por un salto de un día.", "From the last 60 days. Rank changes are reported once several checks confirm them, not after a one-day jump.")}</p></div>
        {unread && <button onClick={() => void call("/alerts/read", "POST", { lastId: alerts[0]!.id }).then(reload)}>{t("Marcar como leídos", "Mark as read")}</button>}
      </header>
      {alerts.length === 0
        ? <p className="empty">{t("Sin avisos. Aquí verás caídas mantenidas, entradas y salidas de las diez primeras, cambios de ficha de competidores y reseñas malas.", "No alerts. Sustained drops, entering or leaving the top ten, competitor listing changes and bad reviews will show up here.")}</p>
        : <section className="card"><ul className="recs">{alerts.map((alert) => (
          <li key={alert.id}><div className={alert.read ? "muted" : ""}>{!alert.read && <span className="unread" title={t("Sin leer", "Unread")} />}{alertText(alert.data, alert.app, currentLang())}</div>
            <span className="muted small">{formatDay(alert.day)}</span>
            {alert.appId !== null && <button onClick={() => onOpen(alert.appId!)}>{t("Ver app", "View app")}</button>}</li>
        ))}</ul></section>}
    </>
  );
}
