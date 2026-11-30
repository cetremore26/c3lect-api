import {
  capitalItem,
  elegirFila,
  planSeed,
  recalcularVariantes,
} from './inventario.util';

describe('recalcularVariantes', () => {
  const compra = (
    modelo: string,
    estilo: string,
    cantidad: number,
    costoUnitario = 100,
    marca: string | null = 'Curren',
  ) => ({ marca, modelo, estilo, cantidad, costoUnitario, categoria: 'Reloj' });

  it('calcula el stock de cada estilo como comprado menos vendido', () => {
    const r = recalcularVariantes(
      [compra('8291', 'Azul', 2), compra('8291', 'Café', 3)],
      [
        { modelo: '8291', estilo: 'Azul' },
        { modelo: '8291', estilo: 'café ' },
        { modelo: '8291', estilo: 'Café' },
      ],
    );

    expect(r).toEqual({
      variantes: [
        expect.objectContaining({
          modelo: '8291',
          estilo: 'Azul',
          comprados: 2,
          vendidos: 1,
        }),
        expect.objectContaining({
          modelo: '8291',
          estilo: 'Café',
          comprados: 3,
          vendidos: 2,
        }),
      ],
    });
  });

  it('suma varias compras del mismo estilo con costo, marca y escritura de la mas reciente', () => {
    const r = recalcularVariantes(
      [
        compra('8291', 'black gold', 1, 100, 'Curren'),
        compra('8291', 'Black Gold', 2, 120, null),
      ],
      [],
    );

    expect(r).toEqual({
      variantes: [
        {
          modelo: '8291',
          estilo: 'Black Gold',
          marca: 'Curren',
          comprados: 3,
          vendidos: 0,
          costoUnitario: 120,
          categoria: 'Reloj',
        },
      ],
    });
  });

  it('ignora las ventas de modelos sin compras (no rastreados)', () => {
    const r = recalcularVariantes(
      [compra('8291', 'Azul', 1)],
      [{ modelo: 'prueba', estilo: null }],
    );

    expect(r).toEqual({
      variantes: [expect.objectContaining({ modelo: '8291', vendidos: 0 })],
    });
  });

  it('rechaza compras y ventas sin estilo, contadas por modelo', () => {
    const r = recalcularVariantes(
      [compra('Organizador', '', 2), compra('8291', 'Azul', 1)],
      [
        { modelo: 'Organizador', estilo: null },
        { modelo: '8291', estilo: ' ' },
        { modelo: 'prueba', estilo: null },
      ],
    );

    expect(r).toEqual({
      problemas: [
        'Organizador: 1 compra sin estilo; toda compra debe indicar su estilo.',
        'Organizador: 1 venta sin estilo; toda venta debe indicar su estilo.',
        '8291: 1 venta sin estilo; toda venta debe indicar su estilo.',
      ],
    });
  });

  it('rechaza ventas de un estilo sin compras de ese estilo, agrupadas', () => {
    const r = recalcularVariantes(
      [compra('8291', 'Azul', 3)],
      [
        { modelo: '8291', estilo: 'Brown' },
        { modelo: '8291', estilo: 'brown' },
      ],
    );

    expect(r).toEqual({
      problemas: [
        '8291 (Brown): 2 ventas de un estilo sin compras registradas.',
      ],
    });
  });

  it('rechaza mas ventas que compras de un estilo', () => {
    const r = recalcularVariantes(
      [compra('8291', 'Azul', 1)],
      [
        { modelo: '8291', estilo: 'Azul' },
        { modelo: '8291', estilo: 'Azul' },
      ],
    );

    expect(r).toEqual({
      problemas: ['8291 (Azul): 2 vendidas y solo 1 compradas.'],
    });
  });
});

describe('recalcularVariantes con mayusculas y espacios en el modelo', () => {
  const compra = (modelo: string, estilo: string, cantidad: number) => ({
    marca: 'Curren',
    modelo,
    estilo,
    cantidad,
    costoUnitario: 100,
    categoria: 'Reloj',
  });

  it('agrupa compras del mismo modelo escrito con otras mayusculas o espacios', () => {
    const r = recalcularVariantes(
      [compra('9094 (Dama)', 'Silver', 1), compra(' 9094 (dama)', 'silver', 2)],
      [{ modelo: '9094 (dama)', estilo: 'Silver' }],
    );

    expect(r).toEqual({
      variantes: [
        expect.objectContaining({
          modelo: '9094 (dama)',
          estilo: 'silver',
          comprados: 3,
          vendidos: 1,
        }),
      ],
    });
  });

  it('una venta cuyo modelo solo coincide ignorando mayusculas se reporta, no se suma ni se ignora', () => {
    const r = recalcularVariantes(
      [compra('9094 (Dama)', 'Silver', 2)],
      [
        { modelo: '9094 (DAMA)', estilo: 'Silver' },
        { modelo: '9094 (DAMA)', estilo: 'Silver' },
      ],
    );

    expect(r).toEqual({
      problemas: [
        '9094 (DAMA): 2 ventas con el modelo escrito distinto al de sus compras (9094 (Dama)); corrige la venta.',
      ],
    });
  });

  it('una venta con espacios sobrantes en el modelo cuenta como el mismo modelo', () => {
    const r = recalcularVariantes(
      [compra('8291', 'Azul', 1)],
      [{ modelo: '8291 ', estilo: 'Azul' }],
    );

    expect(r).toEqual({
      variantes: [expect.objectContaining({ comprados: 1, vendidos: 1 })],
    });
  });

  it('"N/A" cuenta como sin estilo', () => {
    const r = recalcularVariantes(
      [compra('Yara', 'N/A', 1)],
      [{ modelo: 'Yara', estilo: 'n/a' }],
    );

    expect(r).toEqual({
      problemas: [
        'Yara: 1 compra sin estilo; toda compra debe indicar su estilo.',
        'Yara: 1 venta sin estilo; toda venta debe indicar su estilo.',
      ],
    });
  });
});

describe('planSeed', () => {
  const fila = (id: string, modelo: string, estilo: string) => ({
    id,
    modelo,
    estilo,
  });

  it('borra las filas de modelos sin compras y de estilos sin compras', () => {
    const r = planSeed(
      [
        fila('a', '8291', 'Azul'),
        fila('b', '8291', 'Café'),
        fila('c', 'Sin compras', 'Negro'),
      ],
      [{ modelo: '8291', estilo: 'Azul' }],
    );

    expect(r).toEqual({ destinos: ['a'], sobrantes: ['b', 'c'] });
  });

  it('empareja modelo y estilo sin distinguir mayusculas ni espacios, prefiriendo la fila escrita igual', () => {
    const r = planSeed(
      [
        fila('vieja', '9094 (dama)', 'silver'),
        fila('igual', '9094 (Dama)', 'Silver'),
      ],
      [{ modelo: '9094 (Dama)', estilo: ' Silver ' }],
    );

    expect(r).toEqual({ destinos: ['igual'], sobrantes: ['vieja'] });
  });

  it('una variante sin fila se crea (destino null)', () => {
    expect(planSeed([], [{ modelo: '8291', estilo: 'Azul' }])).toEqual({
      destinos: [null],
      sobrantes: [],
    });
  });
});

describe('capitalItem', () => {
  it('multiplica stock por costo unitario', () => {
    expect(capitalItem(5, 600)).toBe(3000);
  });
});

describe('elegirFila', () => {
  const fila = (estilo: string) => ({ id: `inv-${estilo || 'sin'}`, estilo });

  it('elige la fila del estilo exacto, sin distinguir mayusculas ni espacios', () => {
    const filas = [fila('Black Gold'), fila('Black Silver')];

    expect(elegirFila(filas, 'black gold ')).toEqual({
      tipo: 'fila',
      item: filas[0],
    });
  });

  it('si el estilo no tiene fila propia, cae a la fila sin estilo (dato legado)', () => {
    const filas = [fila('')];

    expect(elegirFila(filas, 'Café')).toEqual({ tipo: 'fila', item: filas[0] });
  });

  it('con fila sin estilo y fila con estilo, prefiere la del estilo y sin estilo usa la vacia', () => {
    const filas = [fila(''), fila('Azul')];

    expect(elegirFila(filas, 'Azul')).toEqual({ tipo: 'fila', item: filas[1] });
    expect(elegirFila(filas, null)).toEqual({ tipo: 'fila', item: filas[0] });
  });

  it('en un modelo desglosado, sin estilo o con uno desconocido, falta el estilo', () => {
    const filas = [fila('Black Gold'), fila('Black Silver')];

    expect(elegirFila(filas, null)).toEqual({ tipo: 'falta-estilo' });
    expect(elegirFila(filas, 'Rojo')).toEqual({ tipo: 'falta-estilo' });
  });

  it('sin filas, el modelo no esta rastreado', () => {
    expect(elegirFila([], 'Azul')).toEqual({ tipo: 'no-rastreado' });
  });
});
