import { BusinessRuleViolation } from './domain-error';

// Tope de filas por importación desde el Excel, compartido por compras,
// precios y ventas (shared kernel): ninguno de los dos puede importar del otro.

export const MAX_FILAS_IMPORTACION = 200;

/** Rechaza un lote vacío o mayor al tope. */
export function exigirLimiteImportacion(n: number): void {
  if (n === 0) {
    throw new BusinessRuleViolation('No hay filas para importar.');
  }
  if (n > MAX_FILAS_IMPORTACION) {
    throw new BusinessRuleViolation(
      `Se pueden importar hasta ${MAX_FILAS_IMPORTACION} filas a la vez.`,
    );
  }
}
