import { ProductsRepository } from './products.repository';

describe('ProductsRepository.findByMarcaModelo', () => {
  type FindManyArgs = { where: { nombre: { equals: string } } };

  function makePrisma(findManyImpl: (args: FindManyArgs) => unknown[]) {
    return { product: { findMany: jest.fn(findManyImpl) } };
  }

  const repoWith = (prisma: unknown) =>
    new ProductsRepository({ client: prisma } as any);

  it('con marca, prueba primero el nombre combinado y devuelve el resultado si hay matches', async () => {
    const combinados = [{ id: '1', nombre: 'Rolex Submariner' }];
    const prisma = makePrisma((args) =>
      args.where.nombre.equals === 'Rolex Submariner' ? combinados : [],
    );

    const result = await repoWith(prisma).findByMarcaModelo(
      'Rolex',
      'Submariner',
    );

    expect(result).toBe(combinados);
    expect(prisma.product.findMany).toHaveBeenCalledTimes(1);
  });

  it('si el combinado no tiene matches, cae al legado (nombre === modelo)', async () => {
    const legado = [{ id: '1', nombre: 'Submariner' }];
    const prisma = makePrisma((args) =>
      args.where.nombre.equals === 'Submariner' ? legado : [],
    );

    const result = await repoWith(prisma).findByMarcaModelo(
      'Rolex',
      'Submariner',
    );

    expect(result).toBe(legado);
    expect(prisma.product.findMany).toHaveBeenCalledTimes(2);
  });

  it('sin marca, va directo al legado sin probar el combinado', async () => {
    const legado = [{ id: '1', nombre: 'Submariner' }];
    const prisma = makePrisma(() => legado);

    const result = await repoWith(prisma).findByMarcaModelo(null, 'Submariner');

    expect(result).toBe(legado);
    expect(prisma.product.findMany).toHaveBeenCalledTimes(1);
  });
});

describe('ProductsRepository.habilitarPorNombre', () => {
  it('habilitarPorNombre excluye las ocultas por el admin', async () => {
    const prisma = {
      product: { updateMany: jest.fn().mockResolvedValue({ count: 1 }) },
    };
    await new ProductsRepository({ client: prisma } as any).habilitarPorNombre(
      'Rolex Submariner',
    );
    expect(prisma.product.updateMany).toHaveBeenCalledWith({
      where: {
        nombre: { equals: 'Rolex Submariner', mode: 'insensitive' },
        disponible: false,
        ocultoPorAdmin: false,
      },
      data: { disponible: true },
    });
  });
});

describe('ProductsRepository por estilo', () => {
  const variantes = [
    { id: 'gold', estilo: 'Black Gold' },
    { id: 'silver', estilo: 'Black Silver' },
  ];
  const make = () => {
    const prisma = {
      product: {
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
        findMany: jest.fn().mockResolvedValue(variantes),
      },
    };
    return { prisma, repo: new ProductsRepository({ client: prisma } as any) };
  };

  it('agotar con estilo deshabilita solo esa variante (recortado, sin mayúsculas)', async () => {
    const { prisma, repo } = make();
    await repo.setDisponibilidadPorNombre('Curren 8365', false, ' black gold ');
    expect(prisma.product.updateMany).toHaveBeenCalledWith({
      where: { id: { in: ['gold'] }, disponible: true },
      data: { disponible: false },
    });
  });

  it('agotar sin estilo deshabilita todas por nombre', async () => {
    const { prisma, repo } = make();
    await repo.setDisponibilidadPorNombre('Curren 8365', false, null);
    expect(prisma.product.findMany).not.toHaveBeenCalled();
    expect(prisma.product.updateMany).toHaveBeenCalledWith({
      where: {
        nombre: { equals: 'Curren 8365', mode: 'insensitive' },
        disponible: true,
      },
      data: { disponible: false },
    });
  });

  it('reponer con estilo no habilita una variante ocultoPorAdmin', async () => {
    const { prisma, repo } = make();
    await repo.habilitarPorNombre('Curren 8365', 'Black Silver');
    expect(prisma.product.updateMany).toHaveBeenCalledWith({
      where: {
        id: { in: ['silver'] },
        disponible: false,
        ocultoPorAdmin: false,
      },
      data: { disponible: true },
    });
  });

  it('estilo sin coincidencias no amplía a todas las variantes ni escribe', async () => {
    const { prisma, repo } = make();
    const a = await repo.setDisponibilidadPorNombre(
      'Curren 8365',
      false,
      'Rojo',
    );
    const b = await repo.habilitarPorNombre('Curren 8365', 'Rojo');
    expect(a).toBe(0);
    expect(b).toBe(0);
    expect(prisma.product.updateMany).not.toHaveBeenCalled();
  });

  it('con estilo devuelve cuántas variantes coincidieron', async () => {
    const { repo } = make();
    expect(await repo.habilitarPorNombre('Curren 8365', 'black gold')).toBe(1);
  });

  it('el precio público con estilo va solo a esa variante; sin coincidencias no escribe', async () => {
    const { prisma, repo } = make();
    await repo.setPrecioPorNombre('Curren 8365', 139000, 'Black Silver ');
    expect(prisma.product.updateMany).toHaveBeenCalledWith({
      where: { id: { in: ['silver'] } },
      data: { precio: 139000 },
    });

    prisma.product.updateMany.mockClear();
    await repo.setPrecioPorNombre('Curren 8365', 1, 'Rojo');
    expect(prisma.product.updateMany).not.toHaveBeenCalled();
  });

  it('el precio público sin estilo (fila legada) va a todas las variantes del nombre', async () => {
    const { prisma, repo } = make();
    await repo.setPrecioPorNombre('Curren 8365', 139000, '');
    expect(prisma.product.updateMany).toHaveBeenCalledWith({
      where: { nombre: { equals: 'Curren 8365', mode: 'insensitive' } },
      data: { precio: 139000 },
    });
  });
});
