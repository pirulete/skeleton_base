/* eslint-disable @typescript-eslint/no-require-imports -- jest transformer CJS intencional */
/**
 * Jest transformer para los `.js` de `node_modules` (Fase R2 — D3).
 * `@react-pdf/renderer` (y parte de su árbol) es ESM-only ("type":"module")
 * mientras jest corre en CJS → esos archivos hay que re-escribirlos a
 * CommonJS antes de poder `require`arlos.
 *
 * Usa el binario SWC que ya trae Next (`next/dist/build/swc`): cero deps
 * nuevas (regla @ponytail-reviewer). Solo se aplica a rutas dentro de
 * `node_modules` (ver `transform` en jest.config.js); el código del repo
 * sigue pasando por ts-jest.
 */
const { transformSync } = require("next/dist/build/swc");

module.exports = {
  process(src, filename) {
    try {
      const out = transformSync(src, {
        filename,
        module: { type: "commonjs" },
        jsc: { target: "es2020" },
        isModule: "unknown",
      });
      return { code: typeof out === "string" ? out : out.code };
    } catch {
      // Si SWC no puede parsearlo, devolver el source intacto: el error real
      // (syntax error legítimo del paquete) lo reportará jest al ejecutarlo.
      return { code: src };
    }
  },
};
