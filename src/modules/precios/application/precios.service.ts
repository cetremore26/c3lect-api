import { Inject, Injectable } from '@nestjs/common';
import { AUDIT_LOG } from '../../../shared/application/ports/audit-log.port';
import type { AuditLogPort } from '../../../shared/application/ports/audit-log.port';
import {
  BusinessRuleViolation,
  ConflictError,
  NotFoundError,
} from '../../../shared/domain/domain-error';
import { UNIT_OF_WORK } from '../../../shared/application/ports/unit-of-work.port';
import type { UnitOfWorkPort } from '../../../shared/application/ports/unit-of-work.port';
import {
  mismoEstilo,
  mismoModelo,
  normalizarEstilo,
} from '../../../shared/domain/estilo.util';
import { exigirLimiteImportacion } from '../../../shared/domain/importacion.util';
import { combineMarcaModelo } from '../../../shared/domain/marca-modelo.util';
import type { PrecioProducto } from './ports/precios-repository.port';
import {
  FilaPrecioImport,
  RevisionFilaPrecio,
  revisarFilaPrecio,
} from '../domain/importar-precios.util';
import {
  calcularCostoTotal,
  calcularGananciaMinima,
  COSTO_ADICIONAL_DEFAULT,
} from '../domain/precios.util';
import { CATALOG_PRICE } from './ports/catalog-price.port';
import type { CatalogPricePort } from './ports/catalog-price.port';
import { PRECIOS_REPOSITORY } from './ports/precios-repository.port';
import type { PreciosRepositoryPort } from './ports/precios-repository.port';

export interface CreatePrecioCommand {
  marca: string;
  modelo: string;
  /** Estilo de la variante: cada (modelo, estilo) tiene su propia fila. */
  estilo: string;
  costoUnitario: number;
  /** Si no se indica, se usa COSTO_ADICIONAL_DEFAULT. */
  costoAdicional?: number;
  precioPublico?: number;
  precioCierre?: number;
}

export interface UpdatePrecioCommand {
  costoUnitario?: number;
  costoAdicional?: number;
  precioPublico?: number | null;
  precioCierre?: number | null;
}

@Injectable()
export class PreciosService {
  constructor(
    @Inject(PRECIOS_REPOSITORY)
    private readonly preciosRepository: PreciosRepositoryPort,
    @Inject(CATALOG_PRICE) private readonly catalog: CatalogPricePort,
    @Inject(AUDIT_LOG) private readonly audit: AuditLogPort,
    @Inject(UNIT_OF_WORK) private readonly uow: UnitOfWorkPort,
  ) {}

  async findAll() {
    const items = await this.preciosRepository.findAll();
    return items.map((p) => ({
      ...p,
      gananciaMinima: calcularGananciaMinima(p.precioCierre, p.costoTotal),
    }));
  }

  valoresPorDefecto() {
    return { costoAdicional: COSTO_ADICIONAL_DEFAULT };
  }

  async create(cmd: CreatePrecioCommand, userId?: string) {
    const estilo = normalizarEstilo(cmd.estilo);
    if (estilo === '') {
      throw new BusinessRuleViolation('Indica el estilo del precio.');
    }
    const nombre = combineMarcaModelo(cmd.marca, cmd.modelo);
    if (await this.preciosRepository.findByModeloEstilo(cmd.modelo, estilo)) {
      throw new ConflictError(
        `${nombre} (${estilo}) ya está en la tabla de precios.`,
      );
    }
    const costoAdicional = cmd.costoAdicional ?? COSTO_ADICIONAL_DEFAULT;
    const costoTotal = calcularCostoTotal(cmd.costoUnitario, costoAdicional);
    const precio = await this.preciosRepository.create({
      marca: cmd.marca,
      modelo: cmd.modelo,
      estilo,
      costoUnitario: cmd.costoUnitario,
      costoAdicional,
      costoTotal,
      precioPublico: cmd.precioPublico ?? null,
      precioCierre: cmd.precioCierre ?? null,
    });
    if (cmd.precioPublico != null) {
      await this.catalog.actualizarPrecioPublico(
        nombre,
        estilo,
        cmd.precioPublico,
      );
    }

    await this.audit.log(
      'CREAR',
      'precio',
      precio.id,
      `Producto agregado a tabla de precios: ${nombre} (${estilo})`,
      userId,
    );

    return precio;
  }

  async update(id: string, cmd: UpdatePrecioCommand, userId?: string) {
    const existing = await this.preciosRepository.findById(id);
    if (!existing) throw new NotFoundError(`Producto ${id} no encontrado`);

    const precio = await this.aplicarCambios(existing, cmd);
    await this.auditarEdicion(existing, userId);
    return precio;
  }

  /** Marca el estado de cada fila pegada sin escribir nada. */
  async revisarImportacion(
    filas: FilaPrecioImport[],
  ): Promise<{ filas: RevisionFilaPrecio[] }> {
    const { revisiones } = await this.revisar(filas);
    return { filas: revisiones };
  }

  /**
   * Aplica las filas que cambian, todas o ninguna: si alguna es errónea se
   * rechaza el lote. Vuelve a revisar todo; no confía en el cliente.
   */
  async importar(
    filas: FilaPrecioImport[],
    userId?: string,
  ): Promise<{ actualizados: number }> {
    const { revisiones, actuales } = await this.revisar(filas);
    const errores = revisiones.filter((r) => r.estado === 'error');
    if (errores.length > 0) {
      throw new BusinessRuleViolation(
        errores
          .map((r) => `Fila ${r.indice + 1}: ${r.mensajes.join(' ')}`)
          .join('\n'),
      );
    }

    const aplicar: { existing: PrecioProducto; cmd: UpdatePrecioCommand }[] =
      [];
    for (const r of revisiones) {
      const existing = actuales[r.indice];
      if (r.estado !== 'cambia' || !existing) continue;
      const cmd: UpdatePrecioCommand = {};
      for (const c of r.cambios) cmd[c.campo] = c.despues;
      aplicar.push({ existing, cmd });
    }
    if (aplicar.length === 0) return { actualizados: 0 };

    await this.uow.run(
      async () => {
        for (const { existing, cmd } of aplicar) {
          await this.aplicarCambios(existing, cmd);
        }
      },
      { timeout: 30000 },
    );

    for (const { existing } of aplicar) {
      await this.auditarEdicion(existing, userId);
    }
    return { actualizados: aplicar.length };
  }

  private async revisar(filas: FilaPrecioImport[]) {
    exigirLimiteImportacion(filas.length);
    const variantes = await this.catalog.variantesPublicadas();
    const actuales: (PrecioProducto | null)[] = [];
    const revisiones: RevisionFilaPrecio[] = [];
    for (let i = 0; i < filas.length; i++) {
      const fila = filas[i];
      if (normalizarEstilo(fila.estilo) === '') {
        actuales.push(null);
        revisiones.push({
          indice: i,
          estado: 'error',
          mensajes: ['Indica el estilo.'],
          cambios: [],
          avisoCostoUnitario: null,
          noPublicado: false,
        });
        continue;
      }
      const primera = filas.findIndex(
        (f) =>
          mismoModelo(f.modelo, fila.modelo) &&
          mismoEstilo(f.estilo, fila.estilo),
      );
      if (primera < i) {
        actuales.push(null);
        revisiones.push({
          indice: i,
          estado: 'error',
          mensajes: [`La variante ya aparece en la fila ${primera + 1}.`],
          cambios: [],
          avisoCostoUnitario: null,
          noPublicado: false,
        });
        continue;
      }
      const actual = await this.preciosRepository.findByModeloEstilo(
        fila.modelo,
        fila.estilo,
      );
      const nombre = combineMarcaModelo(fila.marca, fila.modelo);
      const publicado = variantes.some(
        (v) =>
          mismoModelo(v.nombre, nombre) && mismoEstilo(v.estilo, fila.estilo),
      );
      actuales.push(actual);
      revisiones.push(revisarFilaPrecio(i, fila, actual, publicado));
    }
    return { revisiones, actuales };
  }

  /** Escribe los cambios y propaga el precio público al catálogo (sin auditoría). */
  private async aplicarCambios(
    existing: PrecioProducto,
    cmd: UpdatePrecioCommand,
  ) {
    const costoUnitario = cmd.costoUnitario ?? existing.costoUnitario;
    const costoAdicional = cmd.costoAdicional ?? existing.costoAdicional;

    const precio = await this.preciosRepository.update(existing.id, {
      costoUnitario,
      costoAdicional,
      costoTotal: calcularCostoTotal(costoUnitario, costoAdicional),
      precioPublico:
        cmd.precioPublico !== undefined
          ? cmd.precioPublico
          : existing.precioPublico,
      precioCierre:
        cmd.precioCierre !== undefined
          ? cmd.precioCierre
          : existing.precioCierre,
    });

    if (cmd.precioPublico != null) {
      await this.catalog.actualizarPrecioPublico(
        combineMarcaModelo(existing.marca, existing.modelo),
        existing.estilo,
        cmd.precioPublico,
      );
    }
    return precio;
  }

  private async auditarEdicion(existing: PrecioProducto, userId?: string) {
    const nombre = combineMarcaModelo(existing.marca, existing.modelo);
    await this.audit.log(
      'EDITAR',
      'precio',
      existing.id,
      `Precios editados: ${nombre}${existing.estilo ? ` (${existing.estilo})` : ''}`,
      userId,
    );
  }
}
