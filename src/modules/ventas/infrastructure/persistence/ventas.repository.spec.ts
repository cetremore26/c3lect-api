import {
  CLAVE_BLOQUEO_IMPORTAR_VENTAS,
  VentasRepository,
} from './ventas.repository';

describe('VentasRepository.renombrarEstilo', () => {
  const make = () => {
    const prisma = {
      historicalSale: {
        findMany: jest.fn().mockResolvedValue([
          { id: 'a', estilo: 'Green ' },
          { id: 'b', estilo: ' green' },
          { id: 'c', estilo: 'Silver' },
        ]),
        updateMany: jest.fn().mockResolvedValue({ count: 2 }),
      },
    };
    return { prisma, repo: new VentasRepository({ client: prisma } as any) };
  };
  const renombre = {
    modelo: ' 9094 (Dama)',
    nombre: 'Curren 9094 (Dama)',
    anterior: 'GREEN',
    nuevo: ' Silver Green ',
  };

  it('busca por modelo o nombre completo sin distinguir mayúsculas y renombra los estilos iguales con espacios sobrantes', async () => {
    const { prisma, repo } = make();

    await expect(repo.renombrarEstilo(renombre)).resolves.toBe(2);

    expect(prisma.historicalSale.findMany).toHaveBeenCalledWith({
      where: {
        OR: [
          { modelo: { equals: '9094 (Dama)', mode: 'insensitive' } },
          { modelo: { equals: 'Curren 9094 (Dama)', mode: 'insensitive' } },
        ],
      },
      select: { id: true, estilo: true },
    });
    expect(prisma.historicalSale.updateMany).toHaveBeenCalledWith({
      where: { id: { in: ['a', 'b'] } },
      data: { estilo: 'Silver Green' },
    });
  });

  it('sin coincidencias no escribe', async () => {
    const { prisma, repo } = make();

    await expect(
      repo.renombrarEstilo({ ...renombre, anterior: 'Rojo' }),
    ).resolves.toBe(0);
    expect(prisma.historicalSale.updateMany).not.toHaveBeenCalled();
  });
});

describe('VentasRepository.bloquearImportacion', () => {
  it('toma un bloqueo de transacción de Postgres con el cliente ambiental', async () => {
    const client = { $executeRaw: jest.fn().mockResolvedValue(0) };
    const repo = new VentasRepository({ client } as any);

    await repo.bloquearImportacion();

    expect(client.$executeRaw).toHaveBeenCalledTimes(1);
    const [texto, clave] = client.$executeRaw.mock.calls[0] as [
      string[],
      number,
    ];
    expect(texto.join('?')).toContain('pg_advisory_xact_lock');
    expect(clave).toBe(CLAVE_BLOQUEO_IMPORTAR_VENTAS);
    expect(CLAVE_BLOQUEO_IMPORTAR_VENTAS).toBe(7301002);
  });
});

describe('VentasRepository.findEnFechas', () => {
  it('consulta las ventas de esas fechas con solo los campos a comparar', async () => {
    const filas = [{ id: 'v1' }];
    const prisma = {
      historicalSale: { findMany: jest.fn().mockResolvedValue(filas) },
    };
    const repo = new VentasRepository({ client: prisma } as any);
    const fechas = [new Date('2026-01-05')];

    await expect(repo.findEnFechas(fechas)).resolves.toBe(filas);

    expect(prisma.historicalSale.findMany).toHaveBeenCalledWith({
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
  });
});
