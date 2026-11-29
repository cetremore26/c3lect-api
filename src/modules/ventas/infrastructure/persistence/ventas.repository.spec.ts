import { VentasRepository } from './ventas.repository';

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
