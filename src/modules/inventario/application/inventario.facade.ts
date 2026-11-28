import { Inject, Injectable } from '@nestjs/common';
import { elegirFila } from '../domain/inventario.util';
import type { FilaElegida } from '../domain/inventario.util';
import { INVENTARIO_REPOSITORY } from './ports/inventario-repository.port';
import type {
  InventarioItem,
  InventarioRepositoryPort,
} from './ports/inventario-repository.port';

// API pública del contexto de inventario (se expone en public-api.ts). Solo
// consultas: el stock solo cambia por los eventos a los que inventario
// reacciona.
@Injectable()
export class InventarioFacade {
  constructor(
    @Inject(INVENTARIO_REPOSITORY)
    private readonly inventario: InventarioRepositoryPort,
  ) {}

  /**
   * Fila de inventario del modelo y estilo según `elegirFila`:
   * - `fila`: la que se descontaría;
   * - `falta-estilo`: el modelo está rastreado y desglosado por estilo, pero no
   *   hay fila para ese estilo (o no se dio uno). No hay stock que vender: la
   *   confirmación del pedido lo rechazaría;
   * - `no-rastreado`: el modelo no está en inventario.
   */
  async buscarPorModelo(
    modelo: string,
    nombreCompletoLegado: string,
    estilo: string | null = null,
  ): Promise<FilaElegida<InventarioItem>> {
    const filas = await this.inventario.filasDelModelo(
      modelo,
      nombreCompletoLegado,
    );
    return elegirFila(filas, estilo);
  }
}
