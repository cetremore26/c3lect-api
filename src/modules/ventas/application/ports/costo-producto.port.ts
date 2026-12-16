export const COSTO_PRODUCTO = Symbol('COSTO_PRODUCTO');

// Costo de una unidad vendida: el costo total de la variante (modelo, estilo)
// en la página de precios (costo del proveedor + empaque y envío), el mismo
// que precarga la venta manual. El cálculo es del contexto precios; ventas
// solo lo pide.
export interface CostoProductoPort {
  costoTotal(
    modelo: string,
    estilo: string | null,
    costoUnitario: number,
  ): Promise<number>;

  // Costo total de la variante en precios, o null si no tiene fila (sin
  // valor por defecto).
  costoTotalSiExiste(
    modelo: string,
    estilo: string | null,
  ): Promise<number | null>;
}
