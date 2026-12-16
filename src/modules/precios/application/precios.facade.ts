import { Inject, Injectable } from '@nestjs/common';
import { normalizarEstilo } from '../../../shared/domain/estilo.util';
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
   * Costo total de una unidad de la variante (modelo, estilo): el de la
   * página de precios (costo unitario + costo adicional fijado). Si la
   * variante no tiene fila, el de la fila sin estilo del modelo (dato
   * anterior a los precios por estilo); si tampoco, el costo unitario dado
   * más el costo adicional por defecto, que es la fila que precios le
   * crearía.
   */
  async costoTotal(
    modelo: string,
    estilo: string | null,
    costoUnitario: number,
  ): Promise<number> {
    return (
      (await this.costoTotalSiExiste(modelo, estilo)) ??
      calcularCostoTotal(costoUnitario, COSTO_ADICIONAL_DEFAULT)
    );
  }

  /**
   * Costo total de la variante en la página de precios (fila del estilo, si
   * no la fila sin estilo del modelo), o null si no tiene ninguna fila. Sin
   * valor por defecto.
   */
  async costoTotalSiExiste(
    modelo: string,
    estilo: string | null,
  ): Promise<number | null> {
    const precio =
      (await this.precios.findByModeloEstilo(modelo, estilo ?? '')) ??
      (normalizarEstilo(estilo) !== ''
        ? await this.precios.findByModeloEstilo(modelo, '')
        : null);
    return precio?.costoTotal ?? null;
  }
}
