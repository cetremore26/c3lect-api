import { Injectable } from '@nestjs/common';
import {
  mismoEstilo,
  mismoModelo,
} from '../../../../shared/domain/estilo.util';
import { PrismaTransactionHost } from '../../../../shared/infrastructure/prisma/prisma-transaction.host';
import {
  PrecioProducto,
  PrecioProductoData,
  PreciosRepositoryPort,
  VariantePrecio,
} from '../../application/ports/precios-repository.port';

@Injectable()
export class PreciosRepository implements PreciosRepositoryPort {
  constructor(private readonly db: PrismaTransactionHost) {}

  findAll(): Promise<PrecioProducto[]> {
    return this.db.client.precioProducto.findMany({
      orderBy: [{ modelo: 'asc' }, { estilo: 'asc' }],
    });
  }

  findById(id: string): Promise<PrecioProducto | null> {
    return this.db.client.precioProducto.findUnique({ where: { id } });
  }

  async findByModeloEstilo(
    modelo: string,
    estilo: string,
  ): Promise<PrecioProducto | null> {
    // Modelo recortado y sin distinguir mayúsculas, como inventario.
    const filas = await this.db.client.precioProducto.findMany({
      where: { modelo: { equals: modelo.trim(), mode: 'insensitive' } },
      orderBy: { createdAt: 'asc' },
    });
    return filas.find((f) => mismoEstilo(f.estilo, estilo)) ?? null;
  }

  create(data: PrecioProductoData): Promise<PrecioProducto> {
    return this.db.client.precioProducto.create({ data });
  }

  update(
    id: string,
    data: Partial<PrecioProductoData>,
  ): Promise<PrecioProducto> {
    return this.db.client.precioProducto.update({ where: { id }, data });
  }

  async borrarHuerfanosSinPrecioManual(
    activas: VariantePrecio[],
  ): Promise<void> {
    const candidatas = await this.db.client.precioProducto.findMany({
      where: { precioPublico: null, precioCierre: null },
      select: { id: true, modelo: true, estilo: true },
    });
    const huerfanas = candidatas
      .filter(
        (c) =>
          !activas.some(
            (a) =>
              mismoModelo(a.modelo, c.modelo) &&
              mismoEstilo(a.estilo, c.estilo),
          ),
      )
      .map((c) => c.id);
    if (huerfanas.length === 0) return;
    await this.db.client.precioProducto.deleteMany({
      where: { id: { in: huerfanas } },
    });
  }
}
