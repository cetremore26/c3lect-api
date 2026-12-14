import { BusinessRuleViolation } from '../../../shared/domain/domain-error';
import {
  categoriaCanonica,
  CompraParaComparar,
  exigirLimiteImportacion,
  FilaCompraImport,
  revisarFilasCompra,
} from './importar-compras.util';

const fila = (extra: Partial<FilaCompraImport> = {}): FilaCompraImport => ({
  fecha: '2026-10-26',
  marca: 'Lattafa',
  modelo: 'Khamrah Waha 3.4 EDP U',
  estilo: 'Fresco',
  cantidad: 1,
  costoUnitario: 174000,
  categoria: 'Perfume',
  ...extra,
});

const existente: CompraParaComparar = {
  fecha: new Date('2026-10-26'),
  modelo: 'Khamrah Waha 3.4 EDP U',
  estilo: 'Fresco',
  cantidad: 1,
  costoUnitario: 174000,
};

describe('revisarFilasCompra', () => {
  it('marca nueva una fila válida sin coincidencias', () => {
    expect(revisarFilasCompra([fila()], [])).toEqual([
      { indice: 0, estado: 'nueva', mensajes: [] },
    ]);
  });

  it('marca repetida si coinciden fecha, modelo, estilo, cantidad y costo, sin distinguir mayúsculas ni espacios', () => {
    const r = revisarFilasCompra(
      [fila({ modelo: ' khamrah waha 3.4 edp u', estilo: 'fresco ' })],
      [existente],
    );
    expect(r[0].estado).toBe('repetida');
  });

  it('colapsa los espacios internos al comparar: una compra guardada con doble espacio sale repetida', () => {
    const r = revisarFilasCompra(
      [fila({ modelo: 'Khamrah Waha  3.4 EDP U', estilo: 'Fresco' })],
      [{ ...existente, modelo: 'Khamrah  Waha 3.4  EDP U' }],
    );
    expect(r[0].estado).toBe('repetida');
  });

  it('colapsa los espacios internos también al comparar lo pegado entre sí', () => {
    const r = revisarFilasCompra(
      [fila(), fila({ modelo: 'Khamrah  Waha 3.4 EDP U' })],
      [],
    );
    expect(r.map((x) => x.estado)).toEqual(['nueva', 'repetida_en_lo_pegado']);
  });

  it('no es repetida si cambia la cantidad o el costo', () => {
    const r = revisarFilasCompra(
      [fila({ cantidad: 2 }), fila({ costoUnitario: 1 })],
      [existente],
    );
    expect(r.map((x) => x.estado)).toEqual(['nueva', 'nueva']);
  });

  it('la segunda fila idéntica de lo pegado es repetida_en_lo_pegado', () => {
    const r = revisarFilasCompra([fila(), fila()], []);
    expect(r.map((x) => x.estado)).toEqual(['nueva', 'repetida_en_lo_pegado']);
  });

  it('una fila con error no cuenta para repetida_en_lo_pegado', () => {
    const r = revisarFilasCompra(
      [fila({ cantidad: 0 }), fila({ cantidad: 0 })],
      [],
    );
    expect(r.map((x) => x.estado)).toEqual(['error', 'error']);
    const s = revisarFilasCompra([fila({ marca: '' }), fila()], []);
    expect(s.map((x) => x.estado)).toEqual(['error', 'nueva']);
  });

  it('error sin estilo', () => {
    const r = revisarFilasCompra([fila({ estilo: ' ' })], []);
    expect(r[0].estado).toBe('error');
    expect(r[0].mensajes).toContain('Indica el estilo de la compra.');
  });

  it('error con categoría inválida', () => {
    const r = revisarFilasCompra([fila({ categoria: 'Gorra' })], []);
    expect(r[0].estado).toBe('error');
    expect(categoriaCanonica('perfume')).toBe('Perfume');
    expect(categoriaCanonica(' RELOJ ')).toBe('Reloj');
    expect(categoriaCanonica('Gorra')).toBeNull();
  });

  it('error con fecha inválida, cantidad 0 o costo negativo', () => {
    const r = revisarFilasCompra(
      [
        fila({ fecha: '2026-13-40' }),
        fila({ cantidad: 0 }),
        fila({ costoUnitario: -1 }),
      ],
      [],
    );
    expect(r.map((x) => x.estado)).toEqual(['error', 'error', 'error']);
  });

  it('error si falta marca o modelo', () => {
    const r = revisarFilasCompra(
      [fila({ marca: ' ' }), fila({ modelo: '' })],
      [],
    );
    expect(r.map((x) => x.estado)).toEqual(['error', 'error']);
  });
});

describe('exigirLimiteImportacion', () => {
  it('rechaza 0 y más de 200 filas', () => {
    expect(() => exigirLimiteImportacion(201)).toThrow(BusinessRuleViolation);
    expect(() => exigirLimiteImportacion(0)).toThrow(BusinessRuleViolation);
    expect(() => exigirLimiteImportacion(200)).not.toThrow();
  });
});
