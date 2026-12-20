// Tests de las herramientas: no llaman a la API, solo comprueban el código que decide qué está permitido.
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { crearHerramientas } from "../src/herramientas.js";

let acciones: string[];
let h: Record<string, { run: (entrada: never) => Promise<unknown> }>;
const ejecutar = (nombre: string, entrada: object) => h[nombre].run(entrada as never);

beforeEach(() => {
  process.env.SALIDA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "secretaria-"));
  acciones = [];
  h = Object.fromEntries(
    crearHerramientas({ autoAprobar: true, acciones }).map((t) => [t.name, t]),
  ) as typeof h;
  console.log = () => {}; // silencia el aviso de aprobación
});

const solicitud = {
  alumno_id: "A-1042",
  tramite: "titulo",
  estado: "pendiente_documentacion",
  documentos_aportados: ["DNI o NIE"],
  documentos_que_faltan: ["Título de familia numerosa"],
  nota_interna: "Falta acreditar la familia numerosa.",
};

test("buscar_alumno encuentra por correo y no inventa alumnos", async () => {
  const [laura] = JSON.parse(String(await ejecutar("buscar_alumno", { consulta: "laura.marti@example.com" })));
  assert.equal(laura.id, "A-1042");
  assert.deepEqual(JSON.parse(String(await ejecutar("buscar_alumno", { consulta: "nadie@example.com" }))), []);
});

test("consultar_tramite da el catálogo y rechaza trámites que no existen", async () => {
  const catalogo = JSON.parse(String(await ejecutar("consultar_tramite", {})));
  assert.ok("titulo" in catalogo && "convalidacion" in catalogo);
  await assert.rejects(ejecutar("consultar_tramite", { tramite: "beca" }), /No existe el trámite/);
});

test("registrar_solicitud registra y numera", async () => {
  assert.match(String(await ejecutar("registrar_solicitud", solicitud)), /SOL-0001/);
  assert.deepEqual(acciones, ["SOL-0001 registrada (pendiente_documentacion)"]);
});

test("registrar_solicitud no duplica", async () => {
  await ejecutar("registrar_solicitud", solicitud);
  assert.match(String(await ejecutar("registrar_solicitud", solicitud)), /No se ha duplicado/);
  const guardadas = JSON.parse(fs.readFileSync(path.join(process.env.SALIDA_DIR!, "solicitudes.json"), "utf8"));
  assert.equal(guardadas.length, 1);
});

test("registrar_solicitud rechaza alumno o trámite inexistente", async () => {
  await assert.rejects(ejecutar("registrar_solicitud", { ...solicitud, alumno_id: "A-9999" }), /alumno/);
  await assert.rejects(ejecutar("registrar_solicitud", { ...solicitud, tramite: "beca" }), /trámite/);
});

test("registrar_solicitud rechaza un estado que no cuadra con los documentos", async () => {
  await assert.rejects(
    ejecutar("registrar_solicitud", { ...solicitud, documentos_que_faltan: [] }),
    /no cuadra/,
  );
  await assert.rejects(ejecutar("registrar_solicitud", { ...solicitud, estado: "completa" }), /no cuadra/);
});

test("derivar_a_persona y guardar_borrador_respuesta dejan constancia", async () => {
  await ejecutar("derivar_a_persona", { motivo: "Datos de un mayor de edad", destinatario: "tutor" });
  await ejecutar("guardar_borrador_respuesta", { para: "a@example.com", asunto: "Re", cuerpo: "Hola" });
  assert.deepEqual(acciones, ["derivado a tutor", "borrador de respuesta"]);
});
