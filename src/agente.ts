// El agente: recibe el texto de un correo y lo tramita con Claude y las herramientas de secretaría.
// No sabe nada de la terminal: avisa de cada paso con `alPaso` y devuelve un resultado.
import Anthropic from "@anthropic-ai/sdk";
import { crearHerramientas } from "./herramientas.js";

export const MODELO = "claude-opus-5-5";
const PRECIO_ENTRADA = 4; // $ por millón de tokens (claude-opus-5-5)
const PRECIO_SALIDA = 20;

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

export type Paso =
  | { tipo: "herramienta"; nombre: string; entrada: unknown }
  | { tipo: "texto"; texto: string };

export interface Resultado {
  acciones: string[];
  tokensEntrada: number;
  tokensSalida: number;
  coste: number;
  motivoFin: string | null;
}

export async function tramitarCorreo(
  client: Anthropic,
  correo: string,
  opciones: { autoAprobar: boolean; alPaso?: (paso: Paso) => void },
): Promise<Resultado> {
  const acciones: string[] = [];
  const runner = client.beta.messages.toolRunner({
    model: MODELO,
    max_tokens: 16000,
    max_iterations: 12,
    output_config: { effort: "medium" },
    // Si el modelo declina la petición, la API la reintenta en otro modelo dentro de la misma llamada.
    betas: ["server-side-fallback-2026-07-01"],
    fallbacks: "default",
    system: SYSTEM,
    tools: crearHerramientas({ autoAprobar: opciones.autoAprobar, acciones }),
    messages: [{ role: "user", content: `Correo recibido:\n\n${correo}` }],
  });

  let tokensEntrada = 0;
  let tokensSalida = 0;
  let motivoFin: string | null = null;

  // El runner lleva el bucle: llama al modelo, ejecuta las herramientas que pide y repite.
  for await (const mensaje of runner) {
    tokensEntrada += mensaje.usage.input_tokens;
    tokensSalida += mensaje.usage.output_tokens;
    motivoFin = mensaje.stop_reason;
    for (const bloque of mensaje.content) {
      if (bloque.type === "tool_use") {
        opciones.alPaso?.({ tipo: "herramienta", nombre: bloque.name, entrada: bloque.input });
      } else if (bloque.type === "text" && bloque.text.trim()) {
        opciones.alPaso?.({ tipo: "texto", texto: bloque.text });
      }
    }
  }

  const coste = (tokensEntrada * PRECIO_ENTRADA + tokensSalida * PRECIO_SALIDA) / 1_000_000;
  return { acciones, tokensEntrada, tokensSalida, coste, motivoFin };
}
