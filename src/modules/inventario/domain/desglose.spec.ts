import {
  decidirMostrarProducto,
  estilosSinProducto,
  modelosConOtrasMayusculas,
  omitidosConSinEstilo,
  planDesglose,
} from './desglose';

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

    expect(plan).toEqual({
      error: '"8365": el conteo suma 2 y el stock actual sin estilo es 1',
    });
  });

  it("un modelo con filas con estilo y también una fila '' se omite", () => {
    const plan = planDesglose(
      [
        { modelo: '8365', estilo: '', stock: 1 },
        { modelo: '8365', estilo: 'Black Silver', stock: 0 },
      ],
      conteo8365,
    );

    expect(plan).toEqual({ crear: [], borrarSinEstilo: [] });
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

describe('omitidosConSinEstilo', () => {
  const conteo = {
    '8365': { 'Black Silver': 1, 'Black Gold': 0 },
    '8329': { Café: 1 },
  };

  it("avisa de un modelo omitido que conserva fila '' con stock", () => {
    const filas = [
      { modelo: '8365', estilo: '', stock: 1 },
      { modelo: '8365', estilo: 'Black Silver', stock: 0 },
      { modelo: '8329', estilo: '', stock: 1 },
    ];
    const plan = planDesglose(filas, conteo);
    if ('error' in plan) throw new Error(plan.error);

    expect(omitidosConSinEstilo(filas, conteo, plan)).toEqual([
      { modelo: '8365', stock: 1 },
    ]);
  });

  it("no avisa si la fila '' omitida tiene stock 0 o no existe", () => {
    const filas = [
      { modelo: '8365', estilo: '', stock: 0 },
      { modelo: '8365', estilo: 'Black Silver', stock: 1 },
      { modelo: '8329', estilo: 'Café', stock: 1 },
    ];
    const plan = planDesglose(filas, conteo);
    if ('error' in plan) throw new Error(plan.error);

    expect(omitidosConSinEstilo(filas, conteo, plan)).toEqual([]);
  });
});

describe('modelosConOtrasMayusculas', () => {
  it('detecta un modelo guardado que difiere de la clave solo en mayúsculas', () => {
    expect(
      modelosConOtrasMayusculas(['nf 7105', 'NF 7105', '8365'], {
        'NF 7105': { Café: 2 },
        '8365': { 'Black Silver': 1 },
      }),
    ).toEqual([{ guardado: 'nf 7105', contado: 'NF 7105' }]);
  });

  it('no marca nada si los modelos coinciden exactamente', () => {
    expect(
      modelosConOtrasMayusculas(['NF 7105', 'NF 7105'], {
        'NF 7105': { Café: 2 },
      }),
    ).toEqual([]);
  });
});

describe('estilosSinProducto', () => {
  const conteo = {
    '8365': { 'Black Silver': 1, 'Black Gold': 0 },
    '(Set Dama)': { 'Cuadrado Oro': 0 },
  };
  const nombres = { '8365': 'Curren 8365', '(Set Dama)': 'Geneva (Set Dama)' };

  it('acepta estilos que coinciden exactamente (recortados) en el catálogo', () => {
    expect(
      estilosSinProducto(conteo, nombres, [
        { nombre: 'Curren 8365', estilo: 'Black Silver ' },
        { nombre: 'Curren 8365', estilo: 'Black Gold' },
        { nombre: 'Geneva (Set Dama)', estilo: 'Cuadrado Oro' },
      ]),
    ).toEqual([]);
  });

  it('reporta estilos sin producto, con otras mayúsculas o de otro modelo', () => {
    expect(
      estilosSinProducto(conteo, nombres, [
        { nombre: 'Curren 8365', estilo: 'black silver' },
        { nombre: 'Curren 8329', estilo: 'Black Gold' },
        { nombre: 'Geneva (Set Dama)', estilo: 'Cuadrado Oro' },
      ]),
    ).toEqual([
      { modelo: '8365', nombre: 'Curren 8365', estilo: 'Black Silver' },
      { modelo: '8365', nombre: 'Curren 8365', estilo: 'Black Gold' },
    ]);
  });

  it('reporta todos los estilos de un modelo sin nombre de catálogo', () => {
    expect(
      estilosSinProducto({ '8365': { 'Black Silver': 1 } }, {}, []),
    ).toEqual([{ modelo: '8365', nombre: null, estilo: 'Black Silver' }]);
  });
});

describe('decidirMostrarProducto', () => {
  const planCon8365 = {
    crear: [{ modelo: '8365', estilo: 'Black Gold', stock: 0 }],
    borrarSinEstilo: ['8365'],
  };
  const planSin8365 = {
    crear: [{ modelo: '8329', estilo: 'Café', stock: 1 }],
    borrarSinEstilo: ['8329'],
  };

  it('muestra el producto si el modelo se desglosa ahora y está oculto', () => {
    expect(
      decidirMostrarProducto(planCon8365, '8365', { ocultoPorAdmin: true }),
    ).toMatchObject({ mostrar: true });
  });

  it('no muestra el producto si el modelo se omite, aunque esté oculto', () => {
    const decision = decidirMostrarProducto(planSin8365, '8365', {
      ocultoPorAdmin: true,
    });

    expect(decision).toMatchObject({ mostrar: false });
    expect((decision as { motivo: string }).motivo).toContain('no se desglosa');
  });

  it('no toca el producto si ya está visible', () => {
    expect(
      decidirMostrarProducto(planCon8365, '8365', { ocultoPorAdmin: false }),
    ).toMatchObject({ mostrar: false });
  });

  it('devuelve error si el modelo se desglosa y el producto no existe', () => {
    expect(decidirMostrarProducto(planCon8365, '8365', null)).toEqual({
      error: expect.stringContaining('no existe'),
    });
  });

  it('no exige el producto si el modelo se omite', () => {
    expect(decidirMostrarProducto(planSin8365, '8365', null)).toMatchObject({
      mostrar: false,
    });
  });
});
