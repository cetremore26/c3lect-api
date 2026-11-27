import { MetricsService } from './metrics.queries';

// Solo se simulan las consultas que usa getFinancial; el resto devuelve
// agregados vacíos.
function makeService(inventario: { stock: number; costoUnitario: number }[]) {
  const prisma = {
    historicalSale: {
      findMany: jest.fn().mockResolvedValue([]),
      aggregate: jest.fn().mockResolvedValue({ _sum: {} }),
    },
    purchase: {
      aggregate: jest.fn().mockResolvedValue({ _sum: {} }),
      groupBy: jest.fn().mockResolvedValue([]),
    },
    expense: { aggregate: jest.fn().mockResolvedValue({ _sum: {} }) },
    inventarioMaestro: { findMany: jest.fn().mockResolvedValue(inventario) },
  };
  return new MetricsService(prisma as any);
}

describe('MetricsService.getFinancial', () => {
  it('capital de inventario suma todas las filas de un modelo con dos estilos', async () => {
    const service = makeService([
      { stock: 3, costoUnitario: 100 }, // 8365 / Black Gold
      { stock: 2, costoUnitario: 100 }, // 8365 / Black Silver
      { stock: 1, costoUnitario: 50 }, // otro modelo
    ]);

    const r = await service.getFinancial();

    expect(r.capitalInventario).toBe(550);
  });
});
