import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import type { ConnectKey } from "@aso/apple";

const SERVICE = "aso-app-connect";
const isMac = process.platform === "darwin";
const security = (args: string[], input?: string): string => execFileSync("/usr/bin/security", args, { encoding: "utf8", input, stdio: ["pipe", "pipe", "pipe"] });

/** Las variables de entorno tienen prioridad; en macOS, si no están, se usa el Llavero. */
export function readKey(service = SERVICE): ConnectKey | null {
  if (process.env.ASO_DEMO) return null;
  const { ASC_KEY_ID: keyId, ASC_ISSUER_ID: issuerId, ASC_KEY_FILE: file } = process.env;
  if (keyId && issuerId && file) return { keyId, issuerId, privateKey: readFileSync(file, "utf8") };
  if (!isMac) return null;
  let saved: string;
  try {
    saved = security(["find-generic-password", "-s", service, "-w"]);
  } catch {
    return null; // No está guardada.
  }
  return JSON.parse(Buffer.from(saved.trim(), "base64").toString("utf8")) as ConnectKey;
}

export function saveKey(key: ConnectKey, service = SERVICE): void {
  if (!isMac) throw new Error("Fuera de macOS usa las variables ASC_KEY_ID, ASC_ISSUER_ID y ASC_KEY_FILE");
  // Se envía por la entrada estándar: en los argumentos la vería cualquier proceso del equipo.
  security(["-i"], `add-generic-password -U -a aso-app -s ${service} -w ${Buffer.from(JSON.stringify(key)).toString("base64")}\n`);
  if (readKey(service)?.privateKey !== key.privateKey) throw new Error("El Llavero no guardó la clave");
}

export function deleteKey(service = SERVICE): boolean {
  try {
    security(["delete-generic-password", "-s", service]);
    return true;
  } catch {
    return false;
  }
}
