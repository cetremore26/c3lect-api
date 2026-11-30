import { Injectable } from '@nestjs/common';
import type { CostoProductoPort } from '../../application/ports/costo-producto.port';
import { PreciosFacade } from '../../../precios/public-api';

@Injectable()
export class CostoProductoAdapter implements CostoProductoPort {
  constructor(private readonly precios: PreciosFacade) {}

  costoTotal(
    modelo: string,
    estilo: string | null,
    costoUnitario: number,
  ): Promise<number> {
    return this.precios.costoTotal(modelo, estilo, costoUnitario);
  }
}
