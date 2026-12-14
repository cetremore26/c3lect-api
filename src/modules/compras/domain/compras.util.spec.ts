import {
  costoTotalCompra,
  exigirEnterosDeCompra,
  exigirEstiloDeCompra,
  planCompraUpdate,
} from './compras.util';

describe('exigirEstiloDeCompra', () => {
  it('toda compra exige estilo, también los accesorios', () => {
    expect(() => exigirEstiloDeCompra(' ')).toThrow(
      'Indica el estilo de la compra.',
    );
    expect(() => exigirEstiloDeCompra(null)).toThrow(
      'Indica el estilo de la compra.',
    );
    expect(() => exigirEstiloDeCompra('Negro')).not.toThrow();
  });

  it('"N/A" no es un estilo', () => {
    expect(() => exigirEstiloDeCompra(' n/a ')).toThrow(
      'Indica el estilo de la compra.',
    );
  });
});

describe('exigirEnterosDeCompra', () => {
  it('acepta cantidad y costo unitario enteros', () => {
    expect(() => exigirEnterosDeCompra(5, 900)).not.toThrow();
    expect(() => exigirEnterosDeCompra(1, 0)).not.toThrow();
  });

  it('rechaza un costo unitario con decimales', () => {
    expect(() => exigirEnterosDeCompra(5, 900.5)).toThrow(
      'El costo unitario debe ser un número entero de pesos.',
    );
  });

  it('rechaza una cantidad con decimales', () => {
    expect(() => exigirEnterosDeCompra(2.5, 900)).toThrow(
      'La cantidad debe ser un número entero.',
    );
  });
});

describe('costoTotalCompra', () => {
  it('multiplica cantidad por costo unitario', () => {
    expect(costoTotalCompra(5, 900)).toBe(4500);
  });
});

describe('planCompraUpdate', () => {
  const existente = {
    fecha: new Date('2026-01-01'),
    marca: 'Rolex',
    modelo: 'Submariner',
    cantidad: 5,
    costoUnitario: 900,
    categoria: 'Reloj',
    estilo: 'Negro',
  };

  it('sin dto, conserva todos los valores existentes', () => {
    const plan = planCompraUpdate(existente, {});

    expect(plan).toMatchObject({
      fecha: existente.fecha,
      marca: 'Rolex',
      modelo: 'Submariner',
      cantidad: 5,
      costoUnitario: 900,
      categoria: 'Reloj',
      filaCambio: false,
      identidadCambio: false,
      actualizarPrecio: false,
    });
  });

  it('recalcula costoTotal con los valores mezclados', () => {
    const plan = planCompraUpdate(existente, { cantidad: 10 });
    expect(plan.costoTotal).toBe(9000); // 10 * 900
  });

  it('cambiar el modelo marca filaCambio e identidadCambio', () => {
    const plan = planCompraUpdate(existente, { modelo: 'GMT-Master' });
    expect(plan.filaCambio).toBe(true);
    expect(plan.identidadCambio).toBe(true);
  });

  it('cambiar solo la marca marca identidadCambio pero no filaCambio', () => {
    const plan = planCompraUpdate(existente, { marca: 'Tudor' });
    expect(plan.filaCambio).toBe(false);
    expect(plan.identidadCambio).toBe(true);
  });

  it('modelo igual al existente no cuenta como cambio', () => {
    const plan = planCompraUpdate(existente, { modelo: 'Submariner' });
    expect(plan.filaCambio).toBe(false);
    expect(plan.identidadCambio).toBe(false);
  });

  it('cambiar solo costoUnitario activa actualizarPrecio sin tocar identidad', () => {
    const plan = planCompraUpdate(existente, { costoUnitario: 950 });
    expect(plan.actualizarPrecio).toBe(true);
    expect(plan.identidadCambio).toBe(false);
  });

  it('sin cambios de costo ni identidad, no hay que tocar precios', () => {
    const plan = planCompraUpdate(existente, { cantidad: 8 });
    expect(plan.actualizarPrecio).toBe(false);
  });

  it('con fecha en el dto, la parsea; sin ella, conserva la existente', () => {
    const conFecha = planCompraUpdate(existente, { fecha: '2026-03-01' });
    expect(conFecha.fecha).toEqual(new Date('2026-03-01'));

    const sinFecha = planCompraUpdate(existente, {});
    expect(sinFecha.fecha).toBe(existente.fecha);
  });

  it('cambiar el estilo marca filaCambio y precios, pero no identidadCambio', () => {
    const plan = planCompraUpdate(
      { ...existente, estilo: 'Café' },
      { estilo: 'Gris' },
    );
    expect(plan.estilo).toBe('Gris');
    expect(plan.filaCambio).toBe(true);
    expect(plan.identidadCambio).toBe(false);
    expect(plan.actualizarPrecio).toBe(true);
  });

  it('el estilo se compara sin mayusculas ni espacios', () => {
    const plan = planCompraUpdate(
      { ...existente, estilo: 'café' },
      { estilo: 'Café ' },
    );
    expect(plan.filaCambio).toBe(false);
    expect(plan.estilo).toBe('Café');
  });

  it('sin estilo en el dto conserva el existente', () => {
    const plan = planCompraUpdate({ ...existente, estilo: 'Café' }, {});
    expect(plan.estilo).toBe('Café');
    expect(plan.filaCambio).toBe(false);
  });

  it('al editar, quitar el estilo se rechaza; un accesorio conserva el suyo', () => {
    expect(() => planCompraUpdate(existente, { estilo: '' })).toThrow(
      'Indica el estilo de la compra.',
    );
    expect(planCompraUpdate(existente, { categoria: 'Accesorio' }).estilo).toBe(
      'Negro',
    );
  });
});
