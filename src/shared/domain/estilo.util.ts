// Normalización de estilo (variante) compartida por catálogo, inventario y
// ventas (shared kernel): funciones puras, sin acceso a datos.

/**
 * Recorta espacios del estilo sin alterar mayúsculas ni minúsculas, que se conservan tal como
 * se escribieron. `null` o `undefined` se normalizan a cadena vacía.
 */
export function normalizarEstilo(estilo: string | null | undefined): string {
  return (estilo ?? '').trim();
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
