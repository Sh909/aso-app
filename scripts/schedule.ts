// Instala o quita la tarea diaria de macOS (launchd).
import { execFileSync } from "node:child_process";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { say, systemLang } from "@aso/core";

const t = say(systemLang());

const LABEL = "local.aso-app.daily";
const root = join(import.meta.dirname, "..");
const file = join(homedir(), "Library/LaunchAgents", `${LABEL}.plist`);
const domain = `gui/${process.getuid?.()}`;
const xml = (text: string) => text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
// Varias horas al día: cada una solo comprueba lo que falte, así se recupera de fallos de red o del Mac apagado.
const hours = [9, 13, 18, 22];

const unload = () => {
  try {
    execFileSync("launchctl", ["bootout", `${domain}/${LABEL}`], { stdio: "ignore" });
  } catch {
    // No estaba cargada.
  }
};

const action = process.argv[2];
if (action === "install") {
  mkdirSync(join(root, "data"), { recursive: true });
  mkdirSync(join(homedir(), "Library/LaunchAgents"), { recursive: true });
  const log = xml(join(root, "data/daily.log"));
  writeFileSync(file, `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>Label</key><string>${LABEL}</string>
  <key>ProgramArguments</key><array><string>${xml(process.execPath)}</string><string>${xml(join(root, "apps/server/src/daily.ts"))}</string></array>
  <key>RunAtLoad</key><true/>
  <key>StartCalendarInterval</key><array>${hours.map((hour) => `<dict><key>Hour</key><integer>${hour}</integer><key>Minute</key><integer>0</integer></dict>`).join("")}</array>
  <key>StandardOutPath</key><string>${log}</string>
  <key>StandardErrorPath</key><string>${log}</string>
</dict></plist>
`);
  unload();
  execFileSync("launchctl", ["bootstrap", domain, file], { stdio: "inherit" });
  console.log(`${t("Tarea instalada", "Task installed")} (${hours.map((hour) => `${hour}:00`).join(", ")}). ${t("Registro", "Log")}: ${join(root, "data/daily.log")}`);
} else if (action === "remove") {
  unload();
  rmSync(file, { force: true });
  console.log(t("Tarea eliminada", "Task removed"));
} else {
  console.error(t("Uso: node scripts/schedule.ts install|remove", "Usage: node scripts/schedule.ts install|remove"));
  process.exitCode = 1;
}
