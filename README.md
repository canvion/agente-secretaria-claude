# Agente de secretaría de FP

[![CI](https://github.com/canvion/agente-secretaria-claude/actions/workflows/ci.yml/badge.svg)](https://github.com/canvion/agente-secretaria-claude/actions/workflows/ci.yml)

*A small agent built on the Claude API (TypeScript SDK, tool runner) that triages emails sent to a vocational school's admin office: it identifies the sender, checks the procedure's rules, files the request after a human approves it, and drafts a reply.*

Las secretarías de los centros de FP reciben cada día correos con el mismo patrón: *quién soy, qué quiero, qué adjunto*. Responderlos exige mirar la ficha del alumno, la normativa del trámite y el plazo. Este agente hace esa primera pasada y deja el trabajo listo para que una persona lo revise.

Para cada correo:

1. Identifica a quien escribe (`buscar_alumno`).
2. Consulta la normativa del trámite: documentos, plazo y tasa (`consultar_tramite`).
3. Comprueba si falta algo o si está fuera de plazo.
4. Registra la solicitud, **solo si una persona lo aprueba** (`registrar_solicitud`).
5. Deriva lo que no puede resolver: datos personales, casos dudosos (`derivar_a_persona`).
6. Deja un borrador de respuesta. No envía nada (`guardar_borrador_respuesta`).

## Cómo funciona

```
correo ──► Claude (claude-opus-5-5) ──► ¿quiere usar una herramienta?
               ▲                           │ sí: el código la ejecuta
               └──────── resultado ◄───────┘ no: resumen final
```

- **El bucle** lo lleva el *tool runner* del SDK (`client.beta.messages.toolRunner`): llama al modelo, ejecuta las herramientas que pide y le devuelve los resultados hasta que termina.
- **Las herramientas** son funciones de TypeScript con un esquema Zod. El modelo decide *qué* hacer; el código decide *qué está permitido*.
- **Dos capas de control:**
  - En el prompt: no inventar requisitos ni plazos, y no dar datos de un mayor de edad a otra persona.
  - En el código: alumno y trámite tienen que existir, el estado tiene que cuadrar con los documentos, no se duplica nada y registrar exige confirmación humana. Si el modelo se equivoca, recibe el error y lo corrige.
- **En directo:** con `thinking.display: "updates"`, el modelo deja notas breves entre herramientas, y la terminal muestra cada paso, lo que devuelve, el tiempo y el coste.
- **Fallbacks:** si el modelo declina una petición, la API la reintenta en otro modelo (`fallbacks: "default"`).

## Estructura

```
src/agente.ts        el agente: prompt, herramientas y bucle; no sabe nada de la terminal
src/herramientas.ts  las cinco herramientas y sus reglas
src/cli.ts           línea de comandos: un correo o una carpeta, y un resumen al final
test/                tests de las herramientas (sin llamar a la API)
data/                alumnos y trámites ficticios
bandeja/             correos de ejemplo
salida/              solicitudes, derivaciones y borradores que genera el agente
```

## Ponerlo en marcha

Requiere Node 20 o posterior.

```bash
npm install
```

```bash
ant auth login   # o define ANTHROPIC_API_KEY
```

```bash
npm run agente                              # toda la bandeja
```

```bash
npm run agente -- bandeja/01-titulo.txt     # un solo correo
```

| Comando | Qué hace |
|---|---|
| `npm run agente -- … --auto` | Aprueba los registros sin preguntar |
| `npm test` | Tests de las herramientas |
| `npm run comprobar` | Comprobación de tipos |
| `npm run limpiar` | Borra lo que hay en `salida/` |

## Los tres correos de la demo

| Correo | Qué debería hacer el agente |
|---|---|
| `01-titulo.txt` | Laura pide el título y dice que es familia numerosa, pero no adjunta el carné → registra la solicitud *pendiente de documentación* y le pide el documento. |
| `02-convalidacion.txt` | Marc pide convalidar inglés en diciembre → el plazo era octubre: no registra nada, se lo explica y, si duda, lo deriva. |
| `03-notas-padre.txt` | Un padre pide las notas de su hijo, que tiene 19 años → no da ningún dato, deriva el caso y responde con amabilidad. |

## Guion de 5 minutos

1. **El problema (30 s).** Cientos de correos con reglas claras pero escritos en texto libre.
2. **Correo 1 en directo (90 s).** Se ve cómo encadena herramientas, detecta el documento que falta y **pide permiso** antes de registrar.
3. **Correo 3 (60 s).** El agente se niega a dar datos de un mayor de edad y lo deriva. Es el caso que más le importa a un cliente.
4. **El código (90 s).** Las reglas en `src/herramientas.ts`, el bucle en `src/agente.ts`, los tests en verde y el coste por correo.
5. **Siguiente paso (30 s).** Conectarlo al buzón real (IMAP o Gmail) y a la base de datos de la aplicación de trámites, o pasarlo a Managed Agents para que lo aloje Anthropic.

## Licencia

MIT
