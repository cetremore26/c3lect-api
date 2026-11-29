import { Inject, Injectable, Logger } from '@nestjs/common';
import { EVENT_BUS } from '../../../shared/application/ports/event-bus.port';
import type { EventBusPort } from '../../../shared/application/ports/event-bus.port';
import { BusinessRuleViolation } from '../../../shared/domain/domain-error';
import {
  mismoEstilo,
  normalizarEstilo,
} from '../../../shared/domain/estilo.util';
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

      // Ventas guarda el estilo de la fila que salió (la de un accesorio no
      // lleva estilo aunque el producto sí): así el recálculo cuenta la
      // venta en la misma variante que la compra.
      despachadas.push({
        marca: linea.marca,
        modelo: linea.modelo,
        estilo: estiloDeFila(item),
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
    // La venta manual se guarda con el estilo que escribió el admin: si cae
    // en la fila sin estilo (un accesorio), ese estilo no existe en compras
    // y el recálculo no la podría contar.
    if (estiloDeFila(item) === null && normalizarEstilo(ref.estilo) !== '') {
      throw new BusinessRuleViolation(
        `${combineMarcaModelo(ref.marca, ref.modelo)} no lleva estilo: deja vacío el estilo de la venta.`,
      );
    }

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
    await this.ingresar(compra);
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
      // Antes de mover stock de la fila anterior.
      await this.exigirEstiloSiDesglosado(c.nueva);
      const anterior = await this.inventario.ajustarStockPorModelo(
        c.anterior.modelo,
        normalizarEstilo(c.anterior.estilo),
        -c.anterior.cantidad,
      );
      if (anterior) {
        if (!c.identidadCambio)
          await this.avisarSiAgotada(anterior, c.anterior);
      } else {
        await this.rechazarSiAnteriorAlDesglose(c.anterior.modelo);
      }
      await this.ingresar(c.nueva);
    } else {
      const deltaStock = c.nueva.cantidad - c.anterior.cantidad;
      const fila = await this.inventario.corregirPorModelo(
        c.nueva.modelo,
        c.nueva.estilo,
        {
          marca: c.nueva.marca,
          deltaStock,
          costoUnitario: c.nueva.costoUnitario,
          categoria: c.nueva.categoria,
        },
      );
      if (fila && deltaStock < 0 && !c.identidadCambio) {
        await this.avisarSiAgotada(fila, c.nueva);
      }
    }

    await this.publicarIngreso(
      c.nueva,
      c.identidadCambio
        ? { marca: c.anterior.marca, modelo: c.anterior.modelo }
        : null,
    );
  }

  /**
   * La fila de la compra ya no existe pero el modelo sí tiene filas: es una
   * compra sin estilo de un modelo que después se desglosó. Su stock ya se
   * repartió entre los estilos, así que moverla sumaría unidades que no
   * existen en la fila nueva.
   */
  private async rechazarSiAnteriorAlDesglose(modelo: string): Promise<void> {
    const filas = await this.inventario.filasDelModelo(modelo, modelo);
    if (filas.length > 0) {
      throw new BusinessRuleViolation(
        'Esta compra es anterior al desglose por estilo; su stock ya está repartido: no se puede cambiar su estilo ni su modelo.',
      );
    }
  }

  /**
   * Una corrección que deja la fila en 0 agota su variante, igual que una
   * venta. No aplica si cambió marca o modelo: el catálogo renombra esos
   * productos a la identidad nueva y su disponibilidad la decide ese ingreso.
   */
  private async avisarSiAgotada(
    fila: InventarioItem,
    ref: ModeloRef,
  ): Promise<void> {
    if (fila.stock > 0) return;
    await this.events.publish(
      new StockAgotado({
        marca: ref.marca,
        modelo: ref.modelo,
        estilo: estiloDeFila(fila),
        nombreProducto: null,
      }),
    );
  }

  /**
   * Suma la compra a su fila. Un modelo nunca queda con la fila sin estilo y
   * filas con estilo a la vez: si la compra trae un estilo y el modelo tiene
   * fila `''`, esa fila se resuelve primero (ver `repartirSinEstilo`). Y al
   * revés: sin estilo en un modelo desglosado se rechaza, para no recrear la
   * fila `''`.
   */
  private async ingresar(data: IngresoData): Promise<void> {
    if (normalizarEstilo(data.estilo) !== '') {
      await this.repartirSinEstilo(data);
    } else {
      await this.exigirEstiloSiDesglosado(data);
    }
    await this.inventario.registrarIngreso(data);
  }

  /**
   * Un modelo con filas solo con estilo (sin fila `''`) exige estilo al
   * ingresar (regla 3 de `elegirFila`). Modelos con fila `''` o no rastreados
   * pasan sin cambio.
   */
  private async exigirEstiloSiDesglosado(data: IngresoData): Promise<void> {
    if (normalizarEstilo(data.estilo) !== '') return;
    const filas = await this.inventario.filasDelModelo(
      data.modelo,
      data.modelo,
    );
    if (elegirFila(filas, null).tipo === 'falta-estilo') {
      throw new BusinessRuleViolation(
        `Indica el estilo de ${combineMarcaModelo(data.marca, data.modelo)}.`,
      );
    }
  }

  /**
   * Sin stock, la fila sin estilo se borra. Con stock, el admin debe decir de
   * qué estilo son esas unidades (`estiloExistente`) y la fila pasa a ser la
   * de ese estilo; su variante vuelve a quedar disponible.
   */
  private async repartirSinEstilo(data: IngresoData): Promise<void> {
    const sinEstilo = await this.inventario.findByModeloEstilo(data.modelo, '');
    if (!sinEstilo) return;
    if (sinEstilo.stock <= 0) {
      await this.inventario.borrar(sinEstilo.id);
      return;
    }

    const existente = normalizarEstilo(data.estiloExistente);
    if (!existente) {
      const n = sinEstilo.stock;
      throw new BusinessRuleViolation(
        `${combineMarcaModelo(data.marca, data.modelo)} tiene ${n} ${n === 1 ? 'unidad' : 'unidades'} sin estilo: indica de qué estilo son antes de registrar un estilo nuevo.`,
      );
    }

    // Si ya hubiera una fila de ese estilo (datos de antes de esta regla),
    // se le suman las unidades en vez de chocar con el índice único.
    const destino = await this.inventario.findByModeloEstilo(
      data.modelo,
      existente,
    );
    let estilo = existente;
    if (destino) {
      await this.inventario.incrementar(destino.id, sinEstilo.stock);
      await this.inventario.borrar(sinEstilo.id);
      estilo = normalizarEstilo(destino.estilo);
    } else {
      await this.inventario.asignarEstilo(sinEstilo.id, existente);
    }

    await this.events.publish(
      new StockRepuesto({
        marca: data.marca,
        modelo: data.modelo,
        estilo,
        nombreProducto: null,
      }),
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
      const nombre = combineMarcaModelo(ref.marca, ref.modelo);
      const estilo = normalizarEstilo(ref.estilo);
      throw new BusinessRuleViolation(
        estilo
          ? `No hay stock registrado del estilo ${estilo} de ${nombre}.`
          : `Indica el estilo de ${nombre}.`,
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

  /**
   * El catálogo renombró el estilo de una variante: su fila de inventario
   * pasa a llamarse igual, con el mismo stock. Si el modelo ya tiene otra
   * fila con el estilo nuevo se rechaza (y se revierte el cambio del
   * producto): juntar dos variantes no es un renombre. Una variante sin fila
   * (sin compras) no tiene nada que renombrar.
   */
  async renombrarEstilo(renombre: {
    modelo: string;
    nombre: string;
    anterior: string;
    nuevo: string;
  }): Promise<void> {
    const filas = await this.inventario.filasDelModelo(
      renombre.modelo,
      renombre.nombre,
    );
    const fila = filas.find((f) => mismoEstilo(f.estilo, renombre.anterior));
    if (!fila) return;
    if (
      filas.some(
        (f) => f.id !== fila.id && mismoEstilo(f.estilo, renombre.nuevo),
      )
    ) {
      throw new BusinessRuleViolation(
        `${renombre.nombre} ya tiene stock registrado del estilo ${renombre.nuevo}: no se puede renombrar ${renombre.anterior} a ese estilo.`,
      );
    }
    await this.inventario.asignarEstilo(fila.id, renombre.nuevo);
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
