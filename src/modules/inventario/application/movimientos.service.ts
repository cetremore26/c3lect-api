import { Inject, Injectable, Logger } from '@nestjs/common';
import { EVENT_BUS } from '../../../shared/application/ports/event-bus.port';
import type { EventBusPort } from '../../../shared/application/ports/event-bus.port';
import { BusinessRuleViolation } from '../../../shared/domain/domain-error';
import { normalizarEstilo } from '../../../shared/domain/estilo.util';
import { combineMarcaModelo } from '../../../shared/domain/marca-modelo.util';
import {
  MercanciaIngresada,
  ModeloRef,
  SalidaPorPedidoRegistrada,
  StockAgotado,
  StockRepuesto,
  VarianteRef,
} from '../domain/inventario-events';
import { elegirFila } from '../domain/inventario.util';
import { INVENTARIO_REPOSITORY } from './ports/inventario-repository.port';
import type {
  IngresoData,
  InventarioItem,
  InventarioRepositoryPort,
} from './ports/inventario-repository.port';

export interface LineaASacar extends VarianteRef {
  nombre: string;
  cantidad: number;
  precioUnitario: number;
}

/** Estilo de una fila de inventario como lo publican los eventos: `''` → null. */
const estiloDeFila = (item: InventarioItem): string | null =>
  normalizarEstilo(item.estilo) || null;

// Movimientos de stock que disparan otros contextos (pedidos, ventas
// manuales, compras). Antes cada uno de esos módulos escribía directamente en
// inventario_maestro; ahora reaccionan con un evento y esta es la única pieza
// que mueve stock. Todo corre dentro de la unidad de trabajo del publicador,
// así que lanzar aquí revierte la operación original.
//
// Cada modelo tiene una fila por estilo; la fila a mover la decide
// `elegirFila` (estilo exacto → fila sin estilo → falta el estilo).
@Injectable()
export class MovimientosService {
  private readonly logger = new Logger(MovimientosService.name);

  constructor(
    @Inject(INVENTARIO_REPOSITORY)
    private readonly inventario: InventarioRepositoryPort,
    @Inject(EVENT_BUS) private readonly events: EventBusPort,
  ) {}

  async salidaPorPedido(pedido: {
    orderId: string;
    cliente: string;
    celular: string | null;
    lineas: LineaASacar[];
  }): Promise<void> {
    const despachadas: SalidaPorPedidoRegistrada['salida']['lineas'] = [];

    for (const linea of pedido.lineas) {
      const item = await this.filaParaSacar(linea, linea.nombre);
      if (!item) continue; // producto no rastreado en inventario maestro

      const restante = await this.inventario.descontar(item.id, linea.cantidad);
      if (restante === null) {
        throw new BusinessRuleViolation(
          `Stock insuficiente para "${linea.nombre}" (disponible: ${item.stock}, solicitado: ${linea.cantidad}).`,
        );
      }
      if (restante <= 0) {
        await this.events.publish(
          new StockAgotado({
            marca: linea.marca,
            modelo: linea.modelo,
            estilo: estiloDeFila(item),
            nombreProducto: linea.nombre,
          }),
        );
      }

      despachadas.push({
        marca: linea.marca,
        modelo: linea.modelo,
        estilo: normalizarEstilo(linea.estilo) || null,
        cantidad: linea.cantidad,
        precioUnitario: linea.precioUnitario,
        costoUnitario: item.costoUnitario,
      });
    }

    if (despachadas.length > 0) {
      await this.events.publish(
        new SalidaPorPedidoRegistrada({
          orderId: pedido.orderId,
          cliente: pedido.cliente,
          celular: pedido.celular,
          lineas: despachadas,
        }),
      );
    }
  }

  /**
   * Cancelación de un pedido confirmado: repone lo que ventas tenía
   * registrado como despachado (nunca lo que diga el catálogo hoy).
   */
  async revertirSalidaPorPedido(
    lineas: (VarianteRef & { cantidad: number })[],
  ): Promise<void> {
    for (const linea of lineas) {
      await this.reponer(
        { marca: linea.marca, modelo: linea.modelo, estilo: linea.estilo },
        linea.cantidad,
        combineMarcaModelo(linea.marca, linea.modelo),
      );
    }
  }

  /** Venta manual registrada en el panel: sale 1 unidad del modelo y estilo. */
  async salidaPorVentaManual(ref: VarianteRef): Promise<void> {
    const item = await this.filaParaSacar(ref, ref.modelo);
    if (!item) return; // modelo no rastreado: no se toca stock

    const restante = await this.inventario.descontar(item.id, 1);
    if (restante === null) {
      throw new BusinessRuleViolation(
        `Stock insuficiente para "${combineMarcaModelo(ref.marca, ref.modelo)}".`,
      );
    }
    if (restante <= 0) {
      await this.events.publish(
        new StockAgotado({
          marca: ref.marca,
          modelo: ref.modelo,
          estilo: estiloDeFila(item),
          nombreProducto: null,
        }),
      );
    }
  }

  /** Se borró una venta manual: vuelve la unidad. */
  async revertirVentaManual(ref: VarianteRef): Promise<void> {
    await this.reponer(ref, 1, ref.modelo);
  }

  async ingresoPorCompra(compra: IngresoData): Promise<void> {
    await this.inventario.registrarIngreso(compra);
    await this.publicarIngreso(compra, null);
  }

  /**
   * `filaCambio`: cambió el modelo o el estilo, así que las unidades salen de
   * la fila anterior y entran en la nueva.
   */
  async correccionDeCompra(c: {
    anterior: VarianteRef & { cantidad: number };
    nueva: IngresoData;
    filaCambio: boolean;
    identidadCambio: boolean;
  }): Promise<void> {
    if (c.filaCambio) {
      await this.inventario.ajustarStockPorModelo(
        c.anterior.modelo,
        normalizarEstilo(c.anterior.estilo),
        -c.anterior.cantidad,
      );
      await this.inventario.registrarIngreso(c.nueva);
    } else {
      await this.inventario.corregirPorModelo(c.nueva.modelo, c.nueva.estilo, {
        marca: c.nueva.marca,
        deltaStock: c.nueva.cantidad - c.anterior.cantidad,
        costoUnitario: c.nueva.costoUnitario,
        categoria: c.nueva.categoria,
      });
    }

    await this.publicarIngreso(
      c.nueva,
      c.identidadCambio
        ? { marca: c.anterior.marca, modelo: c.anterior.modelo }
        : null,
    );
  }

  /**
   * Fila de la que sale stock, o null si el modelo no está rastreado. Si el
   * modelo está desglosado por estilo y no se sabe cuál, la operación se
   * rechaza (y se revierte).
   */
  private async filaParaSacar(
    ref: VarianteRef,
    nombreLegado: string,
  ): Promise<InventarioItem | null> {
    const filas = await this.inventario.filasDelModelo(
      ref.modelo,
      nombreLegado,
    );
    const elegida = elegirFila(filas, ref.estilo);
    if (elegida.tipo === 'falta-estilo') {
      throw new BusinessRuleViolation(
        `Indica el estilo de ${combineMarcaModelo(ref.marca, ref.modelo)}.`,
      );
    }
    return elegida.tipo === 'fila' ? elegida.item : null;
  }

  private async reponer(
    ref: VarianteRef,
    cantidad: number,
    nombreLegado: string,
  ): Promise<void> {
    const filas = await this.inventario.filasDelModelo(
      ref.modelo,
      nombreLegado,
    );
    const elegida = elegirFila(filas, ref.estilo);
    if (elegida.tipo !== 'fila') {
      // Modelo no rastreado (o ya borrado del inventario), o desglosado por
      // estilo sin saber cuál (pedidos anteriores al desglose): no hay fila
      // que reponer.
      this.logger.warn(
        `No se repuso stock: sin fila de inventario para "${combineMarcaModelo(ref.marca, ref.modelo)}" (marca=${ref.marca}, modelo=${ref.modelo}, estilo=${ref.estilo}, cantidad=${cantidad}).`,
      );
      return;
    }

    const stock = await this.inventario.incrementar(elegida.item.id, cantidad);
    if (stock > 0) {
      await this.events.publish(
        new StockRepuesto({
          marca: ref.marca,
          modelo: ref.modelo,
          estilo: estiloDeFila(elegida.item),
          nombreProducto: null,
        }),
      );
    }
  }

  private async publicarIngreso(
    data: IngresoData,
    renombradoDesde: ModeloRef | null,
  ): Promise<void> {
    const item = await this.inventario.findByModeloEstilo(
      data.modelo,
      data.estilo,
    );
    await this.events.publish(
      new MercanciaIngresada({
        marca: data.marca,
        modelo: data.modelo,
        estilo: item
          ? estiloDeFila(item)
          : normalizarEstilo(data.estilo) || null,
        categoria: data.categoria,
        stock: item?.stock ?? null,
        renombradoDesde,
      }),
    );
  }
}
