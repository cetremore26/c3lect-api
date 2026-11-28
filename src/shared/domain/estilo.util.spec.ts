import { mismoEstilo, normalizarEstilo } from './estilo.util';

describe('normalizarEstilo', () => {
  it('recorta espacios sobrantes y conserva el texto tal como se escribio', () => {
    expect(normalizarEstilo('  Black Gold ')).toBe('Black Gold');
  });

  it('devuelve cadena vacia para null o undefined', () => {
    expect(normalizarEstilo(null)).toBe('');
    expect(normalizarEstilo(undefined)).toBe('');
  });
});

describe('mismoEstilo', () => {
  it('compara sin distinguir mayusculas/minusculas ni espacios sobrantes', () => {
    expect(mismoEstilo('black gold ', 'Black Gold')).toBe(true);
  });

  it('trata vacio, null y undefined como el mismo estilo', () => {
    expect(mismoEstilo('', null)).toBe(true);
    expect(mismoEstilo(undefined, '   ')).toBe(true);
  });

  it('distingue estilos con texto distinto', () => {
    expect(mismoEstilo('Black & Gold', 'Black Gold')).toBe(false);
  });
});
