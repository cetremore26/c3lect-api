export const CATALOG_PRICE = Symbol('CATALOG_PRICE');

// El precio público de esta tabla es el que se cobra en la tienda, pero los
// productos son del catálogo: precios le pide al catálogo que lo aplique a la
// variante (nombre + estilo). Sin estilo (fila legada), a todas las del nombre.
export interface CatalogPricePort {
  actualizarPrecioPublico(
    nombreCompleto: string,
    estilo: string,
    precio: number,
  ): Promise<void>;
}
