import { revisarFilaPrecio, FilaPrecioImport } from './importar-precios.util';

const fila = (extra: Partial<FilaPrecioImport> = {}): FilaPrecioImport => ({
  marca: 'Nike',
  modelo: 'Dunk Low',
  estilo: 'Panda',
  ...extra,
});

const actual = {
  costoUnitario: 97000,
  costoAdicional: 10000,
  precioPublico: 299000 as number | null,
  precioCierre: 250000 as number | null,
};

describe('revisarFilaPrecio', () => {
  it('sin fila actual → sin_compra', () => {
    const r = revisarFilaPrecio(3, fila({ precioPublico: 309000 }), null, true);
    expect(r).toEqual({
      indice: 3,
      estado: 'sin_compra',
      mensajes: ['Sin compra registrada: importa primero la compra.'],
      cambios: [],
      avisoCostoUnitario: null,
      noPublicado: false,
    });
  });

  it('precio público distinto → cambia', () => {
    const r = revisarFilaPrecio(
      0,
      fila({ precioPublico: 309000 }),
      actual,
      true,
    );
    expect(r.estado).toBe('cambia');
    expect(r.cambios).toEqual([
      { campo: 'precioPublico', antes: 299000, despues: 309000 },
    ]);
    expect(r.mensajes).toEqual([]);
  });

  it('campo vacío (null o undefined) no cuenta como cambio', () => {
    const r = revisarFilaPrecio(
      0,
      fila({
        precioPublico: null,
        precioCierre: undefined,
        costoAdicional: null,
      }),
      actual,
      true,
    );
    expect(r.estado).toBe('sin_cambios');
    expect(r.cambios).toEqual([]);
  });

  it('costo unitario distinto da aviso y no cambio', () => {
    const r = revisarFilaPrecio(
      0,
      fila({ costoUnitario: 94000 }),
      actual,
      true,
    );
    expect(r.avisoCostoUnitario).toEqual({ excel: 94000, app: 97000 });
    expect(r.cambios).toEqual([]);
    expect(r.estado).toBe('sin_cambios');
  });

  it('número negativo → error', () => {
    const r = revisarFilaPrecio(0, fila({ precioCierre: -5 }), actual, true);
    expect(r.estado).toBe('error');
    expect(r.mensajes.length).toBeGreaterThan(0);
    expect(r.cambios).toEqual([]);
  });

  it('número no entero o NaN → error', () => {
    expect(
      revisarFilaPrecio(0, fila({ costoAdicional: 10.5 }), actual, true).estado,
    ).toBe('error');
    expect(
      revisarFilaPrecio(0, fila({ precioPublico: NaN }), actual, true).estado,
    ).toBe('error');
  });

  it('publicado false y precio público cambia → noPublicado true', () => {
    const r = revisarFilaPrecio(
      0,
      fila({ precioPublico: 309000 }),
      actual,
      false,
    );
    expect(r.noPublicado).toBe(true);
  });

  it('publicado false y público no cambia → noPublicado false', () => {
    const r = revisarFilaPrecio(
      0,
      fila({ precioCierre: 260000 }),
      actual,
      false,
    );
    expect(r.estado).toBe('cambia');
    expect(r.noPublicado).toBe(false);
  });

  it('precio antes null se reporta como null', () => {
    const r = revisarFilaPrecio(
      0,
      fila({ precioPublico: 100 }),
      { ...actual, precioPublico: null },
      true,
    );
    expect(r.cambios).toEqual([
      { campo: 'precioPublico', antes: null, despues: 100 },
    ]);
  });
});
