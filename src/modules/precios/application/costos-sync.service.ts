import { Inject, Injectable } from '@nestjs/common';
import { BusinessRuleViolation } from '../../../shared/domain/domain-error';
import {
  mismoEstilo,
  normalizarEstilo,
} from '../../../shared/domain/estilo.util';
import {
  calcularCostoTotal,
  COSTO_ADICIONAL_DEFAULT,
} from '../domain/precios.util';
import { PRECIOS_REPOSITORY } from './ports/precios-repository.port';
import type { PreciosRepositoryPort } from './ports/precios-repository.port';

interface CompraRef {
  marca: string | null;
  modelo: string;
  estilo: string;
  costoUnitario: number;
}

// Cómo la tabla de precios sigue a compras, inventario y catálogo. Hay una
// fila por variante (modelo, estilo). Nunca se pisan los precios fijados a
// mano (público / cierre) ni el costo adicional ajustado por el admin.
@Injectable()
export class CostosSyncService {
  constructor(
    @Inject(PRECIOS_REPOSITORY)
    private readonly precios: PreciosRepositoryPort,
  ) {}

  /** Primera compra de una variante: nace su fila con el costo. Las siguientes no la tocan. */
  async compraRegistrada(compra: CompraRef): Promise<void> {
    if (await this.precios.findByModeloEstilo(compra.modelo, compra.estilo)) {
      return;
    }
    await this.precios.create(this.filaNueva(compra));
  }

  /**
   * Compra corregida: actualiza el costo y, si cambió el modelo o el estilo,
   * mueve la fila a la variante nueva. Si la variante nueva ya tiene fila,
   * se actualiza esa y la anterior queda como estaba (puede tener otras
   * compras).
   */
  async compraCorregida(c: {
    anterior: { modelo: string; estilo: string };
    nueva: CompraRef;
    actualizarPrecio: boolean;
  }): Promise<void> {
    if (!c.actualizarPrecio) return;

    const destino = await this.precios.findByModeloEstilo(
      c.nueva.modelo,
      c.nueva.estilo,
    );
    const varianteCambio =
      c.anterior.modelo !== c.nueva.modelo ||
      !mismoEstilo(c.anterior.estilo, c.nueva.estilo);
    const existente =
      destino ??
      (varianteCambio
        ? await this.precios.findByModeloEstilo(
            c.anterior.modelo,
            c.anterior.estilo,
          )
        : null);

    if (existente) {
      await this.precios.update(existente.id, {
        marca: c.nueva.marca,
        modelo: c.nueva.modelo,
        estilo: destino ? existente.estilo : normalizarEstilo(c.nueva.estilo),
        costoUnitario: c.nueva.costoUnitario,
        costoTotal: calcularCostoTotal(
          c.nueva.costoUnitario,
          existente.costoAdicional,
        ),
      });
    } else {
      await this.precios.create(this.filaNueva(c.nueva));
    }
  }

  /**
   * Inventario recalculado: cada variante con compras queda con el costo de
   * su compra más reciente; las variantes sin compras y sin precios manuales
   * se borran.
   */
  async inventarioRecalculado(r: { variantes: CompraRef[] }): Promise<void> {
    await this.precios.borrarHuerfanosSinPrecioManual(
      r.variantes.map((v) => ({ modelo: v.modelo, estilo: v.estilo })),
    );
    for (const fila of r.variantes) {
      const existente = await this.precios.findByModeloEstilo(
        fila.modelo,
        fila.estilo,
      );
      if (existente) {
        // El costo adicional es del admin: el total se recalcula con el suyo,
        // no con el de por defecto.
        await this.precios.update(existente.id, {
          marca: fila.marca,
          costoUnitario: fila.costoUnitario,
          costoTotal: calcularCostoTotal(
            fila.costoUnitario,
            existente.costoAdicional,
          ),
        });
      } else {
        await this.precios.create(this.filaNueva(fila));
      }
    }
  }

  /**
   * El catálogo renombró el estilo de una variante: su fila de precios pasa
   * a llamarse igual, con los mismos costos y precios. Si el modelo ya tiene
   * fila del estilo nuevo se rechaza (y se revierte el cambio del producto).
   */
  async estiloRenombrado(r: {
    modelo: string;
    nombre: string;
    anterior: string;
    nuevo: string;
  }): Promise<void> {
    const fila = await this.precios.findByModeloEstilo(r.modelo, r.anterior);
    if (!fila) return;
    const destino = await this.precios.findByModeloEstilo(r.modelo, r.nuevo);
    if (destino && destino.id !== fila.id) {
      throw new BusinessRuleViolation(
        `${r.nombre} ya tiene precios del estilo ${r.nuevo}: no se puede renombrar ${r.anterior} a ese estilo.`,
      );
    }
    await this.precios.update(fila.id, { estilo: normalizarEstilo(r.nuevo) });
  }

  private filaNueva(compra: CompraRef) {
    return {
      marca: compra.marca,
      modelo: compra.modelo,
      estilo: normalizarEstilo(compra.estilo),
      costoUnitario: compra.costoUnitario,
      costoAdicional: COSTO_ADICIONAL_DEFAULT,
      costoTotal: calcularCostoTotal(
        compra.costoUnitario,
        COSTO_ADICIONAL_DEFAULT,
      ),
    };
  }
}
