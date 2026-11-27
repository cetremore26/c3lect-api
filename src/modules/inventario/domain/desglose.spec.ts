import { planDesglose } from './desglose';

describe('planDesglose', () => {
  const conteo8365 = { '8365': { 'Black Silver': 1, 'Black Gold': 0 } };

  it('desglosa la fila sin estilo en una fila por estilo con el conteo', () => {
    const plan = planDesglose(
      [{ modelo: '8365', estilo: '', stock: 1 }],
      conteo8365,
    );

    expect(plan).toEqual({
      crear: [
        { modelo: '8365', estilo: 'Black Silver', stock: 1 },
        { modelo: '8365', estilo: 'Black Gold', stock: 0 },
      ],
      borrarSinEstilo: ['8365'],
    });
  });

  it('devuelve error si la suma del conteo no coincide con el stock actual', () => {
    const plan = planDesglose([{ modelo: '8365', estilo: '', stock: 1 }], {
      '8365': { 'Black Silver': 1, 'Black Gold': 1 },
    });

    expect(plan).toEqual({ error: expect.stringContaining('8365') });
    expect((plan as { error: string }).error).toContain('2');
  });

  it('no toca un modelo que ya tiene filas con estilo (idempotente)', () => {
    const plan = planDesglose(
      [
        { modelo: '8365', estilo: 'Black Silver', stock: 1 },
        { modelo: '8365', estilo: 'Black Gold', stock: 0 },
        { modelo: '8329', estilo: '', stock: 1 },
      ],
      { ...conteo8365, '8329': { Café: 1, 'Azul Bronce': 0 } },
    );

    expect(plan).toEqual({
      crear: [
        { modelo: '8329', estilo: 'Café', stock: 1 },
        { modelo: '8329', estilo: 'Azul Bronce', stock: 0 },
      ],
      borrarSinEstilo: ['8329'],
    });
  });

  it('con todo ya desglosado no planifica nada', () => {
    const plan = planDesglose(
      [
        { modelo: '8365', estilo: 'Black Silver', stock: 1 },
        { modelo: '8365', estilo: 'Black Gold', stock: 0 },
      ],
      conteo8365,
    );

    expect(plan).toEqual({ crear: [], borrarSinEstilo: [] });
  });

  it('devuelve error si el conteo nombra un modelo sin filas en inventario', () => {
    const plan = planDesglose([{ modelo: '8365', estilo: '', stock: 1 }], {
      ...conteo8365,
      '9999': { Negro: 0 },
    });

    expect(plan).toEqual({ error: expect.stringContaining('9999') });
  });

  it('un error en un modelo aborta todo el plan', () => {
    const plan = planDesglose(
      [
        { modelo: '8365', estilo: '', stock: 1 },
        { modelo: '8329', estilo: '', stock: 3 },
      ],
      { ...conteo8365, '8329': { Café: 1 } },
    );

    expect('error' in plan).toBe(true);
  });

  it('devuelve error con cantidades negativas, no enteras o estilos vacíos', () => {
    const filas = [{ modelo: '8365', estilo: '', stock: 1 }];

    expect(
      'error' in
        planDesglose(filas, {
          '8365': { 'Black Silver': 2, 'Black Gold': -1 },
        }),
    ).toBe(true);
    expect(
      'error' in
        planDesglose(filas, {
          '8365': { 'Black Silver': 0.5, 'Black Gold': 0.5 },
        }),
    ).toBe(true);
    expect('error' in planDesglose(filas, { '8365': { ' ': 1 } })).toBe(true);
  });

  it('ignora modelos del inventario que no están en el conteo', () => {
    const plan = planDesglose(
      [
        { modelo: '8365', estilo: '', stock: 1 },
        { modelo: 'Kosmo', estilo: '', stock: 7 },
      ],
      conteo8365,
    );

    expect(plan).toMatchObject({ borrarSinEstilo: ['8365'] });
  });
});
