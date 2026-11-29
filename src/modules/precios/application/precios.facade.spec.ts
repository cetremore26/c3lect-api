import { PreciosFacade } from './precios.facade';

const precio = (estilo: string, costoTotal: number) => ({
  modelo: '9094 (Dama)',
  estilo,
  costoTotal,
});

function makeFacade(filas: ReturnType<typeof precio>[]) {
  const repo = {
    findByModeloEstilo: jest.fn((modelo: string, estilo: string) =>
      Promise.resolve(
        filas.find(
          (f) =>
            f.modelo.toLowerCase() === modelo.trim().toLowerCase() &&
            f.estilo.toLowerCase() === estilo.trim().toLowerCase(),
        ) ?? null,
      ),
    ),
  };
  return { facade: new PreciosFacade(repo as any), repo };
}

describe('PreciosFacade.costoTotal', () => {
  it('devuelve el costo total de la variante', async () => {
    const { facade } = makeFacade([
      precio('Silver', 70028),
      precio('Silver Green', 80028),
    ]);

    await expect(
      facade.costoTotal('9094 (Dama)', 'Silver Green', 55000),
    ).resolves.toBe(80028);
  });

  it('encuentra la variante aunque el modelo de la fila de inventario venga con otras mayusculas', async () => {
    const { facade, repo } = makeFacade([precio('Silver Green', 80028)]);

    await expect(
      facade.costoTotal('9094 (DAMA)', 'silver green', 55000),
    ).resolves.toBe(80028);
    expect(repo.findByModeloEstilo).toHaveBeenCalledWith(
      '9094 (DAMA)',
      'silver green',
    );
  });

  it('sin fila de la variante, usa la fila legada sin estilo del modelo', async () => {
    const { facade } = makeFacade([precio('', 488000)]);

    await expect(facade.costoTotal('9094 (Dama)', 'Oro Rosa', 1)).resolves.toBe(
      488000,
    );
  });

  it('sin ninguna fila, suma el costo adicional por defecto', async () => {
    const { facade } = makeFacade([]);

    await expect(facade.costoTotal('Nuevo', 'Negro', 100000)).resolves.toBe(
      125028,
    );
  });
});
