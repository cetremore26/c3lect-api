import { Injectable } from '@nestjs/common';
import {
  mismoEstilo,
  normalizarEstilo,
} from '../../../../shared/domain/estilo.util';
import { PrismaTransactionHost } from '../../../../shared/infrastructure/prisma/prisma-transaction.host';
import { planSeed } from '../../domain/inventario.util';
import {
  IngresoData,
  InventarioItem,
  InventarioRepositoryPort,
  SeedRow,
} from '../../application/ports/inventario-repository.port';

// Único dueño de la tabla inventario_maestro. Hay una fila por (modelo,
// estilo); el índice único distingue mayúsculas, así que el estilo siempre se
// busca normalizado antes de escribir para no duplicar una variante.
@Injectable()
export class InventarioRepository implements InventarioRepositoryPort {
  constructor(private readonly db: PrismaTransactionHost) {}

  findAll(): Promise<InventarioItem[]> {
    return this.db.client.inventarioMaestro.findMany({
      orderBy: [{ stock: 'desc' }, { modelo: 'asc' }],
    });
  }

  findStockPublico() {
    return this.db.client.inventarioMaestro.findMany({
      select: { modelo: true, estilo: true, stock: true },
    });
  }

  async findByModeloEstilo(
    modelo: string,
    estilo: string,
  ): Promise<InventarioItem | null> {
    // Modelo y estilo sin distinguir mayúsculas; si hubiera dos filas que solo
    // difieren en eso, primero la del modelo escrito igual.
    const filas = (
      await this.db.client.inventarioMaestro.findMany({
        where: { modelo: { equals: modelo.trim(), mode: 'insensitive' } },
        orderBy: { createdAt: 'asc' },
      })
    ).filter((f) => mismoEstilo(f.estilo, estilo));
    return filas.find((f) => f.modelo === modelo) ?? filas[0] ?? null;
  }

  async filasDelModelo(
    modelo: string,
    nombreCompletoLegado: string,
  ): Promise<InventarioItem[]> {
    const filas = await this.filasInsensitive(modelo);
    if (filas.length > 0) return filas;
    if (modelo !== nombreCompletoLegado) {
      return this.filasInsensitive(nombreCompletoLegado);
    }
    return [];
  }

  async descontar(id: string, cantidad: number): Promise<number | null> {
    // Postgres bloquea la fila y re-evalúa el WHERE al ejecutar el UPDATE.
    const { count } = await this.db.client.inventarioMaestro.updateMany({
      where: { id, stock: { gte: cantidad } },
      data: { stock: { decrement: cantidad } },
    });
    if (count === 0) return null;
    return this.stockDe(id);
  }

  async incrementar(id: string, cantidad: number): Promise<number> {
    const { stock } = await this.db.client.inventarioMaestro.update({
      where: { id },
      data: { stock: { increment: cantidad } },
      select: { stock: true },
    });
    return stock;
  }

  async ajustarStockPorModelo(
    modelo: string,
    estilo: string,
    delta: number,
  ): Promise<InventarioItem | null> {
    const fila = await this.findByModeloEstilo(modelo, estilo);
    if (!fila) return null;
    return this.db.client.inventarioMaestro.update({
      where: { id: fila.id },
      data: { stock: { increment: delta } },
    });
  }

  async registrarIngreso(data: IngresoData): Promise<void> {
    // Si ya hay una fila de la variante escrita distinto ('Black Silver' vs
    // 'black silver '), el upsert apunta a esa con su modelo y estilo guardados.
    const existente = await this.findByModeloEstilo(data.modelo, data.estilo);
    const estilo = existente?.estilo ?? normalizarEstilo(data.estilo);
    const modelo = existente?.modelo ?? data.modelo;
    await this.db.client.inventarioMaestro.upsert({
      where: { modelo_estilo: { modelo, estilo } },
      update: {
        marca: data.marca,
        stock: { increment: data.cantidad },
        costoUnitario: data.costoUnitario,
        categoria: data.categoria,
      },
      create: {
        marca: data.marca,
        modelo,
        estilo,
        stock: data.cantidad,
        costoUnitario: data.costoUnitario,
        categoria: data.categoria,
      },
    });
  }

  async corregirPorModelo(
    modelo: string,
    estilo: string,
    data: {
      marca: string | null;
      deltaStock: number;
      costoUnitario: number;
      categoria: string;
    },
  ): Promise<InventarioItem | null> {
    const fila = await this.findByModeloEstilo(modelo, estilo);
    if (!fila) return null;
    return this.db.client.inventarioMaestro.update({
      where: { id: fila.id },
      data: {
        marca: data.marca,
        ...(data.deltaStock !== 0
          ? { stock: { increment: data.deltaStock } }
          : {}),
        costoUnitario: data.costoUnitario,
        categoria: data.categoria,
      },
    });
  }

  async asignarEstilo(id: string, estilo: string): Promise<void> {
    await this.db.client.inventarioMaestro.update({
      where: { id },
      data: { estilo },
    });
  }

  async borrar(id: string): Promise<void> {
    await this.db.client.inventarioMaestro.delete({ where: { id } });
  }

  async applySeed(filas: SeedRow[]): Promise<number> {
    const client = this.db.client;
    const existentes = await client.inventarioMaestro.findMany({
      select: { id: true, modelo: true, estilo: true },
    });

    // Primero se decide a qué fila existente va cada variante (planSeed),
    // luego se borran las sobrantes y al final se escribe: así renombrar
    // 'black gold' a 'Black Gold' nunca choca con el índice único.
    const { destinos, sobrantes } = planSeed(existentes, filas);
    const plan = filas.map((fila, i) => ({ fila, id: destinos[i] }));

    if (sobrantes.length > 0) {
      await client.inventarioMaestro.deleteMany({
        where: { id: { in: sobrantes } },
      });
    }

    for (const { fila, id } of plan) {
      const datos = {
        marca: fila.marca,
        estilo: normalizarEstilo(fila.estilo),
        stock: fila.stock,
        costoUnitario: fila.costoUnitario,
        categoria: fila.categoria,
      };
      if (id) {
        await client.inventarioMaestro.update({
          where: { id },
          data: { modelo: fila.modelo, ...datos },
        });
      } else {
        await client.inventarioMaestro.create({
          data: { modelo: fila.modelo, ...datos },
        });
      }
    }
    return filas.length;
  }

  private async stockDe(id: string): Promise<number> {
    const { stock } = await this.db.client.inventarioMaestro.findUniqueOrThrow({
      where: { id },
      select: { stock: true },
    });
    return stock;
  }

  private filasInsensitive(modelo: string): Promise<InventarioItem[]> {
    return this.db.client.inventarioMaestro.findMany({
      where: { modelo: { equals: modelo.trim(), mode: 'insensitive' } },
      orderBy: [{ estilo: 'asc' }, { createdAt: 'asc' }],
    });
  }
}
