import { Injectable } from '@nestjs/common';
import { normalizarEstilo } from '../../../../shared/domain/estilo.util';
import type { InventoryLookupPort } from '../../application/ports/inventory-lookup.port';
import { InventarioFacade } from '../../../inventario/public-api';

@Injectable()
export class InventoryAdapter implements InventoryLookupPort {
  constructor(private readonly inventario: InventarioFacade) {}

  async filaDeStock(
    modelo: string,
    nombreCompletoLegado: string,
    estilo: string | null,
  ): Promise<{ id: string; stock: number } | null> {
    const elegida = await this.inventario.buscarPorModelo(
      modelo,
      nombreCompletoLegado,
      estilo,
    );
    if (elegida.tipo === 'fila') {
      return { id: elegida.item.id, stock: elegida.item.stock };
    }
    if (elegida.tipo === 'falta-estilo') {
      // Modelo rastreado sin fila para este estilo: no hay stock que vender.
      // No hay fila real, así que la clave solo sirve para acumular lo pedido
      // de esa variante.
      const variante = normalizarEstilo(estilo).toLowerCase();
      return {
        id: `sin-fila:${modelo.toLowerCase()}:${variante}`,
        stock: 0,
      };
    }
    return null;
  }
}
