import type { DomainEvent } from '../../../shared/domain/domain-event';

// Hechos que publica el catálogo.

/**
 * El admin cambió el estilo de una variante del catálogo. El estilo es la
 * identidad de la variante en inventario, compras y ventas: cada contexto
 * renombra el suyo en la misma transacción para que el producto no quede sin
 * stock ni el recálculo pierda sus compras y ventas. `modelo` y `nombre`
 * (marca + modelo) son los del producto antes del cambio.
 */
export class EstiloDeProductoRenombrado implements DomainEvent {
  static readonly NAME = 'catalogo.estilo-renombrado';
  readonly name = EstiloDeProductoRenombrado.NAME;

  constructor(
    readonly renombre: {
      marca: string | null;
      modelo: string;
      nombre: string;
      anterior: string;
      nuevo: string;
    },
  ) {}
}
