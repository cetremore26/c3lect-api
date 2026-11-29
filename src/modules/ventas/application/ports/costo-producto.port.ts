export const COSTO_PRODUCTO = Symbol('COSTO_PRODUCTO');

// Costo de una unidad vendida: el costo total de la página de precios (costo
// del proveedor + empaque y envío), el mismo que precarga la venta manual. El
// cálculo es del contexto precios; ventas solo lo pide.
export interface CostoProductoPort {
  costoTotal(modelo: string, costoUnitario: number): Promise<number>;
}
