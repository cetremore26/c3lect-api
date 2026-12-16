import {
  estadoFinalVenta,
  estadoVentaCanonico,
  FilaVentaImport,
  fuenteCanonica,
  revisarFilasVenta,
  VentaParaComparar,
} from './importar-ventas.util';

function fila(extra: Partial<FilaVentaImport> = {}): FilaVentaImport {
  return {
    fecha: '2026-12-13',
    cliente: 'James Toro',
    marca: 'Lattafa',
    modelo: 'Art Of Universe 3.4 EDP U',
    estilo: 'Cítrico',
    precioVenta: 233000,
    costoProducto: 127028,
    costoEnvio: 0,
    abono: 0,
    fuente: 'WhatsApp',
    estado: 'Pendiente',
    ...extra,
  };
}

let seq = 0;
function existente(extra: Partial<VentaParaComparar> = {}): VentaParaComparar {
  seq += 1;
  return {
    id: `v${seq}`,
    orderId: null,
    fecha: new Date('2026-12-13T00:00:00.000Z'),
    cliente: 'James Toro',
    modelo: 'Art Of Universe 3.4 EDP U',
    estilo: 'Cítrico',
    precioVenta: 233000,
    abono: 0,
    estado: 'Pendiente',
    createdAt: new Date(2026, 11, 13, 10, seq),
    ...extra,
  };
}

describe('fuenteCanonica', () => {
  it('normaliza, vacía y desconocida', () => {
    expect(fuenteCanonica('facebook')).toBe('Facebook');
    expect(fuenteCanonica(' uso personal ')).toBe('Uso Personal');
    expect(fuenteCanonica('')).toBeNull();
    expect(fuenteCanonica(null)).toBeNull();
    expect(fuenteCanonica('TikTok')).toBeUndefined();
  });
});

describe('estadoVentaCanonico / estadoFinalVenta', () => {
  it('canoniza sin distinguir mayúsculas', () => {
    expect(estadoVentaCanonico('pagado')).toBe('Pagado');
    expect(estadoVentaCanonico('Fiado')).toBeNull();
  });
  it('Pagado si el abono cubre el precio', () => {
    expect(estadoFinalVenta(233000, 233000, 'Abonado')).toBe('Pagado');
    expect(estadoFinalVenta(233000, 100, 'Abonado')).toBe('Abonado');
    expect(estadoFinalVenta(0, 0, 'Uso Personal')).toBe('Uso Personal');
  });
});

describe('revisarFilasVenta', () => {
  it('nueva sin existentes, Pendiente con abono 0', () => {
    const [r] = revisarFilasVenta([fila()], [], [127028]);
    expect(r.estado).toBe('nueva');
    expect(r.estadoFinal).toBe('Pendiente');
    expect(r.cambio).toBeNull();
    expect(r.costoProducto).toBe(127028);
  });

  it('repetida con existente igual (cliente, modelo y estilo con ruido)', () => {
    const [r] = revisarFilasVenta(
      [
        fila({
          cliente: 'james  toro ',
          modelo: 'Art  Of Universe 3.4 EDP U',
          estilo: 'cítrico',
        }),
      ],
      [existente()],
      [127028],
    );
    expect(r.estado).toBe('repetida');
    expect(r.cambio).toBeNull();
  });

  it('cambia_abono sube el abono y el estado', () => {
    const e = existente();
    const [r] = revisarFilasVenta(
      [fila({ abono: 233000, estado: 'Abonado' })],
      [e],
      [127028],
    );
    expect(r.estado).toBe('cambia_abono');
    expect(r.cambio).toEqual({
      ventaId: e.id,
      abonoAntes: 0,
      abonoDespues: 233000,
      estadoAntes: 'Pendiente',
      estadoDespues: 'Pagado',
    });
  });

  it('abono menor que el de la app: repetida con aviso', () => {
    const [r] = revisarFilasVenta(
      [fila({ abono: 50000, estado: 'Abonado' })],
      [existente({ abono: 100000, estado: 'Abonado' })],
      [127028],
    );
    expect(r.estado).toBe('repetida');
    expect(r.avisos).toContain(
      'En la app el abono es mayor (100.000); no se cambia.',
    );
  });

  it('venta de la tienda web no se cambia', () => {
    const [r] = revisarFilasVenta(
      [fila({ abono: 233000, estado: 'Abonado' })],
      [existente({ orderId: 'ord-1' })],
      [127028],
    );
    expect(r.estado).toBe('repetida');
    expect(r.cambio).toBeNull();
    expect(r.avisos).toContain(
      'Venta de la tienda web: no se cambia desde la importación.',
    );
  });

  it('desempate: dos filas contra dos existentes', () => {
    const rs = revisarFilasVenta(
      [
        fila({ abono: 279000, estado: 'Abonado', precioVenta: 279000 }),
        fila({ abono: 0, precioVenta: 279000 }),
      ],
      [existente({ precioVenta: 279000 }), existente({ precioVenta: 279000 })],
      [127028, 127028],
    );
    expect(rs[0].estado).toBe('cambia_abono');
    expect(rs[1].estado).toBe('repetida');
  });

  it('desempate: dos filas contra un solo existente', () => {
    const rs = revisarFilasVenta(
      [
        fila({ abono: 279000, estado: 'Abonado', precioVenta: 279000 }),
        fila({ abono: 0, precioVenta: 279000 }),
      ],
      [existente({ precioVenta: 279000 })],
      [127028, 127028],
    );
    expect(rs[1].estado).toBe('repetida');
    expect(rs[0].estado).toBe('repetida_en_lo_pegado');
  });

  it('dos filas iguales sin existentes: nueva y repetida_en_lo_pegado', () => {
    const rs = revisarFilasVenta([fila(), fila()], [], [127028, 127028]);
    expect(rs.map((r) => r.estado)).toEqual(['nueva', 'repetida_en_lo_pegado']);
  });

  it('filas con error no participan en el emparejamiento', () => {
    const rs = revisarFilasVenta(
      [fila({ estado: 'Fiado' }), fila()],
      [],
      [127028, 127028],
    );
    expect(rs.map((r) => r.estado)).toEqual(['error', 'nueva']);
  });

  describe('errores', () => {
    const uno = (f: Partial<FilaVentaImport>, costo: number | null = 127028) =>
      revisarFilasVenta([fila(f)], [], [costo])[0];

    it('fecha inválida', () => {
      expect(uno({ fecha: '2026-02-30' }).estado).toBe('error');
    });
    it('cliente vacío', () => {
      expect(uno({ cliente: '  ' }).estado).toBe('error');
    });
    it('estilo vacío o N/A', () => {
      expect(uno({ estilo: '' }).estado).toBe('error');
      expect(uno({ estilo: 'N/A' }).estado).toBe('error');
    });
    it('estado desconocido', () => {
      expect(uno({ estado: 'Fiado' }).estado).toBe('error');
    });
    it('fuente desconocida', () => {
      const r = uno({ fuente: 'TikTok' });
      expect(r.estado).toBe('error');
      expect(r.mensajes[0]).toMatch(/^Fuente desconocida/);
    });
    it('Uso Personal con precio', () => {
      const r = uno({ estado: 'Uso Personal', precioVenta: 1000 });
      expect(r.mensajes).toContain('Uso Personal va con precio 0.');
    });
    it('precio 0 fuera de Uso Personal', () => {
      const r = uno({ precioVenta: 0, estado: 'Pagado' });
      expect(r.mensajes).toContain('Precio 0 solo en Uso Personal.');
    });
    it('sin costo en la app ni en el Excel', () => {
      expect(uno({ costoProducto: null }, null).estado).toBe('error');
    });
  });

  describe('costo', () => {
    it('distinto: gana el de la app con aviso', () => {
      const [r] = revisarFilasVenta(
        [fila({ costoProducto: 135028 })],
        [],
        [127028],
      );
      expect(r.avisos).toContain(
        'Costo: Excel 135.028 · app 127.028; se usa el de la app.',
      );
      expect(r.costoProducto).toBe(127028);
    });
    it('sin costo en la app: se usa el del Excel', () => {
      const [r] = revisarFilasVenta(
        [fila({ costoProducto: 135028 })],
        [],
        [null],
      );
      expect(r.avisos).toContain('Sin costo en la app; se usa el del Excel.');
      expect(r.costoProducto).toBe(135028);
    });
  });

  it('nueva que queda Pagado por el abono avisa', () => {
    const [r] = revisarFilasVenta(
      [fila({ abono: 233000, estado: 'Abonado' })],
      [],
      [127028],
    );
    expect(r.estadoFinal).toBe('Pagado');
    expect(r.avisos).toContain(
      'Se guarda como Pagado: el abono cubre el precio.',
    );
  });

  describe('filas emparejadas no llevan avisos de costo ni de Pagado', () => {
    const cubierta = {
      abono: 233000,
      estado: 'Abonado',
      costoProducto: 135028,
    };

    it('repetida: sin avisos de costo', () => {
      const [r] = revisarFilasVenta(
        [fila({ costoProducto: 135028 })],
        [existente()],
        [127028],
      );
      expect(r.estado).toBe('repetida');
      expect(r.avisos).toEqual([]);
    });
    it('repetida con el costo faltando en la app: sin aviso', () => {
      const [r] = revisarFilasVenta([fila()], [existente()], [null]);
      expect(r.estado).toBe('repetida');
      expect(r.avisos).toEqual([]);
    });
    it('cambia_abono: sin avisos de costo ni de Pagado', () => {
      const [r] = revisarFilasVenta([fila(cubierta)], [existente()], [127028]);
      expect(r.estado).toBe('cambia_abono');
      expect(r.avisos).toEqual([]);
    });
    it('abono menor: solo el aviso del abono', () => {
      const [r] = revisarFilasVenta(
        [fila({ abono: 50000, estado: 'Abonado', costoProducto: 135028 })],
        [existente({ abono: 100000, estado: 'Abonado' })],
        [127028],
      );
      expect(r.avisos).toEqual([
        'En la app el abono es mayor (100.000); no se cambia.',
      ]);
    });
    it('tienda web: solo el aviso de la tienda', () => {
      const [r] = revisarFilasVenta(
        [fila(cubierta)],
        [existente({ orderId: 'ord-1' })],
        [127028],
      );
      expect(r.avisos).toEqual([
        'Venta de la tienda web: no se cambia desde la importación.',
      ]);
    });
    it('nueva y repetida_en_lo_pegado conservan sus avisos', () => {
      const rs = revisarFilasVenta(
        [fila({ costoProducto: 135028 }), fila({ costoProducto: 135028 })],
        [],
        [127028, 127028],
      );
      expect(rs.map((r) => r.estado)).toEqual([
        'nueva',
        'repetida_en_lo_pegado',
      ]);
      for (const r of rs) {
        expect(r.avisos).toContain(
          'Costo: Excel 135.028 · app 127.028; se usa el de la app.',
        );
      }
    });
  });

  describe('fuente Plataforma (tienda web)', () => {
    it('empareja con la venta web como repetida', () => {
      const [r] = revisarFilasVenta(
        [fila({ fuente: 'plataforma' })],
        [existente({ orderId: 'ord-1' })],
        [127028],
      );
      expect(r.estado).toBe('repetida');
      expect(r.mensajes).toEqual([]);
    });
    it('sin venta emparejada es error', () => {
      const [r] = revisarFilasVenta(
        [fila({ fuente: 'Plataforma' })],
        [],
        [127028],
      );
      expect(r.estado).toBe('error');
      expect(r.mensajes).toEqual([
        'Las ventas de la tienda web se registran solas.',
      ]);
      expect(r.cambio).toBeNull();
    });
    it('repetida_en_lo_pegado con Plataforma es error', () => {
      const rs = revisarFilasVenta(
        [fila({ fuente: 'Plataforma' }), fila({ fuente: 'Plataforma' })],
        [existente({ orderId: 'ord-1' })],
        [127028, 127028],
      );
      expect(rs.map((r) => r.estado)).toEqual(['repetida', 'error']);
    });
    it('una fuente desconocida sigue listando las válidas sin Plataforma', () => {
      const r = revisarFilasVenta([fila({ fuente: 'TikTok' })], [], [1])[0];
      expect(r.mensajes[0]).not.toMatch(/Plataforma/);
    });
  });
});
