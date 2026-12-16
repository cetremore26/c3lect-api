import { Inject, Injectable } from '@nestjs/common';
import { AUDIT_LOG } from '../../../shared/application/ports/audit-log.port';
import type { AuditLogPort } from '../../../shared/application/ports/audit-log.port';
import { EVENT_BUS } from '../../../shared/application/ports/event-bus.port';
import type { EventBusPort } from '../../../shared/application/ports/event-bus.port';
import { UNIT_OF_WORK } from '../../../shared/application/ports/unit-of-work.port';
import type { UnitOfWorkPort } from '../../../shared/application/ports/unit-of-work.port';
import {
  BusinessRuleViolation,
  ConflictError,
  DomainError,
  NotFoundError,
} from '../../../shared/domain/domain-error';
import { normalizarEstilo } from '../../../shared/domain/estilo.util';
import { exigirLimiteImportacion } from '../../../shared/domain/importacion.util';
import { combineMarcaModelo } from '../../../shared/domain/marca-modelo.util';
import { calcGananciaPorVenta } from '../domain/ganancia';
import {
  fuenteCanonica,
  revisarFilasVenta,
} from '../domain/importar-ventas.util';
import type {
  FilaVentaImport,
  RevisionFilaVenta,
} from '../domain/importar-ventas.util';
import { VentaEliminada, VentaManualRegistrada } from '../domain/venta-events';
import {
  calcularSaldoPendiente,
  esElegibleParaMetaOffline,
  exigirEstiloDeVenta,
  planVentaUpdate,
  VentaCambios,
  VentaExistente,
} from '../domain/ventas.util';
import { COSTO_PRODUCTO } from './ports/costo-producto.port';
import type { CostoProductoPort } from './ports/costo-producto.port';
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
    @Inject(COSTO_PRODUCTO) private readonly costoProducto: CostoProductoPort,
  ) {}

  // La venta y la salida de stock en una transacción: inventario reacciona a
  // VentaManualRegistrada y, si no hay stock, la venta tampoco se guarda. El
  // envío a Meta (si es elegible) lo hace meta-conversions tras el commit.
  async create(cmd: CreateVentaCommand, userId?: string) {
    exigirEstiloDeVenta(cmd.estilo);

    const venta = await this.uow.run(() => this.registrar(cmd));
    await this.auditarCreacion(venta.id, cmd, userId);

    return venta;
  }

  /** Marca el estado de cada fila pegada (nueva, cambia_abono, error…) sin escribir. */
  async revisarImportacion(
    filas: FilaVentaImport[],
  ): Promise<{ filas: RevisionFilaVenta[] }> {
    exigirLimiteImportacion(filas.length);
    return { filas: await this.revisar(filas) };
  }

  /**
   * Importa las filas incluidas, todas o ninguna: crea las ventas nuevas y
   * sube el abono de las que ya están. `filas` son todas las que se revisaron
   * (el emparejamiento depende de todo lo pegado) e `incluidas` los índices
   * a aplicar. Si alguna incluida es errónea o ya está registrada se rechaza
   * el lote antes de escribir; las demás se ignoran.
   */
  async importar(
    filas: FilaVentaImport[],
    incluidas: number[],
    userId?: string,
  ): Promise<{ creadas: number; actualizadas: number }> {
    exigirLimiteImportacion(filas.length);
    this.exigirIndices(filas.length, incluidas);
    this.exigirAplicable(await this.revisar(filas), incluidas);

    const resultado = await this.uow.run(
      async () => {
        // Serializa las importaciones y vuelve a mirar las repetidas ya con
        // el bloqueo: otra importación pudo escribir lo mismo mientras tanto.
        await this.ventasRepository.bloquearImportacion();
        const revision = this.exigirAplicable(
          await this.revisar(filas),
          incluidas,
        );

        const creadas: { id: string; cmd: CreateVentaCommand }[] = [];
        const actualizadas: {
          venta: { modelo: string; cliente: string };
          id: string;
          plan: { abono: number; estado: string };
        }[] = [];
        for (const r of revision) {
          const fila = filas[r.indice];
          if (r.estado === 'cambia_abono' && r.cambio) {
            const existing = await this.findExisting(r.cambio.ventaId);
            const { venta, plan } = await this.aplicarCambios(
              r.cambio.ventaId,
              existing,
              { abono: r.cambio.abonoDespues, estado: r.cambio.estadoDespues },
            );
            actualizadas.push({ venta, id: r.cambio.ventaId, plan });
            continue;
          }
          const cmd: CreateVentaCommand = {
            fecha: fila.fecha,
            cliente: fila.cliente,
            celular: (fila.celular ?? '').trim() || undefined,
            marca: fila.marca,
            modelo: fila.modelo,
            estilo: fila.estilo,
            precioVenta: fila.precioVenta,
            costoProducto: r.costoProducto as number,
            costoEnvio: fila.costoEnvio,
            abono: fila.abono,
            fuente: fuenteCanonica(fila.fuente) ?? undefined,
            estado: r.estadoFinal as string,
          };
          try {
            const venta = await this.registrar(cmd);
            creadas.push({ id: venta.id, cmd });
          } catch (e) {
            if (e instanceof DomainError) {
              throw new BusinessRuleViolation(
                `${combineMarcaModelo(cmd.marca, cmd.modelo)} (${normalizarEstilo(cmd.estilo)}) — ${cmd.cliente}: ${e.message}`,
              );
            }
            throw e;
          }
        }
        return { creadas, actualizadas };
      },
      { timeout: 60000 },
    );

    for (const c of resultado.creadas) {
      await this.auditarCreacion(c.id, c.cmd, userId);
    }
    for (const a of resultado.actualizadas) {
      await this.auditarEdicion(a.id, a.venta, a.plan, userId);
    }
    return {
      creadas: resultado.creadas.length,
      actualizadas: resultado.actualizadas.length,
    };
  }

  private exigirIndices(total: number, incluidas: number[]) {
    if (incluidas.length === 0) {
      throw new BusinessRuleViolation('No hay filas incluidas para importar.');
    }
    const vistos = new Set<number>();
    for (const i of incluidas) {
      if (!Number.isInteger(i) || i < 0 || i >= total) {
        throw new BusinessRuleViolation(
          `La fila incluida ${i} no existe entre las filas enviadas.`,
        );
      }
      if (vistos.has(i)) {
        throw new BusinessRuleViolation(
          `La fila ${i + 1} está incluida dos veces.`,
        );
      }
      vistos.add(i);
    }
  }

  // Rechaza el lote entero si alguna fila incluida es errónea o ya está
  // registrada; devuelve la revisión de las incluidas, en orden de fila.
  private exigirAplicable(todas: RevisionFilaVenta[], incluidas: number[]) {
    const conjunto = new Set(incluidas);
    const revision = todas.filter((r) => conjunto.has(r.indice));
    const errores = revision.filter((r) => r.estado === 'error');
    if (errores.length > 0) {
      throw new BusinessRuleViolation(
        errores
          .map((r) => `Fila ${r.indice + 1}: ${r.mensajes.join(' ')}`)
          .join('\n'),
      );
    }
    if (revision.some((r) => r.estado === 'repetida')) {
      throw new ConflictError(
        'Algunas ventas ya están registradas; vuelve a revisar.',
      );
    }
    return revision;
  }

  private async revisar(filas: FilaVentaImport[]) {
    const tiempos = filas
      .map((f) => new Date(f.fecha).getTime())
      .filter((t) => !Number.isNaN(t));
    const fechas = [...new Set(tiempos)].map((t) => new Date(t));
    const existentes = await this.ventasRepository.findEnFechas(fechas);
    const costos: (number | null)[] = [];
    for (const f of filas) {
      costos.push(
        await this.costoProducto.costoTotalSiExiste(
          f.modelo,
          normalizarEstilo(f.estilo) || null,
        ),
      );
    }
    return revisarFilasVenta(filas, existentes, costos);
  }

  // La venta y su efecto en stock: inventario reacciona a VentaManualRegistrada.
  // Quien llama pone la transacción.
  private async registrar(cmd: CreateVentaCommand) {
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
  }

  private async aplicarCambios(
    id: string,
    existing: VentaExistente,
    cambios: VentaCambios,
  ) {
    const plan = planVentaUpdate(existing, cambios);
    const venta = await this.ventasRepository.update(id, plan);
    return { venta, plan };
  }

  private async auditarCreacion(
    id: string,
    cmd: CreateVentaCommand,
    userId?: string,
  ) {
    await this.audit.log(
      'CREAR',
      'venta',
      id,
      `Nueva venta: ${combineMarcaModelo(cmd.marca, cmd.modelo)} — ${cmd.cliente} (${cmd.estado})`,
      userId,
    );
  }

  private async auditarEdicion(
    id: string,
    venta: { modelo: string; cliente: string },
    plan: { abono: number; estado: string },
    userId?: string,
  ) {
    await this.audit.log(
      'EDITAR',
      'venta',
      id,
      `Venta editada: ${venta.modelo} — ${venta.cliente} | Abono: ${plan.abono} | Estado: ${plan.estado}`,
      userId,
    );
  }

  async update(id: string, dto: VentaCambios, userId?: string) {
    const existing = await this.findExisting(id);
    const { venta, plan } = await this.aplicarCambios(id, existing, dto);
    await this.auditarEdicion(id, venta, plan, userId);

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
