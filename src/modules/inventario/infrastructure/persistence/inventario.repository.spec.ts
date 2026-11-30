import { InventarioRepository } from './inventario.repository';

// Doble en memoria de prisma.inventarioMaestro con lo justo que usa el
// repositorio: la unicidad (modelo, estilo) distingue mayúsculas, igual que
// el índice de la base.
interface FilaDb {
  id: string;
  marca: string | null;
  modelo: string;
  estilo: string;
  stock: number;
  costoUnitario: number;
  categoria: string;
  createdAt: Date;
  updatedAt: Date;
}

type FiltroModelo = string | { equals: string; mode: 'insensitive' };
type Datos = Record<string, unknown> & {
  stock?: number | { increment: number };
};

function makeRepo(iniciales: Partial<FilaDb>[]) {
  let seq = 0;
  const nueva = (f: Partial<FilaDb>): FilaDb => ({
    id: `inv-${++seq}`,
    marca: 'Curren',
    modelo: '8365',
    estilo: '',
    stock: 0,
    costoUnitario: 100,
    categoria: 'Reloj',
    createdAt: new Date(2026, 0, seq),
    updatedAt: new Date(2026, 0, seq),
    ...f,
  });
  const filas = iniciales.map(nueva);

  const coincideModelo = (modelo: string, filtro: FiltroModelo) =>
    typeof filtro === 'string'
      ? modelo === filtro
      : modelo.toLowerCase() === filtro.equals.toLowerCase();

  const aplicar = (f: FilaDb, data: Datos) => {
    const { stock, ...resto } = data;
    Object.assign(f, resto);
    if (typeof stock === 'number') f.stock = stock;
    else if (stock) f.stock += stock.increment;
  };

  const inventarioMaestro = {
    findMany: jest.fn(({ where }: { where: { modelo: FiltroModelo } }) =>
      Promise.resolve(
        filas.filter((f) => coincideModelo(f.modelo, where.modelo)),
      ),
    ),
    upsert: jest.fn(
      ({
        where,
        update,
        create,
      }: {
        where: { modelo_estilo: { modelo: string; estilo: string } };
        update: Datos;
        create: Partial<FilaDb>;
      }) => {
        const { modelo, estilo } = where.modelo_estilo;
        const f = filas.find((x) => x.modelo === modelo && x.estilo === estilo);
        if (f) aplicar(f, update);
        else filas.push(nueva(create));
        return Promise.resolve();
      },
    ),
    update: jest.fn(
      ({ where, data }: { where: { id: string }; data: Datos }) => {
        const f = filas.find((x) => x.id === where.id)!;
        aplicar(f, data);
        return Promise.resolve(f);
      },
    ),
    delete: jest.fn(({ where }: { where: { id: string } }) => {
      const i = filas.findIndex((x) => x.id === where.id);
      return Promise.resolve(filas.splice(i, 1)[0]);
    }),
  };

  const repo = new InventarioRepository({
    client: { inventarioMaestro },
  } as any);
  return { repo, filas, inventarioMaestro };
}

const ingreso = {
  marca: 'Curren',
  modelo: '8365',
  cantidad: 2,
  costoUnitario: 120,
  categoria: 'Reloj',
};

describe('InventarioRepository por estilo', () => {
  it('registrarIngreso con el estilo escrito distinto suma a la fila existente y no crea un duplicado', async () => {
    const { repo, filas } = makeRepo([
      { estilo: 'Black Silver', stock: 1 },
      { estilo: 'Black Gold', stock: 4 },
    ]);

    await repo.registrarIngreso({ ...ingreso, estilo: 'black silver ' });

    expect(filas).toHaveLength(2);
    expect(filas.map((f) => [f.estilo, f.stock])).toEqual([
      ['Black Silver', 3],
      ['Black Gold', 4],
    ]);
    expect(filas[0].costoUnitario).toBe(120);
  });

  it('registrarIngreso con un estilo nuevo crea su fila con el estilo recortado', async () => {
    const { repo, filas } = makeRepo([{ estilo: 'Black Silver', stock: 1 }]);

    await repo.registrarIngreso({ ...ingreso, estilo: '  Azul ' });

    expect(filas.map((f) => [f.estilo, f.stock])).toEqual([
      ['Black Silver', 1],
      ['Azul', 2],
    ]);
  });

  it('el modelo escrito con otras mayusculas usa la fila existente, no crea otra', async () => {
    const { repo, filas } = makeRepo([
      { modelo: 'Yara', estilo: 'Dulce', stock: 1 },
    ]);

    await repo.registrarIngreso({
      ...ingreso,
      modelo: 'yara',
      estilo: 'dulce',
    });

    expect(filas.map((f) => [f.modelo, f.estilo, f.stock])).toEqual([
      ['Yara', 'Dulce', 3],
    ]);
    await expect(repo.findByModeloEstilo(' YARA ', 'Dulce')).resolves.toBe(
      filas[0],
    );
  });

  it('registrarIngreso sin estilo usa la fila vacía', async () => {
    const { repo, filas } = makeRepo([{ estilo: '', stock: 1 }]);

    await repo.registrarIngreso({ ...ingreso, estilo: '' });

    expect(filas).toHaveLength(1);
    expect(filas[0].stock).toBe(3);
  });

  it('findByModeloEstilo compara el estilo normalizado', async () => {
    const { repo, filas } = makeRepo([
      { estilo: 'Black Gold' },
      { estilo: 'Black Silver' },
    ]);

    await expect(
      repo.findByModeloEstilo('8365', ' BLACK SILVER'),
    ).resolves.toBe(filas[1]);
    await expect(repo.findByModeloEstilo('8365', 'Rojo')).resolves.toBeNull();
  });

  it('ajustarStockPorModelo solo mueve la fila del estilo (normalizado) y es no-op si no existe', async () => {
    const { repo, filas } = makeRepo([
      { estilo: 'Black Gold', stock: 3 },
      { estilo: 'Black Silver', stock: 3 },
    ]);

    const ajustada = await repo.ajustarStockPorModelo('8365', 'black gold', -2);
    const inexistente = await repo.ajustarStockPorModelo('8365', 'Rojo', -2);

    expect(filas.map((f) => f.stock)).toEqual([1, 3]);
    expect(ajustada).toMatchObject({ estilo: 'Black Gold', stock: 1 });
    expect(inexistente).toBeNull();
  });

  it('corregirPorModelo devuelve la fila corregida, o null si no existe', async () => {
    const { repo } = makeRepo([{ estilo: 'Black Gold', stock: 3 }]);
    const datos = {
      marca: 'Curren',
      deltaStock: -3,
      costoUnitario: 100,
      categoria: 'Reloj',
    };

    await expect(
      repo.corregirPorModelo('8365', 'Black Gold', datos),
    ).resolves.toMatchObject({ stock: 0 });
    await expect(
      repo.corregirPorModelo('8365', 'Rojo', datos),
    ).resolves.toBeNull();
  });

  it('asignarEstilo cambia el estilo de la fila y borrar la elimina', async () => {
    const { repo, filas } = makeRepo([
      { estilo: '', stock: 3 },
      { estilo: 'Black Gold', stock: 0 },
    ]);

    await repo.asignarEstilo(filas[0].id, 'Black Silver');
    await repo.borrar(filas[1].id);

    expect(filas.map((f) => [f.estilo, f.stock])).toEqual([
      ['Black Silver', 3],
    ]);
  });

  it('corregirPorModelo corrige solo la fila del estilo', async () => {
    const { repo, filas } = makeRepo([
      { estilo: 'Black Gold', stock: 3 },
      { estilo: 'Black Silver', stock: 3 },
    ]);

    await repo.corregirPorModelo('8365', 'Black Silver ', {
      marca: 'Curren',
      deltaStock: 2,
      costoUnitario: 150,
      categoria: 'Reloj',
    });

    expect(filas.map((f) => [f.stock, f.costoUnitario])).toEqual([
      [3, 100],
      [5, 150],
    ]);
  });

  it('filasDelModelo busca sin distinguir mayúsculas y cae al nombre completo legado', async () => {
    const { repo } = makeRepo([
      { modelo: 'Casio G-Shock', estilo: '' },
      { modelo: '8365', estilo: 'Black Gold' },
      { modelo: '8365', estilo: 'Black Silver' },
    ]);

    const desglosado = await repo.filasDelModelo('8365', 'Curren 8365');
    const legado = await repo.filasDelModelo('G-Shock', 'casio g-shock');

    expect(desglosado.map((f) => f.estilo)).toEqual([
      'Black Gold',
      'Black Silver',
    ]);
    expect(legado.map((f) => f.modelo)).toEqual(['Casio G-Shock']);
    await expect(repo.filasDelModelo('Nada', 'Nada')).resolves.toEqual([]);
  });
});
