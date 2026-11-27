import { Inject, Injectable, Logger } from '@nestjs/common';
import { categoriaDesdeCapitalizada } from '../../../shared/domain/categoria.util';
import {
  mismoEstilo,
  normalizarEstilo,
} from '../../../shared/domain/estilo.util';
import { combineMarcaModelo } from '../../../shared/domain/marca-modelo.util';
import { buildProductId } from '../domain/product-id';
import { PRODUCTS_REPOSITORY } from './ports/products-repository.port';
import type { ProductsRepositoryPort } from './ports/products-repository.port';

interface ModeloRef {
  marca: string | null;
  modelo: string;
}

type RefCatalogo = ModeloRef & {
  estilo?: string | null;
  nombreProducto: string | null;
};

// Cómo el catálogo reacciona a lo que pasa en inventario. Antes estas
// escrituras sobre `productos` vivían repartidas en los repositorios de
// compras, ventas y orders.
@Injectable()
export class CatalogSyncService {
  private readonly logger = new Logger(CatalogSyncService.name);

  constructor(
    @Inject(PRODUCTS_REPOSITORY)
    private readonly products: ProductsRepositoryPort,
  ) {}

  /**
   * Sin stock: con estilo, solo esa variante deja de estar disponible; sin
   * estilo (modelo sin variantes), todas las del modelo.
   */
  async agotar(ref: RefCatalogo): Promise<void> {
    const nombre = this.nombreDe(ref);
    const coincidentes = await this.products.setDisponibilidadPorNombre(
      nombre,
      false,
      ref.estilo,
    );
    this.avisarSinVariante(nombre, ref.estilo, coincidentes);
  }

  /** Volvió el stock: se habilita la variante (o todas, si no hay estilo). */
  async reponer(ref: RefCatalogo): Promise<void> {
    const nombre = this.nombreDe(ref);
    const coincidentes = await this.products.habilitarPorNombre(
      nombre,
      ref.estilo,
    );
    this.avisarSinVariante(nombre, ref.estilo, coincidentes);
  }

  private avisarSinVariante(
    nombre: string,
    estilo: string | null | undefined,
    coincidentes: number,
  ) {
    const e = normalizarEstilo(estilo);
    if (e && coincidentes === 0) {
      this.logger.warn(
        `No hay variante del catálogo con estilo "${e}" para "${nombre}"; no se cambió la disponibilidad.`,
      );
    }
  }

  // Si la compra corrigió marca/modelo, se renombra el producto existente en
  // vez de crear uno nuevo. Si no hay nada que renombrar (o no hubo
  // corrección), se sincroniza: crear un stub pendiente si no existe ninguna
  // variante, o habilitar las existentes. Solo con stock disponible.
  async sincronizarIngreso(ingreso: {
    marca: string | null;
    modelo: string;
    categoria: string;
    estilo?: string | null;
    stock: number | null;
    renombradoDesde: ModeloRef | null;
  }): Promise<void> {
    if (ingreso.renombradoDesde) {
      const renombrados = await this.products.renombrar(
        combineMarcaModelo(
          ingreso.renombradoDesde.marca,
          ingreso.renombradoDesde.modelo,
        ),
        combineMarcaModelo(ingreso.marca, ingreso.modelo),
        ingreso.marca,
      );
      if (renombrados > 0) return;
    }

    if (ingreso.stock === null || ingreso.stock <= 0) return;

    const variantes = await this.products.findByMarcaModelo(
      ingreso.marca,
      ingreso.modelo,
    );

    // Con estilo, solo la variante de ese estilo; sin estilo, todas.
    const estilo = normalizarEstilo(ingreso.estilo);
    const afectadas = estilo
      ? variantes.filter((p) => mismoEstilo(p.estilo, estilo))
      : variantes;

    if (afectadas.length === 0) {
      const cat = categoriaDesdeCapitalizada(ingreso.categoria);
      const id = buildProductId(cat, ingreso.marca, ingreso.modelo, estilo);
      // Colisión de slug: el producto ya existe con otro nombre similar. Se
      // revisa antes en vez de atrapar el error del INSERT, que dejaría
      // abortada la transacción de la compra en Postgres.
      if (await this.products.existsId(id)) return;
      await this.products.createStub({
        id,
        nombre: combineMarcaModelo(ingreso.marca, ingreso.modelo),
        cat,
        marca: ingreso.marca,
        estilo,
      });
      return;
    }

    const deshabilitadas = afectadas
      .filter((p) => !p.disponible && !p.ocultoPorAdmin)
      .map((p) => p.id);
    if (deshabilitadas.length > 0) await this.products.enable(deshabilitadas);

    const marca = ingreso.marca;
    if (marca) {
      const sinMarca = variantes.filter((p) => !p.marca).map((p) => p.id);
      if (sinMarca.length > 0) await this.products.setMarca(sinMarca, marca);
    }
  }

  private nombreDe(ref: RefCatalogo) {
    return ref.nombreProducto ?? combineMarcaModelo(ref.marca, ref.modelo);
  }
}
