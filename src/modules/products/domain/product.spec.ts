import {
  exigirEstiloDeProducto,
  ocultoPorAdminTrasCambio,
  renombreDeEstilo,
} from './product';

describe('ocultoPorAdminTrasCambio', () => {
  it('deshabilitar a mano lo marca oculto', () =>
    expect(
      ocultoPorAdminTrasCambio({ disponible: true }, { disponible: false }),
    ).toBe(true));

  it('habilitar a mano lo desmarca', () =>
    expect(
      ocultoPorAdminTrasCambio({ disponible: false }, { disponible: true }),
    ).toBe(false));

  it('no cambia ocultoPorAdmin si disponible no cambia', () => {
    expect(
      ocultoPorAdminTrasCambio({ disponible: false }, { disponible: false }),
    ).toBeUndefined();
    expect(ocultoPorAdminTrasCambio({ disponible: true }, {})).toBeUndefined();
  });
});

describe('renombreDeEstilo', () => {
  it('devuelve el anterior y el nuevo, recortados, si cambia', () => {
    expect(renombreDeEstilo({ estilo: 'Brown' }, { estilo: ' Café ' })).toEqual(
      {
        anterior: 'Brown',
        nuevo: 'Café',
      },
    );
  });

  it('un cambio solo de mayúsculas también es renombre', () => {
    expect(
      renombreDeEstilo({ estilo: 'black gold' }, { estilo: 'Black Gold' }),
    ).toEqual({ anterior: 'black gold', nuevo: 'Black Gold' });
  });

  it('sin estilo en los cambios, igual con espacios, o sin estilo previo: no hay renombre', () => {
    expect(renombreDeEstilo({ estilo: 'Café' }, {})).toBeNull();
    expect(
      renombreDeEstilo({ estilo: 'Café' }, { estilo: 'Café ' }),
    ).toBeNull();
    expect(renombreDeEstilo({ estilo: '' }, { estilo: 'Café' })).toBeNull();
  });

  it('no deja una variante con estilo sin estilo', () => {
    expect(() => renombreDeEstilo({ estilo: 'Café' }, { estilo: ' ' })).toThrow(
      'Indica el estilo del producto',
    );
    expect(() => renombreDeEstilo({ estilo: '' }, { estilo: '' })).toThrow(
      'Indica el estilo del producto',
    );
  });
});

describe('exigirEstiloDeProducto', () => {
  it('todo producto lleva estilo, también los accesorios', () => {
    expect(() => exigirEstiloDeProducto(' ')).toThrow(
      'Indica el estilo del producto',
    );
    expect(() => exigirEstiloDeProducto('Negro')).not.toThrow();
    expect(() => exigirEstiloDeProducto('N/A')).toThrow(
      'Indica el estilo del producto',
    );
  });
});
