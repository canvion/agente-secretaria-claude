// Línea de comandos: tramita un correo o toda una carpeta y muestra un resumen.
// Uso: npm run agente -- [bandeja/ | bandeja/01-titulo.txt] [--auto]
import Anthropic from "@anthropic-ai/sdk";
import fs from "node:fs";
import path from "node:path";
import { tramitarCorreo, type Paso, type Resultado } from "./agente.js";

const azul = (t: string) => `\x1b[36m${t}\x1b[0m`;
const gris = (t: string) => `\x1b[90m${t}\x1b[0m`;
const rojo = (t: string) => `\x1b[31m${t}\x1b[0m`;
const negrita = (t: string) => `\x1b[1m${t}\x1b[0m`;

const args = process.argv.slice(2);
const autoAprobar = args.includes("--auto");
const destino = args.find((a) => !a.startsWith("--")) ?? "bandeja";

if (!fs.existsSync(destino)) {
  console.error(`No existe '${destino}'. Uso: npm run agente -- [bandeja/ | bandeja/01-titulo.txt] [--auto]`);
  process.exit(1);
}

const ficheros = fs.statSync(destino).isDirectory()
  ? fs
      .readdirSync(destino)
      .filter((f) => f.endsWith(".txt"))
      .sort()
      .map((f) => path.join(destino, f))
  : [destino];

const recortar = (t: string, max = 160) => (t.length > max ? `${t.slice(0, max)}…` : t);

function mostrarPaso(paso: Paso) {
  switch (paso.tipo) {
    case "nota":
      console.log(gris(`\n💭 ${paso.texto}`));
      break;
    case "herramienta":
      console.log(azul(`\n🔧 ${paso.nombre}`) + gris(` ${recortar(JSON.stringify(paso.entrada))}`));
      break;
    case "resultado":
      console.log(paso.error ? rojo(`   ✗ ${paso.texto}`) : gris(`   ↳ ${recortar(paso.texto)}`));
      break;
    case "texto":
      console.log(`\n${paso.texto}`);
  }
}

/** Explica un error de la API en una línea. Devuelve true si no tiene sentido seguir con más correos. */
function explicarError(e: unknown): boolean {
  if (e instanceof Anthropic.CredentialsError || e instanceof Anthropic.AuthenticationError) {
    console.error(rojo("\nSin credenciales válidas: ejecuta `ant auth login` o define ANTHROPIC_API_KEY."));
    return true;
  }
  if (e instanceof Anthropic.RateLimitError) {
    console.error(rojo("\nLímite de peticiones alcanzado: espera un momento y vuelve a probar."));
    return true;
  }
  if (e instanceof Anthropic.APIConnectionError) {
    console.error(rojo("\nNo se puede conectar con la API: revisa la conexión a internet."));
    return true;
  }
  if (e instanceof Anthropic.APIError) {
    console.error(rojo(`\nError de la API (${e.status}): ${e.message}`));
    return false;
  }
  throw e;
}

const client = new Anthropic();
const resumen: Array<{ fichero: string } & Resultado> = [];

for (const fichero of ficheros) {
  const correo = fs.readFileSync(fichero, "utf8");
  console.log(negrita(`\n━━━ 📨 ${path.basename(fichero)} ━━━\n`) + gris(correo));
  const inicio = Date.now();
  let resultado: Resultado;
  try {
    resultado = await tramitarCorreo(client, correo, { autoAprobar, alPaso: mostrarPaso });
  } catch (e) {
    if (explicarError(e)) break;
    continue;
  }
  console.log(gris(`\n⏱  ${((Date.now() - inicio) / 1000).toFixed(1)} s · ≈ ${resultado.coste.toFixed(3)} $`));
  if (resultado.motivoFin === "refusal") console.log("\n⚠️  El modelo ha declinado la petición.");
  if (resultado.motivoFin === "tool_use") console.log("\n⚠️  Se ha cortado al llegar al máximo de pasos.");
  resumen.push({ fichero: path.basename(fichero), ...resultado });
}

if (resumen.length === 0) process.exit(1);
console.log(negrita("\n━━━ Resumen ━━━"));
for (const r of resumen) {
  console.log(`${r.fichero.padEnd(26)} ${r.acciones.join(" · ") || "sin acciones"}`);
}
const total = resumen.reduce((suma, r) => suma + r.coste, 0);
const tokens = resumen.reduce((suma, r) => suma + r.tokensEntrada + r.tokensSalida, 0);
console.log(gris(`\n${resumen.length} correo(s) · ${tokens} tokens · ≈ ${total.toFixed(3)} $`));
console.log(gris("Resultados en salida/: solicitudes.json, derivaciones.json, borradores.json\n"));
