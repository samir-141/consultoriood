# Decisión: catálogo público dinámico o regenerado

**Contexto:** Next.js **16.4.6** (`package.json`); `cacheComponents` no está habilitado en `next.config.ts`. El inicio consume tratamientos de `app/public-content.ts`; la ficha lee `lib/catalog.ts` y restringe slugs con `generateStaticParams()` + `dynamicParams = false`. `app/sitemap.ts` deriva sus URLs del catálogo.

## Opciones

**A. Dinámica.** `app/page.tsx` y `/servicios/[servicio]` leen la base de datos en Server Components; permitir slugs nuevos (`dynamicParams = true` o quitar `generateStaticParams()`) y usar `notFound()` para los inexistentes. En el modelo actual, `dynamic = 'force-dynamic'` renderiza por solicitud (guía `node_modules/next/dist/docs/01-app/02-guides/caching-without-cache-components.md`, sección “dynamic”). Conserva HTML de servidor indexable; cada visita añade una lectura y su latencia. Para poco tráfico, el costo es bajo. Riesgo: una base de datos lenta o caída afecta el sitio público.

**B. Estática regenerada al guardar.** Prerenderizar desde la base y, tras cada alta/cambio/baja, llamar `revalidatePath('/')`, `revalidatePath('/servicios/[servicio]', 'page')` y `revalidatePath('/sitemap.xml')` desde una Server Action o Route Handler (`next/cache`). Se regenera al siguiente acceso, con respuestas rápidas e indexables, pero depende de invalidar todas las rutas y de que la base esté disponible en build/regeneración. Si se omite una invalidación, se sirve contenido viejo. `generateStaticParams()` no vuelve a ejecutarse en ISR y no añade slugs nuevos por sí solo.

## Recomendación: A

Para el bajo tráfico del consultorio, la lectura por visita cuesta poco y evita coordinar invalidaciones entre landing, fichas y sitemap. El HTML de servidor conserva el SEO; si el tráfico crece, B es una alternativa tras verificar las invalidaciones.

## Slugs, sitemap y alcance

Con `dynamicParams = false`, un slug no generado da **404**. En ambas opciones permitir slugs nuevos y conservar `notFound()` para los inexistentes; con B usar `dynamicParams = true` para servir los slugs nuevos bajo demanda. El sitemap es un Route Handler cacheado por defecto: leer servicios activos e invalidar `/sitemap.xml` al guardar. Ver `node_modules/next/dist/docs/01-app/03-api-reference/03-file-conventions/01-metadata/sitemap.md`.

Archivos previstos: `config/site.ts`, `lib/catalog.ts`, `lib/scheduling.ts`, `app/public-content.ts`, `app/page.tsx`, `app/servicios/[servicio]/page.tsx`, `app/sitemap.ts`, `app/reservar/page.tsx`, `app/api/catalogo/route.ts`, `app/panel/servicios/page.tsx` (nuevo), `app/api/panel/servicios/route.ts` (nuevo), más el módulo de persistencia de catálogo que se defina.

## Particularidades de Next 16

Docs locales revisadas: `01-app/01-getting-started/{08-caching,09-revalidating}.md`, `01-app/02-guides/caching-without-cache-components.md`, `01-app/03-api-reference/03-file-conventions/02-route-segment-config/dynamicParams.md`, `04-functions/{generate-static-params,revalidatePath}.md` y `03-file-conventions/01-metadata/sitemap.md` (bajo `node_modules/next/dist/docs/`). Con Cache Components, opt-in apagado aquí, `dynamic`/`revalidate`/`fetchCache` se reemplazan por `use cache`/`cacheLife` y `dynamicParams` no está disponible; ver `01-app/02-guides/migrating-to-cache-components.md` y la referencia de `dynamicParams`.
