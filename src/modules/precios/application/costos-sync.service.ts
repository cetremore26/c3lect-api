import { Inject, Injectable, Logger } from '@nestjs/common';
import { BusinessRuleViolation } from '../../../shared/domain/domain-error';
import {
  mismoModelo,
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
  private readonly logger = new Logger(CostosSyncService.name);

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
   * Compra corregida: la fila de la variante nueva queda con el costo de la
   * compra. La fila de la variante anterior nunca se mueve ni se toca: puede
   * tener otras compras y precios fijados a mano. Si queda sin compras y sin
   * precios manuales, la borra el próximo recálculo de inventario.
   *
   * Si la variante nueva no tiene fila, nace copiando de la anterior el costo
   * adicional (empaque y envío del mismo artículo, que el admin pudo ajustar).
   * Los precios público y de cierre no se copian: son una decisión de venta
   * de cada variante, y copiarlos la marcaría como fijada a mano sin que el
   * admin la haya revisado.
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
    if (destino) {
      await this.precios.update(destino.id, {
        marca: c.nueva.marca,
        costoUnitario: c.nueva.costoUnitario,
        costoTotal: calcularCostoTotal(
          c.nueva.costoUnitario,
          destino.costoAdicional,
        ),
      });
      return;
    }

    const anterior = await this.precios.findByModeloEstilo(
      c.anterior.modelo,
      c.anterior.estilo,
    );
    const costoAdicional = anterior?.costoAdicional ?? COSTO_ADICIONAL_DEFAULT;
    await this.precios.create({
      ...this.filaNueva(c.nueva),
      costoAdicional,
      costoTotal: calcularCostoTotal(c.nueva.costoUnitario, costoAdicional),
    });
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
    // Igual que inventario: el modelo derivado y, si no aparece, el nombre
    // completo (filas legadas guardadas con el nombre como modelo).
    const fila =
      (await this.precios.findByModeloEstilo(r.modelo, r.anterior)) ??
      (mismoModelo(r.modelo, r.nombre)
        ? null
        : await this.precios.findByModeloEstilo(r.nombre, r.anterior));
    if (!fila) {
      this.logger.warn(
        `No se renombró el precio: sin fila de precios para "${r.nombre}" estilo "${r.anterior}" (renombre a "${r.nuevo}").`,
      );
      return;
    }
    const destino = await this.precios.findByModeloEstilo(fila.modelo, r.nuevo);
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
