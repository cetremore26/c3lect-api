import { Injectable } from '@nestjs/common';
import {
  mismoEstilo,
  normalizarEstilo,
} from '../../../../shared/domain/estilo.util';
import { PrismaTransactionHost } from '../../../../shared/infrastructure/prisma/prisma-transaction.host';
import {
  NuevaVenta,
  RenombreDeEstilo,
  Venta,
  VentasRepositoryPort,
} from '../../application/ports/ventas-repository.port';
import { VentaParaComparar } from '../../domain/importar-ventas.util';
import { VentaUpdatePlan } from '../../domain/ventas.util';

/** Clave fija del bloqueo que serializa las importaciones de ventas. */
export const CLAVE_BLOQUEO_IMPORTAR_VENTAS = 7301002;

@Injectable()
export class VentasRepository implements VentasRepositoryPort {
  constructor(private readonly db: PrismaTransactionHost) {}

  findById(id: string): Promise<Venta | null> {
    return this.db.client.historicalSale.findUnique({ where: { id } });
  }

  findByOrderId(orderId: string): Promise<Venta[]> {
    return this.db.client.historicalSale.findMany({ where: { orderId } });
  }

  create(data: NuevaVenta): Promise<Venta> {
    return this.db.client.historicalSale.create({ data });
  }

  async createMany(data: NuevaVenta[]): Promise<void> {
    if (data.length === 0) return;
    await this.db.client.historicalSale.createMany({ data });
  }

  update(id: string, plan: VentaUpdatePlan): Promise<Venta> {
    return this.db.client.historicalSale.update({
      where: { id },
      data: {
        fecha: plan.fecha,
        cliente: plan.cliente,
        celular: plan.celular,
        marca: plan.marca,
        modelo: plan.modelo,
        estilo: plan.estilo,
        fuente: plan.fuente,
        precioVenta: plan.precioVenta,
        costoProducto: plan.costoProducto,
        costoEnvio: plan.costoEnvio,
        abono: plan.abono,
        saldoPendiente: plan.saldoPendiente,
        gananciaNeta: plan.gananciaNeta,
        estado: plan.estado,
      },
    });
  }

  async remove(id: string): Promise<void> {
    await this.db.client.historicalSale.delete({ where: { id } });
  }

  async removeByOrderId(orderId: string): Promise<void> {
    await this.db.client.historicalSale.deleteMany({ where: { orderId } });
  }

  modelosVendidos(): Promise<{ modelo: string; estilo: string | null }[]> {
    return this.db.client.historicalSale.findMany({
      select: { modelo: true, estilo: true },
    });
  }

  async bloquearImportacion(): Promise<void> {
    // Bloqueo de la transacción en curso: se libera solo al confirmar o
    // revertir, así que dos importaciones simultáneas se turnan.
    await this.db.client
      .$executeRaw`SELECT pg_advisory_xact_lock(${CLAVE_BLOQUEO_IMPORTAR_VENTAS}::bigint)`;
  }

  findEnFechas(fechas: Date[]): Promise<VentaParaComparar[]> {
    return this.db.client.historicalSale.findMany({
      where: { fecha: { in: fechas } },
      select: {
        id: true,
        orderId: true,
        fecha: true,
        cliente: true,
        modelo: true,
        estilo: true,
        precioVenta: true,
        abono: true,
        estado: true,
        createdAt: true,
      },
    });
  }

  async renombrarEstilo(r: RenombreDeEstilo): Promise<number> {
    // Prisma no recorta en los filtros: se buscan las candidatas por modelo
    // y se compara el estilo aquí con mismoEstilo (recortado, sin distinguir
    // mayúsculas), como inventario.
    const candidatas = await this.db.client.historicalSale.findMany({
      where: {
        OR: [
          { modelo: { equals: r.modelo.trim(), mode: 'insensitive' } },
          { modelo: { equals: r.nombre.trim(), mode: 'insensitive' } },
        ],
      },
      select: { id: true, estilo: true },
    });
    const ids = candidatas
      .filter((c) => mismoEstilo(c.estilo, r.anterior))
      .map((c) => c.id);
    if (ids.length === 0) return 0;
    const { count } = await this.db.client.historicalSale.updateMany({
      where: { id: { in: ids } },
      data: { estilo: normalizarEstilo(r.nuevo) },
    });
    return count;
  }
}
