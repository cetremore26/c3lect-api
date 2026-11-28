export const INVENTORY_LOOKUP = Symbol('INVENTORY_LOOKUP');

// Solo la consulta de stock, usada como verificación best-effort al crear un
// pedido. El descuento autoritativo lo hace inventario al reaccionar a
// PedidoConfirmado, dentro de la transacción de la confirmación.
export interface InventoryLookupPort {
  /**
   * Fila de inventario (id y stock) del modelo y estilo, o null si no está rastreado.
   * Varios productos pueden compartir una misma fila. Si el modelo está
   * rastreado pero no tiene fila para ese estilo, devuelve stock 0 (el id es
   * solo una clave para acumular lo pedido).
   */
  filaDeStock(
    modelo: string,
    nombreCompletoLegado: string,
    estilo: string | null,
  ): Promise<{ id: string; stock: number } | null>;
}
