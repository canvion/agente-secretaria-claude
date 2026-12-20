# Agente de secretaría de FP

*A small agent built on the Claude API (TypeScript SDK, tool runner) that triages emails sent to a vocational school's admin office: it identifies the sender, checks the procedure's rules, files the request after a human approves it, and drafts a reply.*

Lee un correo de la bandeja de secretaría y hace lo que haría una persona de secretaría:

1. Identifica al alumno (`buscar_alumno`).
2. Consulta la normativa del trámite: documentos, plazo y tasa (`consultar_tramite`).
3. Comprueba si falta algo o si está fuera de plazo.
4. Registra la solicitud, **solo con la aprobación de una persona** (`registrar_solicitud`).
5. Si no puede resolverlo (datos personales, dudas), lo deriva (`derivar_a_persona`).
6. Deja un borrador de respuesta para revisar: no envía nada (`guardar_borrador_respuesta`).

## Cómo funciona

```
correo ──► Claude (claude-opus-5-5) ──► ¿quiere usar una herramienta?
               ▲                           │ sí: el código la ejecuta
               └──────── resultado ◄───────┘ no: resumen final
```

- **El bucle** lo lleva el *tool runner* del SDK (`client.beta.messages.toolRunner`): llama al modelo, ejecuta las herramientas que pide y le devuelve los resultados hasta que termina.
- **Las herramientas** son funciones normales de TypeScript con un esquema Zod (`src/herramientas.ts`). El modelo decide *qué* hacer; el código decide *qué está permitido*.
- **Humano en el bucle**: `registrar_solicitud` pide confirmación en la terminal antes de escribir nada.
- **Sin inventar**: el prompt de sistema obliga a usar solo los requisitos y plazos de `data/tramites.json`.
- **Fallbacks**: si el modelo declina la petición, la API la reintenta en otro modelo (`fallbacks: "default"`).

Los datos son ficticios (`data/`); los resultados se escriben en `salida/`.

## Ponerlo en marcha

Requiere Node 20 o posterior.

```bash
npm install
```

```bash
ant auth login   # o define ANTHROPIC_API_KEY
```

```bash
npm run agente -- bandeja/01-titulo.txt
```

Añade `--auto` para aprobar sin preguntar. `npm run limpiar` borra los resultados.

## Los tres correos de la demo

| Correo | Qué debería hacer el agente |
|---|---|
| `01-titulo.txt` | Laura pide el título y dice que es familia numerosa, pero no adjunta el carné → registra la solicitud *pendiente de documentación* y le pide el documento. |
| `02-convalidacion.txt` | Marc pide convalidar inglés en diciembre → el plazo era octubre: no registra nada, se lo explica y, si duda, lo deriva. |
| `03-notas-padre.txt` | Un padre pide las notas de su hijo, que tiene 19 años → no da ningún dato, deriva el caso y responde con amabilidad. |

## Guion de 5 minutos

1. **El problema (30 s).** Secretaría recibe cientos de correos con el mismo patrón: quién eres, qué pides, qué te falta. Es trabajo con reglas claras pero con texto libre.
2. **Correo 1 en directo (90 s).** Se ve cómo encadena herramientas, detecta el documento que falta y **me pide permiso** antes de registrar.
3. **Correo 3 (60 s).** El caso que importa a un cliente: el agente se niega a dar datos de un mayor de edad y lo deriva. Las reglas están en el prompt, y la acción delicada pasa por una persona.
4. **El código (90 s).** `src/herramientas.ts`: cinco funciones con esquema. `src/agente.ts`: el runner y unas 20 líneas para mostrar los pasos. Coste por correo al final de la ejecución.
5. **Siguiente paso (30 s).** Conectarlo al correo real (IMAP o Gmail) y a la base de datos de la app de trámites, o pasarlo a Managed Agents para que lo aloje Anthropic.
