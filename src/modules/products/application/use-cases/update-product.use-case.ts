import { Inject, Injectable } from '@nestjs/common';
import { AUDIT_LOG } from '../../../../shared/application/ports/audit-log.port';
import type { AuditLogPort } from '../../../../shared/application/ports/audit-log.port';
import { EVENT_BUS } from '../../../../shared/application/ports/event-bus.port';
import type { EventBusPort } from '../../../../shared/application/ports/event-bus.port';
import { UNIT_OF_WORK } from '../../../../shared/application/ports/unit-of-work.port';
import type { UnitOfWorkPort } from '../../../../shared/application/ports/unit-of-work.port';
import {
  BusinessRuleViolation,
  NotFoundError,
} from '../../../../shared/domain/domain-error';
import { mismoEstilo } from '../../../../shared/domain/estilo.util';
import { deriveMarcaModeloFromProduct } from '../../../../shared/domain/marca-modelo.util';
import {
  ocultoPorAdminTrasCambio,
  renombreDeEstilo,
  type ProductChanges,
} from '../../domain/product';
import { EstiloDeProductoRenombrado } from '../../domain/product-events';
import { PRODUCTS_REPOSITORY } from '../ports/products-repository.port';
import type { ProductsRepositoryPort } from '../ports/products-repository.port';

// Editar un producto. Si cambia el estilo de la variante, inventario, compras
// y ventas renombran el suyo en la misma transacción (EstiloDeProductoRenombrado):
// si alguno lo rechaza, el producto tampoco cambia.
@Injectable()
export class UpdateProductUseCase {
  constructor(
    @Inject(PRODUCTS_REPOSITORY)
    private readonly products: ProductsRepositoryPort,
    @Inject(UNIT_OF_WORK) private readonly uow: UnitOfWorkPort,
    @Inject(EVENT_BUS) private readonly events: EventBusPort,
    @Inject(AUDIT_LOG) private readonly audit: AuditLogPort,
  ) {}

  async execute(
    id: string,
    data: Omit<ProductChanges, 'ocultoPorAdmin'>,
    userId?: string,
  ) {
    const product = await this.uow.run(async () => {
      const actual = await this.products.findById(id);
      if (!actual) throw new NotFoundError(`Producto "${id}" no encontrado`);

      const renombre = renombreDeEstilo(actual, data);
      const { marca, modelo } = deriveMarcaModeloFromProduct(actual);
      if (renombre) {
        const variantes = await this.products.findByMarcaModelo(marca, modelo);
        if (
          variantes.some(
            (p) => p.id !== id && mismoEstilo(p.estilo, renombre.nuevo),
          )
        ) {
          throw new BusinessRuleViolation(
            `${actual.nombre} ya tiene otra variante con el estilo ${renombre.nuevo}.`,
          );
        }
      }

      const oculto = ocultoPorAdminTrasCambio(actual, data);
      const actualizado = await this.products.update(
        id,
        oculto === undefined ? data : { ...data, ocultoPorAdmin: oculto },
      );
      if (renombre) {
        await this.events.publish(
          new EstiloDeProductoRenombrado({
            marca,
            modelo,
            nombre: actual.nombre,
            ...renombre,
          }),
        );
      }
      return actualizado;
    });

    await this.audit.log(
      'EDITAR',
      'producto',
      id,
      `Producto editado: ${product.display}`,
      userId,
    );
    return product;
  }
}
