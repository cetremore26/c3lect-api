import { Inject, Injectable } from '@nestjs/common';
import {
  calcularCostoTotal,
  COSTO_ADICIONAL_DEFAULT,
} from '../domain/precios.util';
import { PRECIOS_REPOSITORY } from './ports/precios-repository.port';
import type { PreciosRepositoryPort } from './ports/precios-repository.port';

// API pública del contexto de precios (se expone en public-api.ts). Solo
// consultas.
@Injectable()
export class PreciosFacade {
  constructor(
    @Inject(PRECIOS_REPOSITORY)
    private readonly precios: PreciosRepositoryPort,
  ) {}

  /**
   * Costo total de una unidad del modelo: el de la página de precios (costo
   * unitario + costo adicional fijado). Si el modelo aún no tiene fila, el
   * costo unitario dado más el costo adicional por defecto, que es la fila
   * que precios le crearía.
   */
  async costoTotal(modelo: string, costoUnitario: number): Promise<number> {
    const precio = await this.precios.findByModelo(modelo);
    return (
      precio?.costoTotal ??
      calcularCostoTotal(costoUnitario, COSTO_ADICIONAL_DEFAULT)
    );
  }
}
