import type { ProductoDelCatalogo } from '../../domain/conexion-catalogo';

export const CATALOGO_PRODUCTOS = Symbol('CATALOGO_PRODUCTOS');

// Los productos del catálogo, para avisar cuáles no encuentran su fila de
// inventario. El catálogo es del contexto products; inventario solo lo lee.
export interface CatalogoProductosPort {
  variantes(): Promise<ProductoDelCatalogo[]>;
}
