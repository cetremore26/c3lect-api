import { Inject, Injectable } from '@nestjs/common';
import { elegirFila } from '../domain/inventario.util';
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
   * Fila de inventario del modelo y estilo según `elegirFila`, o null si no
   * está rastreado o si el modelo está desglosado por estilo y no se dio uno
   * que coincida (la confirmación del pedido es la que lo rechaza).
   */
  async buscarPorModelo(
    modelo: string,
    nombreCompletoLegado: string,
    estilo: string | null = null,
  ): Promise<InventarioItem | null> {
    const filas = await this.inventario.filasDelModelo(
      modelo,
      nombreCompletoLegado,
    );
    const elegida = elegirFila(filas, estilo);
    return elegida.tipo === 'fila' ? elegida.item : null;
  }
}
