# Auditoría integral de pleco

## Línea base del 28 de noviembre de 2026

La revisión empezó en `4efafc2`, rama `pleco` limpia y sincronizada con la referencia local `origin/pleco`. Git enumeró nueve worktrees. Se inventariaron 159 archivos versionados, entre ellos 69 de aplicación, 19 de biblioteca, cinco suites E2E y un workflow de despliegue SSH al recibir cambios en main. Se excluyeron dependencias instaladas, datos locales, resultados generados y contenido de secretos.

Node 26.12.1, npm 11.20.0, Next 16.4.6, React 19.3.1, TypeScript 5.9.3, Tailwind 4.3.5, Zod 4.6.7, PGlite 0.6.0 y Playwright 1.65.1. La instalación reproducible es `npm.cmd ci`. Los comandos `npm.cmd run dev` y `npm.cmd start` escuchan localmente. El segundo necesita una compilación previa.

Al inicio había 12 procesadores lógicos, 15,65 GiB de RAM física con 1,83 GiB disponibles y 14,05 GiB libres en C:. Las suites de navegador deben ejecutarse con un solo worker por instancia. WinGet instaló Obsidian 1.15.1 para el usuario tras verificar el hash del instalador oficial.

| Comprobación inicial | Resultado |
|---|---|
| `npm.cmd ls --depth=0` | Dependencias directas instaladas y resueltas. |
| `npm.cmd run lint` | Salida 0. |
| `npm.cmd run typecheck` | Generación de tipos y TypeScript correctos. |
| `npm.cmd run build` | Salida 0. Compilación de Turbopack en 2,3 s y generación de 30 entradas en 1,11 s según el registro de Next. |
| `npm.cmd run verify` | Ocho grupos de integración aprobados en una base temporal. Incluyen reserva, concurrencia, permisos, pagos, clínica y reinicio. |

### Funcionalidades y configuración

El inventario de código localiza 14 plantillas de página y 17 handlers. El panel incluye citas, agenda, pacientes, clínica, mensajes y pagos. La portada, los tratamientos, la reserva y la autogestión son públicas. El backend inicializa 20 tablas. El bot conversacional de WhatsApp figura como trabajo futuro y la cola implementa envíos simulados. La publicación e indexación pública dependen de las condiciones del proyecto.

No había archivos `.env*` en la raíz ni variables dentales o RENIEC presentes en el proceso inspeccionado. `DENTAL_DATA_DIR` selecciona la base local y `DENTAL_PUBLIC_URL` configura el origen público. El proveedor de DNI admite `RENIEC_API_URL`, `RENIEC_API_TOKEN` y el alias `APIS_NET_PE_TOKEN`. Su código inicial también intenta un proveedor externo sin token. Las pruebas del proveedor deben ser simuladas. `PLAYWRIGHT_BASE_URL` y `CI` configuran el runner. El workflow obtiene tres parámetros SSH del almacén de secretos de GitHub. La disponibilidad de los secretos remotos queda sin verificar.

### Mapa de código

El [índice de arquitectura](architecture-vault/Index.md) enlaza páginas, endpoints, módulos compartidos y esquemas. Se extrajeron imports mediante TypeScript, rutas mediante las convenciones del App Router, referencias literales de consumidores y claves foráneas declaradas. El grafo inicial cuenta 25 módulos que importan `lib/http.ts` y no detecta ciclos de imports estáticos. El mapa enumera también entradas sin importador para su revisión contextual. En el barrido de marcadores, «verificar todo» y el valor inválido de una prueba fueron coincidencias textuales, no tareas de implementación.
