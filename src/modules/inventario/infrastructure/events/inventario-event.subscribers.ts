import { Inject, Injectable, OnModuleInit } from '@nestjs/common';
import { EVENT_BUS } from '../../../../shared/application/ports/event-bus.port';
import type { EventBusPort } from '../../../../shared/application/ports/event-bus.port';
import { MovimientosService } from '../../application/movimientos.service';
import { CompraCorregida, CompraRegistrada } from '../../../compras/public-api';
import { PedidoConfirmado } from '../../../orders/public-api';
import {
  VentaEliminada,
  VentaManualRegistrada,
  VentasDePedidoAnuladas,
} from '../../../ventas/public-api';

// Adaptador de entrada: hechos de pedidos, ventas y compras → movimientos de
// stock. Todos `in-transaction`: si inventario rechaza (stock insuficiente),
// la operación que los originó se revierte.
//
// Los eventos de pedidos, ventas y compras todavía no traen el estilo: se pasa
// `null` (o `''` en compras), que cae a la fila sin estilo del modelo. Cuando
// cada evento lo traiga, pasarlo aquí.
@Injectable()
export class InventarioEventSubscribers implements OnModuleInit {
  constructor(
    @Inject(EVENT_BUS) private readonly events: EventBusPort,
    private readonly movimientos: MovimientosService,
  ) {}

  onModuleInit() {
    this.events.subscribe(
      PedidoConfirmado,
      ({ pedido }) =>
        this.movimientos.salidaPorPedido({
          ...pedido,
          lineas: pedido.lineas.map((l) => ({ ...l, estilo: null })),
        }),
      'in-transaction',
    );
    this.events.subscribe(
      VentasDePedidoAnuladas,
      ({ anulacion }) =>
        this.movimientos.revertirSalidaPorPedido(
          anulacion.lineas.map((l) => ({ ...l, estilo: null })),
        ),
      'in-transaction',
    );
    this.events.subscribe(
      VentaManualRegistrada,
      ({ venta }) =>
        this.movimientos.salidaPorVentaManual({
          marca: venta.marca,
          modelo: venta.modelo,
          estilo: null,
        }),
      'in-transaction',
    );
    this.events.subscribe(
      VentaEliminada,
      ({ venta }) =>
        this.movimientos.revertirVentaManual({
          marca: venta.marca,
          modelo: venta.modelo,
          estilo: null,
        }),
      'in-transaction',
    );
    this.events.subscribe(
      CompraRegistrada,
      ({ compra }) =>
        this.movimientos.ingresoPorCompra({ ...compra, estilo: '' }),
      'in-transaction',
    );
    this.events.subscribe(
      CompraCorregida,
      ({ correccion }) =>
        this.movimientos.correccionDeCompra({
          anterior: { ...correccion.anterior, estilo: '' },
          nueva: { ...correccion.nueva, estilo: '' },
          filaCambio: correccion.modeloCambio,
          identidadCambio: correccion.identidadCambio,
        }),
      'in-transaction',
    );
  }
}
