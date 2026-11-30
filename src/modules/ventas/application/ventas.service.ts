import { Inject, Injectable } from '@nestjs/common';
import { AUDIT_LOG } from '../../../shared/application/ports/audit-log.port';
import type { AuditLogPort } from '../../../shared/application/ports/audit-log.port';
import { EVENT_BUS } from '../../../shared/application/ports/event-bus.port';
import type { EventBusPort } from '../../../shared/application/ports/event-bus.port';
import { UNIT_OF_WORK } from '../../../shared/application/ports/unit-of-work.port';
import type { UnitOfWorkPort } from '../../../shared/application/ports/unit-of-work.port';
import {
  BusinessRuleViolation,
  NotFoundError,
} from '../../../shared/domain/domain-error';
import { normalizarEstilo } from '../../../shared/domain/estilo.util';
import { combineMarcaModelo } from '../../../shared/domain/marca-modelo.util';
import { calcGananciaPorVenta } from '../domain/ganancia';
import { VentaEliminada, VentaManualRegistrada } from '../domain/venta-events';
import {
  calcularSaldoPendiente,
  esElegibleParaMetaOffline,
  exigirEstiloDeVenta,
  planVentaUpdate,
  VentaCambios,
} from '../domain/ventas.util';
import { VENTAS_REPOSITORY } from './ports/ventas-repository.port';
import type {
  RenombreDeEstilo,
  VentasRepositoryPort,
} from './ports/ventas-repository.port';

export interface CreateVentaCommand {
  fecha: string;
  cliente: string;
  celular?: string;
  marca: string;
  modelo: string;
  estilo?: string;
  precioVenta: number;
  costoProducto: number;
  costoEnvio: number;
  abono: number;
  fuente?: string;
  estado: string;
}

@Injectable()
export class VentasService {
  constructor(
    @Inject(VENTAS_REPOSITORY)
    private readonly ventasRepository: VentasRepositoryPort,
    @Inject(UNIT_OF_WORK) private readonly uow: UnitOfWorkPort,
    @Inject(EVENT_BUS) private readonly events: EventBusPort,
    @Inject(AUDIT_LOG) private readonly audit: AuditLogPort,
  ) {}

  // La venta y la salida de stock en una transacción: inventario reacciona a
  // VentaManualRegistrada y, si no hay stock, la venta tampoco se guarda. El
  // envío a Meta (si es elegible) lo hace meta-conversions tras el commit.
  async create(cmd: CreateVentaCommand, userId?: string) {
    exigirEstiloDeVenta(cmd.estilo);
    const saldoPendiente = calcularSaldoPendiente(cmd.precioVenta, cmd.abono);
    const gananciaNeta = calcGananciaPorVenta(
      cmd.estado,
      cmd.precioVenta,
      cmd.costoProducto,
      cmd.costoEnvio,
      cmd.abono,
    );

    const estilo = normalizarEstilo(cmd.estilo) || null;

    const venta = await this.uow.run(async () => {
      const nueva = await this.ventasRepository.create({
        fecha: new Date(cmd.fecha),
        cliente: cmd.cliente,
        celular: cmd.celular ?? null,
        marca: cmd.marca,
        modelo: cmd.modelo,
        estilo,
        precioVenta: cmd.precioVenta,
        costoProducto: cmd.costoProducto,
        costoEnvio: cmd.costoEnvio,
        abono: cmd.abono,
        saldoPendiente,
        gananciaNeta,
        fuente: cmd.fuente ?? null,
        estado: cmd.estado,
      });

      await this.events.publish(
        new VentaManualRegistrada({
          ventaId: nueva.id,
          marca: cmd.marca,
          modelo: cmd.modelo,
          estilo,
          cliente: cmd.cliente,
          celular: cmd.celular ?? null,
          precioVenta: cmd.precioVenta,
          fecha: new Date(cmd.fecha),
          elegibleMetaOffline: esElegibleParaMetaOffline(cmd),
        }),
      );

      return nueva;
    });

    await this.audit.log(
      'CREAR',
      'venta',
      venta.id,
      `Nueva venta: ${combineMarcaModelo(cmd.marca, cmd.modelo)} — ${cmd.cliente} (${cmd.estado})`,
      userId,
    );

    return venta;
  }

  async update(id: string, dto: VentaCambios, userId?: string) {
    const existing = await this.findExisting(id);
    const plan = planVentaUpdate(existing, dto);

    const venta = await this.ventasRepository.update(id, plan);

    await this.audit.log(
      'EDITAR',
      'venta',
      id,
      `Venta editada: ${venta.modelo} — ${venta.cliente} | Abono: ${plan.abono} | Estado: ${plan.estado}`,
      userId,
    );

    return venta;
  }

  async remove(id: string, userId?: string) {
    const existing = await this.findExisting(id);

    if (existing.orderId) {
      throw new BusinessRuleViolation(
        'Esta venta viene de un pedido de la plataforma: cancela el pedido en su lugar.',
      );
    }

    await this.uow.run(async () => {
      await this.ventasRepository.remove(id);
      await this.events.publish(
        new VentaEliminada({
          ventaId: id,
          marca: existing.marca,
          modelo: existing.modelo,
          estilo: normalizarEstilo(existing.estilo) || null,
        }),
      );
    });

    await this.audit.log(
      'ELIMINAR',
      'venta',
      id,
      `Venta eliminada: ${existing.modelo} — ${existing.cliente}`,
      userId,
    );

    return { mensaje: 'Venta eliminada correctamente' };
  }

  private async findExisting(id: string) {
    const venta = await this.ventasRepository.findById(id);
    if (!venta) throw new NotFoundError(`Venta ${id} no encontrada`);
    return venta;
  }

  /**
   * El catálogo renombró el estilo de la variante (EstiloDeProductoRenombrado,
   * in-transaction): el histórico sigue el nombre nuevo para que el recálculo
   * de inventario lo cuente en la misma variante.
   */
  async renombrarEstilo(renombre: RenombreDeEstilo): Promise<void> {
    await this.ventasRepository.renombrarEstilo(renombre);
  }
}
