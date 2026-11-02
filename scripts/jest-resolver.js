/**
 * Jest resolver (Fase R2 — D3): reintenta bajo la condición `import` solo
 * cuando el request es de un paquete `@react-pdf/*`. Algunos subpaths de ese
 * árbol son ESM-only (`exports` sin condición `require`, p.ej.
 * `@react-pdf/hyphenate/en-us`) y jest en CJS los rechaza con
 * "Cannot find module". El resto de los módulos resuelven con la estrategia
 * por defecto → cero cambio de comportamiento para el resto del suite.
 */
module.exports = (request, options) => {
  try {
    return options.defaultResolver(request, options);
  } catch (error) {
    if (!request.startsWith("@react-pdf/")) throw error;
    try {
      return options.defaultResolver(request, {
        ...options,
        conditions: ["import", ...(options.conditions ?? [])],
      });
    } catch {
      throw error;
    }
  }
};
