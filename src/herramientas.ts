// Herramientas que el agente puede usar. Cada una es una función normal de TypeScript:
// el modelo decide cuándo llamarlas y con qué argumentos; el código decide qué pasa de verdad.
import { betaZodTool } from "@anthropic-ai/sdk/helpers/beta/zod";
import { z } from "zod";
import fs from "node:fs";
import path from "node:path";
import { createInterface } from "node:readline/promises";
import { fileURLToPath } from "node:url";

const raiz = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const leerJson = (fichero: string) =>
  JSON.parse(fs.readFileSync(path.join(raiz, "data", fichero), "utf8"));

const alumnos: Array<Record<string, string>> = leerJson("alumnos.json");
const tramites: Record<string, Record<string, unknown>> = leerJson("tramites.json");

const gris = (t: string) => `\x1b[90m${t}\x1b[0m`;
const amarillo = (t: string) => `\x1b[33m${t}\x1b[0m`;

/** Pregunta a la persona de secretaría antes de una acción con efectos. */
async function pedirAprobacion(resumen: string, autoAprobar: boolean): Promise<boolean> {
  console.log(amarillo(`\n  ¿Aprobar? ${resumen}`));
  if (autoAprobar) {
    console.log(gris("  (aprobado automáticamente: --auto)"));
    return true;
  }
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  const respuesta = await rl.question(amarillo("  [s/n] > "));
  rl.close();
  return respuesta.trim().toLowerCase().startsWith("s");
}

function guardarEn(fichero: string, registro: object) {
  const ruta = path.join(raiz, "salida", fichero);
  const lista = fs.existsSync(ruta) ? JSON.parse(fs.readFileSync(ruta, "utf8")) : [];
  lista.push({ ...registro, creado: new Date().toISOString() });
  fs.mkdirSync(path.dirname(ruta), { recursive: true });
  fs.writeFileSync(ruta, JSON.stringify(lista, null, 2));
  return lista.length;
}

export interface Contexto {
  /** Si es true, las acciones que requieren aprobación se aprueban sin preguntar. */
  autoAprobar: boolean;
  /** Lo que el agente ha hecho de verdad en este correo, para el resumen final. */
  acciones: string[];
}

export function crearHerramientas({ autoAprobar, acciones }: Contexto) {
  const buscarAlumno = betaZodTool({
    name: "buscar_alumno",
    description:
      "Busca un alumno del centro por nombre, DNI o correo electrónico. Devuelve su ficha " +
      "(ciclo, situación, fecha de nacimiento, contacto familiar) o una lista vacía si no existe.",
    inputSchema: z.object({
      consulta: z.string().describe("Nombre, DNI o correo del alumno"),
    }),
    run: async ({ consulta }) => {
      const q = consulta.toLowerCase();
      const encontrados = alumnos.filter((a) =>
        [a.nombre, a.dni, a.email].some((campo) => campo.toLowerCase().includes(q)),
      );
      return JSON.stringify(encontrados);
    },
  });

  const consultarTramite = betaZodTool({
    name: "consultar_tramite",
    description:
      "Devuelve la normativa del centro para un trámite: requisitos, documentos, plazo y tasa. " +
      "Sin argumento, devuelve la lista de trámites que gestiona secretaría. " +
      "Es la única fuente válida de requisitos y plazos.",
    inputSchema: z.object({
      tramite: z
        .string()
        .optional()
        .describe("Clave del trámite, p. ej. 'titulo'. Omitir para ver el catálogo."),
    }),
    run: async ({ tramite }) => {
      if (!tramite) {
        return JSON.stringify(
          Object.fromEntries(Object.entries(tramites).map(([k, t]) => [k, t.nombre])),
        );
      }
      const t = tramites[tramite];
      if (!t) throw new Error(`No existe el trámite '${tramite}'. Consulta el catálogo.`);
      return JSON.stringify(t);
    },
  });

  const registrarSolicitud = betaZodTool({
    name: "registrar_solicitud",
    description:
      "Registra una solicitud en el sistema de secretaría. Requiere la aprobación de una persona. " +
      "Úsala solo si el trámite existe, el alumno está identificado y el plazo está abierto.",
    inputSchema: z.object({
      alumno_id: z.string(),
      tramite: z.string(),
      estado: z.enum(["completa", "pendiente_documentacion"]),
      documentos_aportados: z.array(z.string()),
      documentos_que_faltan: z.array(z.string()),
      nota_interna: z.string().describe("Una o dos frases para el expediente"),
    }),
    run: async (solicitud) => {
      const ok = await pedirAprobacion(
        `Registrar '${solicitud.tramite}' para ${solicitud.alumno_id} (${solicitud.estado})`,
        autoAprobar,
      );
      if (!ok) {
        acciones.push("registro rechazado por secretaría");
        return "Secretaría ha rechazado registrar la solicitud. No la registres; explícalo en la respuesta.";
      }
      const numero = `SOL-${String(guardarEn("solicitudes.json", solicitud)).padStart(4, "0")}`;
      acciones.push(`${numero} registrada (${solicitud.estado})`);
      return `Solicitud registrada con número ${numero}.`;
    },
  });

  const derivarAPersona = betaZodTool({
    name: "derivar_a_persona",
    description:
      "Pasa el caso a una persona de secretaría o de jefatura cuando no puedes resolverlo " +
      "con la normativa disponible, hay datos personales en juego o la petición está fuera de plazo con dudas.",
    inputSchema: z.object({
      motivo: z.string(),
      destinatario: z.enum(["secretaria", "jefatura_de_estudios", "tutor"]),
    }),
    run: async (caso) => {
      guardarEn("derivaciones.json", caso);
      acciones.push(`derivado a ${caso.destinatario}`);
      return `Caso derivado a ${caso.destinatario}.`;
    },
  });

  const guardarBorrador = betaZodTool({
    name: "guardar_borrador_respuesta",
    description:
      "Guarda el borrador de respuesta al correo. No se envía: una persona lo revisará. " +
      "Llámala una sola vez, al final.",
    inputSchema: z.object({
      para: z.string(),
      asunto: z.string(),
      cuerpo: z.string(),
    }),
    run: async (borrador) => {
      guardarEn("borradores.json", borrador);
      acciones.push("borrador de respuesta");
      return "Borrador guardado para revisión.";
    },
  });

  return [buscarAlumno, consultarTramite, registrarSolicitud, derivarAPersona, guardarBorrador];
}
