import { Injectable } from '@nestjs/common';
import {
  mismoEstilo,
  normalizarEstilo,
} from '../../../../shared/domain/estilo.util';
import { PrismaTransactionHost } from '../../../../shared/infrastructure/prisma/prisma-transaction.host';
import {
  Compra,
  ComprasRepositoryPort,
  NewCompraData,
  RenombreDeEstilo,
} from '../../application/ports/compras-repository.port';
import { CompraUpdatePlan } from '../../domain/compras.util';
import { CompraParaComparar } from '../../domain/importar-compras.util';

@Injectable()
export class ComprasRepository implements ComprasRepositoryPort {
  constructor(private readonly db: PrismaTransactionHost) {}

  findById(id: string): Promise<Compra | null> {
    return this.db.client.purchase.findUnique({ where: { id } });
  }

  create(data: NewCompraData): Promise<Compra> {
    return this.db.client.purchase.create({ data });
  }

  update(id: string, plan: CompraUpdatePlan): Promise<Compra> {
    return this.db.client.purchase.update({
      where: { id },
      data: {
        fecha: plan.fecha,
        marca: plan.marca,
        modelo: plan.modelo,
        estilo: plan.estilo,
        cantidad: plan.cantidad,
        costoUnitario: plan.costoUnitario,
        costoTotal: plan.costoTotal,
        categoria: plan.categoria,
      },
    });
  }

  findAllParaInventario() {
    return this.db.client.purchase.findMany({
      orderBy: [{ fecha: 'asc' }, { createdAt: 'asc' }],
      select: {
        marca: true,
        modelo: true,
        estilo: true,
        cantidad: true,
        costoUnitario: true,
        categoria: true,
      },
    });
  }

  async findMarcas(): Promise<string[]> {
    const rows = await this.db.client.purchase.findMany({
      where: { marca: { not: null } },
      select: { marca: true },
      distinct: ['marca'],
    });
    return rows.flatMap((r) => (r.marca ? [r.marca] : []));
  }

  findEnFechas(fechas: Date[]): Promise<CompraParaComparar[]> {
    return this.db.client.purchase.findMany({
      where: { fecha: { in: fechas } },
      select: {
        fecha: true,
        modelo: true,
        estilo: true,
        cantidad: true,
        costoUnitario: true,
      },
    });
  }

  async renombrarEstilo(r: RenombreDeEstilo): Promise<number> {
    // Prisma no recorta en los filtros: se buscan las candidatas por modelo
    // y se compara el estilo aquí con mismoEstilo (recortado, sin distinguir
    // mayúsculas), como inventario.
    const candidatas = await this.db.client.purchase.findMany({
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
    const { count } = await this.db.client.purchase.updateMany({
      where: { id: { in: ids } },
      data: { estilo: normalizarEstilo(r.nuevo) },
    });
    return count;
  }
}
