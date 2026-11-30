import { productosSinInventario } from './conexion-catalogo';

const producto = (
  id: string,
  nombre: string,
  estilo: string,
  marca: string | null = 'Curren',
) => ({ id, nombre, marca, estilo });

describe('productosSinInventario', () => {
  const filas = [
    { modelo: '8365', estilo: 'Black Gold' },
    { modelo: '8365', estilo: 'Black Silver' },
    { modelo: 'Organizador de Relojes 5 Ranuras', estilo: 'Negro' },
    // Fila legada guardada con el nombre completo como modelo.
    { modelo: 'Lattafa Yara', estilo: 'Dulce' },
  ];

  it('un producto con fila de su modelo y estilo está conectado (sin distinguir mayúsculas ni espacios)', () => {
    expect(
      productosSinInventario(
        [
          producto('r-1', 'Curren 8365', ' black gold '),
          producto(
            'a-organizador-relojes',
            'Accesorio Organizador de Relojes 5 Ranuras',
            'Negro',
            'Accesorio',
          ),
        ],
        filas,
      ),
    ).toEqual([]);
  });

  it('el modelo sin ninguna fila no está rastreado', () => {
    expect(
      productosSinInventario(
        [
          producto(
            'p-honor',
            'Lattafa Badee Al Oud Honor & Glory',
            'Amaderado',
            'Lattafa',
          ),
        ],
        filas,
      ),
    ).toEqual([{ id: 'p-honor', motivo: 'no-rastreado' }]);
  });

  it('el modelo rastreado sin fila del estilo del producto: falta el estilo', () => {
    expect(
      productosSinInventario([producto('r-2', 'Curren 8365', 'Rojo')], filas),
    ).toEqual([{ id: 'r-2', motivo: 'falta-estilo' }]);
  });

  it('usa el nombre completo como respaldo para filas legadas, como un pedido', () => {
    expect(
      productosSinInventario(
        [producto('p-yara', 'Lattafa Yara', 'Dulce', null)],
        filas,
      ),
    ).toEqual([]);
  });

  it('una fila legada sin estilo conecta cualquier estilo del modelo (el pedido la usa)', () => {
    expect(
      productosSinInventario(
        [producto('r-3', 'Curren 9999', 'Azul')],
        [{ modelo: '9999', estilo: '' }],
      ),
    ).toEqual([]);
  });

  it('el modelo del producto con otras mayusculas o espacios conecta igual que en un pedido', () => {
    expect(
      productosSinInventario(
        [producto('r-4', 'CURREN 8365 ', 'Black Silver', 'Curren')],
        filas,
      ),
    ).toEqual([]);
  });

  it('un producto con estilo "N/A" va sin estilo, como en un pedido: falta el estilo si el modelo ya lo tiene', () => {
    expect(
      productosSinInventario([producto('r-5', 'Curren 8365', 'N/A')], filas),
    ).toEqual([{ id: 'r-5', motivo: 'falta-estilo' }]);
  });
});
