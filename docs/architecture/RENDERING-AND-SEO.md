# Renderizado y SEO

Esta guía describe el renderizado y la indexación del MVP. La fase 03 implementa y verifica el renderizado y la caché del catálogo; la indexación se habilita por entorno después de aprobar el dominio canónico y completar la configuración SEO.

Como resguardo mientras se prepara Producción, el Frontend envía `X-Robots-Tag: noindex, nofollow` por defecto en runtime. Sólo la landing pública del MVP puede indexarse con `ROBOTS_INDEXABLE=true`; el valor debe ser explícito y Staging conserva `false`. Las rutas de cuenta y cualquier otra ruta permanecen excluidas. Este control no sustituye la configuración SEO del dominio final.

## Decisión

Se conserva Next.js App Router para servir la landing y el catálogo con HTML generado en el servidor, y para usar Server Components en los datos públicos y Client Components sólo donde hacen falta interacciones del navegador. React con Express también puede implementar SSR, pero requeriría construir y mantener por separado el enrutado, el renderizado y la hidratación que Next.js ya integra.

SSR ayuda a que el HTML inicial incluya el contenido público antes de ejecutar JavaScript. Esto facilita la indexación y hace que el contenido principal aparezca antes de hidratar las interacciones; no garantiza por sí solo posiciones en buscadores ni hace que cada render sea más rápido. Google puede ejecutar JavaScript, pero el renderizado previo también sirve a crawlers que no lo hacen o que lo procesan con limitaciones ([Google Search Central](https://developers.google.com/search/docs/crawling-indexing/javascript/javascript-seo-basics)).

## Estrategia de renderizado

- Next.js mantiene `cacheComponents` activo y el catálogo dentro de un límite `<Suspense>`. La página puede enviar las secciones listas mientras consulta la API privada por la red de Railway.
- Los datos públicos del catálogo se cachean en el servidor con el perfil `days`: la revalidación se activa después de un día y la entrada expira tras una semana sin uso. La primera visita después de cumplido el día puede recibir el dato anterior mientras Next.js actualiza la caché. Los fallos de configuración, red o contrato usan el perfil breve `seconds`, para que una respuesta de error no oculte una recuperación del backend.
- Si el catálogo cambia, la tienda puede seguir mostrando el resultado cacheado hasta su siguiente revalidación. Checkout siempre consulta al backend el estado y el precio vigentes; la caché del catálogo no autoriza ni fija un cobro.
- Los formularios, carrito y aviso de edad conservan sus componentes de cliente donde necesitan estado o APIs del navegador. Los datos de cuenta y checkout no se agregan a la caché pública.

`cacheComponents`, `use cache` y `cacheLife` son las APIs de Next.js 16 para este modelo de caché y renderizado parcial ([Cache Components](https://nextjs.org/docs/app/api-reference/config/next-config-js/cacheComponents), [`use cache`](https://nextjs.org/docs/app/api-reference/directives/use-cache), [`cacheLife`](https://nextjs.org/docs/app/api-reference/functions/cacheLife)).

## Alcance SEO del MVP

La única URL indexable del MVP es la landing con su escaparate; el alcance no incluye páginas individuales de productos o categorías. El layout define `metadataBase`, título y descripción; la landing define el canonical, Open Graph y Twitter Cards con el dominio `https://srmictlan.com`.

El Frontend genera `robots.txt` y `sitemap.xml` desde los archivos especiales de App Router. Ambos leen `ROBOTS_INDEXABLE` en tiempo de petición: con `true`, el sitemap contiene únicamente la landing y `robots.txt` lo anuncia; en los demás entornos el sitemap queda vacío y no se anuncia. `robots.txt` siempre permite el rastreo para que los buscadores puedan leer los encabezados `noindex` de Staging y de las rutas de cuenta. No se usa `Disallow: /` como sustituto de `noindex`.

Las rutas de cuenta, checkout y demás páginas no públicas conservan `noindex` en sus metadatos y encabezados. Next.js expone estas piezas a través de su [Metadata API](https://nextjs.org/docs/app/getting-started/metadata-and-og-images), sus [archivos de robots](https://nextjs.org/docs/app/api-reference/file-conventions/metadata/robots), sus [sitemaps](https://nextjs.org/docs/app/api-reference/file-conventions/metadata/sitemap) y `connection()` para depender de configuración de runtime ([Connection](https://nextjs.org/docs/app/api-reference/functions/connection)). La política de respuesta usa el archivo [Proxy de Next.js](https://nextjs.org/docs/app/api-reference/file-conventions/proxy), que corre en el servidor antes de renderizar la ruta.

Cloudflare Free puede añadir su política de *Content Signals* cuando el origen no tiene `robots.txt`; si el origen ya responde con uno, Cloudflare puede anteponer sus directivas administradas al contenido del origen. Esas señales no sustituyen `X-Robots-Tag`. Staging mantiene el rastreo permitido para que los buscadores puedan leer `noindex`; Google ignora esa regla si `robots.txt` impide rastrear la página ([robots administrado por Cloudflare](https://developers.cloudflare.com/bots/additional-configurations/managed-robots-txt/), [reglas `X-Robots-Tag` de Google](https://developers.google.com/search/docs/crawling-indexing/robots-meta-tag)).

SEO no depende únicamente de SSR: también requiere contenido útil, metadatos correctos, enlaces rastreables, buen rendimiento y la configuración del dominio. Mantener los productos en HTML inicial no sustituye esas tareas.
