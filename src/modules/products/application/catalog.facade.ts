import { Inject, Injectable } from '@nestjs/common';
import type { Product } from '../domain/product';
import { PRODUCTS_REPOSITORY } from './ports/products-repository.port';
import type { ProductsRepositoryPort } from './ports/products-repository.port';

// API pública del catálogo para otros módulos (se expone en public-api.ts).
@Injectable()
export class CatalogFacade {
  constructor(
    @Inject(PRODUCTS_REPOSITORY)
    private readonly products: ProductsRepositoryPort,
  ) {}

  findByIds(
    ids: string[],
    { soloDisponibles }: { soloDisponibles: boolean },
  ): Promise<Product[]> {
    return this.products.findByIds(ids, soloDisponibles);
  }

  /**
   * El precio público de la tabla de precios es el que se muestra y cobra en
   * la tienda: se aplica a la variante de ese nombre y estilo (sin estilo, a
   * todas las del nombre).
   */
  actualizarPrecioPublico(
    nombreCompleto: string,
    estilo: string,
    precio: number,
  ) {
    return this.products.setPrecioPorNombre(nombreCompleto, precio, estilo);
  }

  marcas(): Promise<string[]> {
    return this.products.findMarcas();
  }

  /** Todas las variantes del catálogo (publicadas o no), con su identidad. */
  async variantes(): Promise<
    { id: string; nombre: string; marca: string | null; estilo: string }[]
  > {
    const productos = await this.products.findAll({}, {});
    return productos.map((p) => ({
      id: p.id,
      nombre: p.nombre,
      marca: p.marca,
      estilo: p.estilo,
    }));
  }
}
