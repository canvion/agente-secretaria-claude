// Agente de secretaría: lee un correo de la bandeja, decide qué trámite es y lo prepara.
// Uso: npm run agente -- bandeja/01-titulo.txt [--auto]
import Anthropic from "@anthropic-ai/sdk";
import fs from "node:fs";
import { crearHerramientas } from "./herramientas.js";

const MODELO = "claude-opus-5-5";

const SYSTEM = `Eres el asistente de la secretaría de un centro de Formación Profesional (CIFP Demo).
Recibes correos de alumnado y familias. Para cada correo:
1. Identifica a quien escribe con buscar_alumno (por su correo).
2. Averigua qué trámite pide y consulta su normativa con consultar_tramite.
3. Comprueba documentos, requisitos y plazo frente a la fecha del correo.
4. Si todo encaja, registra la solicitud (completa o pendiente de documentación).
5. Termina SIEMPRE guardando un borrador de respuesta, breve y cordial, en el idioma del correo.

Reglas:
- No inventes requisitos, plazos ni tasas: usa solo lo que devuelve consultar_tramite.
- Datos académicos de un alumno mayor de edad: solo al propio alumno. A otra persona, ni siquiera
  confirmes notas o faltas; deriva el caso y responde explicando el motivo con amabilidad.
- Si algo no encaja con la normativa (fuera de plazo, trámite que no existe), no registres nada:
  explica la situación y, si hay dudas, deriva a una persona.
- Al final, escribe un resumen de dos o tres líneas para secretaría con lo que has hecho.`;

const [fichero, ...flags] = process.argv.slice(2);
if (!fichero) {
  console.error("Uso: npm run agente -- bandeja/<correo>.txt [--auto]");
  process.exit(1);
}
const correo = fs.readFileSync(fichero, "utf8");
const autoAprobar = flags.includes("--auto");

const azul = (t: string) => `\x1b[36m${t}\x1b[0m`;
const gris = (t: string) => `\x1b[90m${t}\x1b[0m`;
const negrita = (t: string) => `\x1b[1m${t}\x1b[0m`;

console.log(negrita(`\n📨 ${fichero}\n`) + gris(correo));

const client = new Anthropic();
const runner = client.beta.messages.toolRunner({
  model: MODELO,
  max_tokens: 16000,
  max_iterations: 12,
  output_config: { effort: "medium" },
  // Si el modelo declina la petición, la API la reintenta en otro modelo dentro de la misma llamada.
  betas: ["server-side-fallback-2026-07-01"],
  fallbacks: "default",
  system: SYSTEM,
  tools: crearHerramientas({ autoAprobar }),
  messages: [{ role: "user", content: `Correo recibido:\n\n${correo}` }],
});

let tokensEntrada = 0;
let tokensSalida = 0;
let ultimo: Anthropic.Beta.Messages.BetaMessage | undefined;

// El runner ejecuta el bucle: llama al modelo, ejecuta las herramientas que pide y repite.
// Aquí solo mostramos cada paso.
try {
  for await (const mensaje of runner) {
    ultimo = mensaje;
    tokensEntrada += mensaje.usage.input_tokens;
    tokensSalida += mensaje.usage.output_tokens;
    for (const bloque of mensaje.content) {
      if (bloque.type === "tool_use") {
        console.log(azul(`\n🔧 ${bloque.name}`) + gris(` ${JSON.stringify(bloque.input)}`));
      } else if (bloque.type === "text" && bloque.text.trim()) {
        console.log(`\n${bloque.text}`);
      }
    }
  }
} catch (e) {
  if (!(e instanceof Anthropic.CredentialsError)) throw e;
  console.error("\nNo hay credenciales: ejecuta `ant auth login` o define ANTHROPIC_API_KEY.\n");
  process.exit(1);
}

if (ultimo?.stop_reason === "refusal") console.log("\n⚠️  El modelo ha declinado la petición.");
const coste = (tokensEntrada * 4 + tokensSalida * 20) / 1_000_000;
console.log(
  gris(`\n— ${tokensEntrada} tokens de entrada, ${tokensSalida} de salida (≈ ${coste.toFixed(3)} $)`),
);
console.log(gris("— Resultados en salida/: solicitudes.json, derivaciones.json, borradores.json\n"));
