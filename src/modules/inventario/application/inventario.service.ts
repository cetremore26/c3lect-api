import { Inject, Injectable } from '@nestjs/common';
import { AUDIT_LOG } from '../../../shared/application/ports/audit-log.port';
import type { AuditLogPort } from '../../../shared/application/ports/audit-log.port';
import { EVENT_BUS } from '../../../shared/application/ports/event-bus.port';
import type { EventBusPort } from '../../../shared/application/ports/event-bus.port';
import { UNIT_OF_WORK } from '../../../shared/application/ports/unit-of-work.port';
import type { UnitOfWorkPort } from '../../../shared/application/ports/unit-of-work.port';
import { InventarioRecalculado } from '../domain/inventario-events';
import { BusinessRuleViolation } from '../../../shared/domain/domain-error';
import { combineMarcaModelo } from '../../../shared/domain/marca-modelo.util';
import { productosSinInventario } from '../domain/conexion-catalogo';
import {
  capitalItem,
  filasConStockSinCompras,
  recalcularVariantes,
} from '../domain/inventario.util';
import { CATALOGO_PRODUCTOS } from './ports/catalogo.port';
import type { CatalogoProductosPort } from './ports/catalogo.port';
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
    @Inject(CATALOGO_PRODUCTOS)
    private readonly catalogo: CatalogoProductosPort,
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
   * Productos del catálogo sin fila de inventario para su modelo y estilo:
   * una venta web de ellos no descontaría stock ni registraría la venta (o
   * se rechazaría por falta de stock del estilo).
   */
  async productosSinConectar() {
    const [productos, filas] = await Promise.all([
      this.catalogo.variantes(),
      this.inventarioRepository.findAll(),
    ]);
    return productosSinInventario(productos, filas);
  }

  /**
   * Recalcula el stock de cada variante (modelo, estilo) desde las compras y
   * ventas históricas. Si el histórico no cuadra (compras con y sin estilo en
   * un modelo, ventas de un estilo sin compras, más vendidas que compradas,
   * filas con stock sin compras)
   * no se escribe nada y se devuelve la lista de problemas a corregir.
   */
  async seed(userId?: string) {
    const [compras, ventas, existentes] = await Promise.all([
      this.compras.listar(),
      this.ventas.modelosVendidos(),
      this.inventarioRepository.findAll(),
    ]);

    const resultado = recalcularVariantes(compras, ventas);
    if ('problemas' in resultado) {
      throw new BusinessRuleViolation(
        `No se puede recalcular el inventario: ${resultado.problemas.join(' ')}`,
      );
    }

    const sinCompras = filasConStockSinCompras(existentes, resultado.variantes);
    if (sinCompras.length > 0) {
      throw new BusinessRuleViolation(
        `No se puede recalcular el inventario: ${sinCompras
          .map(
            (f) =>
              `${combineMarcaModelo(f.marca, f.modelo)} (${f.estilo}): stock ${f.stock} sin compras registradas.`,
          )
          .join(' ')}`,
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
    const modelos = [...new Set(filas.map((f) => f.modelo))];

    // Inventario y la tabla de precios deben quedar sincronizados: la
    // escritura de inventario y la reacción de precios a InventarioRecalculado
    // corren en una sola transacción.
    const upsertados = await this.uow.run(
      async () => {
        const count = await this.inventarioRepository.applySeed(filas);
        await this.events.publish(
          new InventarioRecalculado({
            variantes: resultado.variantes.map((v) => ({
              marca: v.marca,
              modelo: v.modelo,
              estilo: v.estilo,
              costoUnitario: v.costoUnitario,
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
      `Inventario recalculado desde compras/ventas históricas: ${upsertados} variante(s) de ${modelos.length} modelo(s)`,
      userId,
    );

    return { seeded: upsertados, modelos };
  }
}
