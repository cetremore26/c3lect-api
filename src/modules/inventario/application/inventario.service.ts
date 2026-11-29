import { Inject, Injectable } from '@nestjs/common';
import { AUDIT_LOG } from '../../../shared/application/ports/audit-log.port';
import type { AuditLogPort } from '../../../shared/application/ports/audit-log.port';
import { EVENT_BUS } from '../../../shared/application/ports/event-bus.port';
import type { EventBusPort } from '../../../shared/application/ports/event-bus.port';
import { UNIT_OF_WORK } from '../../../shared/application/ports/unit-of-work.port';
import type { UnitOfWorkPort } from '../../../shared/application/ports/unit-of-work.port';
import { InventarioRecalculado } from '../domain/inventario-events';
import { BusinessRuleViolation } from '../../../shared/domain/domain-error';
import {
  agruparComprasPorModelo,
  capitalItem,
  recalcularVariantes,
} from '../domain/inventario.util';
import { HISTORIAL_COMPRAS, HISTORIAL_VENTAS } from './ports/historial.port';
import type {
  HistorialComprasPort,
  HistorialVentasPort,
} from './ports/historial.port';
import { INVENTARIO_REPOSITORY } from './ports/inventario-repository.port';
import type {
  InventarioRepositoryPort,
  SeedRow,
} from './ports/inventario-repository.port';

@Injectable()
export class InventarioService {
  constructor(
    @Inject(INVENTARIO_REPOSITORY)
    private readonly inventarioRepository: InventarioRepositoryPort,
    @Inject(HISTORIAL_COMPRAS) private readonly compras: HistorialComprasPort,
    @Inject(HISTORIAL_VENTAS) private readonly ventas: HistorialVentasPort,
    @Inject(UNIT_OF_WORK) private readonly uow: UnitOfWorkPort,
    @Inject(EVENT_BUS) private readonly events: EventBusPort,
    @Inject(AUDIT_LOG) private readonly audit: AuditLogPort,
  ) {}

  async findAll() {
    const items = await this.inventarioRepository.findAll();
    return items.map((i) => ({
      ...i,
      capitalItem: capitalItem(i.stock, i.costoUnitario),
    }));
  }

  stockPublico() {
    return this.inventarioRepository.findStockPublico();
  }

  /**
   * Recalcula el stock de cada variante (modelo, estilo) desde las compras y
   * ventas históricas. Si el histórico no cuadra (compras con y sin estilo en
   * un modelo, ventas de un estilo sin compras, más vendidas que compradas)
   * no se escribe nada y se devuelve la lista de problemas a corregir.
   */
  async seed(userId?: string) {
    const [compras, ventas] = await Promise.all([
      this.compras.listar(),
      this.ventas.modelosVendidos(),
    ]);

    const resultado = recalcularVariantes(compras, ventas);
    if ('problemas' in resultado) {
      throw new BusinessRuleViolation(
        `No se puede recalcular el inventario: ${resultado.problemas.join(' ')}`,
      );
    }

    const filas: SeedRow[] = resultado.variantes.map((v) => ({
      modelo: v.modelo,
      estilo: v.estilo,
      marca: v.marca,
      stock: v.comprados - v.vendidos,
      costoUnitario: v.costoUnitario,
      categoria: v.categoria,
    }));
    // Precios es por modelo: su costo es el de la compra más reciente del
    // modelo, sea del estilo que sea.
    const porModelo = agruparComprasPorModelo(compras);
    const modelosActivos = Object.keys(porModelo);

    // Inventario y la tabla de precios deben quedar sincronizados: la
    // escritura de inventario y la reacción de precios a InventarioRecalculado
    // corren en una sola transacción.
    const upsertados = await this.uow.run(
      async () => {
        const count = await this.inventarioRepository.applySeed(filas);
        await this.events.publish(
          new InventarioRecalculado({
            modelosActivos,
            filas: modelosActivos.map((modelo) => ({
              marca: porModelo[modelo].marca,
              modelo,
              costoUnitario: porModelo[modelo].costoUnitario,
            })),
          }),
        );
        return count;
      },
      { timeout: 15000 },
    );

    await this.audit.log(
      'RECALCULAR',
      'inventario',
      'seed',
      `Inventario recalculado desde compras/ventas históricas: ${upsertados} variante(s) de ${modelosActivos.length} modelo(s)`,
      userId,
    );

    return { seeded: upsertados, modelos: modelosActivos };
  }
}
