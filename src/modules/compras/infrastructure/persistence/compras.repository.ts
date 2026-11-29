import { Injectable } from '@nestjs/common';
import { PrismaTransactionHost } from '../../../../shared/infrastructure/prisma/prisma-transaction.host';
import {
  Compra,
  ComprasRepositoryPort,
  NewCompraData,
  RenombreDeEstilo,
} from '../../application/ports/compras-repository.port';
import { CompraUpdatePlan } from '../../domain/compras.util';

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

  async renombrarEstilo(r: RenombreDeEstilo): Promise<number> {
    const { count } = await this.db.client.purchase.updateMany({
      where: {
        OR: [
          { modelo: { equals: r.modelo, mode: 'insensitive' } },
          { modelo: { equals: r.nombre, mode: 'insensitive' } },
        ],
        estilo: { equals: r.anterior, mode: 'insensitive' },
      },
      data: { estilo: r.nuevo },
    });
    return count;
  }
}
