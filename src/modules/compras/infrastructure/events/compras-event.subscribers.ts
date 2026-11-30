import { Inject, Injectable, OnModuleInit } from '@nestjs/common';
import { EVENT_BUS } from '../../../../shared/application/ports/event-bus.port';
import type { EventBusPort } from '../../../../shared/application/ports/event-bus.port';
import { ComprasService } from '../../application/compras.service';
import { EstiloDeProductoRenombrado } from '../../../products/public-api';

// Compras sigue el nombre de las variantes del catálogo, dentro de la misma
// transacción en que el admin edita el producto.
@Injectable()
export class ComprasEventSubscribers implements OnModuleInit {
  constructor(
    @Inject(EVENT_BUS) private readonly events: EventBusPort,
    private readonly compras: ComprasService,
  ) {}

  onModuleInit() {
    this.events.subscribe(
      EstiloDeProductoRenombrado,
      ({ renombre }) => this.compras.renombrarEstilo(renombre),
      'in-transaction',
    );
  }
}
