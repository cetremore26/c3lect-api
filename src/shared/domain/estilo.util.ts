// Normalización de estilo (variante) compartida por catálogo, inventario y
// ventas (shared kernel): funciones puras, sin acceso a datos.

/**
 * "N/A" (con cualquier mayúscula y espacios) llegó de la planilla como estilo
 * de perfumes. No es un estilo: se trata como vacío en todas partes, y el
 * estilo obligatorio lo rechaza. La vista catalogo_publico hace lo mismo.
 */
const NO_ES_ESTILO = 'n/a';

/**
 * Recorta espacios del estilo sin alterar mayúsculas ni minúsculas, que se conservan tal como
 * se escribieron. `null`, `undefined` y "N/A" se normalizan a cadena vacía.
 */
export function normalizarEstilo(estilo: string | null | undefined): string {
  const recortado = (estilo ?? '').trim();
  return recortado.toLowerCase() === NO_ES_ESTILO ? '' : recortado;
}

/**
 * Compara dos estilos ignorando espacios sobrantes y diferencias de mayúsculas/minúsculas.
 */
export function mismoEstilo(
  a: string | null | undefined,
  b: string | null | undefined,
): boolean {
  return (
    normalizarEstilo(a).toLowerCase() === normalizarEstilo(b).toLowerCase()
  );
}

/**
 * Modelo para comparar: recortado y sin distinguir mayúsculas. Inventario,
 * compras, ventas y precios identifican el modelo así.
 */
export function claveModelo(modelo: string | null | undefined): string {
  return (modelo ?? '').trim().toLowerCase();
}

export function mismoModelo(
  a: string | null | undefined,
  b: string | null | undefined,
): boolean {
  return claveModelo(a) === claveModelo(b);
}
