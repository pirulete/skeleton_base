import type { Metadata } from "next";
import apiSpec from "@/lib/api-docs/spec";

export const metadata: Metadata = {
  title: "Documentación de la API",
  robots: { index: false },
};

/**
 * /api-docs — Swagger UI vía CDN (swagger-ui-dist@5, jsDelivr; D4: 0 deps npm).
 * El spec se embebe como JSON en un `<script type="application/json">` con
 * `<` reemplazado por `\u003c` (anti `</script>` injection). El init corre en
 * `window load` (garantiza que el bundle del CDN ya cargó aunque React
 * hoisting lo mueva al head). Fallback visible: link a `/api/docs` (JSON
 * crudo) + `<noscript>`.
 * CSP: `cdn.jsdelivr.net` en script-src y style-src (BLOCKING-2, D4).
 */
export default function ApiDocsPage() {
  const specJson = JSON.stringify(apiSpec).replace(/</g, "\\u003c");

  const initScript = `
    (function () {
      function init() {
        if (typeof SwaggerUIBundle === "undefined") return;
        var spec = JSON.parse(document.getElementById("oas-spec").textContent);
        window.ui = SwaggerUIBundle({ spec: spec, dom_id: "#swagger-ui" });
      }
      if (document.readyState === "complete") init();
      else window.addEventListener("load", init);
    })();
  `;

  return (
    <main className="mx-auto w-full max-w-5xl px-4 py-8 md:px-6">
      <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-bold">Documentación de la API</h1>
        <a
          href="/api/docs"
          className="text-sm text-muted-foreground underline-offset-4 hover:underline"
        >
          Ver el spec JSON (OpenAPI 3.0.3)
        </a>
      </div>
      <noscript>
        <p className="text-sm text-muted-foreground">
          Swagger UI requiere JavaScript. Descarga el spec en{" "}
          <a href="/api/docs" className="underline">
            /api/docs
          </a>
          .
        </p>
      </noscript>
      {/* CSS de swagger-ui-dist@5 (jsDelivr) */}
      <link
        rel="stylesheet"
        href="https://cdn.jsdelivr.net/npm/swagger-ui-dist@5/swagger-ui.css"
      />
      <div id="swagger-ui" />
      <script
        type="application/json"
        id="oas-spec"
        dangerouslySetInnerHTML={{ __html: specJson }}
      />
      <script src="https://cdn.jsdelivr.net/npm/swagger-ui-dist@5/swagger-ui-bundle.min.js" />
      <script dangerouslySetInnerHTML={{ __html: initScript }} />
    </main>
  );
}
