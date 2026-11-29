import { Injectable } from '@nestjs/common';
import type { CatalogoProductosPort } from '../../application/ports/catalogo.port';
import type { ProductoDelCatalogo } from '../../domain/conexion-catalogo';
import { CatalogFacade } from '../../../products/public-api';

@Injectable()
export class CatalogoProductosAdapter implements CatalogoProductosPort {
  constructor(private readonly catalog: CatalogFacade) {}

  variantes(): Promise<ProductoDelCatalogo[]> {
    return this.catalog.variantes();
  }
}
