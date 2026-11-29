import { PreciosFacade } from './precios.facade';

function makeFacade(fila: object | null) {
  const repo = { findByModelo: jest.fn().mockResolvedValue(fila) };
  return { facade: new PreciosFacade(repo as any), repo };
}

describe('PreciosFacade.costoTotal', () => {
  it('devuelve el costo total de la página de precios', async () => {
    const { facade, repo } = makeFacade({
      modelo: 'BQ1420',
      costoUnitario: 458000,
      costoAdicional: 30000,
      costoTotal: 488000,
    });

    await expect(facade.costoTotal('BQ1420', 458000)).resolves.toBe(488000);
    expect(repo.findByModelo).toHaveBeenCalledWith('BQ1420');
  });

  it('sin fila de precios, suma el costo adicional por defecto', async () => {
    const { facade } = makeFacade(null);

    await expect(facade.costoTotal('Nuevo', 100000)).resolves.toBe(125028);
  });
});
