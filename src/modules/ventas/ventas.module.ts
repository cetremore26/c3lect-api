import { Module } from '@nestjs/common';
import { PreciosModule } from '../precios/precios.module';
import { COSTO_PRODUCTO } from './application/ports/costo-producto.port';
import { VENTAS_REPOSITORY } from './application/ports/ventas-repository.port';
import { VentasDePedidoService } from './application/ventas-de-pedido.service';
import { VentasFacade } from './application/ventas.facade';
import { VentasService } from './application/ventas.service';
import { CostoProductoAdapter } from './infrastructure/adapters/costo-producto.adapter';
import { VentasEventSubscribers } from './infrastructure/events/ventas-event.subscribers';
import { VentasController } from './infrastructure/http/ventas.controller';
import { VentasRepository } from './infrastructure/persistence/ventas.repository';

@Module({
  imports: [PreciosModule],
  controllers: [VentasController],
  providers: [
    VentasService,
    VentasDePedidoService,
    VentasFacade,
    VentasEventSubscribers,
    { provide: VENTAS_REPOSITORY, useClass: VentasRepository },
    { provide: COSTO_PRODUCTO, useClass: CostoProductoAdapter },
  ],
  exports: [VentasFacade],
})
export class VentasModule {}
