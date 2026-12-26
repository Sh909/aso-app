// Guarda en el Llavero la clave de App Store Connect, o la borra.
import { readFileSync } from "node:fs";
import { basename } from "node:path";
import { Connect } from "@aso/apple";
import { say, systemLang, translateMessage } from "@aso/core";
import { deleteKey, saveKey } from "../apps/server/src/credentials.ts";

const lang = systemLang();
const t = say(lang);
const [file, issuerId] = process.argv.slice(2);
try {
  if (file === "remove") {
    console.log(deleteKey() ? t("Clave borrada del Llavero", "Key removed from the Keychain") : t("No había ninguna clave guardada", "There was no saved key"));
  } else if (file && issuerId) {
    const keyId = /^AuthKey_([A-Z0-9]+)\.p8$/.exec(basename(file))?.[1];
    if (!keyId) throw new Error("El archivo debe conservar el nombre con el que se descargó: AuthKey_XXXXXXXXXX.p8");
    const key = { keyId, issuerId, privateKey: readFileSync(file, "utf8") };
    await new Connect(key).test();
    saveKey(key);
    console.log(t("Conectado. La clave está en el Llavero; guarda el archivo .p8 en un lugar seguro.", "Connected. The key is in the Keychain; keep the .p8 file somewhere safe."));
  } else {
    console.error(t("Uso: npm run asc:connect -- <AuthKey_XXXXXXXXXX.p8> <issuer ID>", "Usage: npm run asc:connect -- <AuthKey_XXXXXXXXXX.p8> <issuer ID>"));
    process.exitCode = 1;
  }
} catch (error) {
  console.error(translateMessage(error instanceof Error ? error.message : String(error), lang));
  process.exitCode = 1;
}
