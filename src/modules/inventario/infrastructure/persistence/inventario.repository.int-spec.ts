import { randomUUID } from 'crypto';
import { PrismaService } from '../../../../shared/infrastructure/prisma/prisma.service';
import { PrismaTransactionHost } from '../../../../shared/infrastructure/prisma/prisma-transaction.host';
import { InventarioRepository } from './inventario.repository';

// Test de integración contra una base local: el índice único (modelo, estilo)
// distingue mayúsculas, así que el repositorio debe resolver la fila por
// estilo normalizado antes del upsert. Cada caso corre en una transacción que
// se revierte al final. Sin la variable, se omite. NUNCA apuntarla a
// producción.
//   INTEGRATION_DATABASE_URL=postgresql://... pnpm test:int
const url = process.env.INTEGRATION_DATABASE_URL;
const describeDb = url ? describe : describe.skip;

class Revertir extends Error {}

describeDb('InventarioRepository (integración)', () => {
  let prisma: PrismaService;
  let host: PrismaTransactionHost;
  let repo: InventarioRepository;

  beforeAll(async () => {
    process.env.DATABASE_URL = url;
    prisma = new PrismaService();
    await prisma.$connect();
    host = new PrismaTransactionHost(prisma);
    repo = new InventarioRepository(host);
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  /** Corre `work` en una transacción y la revierte siempre. */
  async function enTransaccionRevertida(work: () => Promise<void>) {
    await expect(
      host.run(async () => {
        await work();
        throw new Revertir();
      }),
    ).rejects.toBeInstanceOf(Revertir);
  }

  const ingreso = (modelo: string, estilo: string, cantidad: number) => ({
    marca: 'Curren',
    modelo,
    estilo,
    cantidad,
    costoUnitario: 100,
    categoria: 'Reloj',
  });

  it('registrarIngreso con el estilo en otra mayúscula y con espacios no crea una fila duplicada', async () => {
    const modelo = `INT-${randomUUID().slice(0, 8)}`;
    await enTransaccionRevertida(async () => {
      await repo.registrarIngreso(ingreso(modelo, 'Black Silver', 1));
      await repo.registrarIngreso(ingreso(modelo, 'black silver ', 2));

      const filas = await host.client.inventarioMaestro.findMany({
        where: { modelo },
      });
      expect(filas.map((f) => [f.estilo, f.stock])).toEqual([
        ['Black Silver', 3],
      ]);
    });
  });

  it('ajustar y corregir por estilo normalizado mueven la fila existente', async () => {
    const modelo = `INT-${randomUUID().slice(0, 8)}`;
    await enTransaccionRevertida(async () => {
      await repo.registrarIngreso(ingreso(modelo, '  Café ', 4));
      await repo.ajustarStockPorModelo(modelo, 'CAFÉ', -1);
      await repo.corregirPorModelo(modelo, 'café', {
        marca: 'Curren',
        deltaStock: 2,
        costoUnitario: 150,
        categoria: 'Reloj',
      });

      const fila = await repo.findByModeloEstilo(modelo, 'Café');
      expect(fila).toMatchObject({
        estilo: 'Café',
        stock: 5,
        costoUnitario: 150,
      });
      expect(
        await repo.filasDelModelo(modelo.toLowerCase(), modelo),
      ).toHaveLength(1);
    });
  });

  it('applySeed no borra ni pisa un modelo desglosado por estilo y sí recalcula el resto', async () => {
    const id = randomUUID().slice(0, 8);
    const desglosado = `INT-D-${id}`;
    const plano = `INT-P-${id}`;
    const huerfano = `INT-H-${id}`;
    await enTransaccionRevertida(async () => {
      // Basta una fila con estilo para que el modelo cuente como desglosado
      // (modelo sigue siendo único hasta retirar ese índice).
      await repo.registrarIngreso(ingreso(desglosado, 'Black Gold', 3));
      await repo.registrarIngreso(ingreso(plano, '', 1));
      await repo.registrarIngreso(ingreso(huerfano, '', 1));

      const n = await repo.applySeed(
        [plano],
        [
          {
            modelo: plano,
            marca: 'Curren',
            stock: 9,
            costoUnitario: 100,
            categoria: 'Reloj',
          },
        ],
      );

      expect(n).toBe(1);
      const filas = await host.client.inventarioMaestro.findMany({
        where: { modelo: { in: [desglosado, plano, huerfano] } },
      });
      const stock = (m: string, e: string) =>
        filas.find((f) => f.modelo === m && f.estilo === e)?.stock;
      expect(stock(desglosado, 'Black Gold')).toBe(3);
      expect(stock(plano, '')).toBe(9);
      expect(stock(huerfano, '')).toBeUndefined();
      expect(await repo.modelosDesglosados()).toContain(desglosado);
    });
  });
});
