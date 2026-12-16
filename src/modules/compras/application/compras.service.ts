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
import { CompraCorregida, CompraRegistrada } from '../domain/compra-events';
import {
  CompraCambios,
  costoTotalCompra,
  exigirEnterosDeCompra,
  exigirEstiloDeCompra,
  planCompraUpdate,
} from '../domain/compras.util';
import {
  categoriaCanonica,
  revisarFilasCompra,
} from '../domain/importar-compras.util';
import type {
  FilaCompraImport,
  RevisionFilaCompra,
} from '../domain/importar-compras.util';
import { COMPRAS_REPOSITORY } from './ports/compras-repository.port';
import type {
  ComprasRepositoryPort,
  RenombreDeEstilo,
} from './ports/compras-repository.port';

export interface CreateCompraCommand {
  fecha: string;
  marca: string;
  modelo: string;
  estilo?: string;
  /** Ver `CompraData.estiloExistente`: no se guarda en la compra. */
  estiloExistente?: string;
  cantidad: number;
  costoUnitario: number;
  categoria: string;
}

/** `estiloExistente` normalizado, solo si viene con texto. */
function conEstiloExistente(estiloExistente: string | undefined) {
  const estilo = normalizarEstilo(estiloExistente);
  return estilo ? { estiloExistente: estilo } : {};
}

@Injectable()
export class ComprasService {
  constructor(
    @Inject(COMPRAS_REPOSITORY)
    private readonly comprasRepository: ComprasRepositoryPort,
    @Inject(UNIT_OF_WORK) private readonly uow: UnitOfWorkPort,
    @Inject(EVENT_BUS) private readonly events: EventBusPort,
    @Inject(AUDIT_LOG) private readonly audit: AuditLogPort,
  ) {}

  // La compra y sus efectos (stock, costo en precios, producto en el
  // catálogo) en una sola transacción: cada contexto reacciona a
  // CompraRegistrada escribiendo en sus propias tablas.
  async create(cmd: CreateCompraCommand, userId?: string) {
    // Valida antes de abrir la transacción.
    exigirEnterosDeCompra(cmd.cantidad, cmd.costoUnitario);
    costoTotalCompra(cmd.cantidad, cmd.costoUnitario);
    exigirEstiloDeCompra(normalizarEstilo(cmd.estilo));

    const compra = await this.uow.run(() => this.registrar(cmd));
    await this.auditarCreacion(compra.id, cmd, userId);
    return compra;
  }

  /** Marca el estado de cada fila pegada (nueva, repetida, error…) sin escribir. */
  async revisarImportacion(
    filas: FilaCompraImport[],
  ): Promise<{ filas: RevisionFilaCompra[] }> {
    exigirLimiteImportacion(filas.length);
    return { filas: await this.revisar(filas) };
  }

  /**
   * Importa las filas que el admin dejó marcadas, todas o ninguna: si alguna
   * es errónea o ya está registrada se rechaza el lote antes de escribir.
   */
  async importar(
    filas: FilaCompraImport[],
    userId?: string,
  ): Promise<{ importadas: number }> {
    exigirLimiteImportacion(filas.length);
    const revision = await this.revisar(filas);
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
        'Algunas compras ya están registradas; vuelve a revisar.',
      );
    }

    const comandos: CreateCompraCommand[] = filas.map((f) => ({
      ...f,
      categoria: categoriaCanonica(f.categoria) as string,
    }));
    const compras = await this.uow.run(
      async () => {
        // Serializa las importaciones y vuelve a mirar las repetidas ya con
        // el bloqueo: otra importación pudo escribir lo mismo mientras tanto.
        await this.comprasRepository.bloquearImportacion();
        const reRevision = await this.revisar(filas);
        if (reRevision.some((r) => r.estado === 'repetida')) {
          throw new ConflictError(
            'Algunas compras ya están registradas; vuelve a revisar.',
          );
        }
        const creadas: { id: string }[] = [];
        for (const cmd of comandos) {
          try {
            creadas.push(await this.registrar(cmd));
          } catch (e) {
            if (e instanceof DomainError) {
              throw new BusinessRuleViolation(
                `${combineMarcaModelo(cmd.marca, cmd.modelo)} (${cmd.estilo}): ${e.message} Regístrala con el formulario de compra.`,
              );
            }
            throw e;
          }
        }
        return creadas;
      },
      { timeout: 60000 },
    );

    for (let i = 0; i < compras.length; i++) {
      await this.auditarCreacion(compras[i].id, comandos[i], userId);
    }
    return { importadas: compras.length };
  }

  private async revisar(filas: FilaCompraImport[]) {
    const tiempos = filas
      .map((f) => new Date(f.fecha).getTime())
      .filter((t) => !Number.isNaN(t));
    const fechas = [...new Set(tiempos)].map((t) => new Date(t));
    const existentes = await this.comprasRepository.findEnFechas(fechas);
    return revisarFilasCompra(filas, existentes);
  }

  // La compra y sus efectos: cada contexto reacciona a CompraRegistrada
  // escribiendo en sus propias tablas. Quien llama pone la transacción.
  private async registrar(cmd: CreateCompraCommand) {
    exigirEnterosDeCompra(cmd.cantidad, cmd.costoUnitario);
    const costoTotal = costoTotalCompra(cmd.cantidad, cmd.costoUnitario);
    const estilo = normalizarEstilo(cmd.estilo);
    exigirEstiloDeCompra(estilo);

    const nueva = await this.comprasRepository.create({
      fecha: new Date(cmd.fecha),
      marca: cmd.marca,
      modelo: cmd.modelo,
      estilo,
      cantidad: cmd.cantidad,
      costoUnitario: cmd.costoUnitario,
      costoTotal,
      categoria: cmd.categoria,
    });
    await this.events.publish(
      new CompraRegistrada({
        compraId: nueva.id,
        marca: cmd.marca,
        modelo: cmd.modelo,
        estilo,
        cantidad: cmd.cantidad,
        costoUnitario: cmd.costoUnitario,
        categoria: cmd.categoria,
        ...conEstiloExistente(cmd.estiloExistente),
      }),
    );
    return nueva;
  }

  private async auditarCreacion(
    id: string,
    cmd: CreateCompraCommand,
    userId?: string,
  ) {
    const costoTotal = costoTotalCompra(cmd.cantidad, cmd.costoUnitario);
    await this.audit.log(
      'CREAR',
      'compra',
      id,
      `Nueva compra: ${cmd.cantidad}x ${combineMarcaModelo(cmd.marca, cmd.modelo)} — $${costoTotal.toLocaleString('es-CO')}`,
      userId,
    );
  }

  async update(id: string, dto: CompraCambios, userId?: string) {
    const existing = await this.comprasRepository.findById(id);
    if (!existing) throw new NotFoundError(`Compra ${id} no encontrada`);
    const plan = planCompraUpdate(existing, dto);

    const compra = await this.uow.run(async () => {
      const actualizada = await this.comprasRepository.update(id, plan);
      await this.events.publish(
        new CompraCorregida({
          compraId: id,
          anterior: {
            marca: existing.marca,
            modelo: existing.modelo,
            estilo: existing.estilo,
            cantidad: existing.cantidad,
          },
          nueva: {
            marca: plan.marca,
            modelo: plan.modelo,
            estilo: plan.estilo,
            cantidad: plan.cantidad,
            costoUnitario: plan.costoUnitario,
            categoria: plan.categoria,
            ...conEstiloExistente(dto.estiloExistente),
          },
          filaCambio: plan.filaCambio,
          identidadCambio: plan.identidadCambio,
          actualizarPrecio: plan.actualizarPrecio,
        }),
      );
      return actualizada;
    });

    await this.audit.log(
      'EDITAR',
      'compra',
      id,
      `Compra editada: ${combineMarcaModelo(plan.marca, plan.modelo)} — ${plan.cantidad} ud${plan.cantidad !== 1 ? 's' : ''} a $${plan.costoUnitario.toLocaleString('es-CO')}`,
      userId,
    );

    return compra;
  }

  /**
   * El catálogo renombró el estilo de la variante (EstiloDeProductoRenombrado,
   * in-transaction): el histórico sigue el nombre nuevo para que el recálculo
   * de inventario lo cuente en la misma variante.
   */
  async renombrarEstilo(renombre: RenombreDeEstilo): Promise<void> {
    await this.comprasRepository.renombrarEstilo(renombre);
  }
}
