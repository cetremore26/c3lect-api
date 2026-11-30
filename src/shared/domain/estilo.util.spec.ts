import {
  claveModelo,
  mismoEstilo,
  mismoModelo,
  normalizarEstilo,
} from './estilo.util';

describe('normalizarEstilo', () => {
  it('recorta espacios sobrantes y conserva el texto tal como se escribio', () => {
    expect(normalizarEstilo('  Black Gold ')).toBe('Black Gold');
  });

  it('devuelve cadena vacia para null o undefined', () => {
    expect(normalizarEstilo(null)).toBe('');
    expect(normalizarEstilo(undefined)).toBe('');
  });

  it('"N/A" no es un estilo: se trata como vacio, con cualquier mayuscula y espacios', () => {
    expect(normalizarEstilo('N/A')).toBe('');
    expect(normalizarEstilo(' n/a ')).toBe('');
    expect(normalizarEstilo('N/A Dulce')).toBe('N/A Dulce');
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

describe('claveModelo / mismoModelo', () => {
  it('compara el modelo recortado y sin distinguir mayusculas', () => {
    expect(claveModelo(' Curren 8291 ')).toBe('curren 8291');
    expect(mismoModelo('9094 (Dama)', ' 9094 (dama)')).toBe(true);
    expect(mismoModelo('8291', '8292')).toBe(false);
    expect(mismoModelo(null, '')).toBe(true);
  });
});

describe('mismoEstilo con N/A', () => {
  it('N/A y vacio son lo mismo', () => {
    expect(mismoEstilo('N/A', '')).toBe(true);
    expect(mismoEstilo('n/a', null)).toBe(true);
  });
});
