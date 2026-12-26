import { execFileSync } from "node:child_process";
import { type Lang, alertText, say } from "@aso/core";
import type { Alert } from "./store.ts";

/** Una sola notificación de macOS por comprobación, con los primeros avisos. */
export function notify(alerts: readonly Alert[], lang: Lang): void {
  if (alerts.length === 0 || process.platform !== "darwin") return;
  const t = say(lang);
  const title = alerts.length === 1 ? t("ASO App: 1 aviso", "ASO App: 1 alert") : t(`ASO App: ${alerts.length} avisos`, `ASO App: ${alerts.length} alerts`);
  const text = alerts.slice(0, 3).map((alert) => alertText(alert.data, alert.app, lang)).join("\n");
  try {
    // Los textos van como argumentos: dentro del script, el nombre de una app podría ejecutarse como código.
    execFileSync("/usr/bin/osascript", ["-e", "on run argv", "-e", "display notification (item 2 of argv) with title (item 1 of argv)", "-e", "end run", title, text], { stdio: "ignore", timeout: 10_000 });
  } catch (error) {
    console.error("No se pudo mostrar la notificación:", error instanceof Error ? error.message : error);
  }
}
