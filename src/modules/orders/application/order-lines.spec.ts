import type { PriceableProduct } from '../domain/order-pricing';
import { toLineasInventariables } from './order-lines';

function catalogCon(...productos: PriceableProduct[]) {
  return {
    findAvailableByIds: jest.fn(),
    findByIds: jest
      .fn()
      .mockResolvedValue(new Map(productos.map((p) => [p.id, p]))),
  };
}

const item = {
  productId: 'prod-1',
  nombre: 'Curren 8365',
  cantidad: 1,
  precioUnitario: 100,
};

describe('toLineasInventariables', () => {
  it('toma el estilo del producto y deriva el modelo', async () => {
    const catalog = catalogCon({
      id: 'prod-1',
      nombre: 'Curren 8365',
      marca: 'Curren',
      cat: 'relojes',
      precio: 100,
      estilo: 'Black Gold',
    });

    const [linea] = await toLineasInventariables(catalog, [item]);

    expect(linea.estilo).toBe('Black Gold');
    expect(linea.modelo).toBe('8365');
  });

  it('un producto inexistente da estilo null y el nombre como modelo', async () => {
    const [linea] = await toLineasInventariables(catalogCon(), [item]);

    expect(linea.estilo).toBeNull();
    expect(linea.modelo).toBe('Curren 8365');
  });

  it.each(['', '   '])('un estilo vacio (%j) viaja como null', async (e) => {
    const catalog = catalogCon({
      id: 'prod-1',
      nombre: 'Curren 8365',
      marca: 'Curren',
      cat: 'relojes',
      precio: 100,
      estilo: e,
    });

    const [linea] = await toLineasInventariables(catalog, [item]);

    expect(linea.estilo).toBeNull();
  });
});
