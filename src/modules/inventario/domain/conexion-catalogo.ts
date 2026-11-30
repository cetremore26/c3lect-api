import { normalizarEstilo } from '../../../shared/domain/estilo.util';
import { deriveMarcaModeloFromProduct } from '../../../shared/domain/marca-modelo.util';
import { elegirFila } from './inventario.util';

// Qué productos del catálogo no encuentran su fila de inventario. Es el
// mismo camino que sigue un pedido real: orders/application/order-lines.ts
// (modelo con deriveMarcaModeloFromProduct, estilo normalizarEstilo || null)
// → InventarioFacade.buscarPorModelo → InventarioRepository.filasDelModelo
// (modelo sin distinguir mayúsculas, nombre completo como respaldo legado)
// → elegirFila. GEMELO: si cambia ese camino, cambia esto. Si no hay fila, una venta web no descuenta stock ni
// registra la venta.

export interface ProductoDelCatalogo {
  id: string;
  nombre: string;
  marca: string | null;
  estilo: string;
}

export interface FilaParaConexion {
  modelo: string;
  estilo: string;
}

/**
 * - `no-rastreado`: el modelo del producto no tiene ninguna fila de inventario
 *   (un pedido no lo descuenta ni registra la venta).
 * - `falta-estilo`: el modelo está en inventario pero no hay fila del estilo
 *   del producto (un pedido se rechaza por falta de stock).
 */
export type MotivoSinConexion = 'no-rastreado' | 'falta-estilo';

/** Igual que InventarioRepository.filasDelModelo, en memoria. */
function filasDelModelo<T extends FilaParaConexion>(
  filas: T[],
  modelo: string,
  nombreCompletoLegado: string,
): T[] {
  const delModelo = (m: string) =>
    filas.filter((f) => f.modelo.toLowerCase() === m.trim().toLowerCase());
  const directas = delModelo(modelo);
  if (directas.length > 0 || modelo === nombreCompletoLegado) return directas;
  return delModelo(nombreCompletoLegado);
}

export function productosSinInventario(
  productos: ProductoDelCatalogo[],
  filas: FilaParaConexion[],
): { id: string; motivo: MotivoSinConexion }[] {
  return productos.flatMap((p) => {
    const { modelo } = deriveMarcaModeloFromProduct(p);
    const elegida = elegirFila(
      filasDelModelo(filas, modelo, p.nombre),
      normalizarEstilo(p.estilo) || null,
    );
    return elegida.tipo === 'fila' ? [] : [{ id: p.id, motivo: elegida.tipo }];
  });
}
