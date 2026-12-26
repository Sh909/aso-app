// Tarea diaria: comprueba lo que hoy aún no tiene dato válido. Repetirla el mismo día no cuesta peticiones.
import { fetchReviews, fetchStoreState } from "@aso/apple";
import { say, systemLang, translateMessage } from "@aso/core";
import { Checker } from "./checker.ts";
import { openDb } from "./db.ts";
import { notify } from "./notify.ts";
import { Store } from "./store.ts";

const store = new Store(openDb());
const lastAlert = store.lastAlertId();
const checker = new Checker(store, undefined, undefined, fetchStoreState, fetchReviews);
const started = await checker.run();
const { done, failed, total, message } = checker.progress;
const lang = systemLang();
const t = say(lang);
if (started) notify(store.alerts(lastAlert), lang);
const detail = message ? `. ${translateMessage(message, lang)}` : "";
console.log(new Date().toISOString(), started ? t(`${done}/${total} comprobadas, ${failed} con error`, `${done}/${total} checked, ${failed} failed`) + detail : t("Ya había otra comprobación en marcha", "Another check was already running"));
if (started && (failed > 0 || message)) process.exitCode = 1;
