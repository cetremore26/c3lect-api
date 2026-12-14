import {
  CLAVE_BLOQUEO_IMPORTAR_COMPRAS,
  ComprasRepository,
} from './compras.repository';

describe('ComprasRepository.renombrarEstilo', () => {
  const make = () => {
    const prisma = {
      purchase: {
        findMany: jest.fn().mockResolvedValue([
          { id: 'a', estilo: 'Green ' },
          { id: 'b', estilo: ' green' },
          { id: 'c', estilo: 'Silver' },
        ]),
        updateMany: jest.fn().mockResolvedValue({ count: 2 }),
      },
    };
    return { prisma, repo: new ComprasRepository({ client: prisma } as any) };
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

    expect(prisma.purchase.findMany).toHaveBeenCalledWith({
      where: {
        OR: [
          { modelo: { equals: '9094 (Dama)', mode: 'insensitive' } },
          { modelo: { equals: 'Curren 9094 (Dama)', mode: 'insensitive' } },
        ],
      },
      select: { id: true, estilo: true },
    });
    expect(prisma.purchase.updateMany).toHaveBeenCalledWith({
      where: { id: { in: ['a', 'b'] } },
      data: { estilo: 'Silver Green' },
    });
  });

  it('sin coincidencias no escribe', async () => {
    const { prisma, repo } = make();

    await expect(
      repo.renombrarEstilo({ ...renombre, anterior: 'Rojo' }),
    ).resolves.toBe(0);
    expect(prisma.purchase.updateMany).not.toHaveBeenCalled();
  });
});

describe('ComprasRepository.bloquearImportacion', () => {
  it('toma un bloqueo de transacción de Postgres con el cliente ambiental', async () => {
    const client = { $executeRaw: jest.fn().mockResolvedValue(0) };
    const repo = new ComprasRepository({ client } as any);

    await repo.bloquearImportacion();

    expect(client.$executeRaw).toHaveBeenCalledTimes(1);
    const [texto, clave] = client.$executeRaw.mock.calls[0] as [
      string[],
      number,
    ];
    expect(texto.join('?')).toContain('pg_advisory_xact_lock');
    expect(clave).toBe(CLAVE_BLOQUEO_IMPORTAR_COMPRAS);
  });
});

describe('ComprasRepository.findEnFechas', () => {
  it('consulta las compras de esas fechas con solo los campos a comparar', async () => {
    const filas = [{ fecha: new Date('2026-01-05') }];
    const prisma = {
      purchase: { findMany: jest.fn().mockResolvedValue(filas) },
    };
    const repo = new ComprasRepository({ client: prisma } as any);
    const fechas = [new Date('2026-01-05')];

    await expect(repo.findEnFechas(fechas)).resolves.toBe(filas);

    expect(prisma.purchase.findMany).toHaveBeenCalledWith({
      where: { fecha: { in: fechas } },
      select: {
        fecha: true,
        modelo: true,
        estilo: true,
        cantidad: true,
        costoUnitario: true,
      },
    });
  });
});
