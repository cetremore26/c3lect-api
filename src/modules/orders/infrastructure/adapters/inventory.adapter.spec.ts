import { InventarioFacade } from '../../../inventario/public-api';
import { InventoryAdapter } from './inventory.adapter';

const fila = (estilo: string, stock: number) => ({
  id: `inv-${estilo || 'sin-estilo'}`,
  marca: 'Curren',
  modelo: '8365',
  estilo,
  stock,
  costoUnitario: 100,
  categoria: 'Reloj',
  createdAt: new Date(),
  updatedAt: new Date(),
});

function makeAdapter(filas: ReturnType<typeof fila>[]) {
  const repo = { filasDelModelo: jest.fn().mockResolvedValue(filas) };
  const facade = new InventarioFacade(repo as never);
  return new InventoryAdapter(facade);
}

describe('InventoryAdapter (pre-chequeo de stock del checkout)', () => {
  it('devuelve la fila del estilo', async () => {
    const adapter = makeAdapter([
      fila('Black Gold', 2),
      fila('Black Silver', 1),
    ]);

    await expect(
      adapter.filaDeStock('8365', 'Curren 8365', 'black silver'),
    ).resolves.toEqual({ id: 'inv-Black Silver', stock: 1 });
  });

  it('modelo rastreado sin fila para el estilo: stock 0, no se salta el chequeo', async () => {
    const adapter = makeAdapter([
      fila('Black Gold', 2),
      fila('Black Silver', 1),
    ]);

    const resultado = await adapter.filaDeStock('8365', 'Curren 8365', 'Rojo');

    expect(resultado).toMatchObject({ stock: 0 });
  });

  it('modelo desglosado sin estilo en el producto: stock 0', async () => {
    const adapter = makeAdapter([fila('Black Gold', 2)]);

    const resultado = await adapter.filaDeStock('8365', 'Curren 8365', null);

    expect(resultado).toMatchObject({ stock: 0 });
  });

  it('dos estilos sin fila no comparten la clave con la que se acumula lo pedido', async () => {
    const adapter = makeAdapter([fila('Black Gold', 2)]);

    const rojo = await adapter.filaDeStock('8365', 'Curren 8365', 'Rojo');
    const azul = await adapter.filaDeStock('8365', 'Curren 8365', 'Azul');

    expect(rojo?.id).not.toBe(azul?.id);
    expect(rojo?.id).not.toBe('inv-Black Gold');
  });

  it('modelo no rastreado: null', async () => {
    const adapter = makeAdapter([]);

    await expect(
      adapter.filaDeStock('9999', 'Curren 9999', 'Rojo'),
    ).resolves.toBeNull();
  });
});
