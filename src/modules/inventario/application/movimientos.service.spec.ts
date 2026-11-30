import { Logger } from '@nestjs/common';
import { BusinessRuleViolation } from '../../../shared/domain/domain-error';
import { mismoEstilo } from '../../../shared/domain/estilo.util';
import { fakeEventBus } from '../../../shared/testing/fakes';
import {
  MercanciaIngresada,
  SalidaPorPedidoRegistrada,
  StockAgotado,
  StockRepuesto,
} from '../domain/inventario-events';
import { MovimientosService } from './movimientos.service';
import type { IngresoData } from './ports/inventario-repository.port';

// Reemplaza a los specs que mockeaban el TransactionClient en los
// repositorios de orders, ventas y compras: las reglas de stock ahora viven
// aquí y se prueban contra un repositorio en memoria.
const submariner = {
  id: 'inv-1',
  marca: 'Rolex',
  modelo: 'Submariner',
  stock: 5,
  costoUnitario: 600,
  categoria: 'Reloj',
  estilo: '',
  createdAt: new Date(),
  updatedAt: new Date(),
};

type Fila = typeof submariner;

function makeService(item: Fila | null = submariner) {
  const repo = {
    findAll: jest.fn(),
    findStockPublico: jest.fn(),
    // Como el repositorio real: solo la fila del estilo pedido.
    findByModeloEstilo: jest.fn((_modelo: string, estilo: string) =>
      Promise.resolve(item && mismoEstilo(item.estilo, estilo) ? item : null),
    ),
    filasDelModelo: jest.fn().mockResolvedValue(item ? [item] : []),
    descontar: jest.fn().mockResolvedValue(3),
    incrementar: jest.fn().mockResolvedValue(7),
    ajustarStockPorModelo: jest.fn(),
    registrarIngreso: jest.fn(),
    corregirPorModelo: jest.fn(),
    asignarEstilo: jest.fn(),
    borrar: jest.fn(),
    applySeed: jest.fn(),
  };
  const events = fakeEventBus();
  const service = new MovimientosService(repo, events);
  return { service, repo, events };
}

const pedido = {
  orderId: 'order-1',
  cliente: 'Cliente Test',
  celular: '3000000000',
  lineas: [
    {
      productId: 'prod-1',
      nombre: 'Rolex Submariner',
      marca: 'Rolex',
      modelo: 'Submariner',
      estilo: null,
      cantidad: 2,
      precioUnitario: 1000,
    },
  ],
};

describe('MovimientosService.salidaPorPedido', () => {
  it('descuenta stock atomicamente buscando por modelo con fallback al nombre legado', async () => {
    const { service, repo } = makeService();

    await service.salidaPorPedido(pedido);

    expect(repo.filasDelModelo).toHaveBeenCalledWith(
      'Submariner',
      'Rolex Submariner',
    );
    expect(repo.descontar).toHaveBeenCalledWith('inv-1', 2);
  });

  it('publica la salida con el costo unitario para que ventas la registre', async () => {
    const { service, events } = makeService();

    await service.salidaPorPedido(pedido);

    expect(events.of(SalidaPorPedidoRegistrada)[0].salida).toEqual({
      orderId: 'order-1',
      cliente: 'Cliente Test',
      celular: '3000000000',
      lineas: [
        {
          marca: 'Rolex',
          modelo: 'Submariner',
          estilo: null,
          cantidad: 2,
          precioUnitario: 1000,
          costoUnitario: 600,
        },
      ],
    });
  });

  it('si el stock ya no alcanza, lanza y no publica la salida (la confirmacion se revierte)', async () => {
    const { service, repo, events } = makeService();
    repo.descontar.mockResolvedValue(null);

    await expect(service.salidaPorPedido(pedido)).rejects.toThrow(
      new BusinessRuleViolation(
        'Stock insuficiente para "Rolex Submariner" (disponible: 5, solicitado: 2).',
      ),
    );
    expect(events.of(SalidaPorPedidoRegistrada)).toHaveLength(0);
  });

  it('cuando el stock llega a cero, avisa StockAgotado con el nombre exacto del producto', async () => {
    const { service, repo, events } = makeService();
    repo.descontar.mockResolvedValue(0);

    await service.salidaPorPedido(pedido);

    expect(events.of(StockAgotado)[0].ref).toEqual({
      marca: 'Rolex',
      modelo: 'Submariner',
      estilo: null,
      nombreProducto: 'Rolex Submariner',
    });
  });

  it('una linea con estilo en blanco se publica con estilo null', async () => {
    const { service, events } = makeService();

    await service.salidaPorPedido({
      ...pedido,
      lineas: [{ ...pedido.lineas[0], estilo: '   ' }],
    });

    expect(
      events.of(SalidaPorPedidoRegistrada)[0].salida.lineas[0].estilo,
    ).toBeNull();
  });

  it('las lineas no rastreadas en inventario no mueven stock ni generan venta', async () => {
    const { service, repo, events } = makeService(null);

    await service.salidaPorPedido(pedido);

    expect(repo.descontar).not.toHaveBeenCalled();
    expect(events.publish).not.toHaveBeenCalled();
  });
});

describe('MovimientosService.revertirSalidaPorPedido', () => {
  it('sin fila de inventario no repone y deja un warn con marca, modelo y cantidad', async () => {
    const { service, repo } = makeService(null);
    const warn = jest
      .spyOn(Logger.prototype, 'warn')
      .mockImplementation(() => undefined);
    await service.revertirSalidaPorPedido([
      { marca: 'Rolex', modelo: 'Submariner', estilo: null, cantidad: 2 },
    ]);
    expect(repo.incrementar).not.toHaveBeenCalled();
    expect(warn).toHaveBeenCalledTimes(1);
    const msg = String(warn.mock.calls[0][0]);
    expect(msg).toContain('Rolex');
    expect(msg).toContain('Submariner');
    expect(msg).toContain('2');
    warn.mockRestore();
  });

  it('revertirSalidaPorPedido repone por modelo con fallback "Marca Modelo" e incremento por id', async () => {
    const { service, repo, events } = makeService();
    await service.revertirSalidaPorPedido([
      { marca: 'Rolex', modelo: 'Submariner', estilo: null, cantidad: 2 },
    ]);
    expect(repo.filasDelModelo).toHaveBeenCalledWith(
      'Submariner',
      'Rolex Submariner',
    );
    expect(repo.incrementar).toHaveBeenCalledWith('inv-1', 2);
    expect(events.of(StockRepuesto)[0].ref).toEqual({
      marca: 'Rolex',
      modelo: 'Submariner',
      estilo: null,
      nombreProducto: null,
    });
  });
});

describe('MovimientosService ventas manuales', () => {
  const ref = { marca: 'Rolex', modelo: 'Submariner', estilo: 'Negro' };
  const negro = { ...submariner, estilo: 'Negro' };

  it('una venta manual descuenta 1 unidad del modelo', async () => {
    const { service, repo } = makeService(negro);

    await service.salidaPorVentaManual(ref);

    expect(repo.descontar).toHaveBeenCalledWith('inv-1', 1);
  });

  it('sin stock, la venta manual se rechaza con el nombre "marca modelo"', async () => {
    const { service, repo } = makeService(negro);
    repo.descontar.mockResolvedValue(null);

    await expect(service.salidaPorVentaManual(ref)).rejects.toThrow(
      'Stock insuficiente para "Rolex Submariner".',
    );
  });

  it('si el modelo no esta rastreado, no toca stock ni lanza', async () => {
    const { service, repo } = makeService(null);

    await expect(service.salidaPorVentaManual(ref)).resolves.toBeUndefined();
    expect(repo.descontar).not.toHaveBeenCalled();
  });

  it('si queda stock, no cambia la disponibilidad del catalogo', async () => {
    const { service, events } = makeService(negro);

    await service.salidaPorVentaManual(ref);

    expect(events.publish).not.toHaveBeenCalled();
  });

  it('al borrar la venta devuelve la unidad y, con stock positivo, avisa StockRepuesto', async () => {
    const { service, repo, events } = makeService(negro);

    await service.revertirVentaManual(ref);

    expect(repo.incrementar).toHaveBeenCalledWith('inv-1', 1);
    expect(events.of(StockRepuesto)[0].ref).toEqual({
      ...ref,
      nombreProducto: null,
    });
  });

  it('revertirVentaManual busca sin distinguir mayúsculas e incrementa por id', async () => {
    const { service, repo, events } = makeService(negro);
    await service.revertirVentaManual({
      marca: 'Rolex',
      modelo: 'submariner',
      estilo: 'negro',
    });
    expect(repo.filasDelModelo).toHaveBeenCalledWith(
      'submariner',
      'submariner',
    );
    expect(repo.incrementar).toHaveBeenCalledWith('inv-1', 1);
    expect(repo.ajustarStockPorModelo).not.toHaveBeenCalled();
    expect(events.of(StockRepuesto)).toHaveLength(1);
  });

  it('si el modelo no esta en inventario, no intenta re-habilitar nada', async () => {
    const { service, events } = makeService(null);

    await service.revertirVentaManual(ref);

    expect(events.publish).not.toHaveBeenCalled();
  });
});

describe('MovimientosService compras', () => {
  const compra = {
    marca: 'Rolex',
    modelo: 'Submariner',
    cantidad: 5,
    costoUnitario: 900,
    categoria: 'Reloj',
    estilo: 'Negro',
  };
  const negro = { ...submariner, estilo: 'Negro' };

  it('una compra suma stock y avisa al catalogo con el stock resultante', async () => {
    const { service, repo, events } = makeService(negro);

    await service.ingresoPorCompra(compra);

    expect(repo.registrarIngreso).toHaveBeenCalledWith(compra);
    expect(events.of(MercanciaIngresada)[0].ingreso).toEqual({
      marca: 'Rolex',
      modelo: 'Submariner',
      estilo: 'Negro',
      categoria: 'Reloj',
      stock: 5,
      renombradoDesde: null,
    });
  });

  it('corregir la cantidad sin cambiar el modelo ajusta el stock por la diferencia', async () => {
    const { service, repo } = makeService();

    await service.correccionDeCompra({
      anterior: {
        marca: 'Rolex',
        modelo: 'Submariner',
        estilo: '',
        cantidad: 5,
      },
      nueva: { ...compra, cantidad: 8 },
      filaCambio: false,
      identidadCambio: false,
    });

    expect(repo.corregirPorModelo).toHaveBeenCalledWith('Submariner', 'Negro', {
      marca: 'Rolex',
      deltaStock: 3,
      costoUnitario: 900,
      categoria: 'Reloj',
    });
    expect(repo.registrarIngreso).not.toHaveBeenCalled();
  });

  it('cambiar el modelo descuenta del viejo, suma al nuevo y avisa el renombre', async () => {
    const viejo = { ...negro, stock: 5 };
    const { service, repo, events, filas } = makeServiceEnMemoria([viejo]);

    await service.correccionDeCompra({
      anterior: {
        marca: 'Rolex',
        modelo: 'Submariner',
        estilo: 'Negro',
        cantidad: 5,
      },
      nueva: { ...compra, modelo: 'Daytona', cantidad: 2 },
      filaCambio: true,
      identidadCambio: true,
    });

    expect(repo.ajustarStockPorModelo).toHaveBeenCalledWith(
      'Submariner',
      'Negro',
      -5,
    );
    expect(repo.registrarIngreso).toHaveBeenCalledWith(
      expect.objectContaining({ modelo: 'Daytona', cantidad: 2 }),
    );
    expect(filas.map((f) => [f.modelo, f.stock])).toEqual([
      ['Submariner', 0],
      ['Daytona', 2],
    ]);
    expect(events.of(MercanciaIngresada)[0].ingreso.renombradoDesde).toEqual({
      marca: 'Rolex',
      modelo: 'Submariner',
    });
    // Los productos del modelo viejo se renombran al nuevo, que sí tiene
    // stock: agotarlos los dejaría deshabilitados con el nombre nuevo.
    expect(events.of(StockAgotado)).toHaveLength(0);
  });

  it('cambiar el modelo de un modelo que ya no está en inventario solo ingresa en el nuevo', async () => {
    const { service, filas } = makeServiceEnMemoria([]);

    await service.correccionDeCompra({
      anterior: {
        marca: 'Rolex',
        modelo: 'Submariner',
        estilo: '',
        cantidad: 5,
      },
      nueva: { ...compra, modelo: 'Daytona', cantidad: 2 },
      filaCambio: true,
      identidadCambio: true,
    });

    expect(filas.map((f) => [f.modelo, f.estilo, f.stock])).toEqual([
      ['Daytona', 'Negro', 2],
    ]);
  });
});

// Modelo desglosado por estilo: un repositorio en memoria con varias filas
// del mismo modelo, para ver que solo se mueve la fila del estilo.
function fila(estilo: string, stock: number): Fila {
  return {
    ...submariner,
    id: `inv-${estilo || 'sin-estilo'}`,
    marca: 'Curren',
    modelo: '8365',
    estilo,
    stock,
  };
}

function makeServiceConFilas(filas: Fila[]) {
  const ctx = makeService();
  const porId = (id: string) => filas.find((f) => f.id === id)!;
  ctx.repo.filasDelModelo.mockResolvedValue(filas);
  ctx.repo.descontar.mockImplementation((id: string, cantidad: number) => {
    const f = porId(id);
    if (f.stock < cantidad) return Promise.resolve(null);
    f.stock -= cantidad;
    return Promise.resolve(f.stock);
  });
  ctx.repo.incrementar.mockImplementation((id: string, cantidad: number) => {
    const f = porId(id);
    f.stock += cantidad;
    return Promise.resolve(f.stock);
  });
  return ctx;
}

const curren = { marca: 'Curren', modelo: '8365' };

describe('MovimientosService por estilo', () => {
  it('venta de la última unidad de un estilo publica StockAgotado solo con ese estilo', async () => {
    const gold = fila('Black Gold', 1);
    const silver = fila('Black Silver', 1);
    const { service, events } = makeServiceConFilas([gold, silver]);

    await service.salidaPorVentaManual({ ...curren, estilo: 'Black Gold' });

    expect(events.of(StockAgotado)).toHaveLength(1);
    expect(events.of(StockAgotado)[0].ref.estilo).toBe('Black Gold');
    expect(gold.stock).toBe(0);
    expect(silver.stock).toBe(1);
  });

  it('venta manual de un modelo con stock sin estilo (dato legado) se rechaza y no descuenta', async () => {
    const { service, repo } = makeServiceConFilas([fila('', 1)]);

    await expect(
      service.salidaPorVentaManual({ ...curren, estilo: 'Negro' }),
    ).rejects.toThrow(
      new BusinessRuleViolation(
        'Curren 8365 tiene stock sin estilo en inventario: corrige su estilo antes de venderlo.',
      ),
    );
    expect(repo.descontar).not.toHaveBeenCalled();
  });

  it('pedido que sale de una fila legada sin estilo registra la venta sin estilo', async () => {
    const { service, events } = makeServiceConFilas([fila('', 3)]);

    await service.salidaPorPedido({
      ...pedido,
      lineas: [
        {
          ...pedido.lineas[0],
          nombre: 'Curren 8365',
          ...curren,
          estilo: 'Negro',
          cantidad: 1,
        },
      ],
    });

    expect(
      events.of(SalidaPorPedidoRegistrada)[0].salida.lineas[0].estilo,
    ).toBeNull();
  });

  it('pedido guarda la marca y el modelo como los escribe la fila de inventario', async () => {
    const gold = { ...fila('Black Gold', 3), marca: 'Curren', modelo: '8365' };
    const { service, events } = makeServiceConFilas([gold]);

    await service.salidaPorPedido({
      ...pedido,
      lineas: [
        {
          ...pedido.lineas[0],
          nombre: 'CURREN 8365',
          marca: 'CURREN',
          modelo: '8365 ',
          estilo: 'Black Gold',
          cantidad: 1,
        },
      ],
    });

    expect(
      events.of(SalidaPorPedidoRegistrada)[0].salida.lineas[0],
    ).toMatchObject({
      marca: 'Curren',
      modelo: '8365',
      estilo: 'Black Gold',
    });
  });

  it('pedido de una fila sin marca conserva la marca del producto', async () => {
    const sinMarca = {
      ...fila('Black Gold', 3),
      marca: null as unknown as string,
    };
    const { service, events } = makeServiceConFilas([sinMarca]);

    await service.salidaPorPedido({
      ...pedido,
      lineas: [
        { ...pedido.lineas[0], ...curren, estilo: 'Black Gold', cantidad: 1 },
      ],
    });

    expect(events.of(SalidaPorPedidoRegistrada)[0].salida.lineas[0].marca).toBe(
      'Curren',
    );
  });

  it('pedido guarda el estilo como lo escribe la fila de inventario', async () => {
    const { service, events } = makeServiceConFilas([fila('Black Gold', 3)]);

    await service.salidaPorPedido({
      ...pedido,
      lineas: [
        {
          ...pedido.lineas[0],
          nombre: 'Curren 8365',
          ...curren,
          estilo: 'black gold ',
          cantidad: 1,
        },
      ],
    });

    expect(
      events.of(SalidaPorPedidoRegistrada)[0].salida.lineas[0].estilo,
    ).toBe('Black Gold');
  });

  it('venta sin estilo en modelo desglosado lanza "Indica el estilo de Curren 8365." y no descuenta', async () => {
    const { service, repo } = makeServiceConFilas([
      fila('Black Gold', 1),
      fila('Black Silver', 1),
    ]);

    await expect(
      service.salidaPorVentaManual({ ...curren, estilo: null }),
    ).rejects.toThrow(
      new BusinessRuleViolation('Indica el estilo de Curren 8365.'),
    );
    expect(repo.descontar).not.toHaveBeenCalled();
  });

  it('borrar venta repone su estilo y publica StockRepuesto con ese estilo', async () => {
    const gold = fila('Black Gold', 0);
    const silver = fila('Black Silver', 1);
    const { service, repo, events } = makeServiceConFilas([gold, silver]);

    await service.revertirVentaManual({ ...curren, estilo: 'black gold' });

    expect(repo.incrementar).toHaveBeenCalledWith(gold.id, 1);
    expect(gold.stock).toBe(1);
    expect(silver.stock).toBe(1);
    expect(events.of(StockRepuesto)[0].ref).toEqual({
      ...curren,
      estilo: 'Black Gold',
      nombreProducto: null,
    });
  });

  it('cancelar pedido viejo (estilo null) en modelo desglosado no lanza y registra warning', async () => {
    const { service, repo, events } = makeServiceConFilas([
      fila('Black Gold', 0),
      fila('Black Silver', 1),
    ]);
    const warn = jest
      .spyOn(Logger.prototype, 'warn')
      .mockImplementation(() => undefined);

    await expect(
      service.revertirSalidaPorPedido([
        { ...curren, estilo: null, cantidad: 1 },
      ]),
    ).resolves.toBeUndefined();

    expect(repo.incrementar).not.toHaveBeenCalled();
    expect(events.publish).not.toHaveBeenCalled();
    expect(warn).toHaveBeenCalledTimes(1);
    expect(String(warn.mock.calls[0][0])).toContain('Curren 8365');
    expect(String(warn.mock.calls[0][0])).toContain('estilo=null');
    warn.mockRestore();
  });

  it('pedido confirmado descuenta el estilo de cada línea e incluye estilo en SalidaPorPedidoRegistrada', async () => {
    const gold = fila('Black Gold', 3);
    const silver = fila('Black Silver', 3);
    const { service, repo, events } = makeServiceConFilas([gold, silver]);
    const linea = {
      productId: 'p',
      nombre: 'Curren 8365',
      ...curren,
      precioUnitario: 200000,
    };

    await service.salidaPorPedido({
      orderId: 'order-2',
      cliente: 'Cliente Test',
      celular: null,
      lineas: [
        { ...linea, estilo: 'Black Gold', cantidad: 1 },
        { ...linea, estilo: 'Black Silver', cantidad: 2 },
      ],
    });

    expect(repo.descontar).toHaveBeenCalledWith(gold.id, 1);
    expect(repo.descontar).toHaveBeenCalledWith(silver.id, 2);
    expect(gold.stock).toBe(2);
    expect(silver.stock).toBe(1);
    expect(
      events
        .of(SalidaPorPedidoRegistrada)[0]
        .salida.lineas.map((l) => [l.estilo, l.cantidad]),
    ).toEqual([
      ['Black Gold', 1],
      ['Black Silver', 2],
    ]);
  });

  it('corrección de compra con cambio de estilo saca de la fila anterior e ingresa en la nueva', async () => {
    const { service, repo, events, filas } = makeServiceEnMemoria([
      fila('Black Gold', 3),
      fila('Black Silver', 0),
    ]);
    const nueva = {
      ...curren,
      estilo: 'Black Silver',
      cantidad: 2,
      costoUnitario: 90000,
      categoria: 'Reloj',
    };

    await service.correccionDeCompra({
      anterior: { ...curren, estilo: 'Black Gold', cantidad: 2 },
      nueva,
      filaCambio: true,
      identidadCambio: false,
    });

    expect(repo.ajustarStockPorModelo).toHaveBeenCalledWith(
      '8365',
      'Black Gold',
      -2,
    );
    expect(repo.registrarIngreso).toHaveBeenCalledWith(nueva);
    expect(repo.corregirPorModelo).not.toHaveBeenCalled();
    expect(filas.map((f) => [f.estilo, f.stock])).toEqual([
      ['Black Gold', 1],
      ['Black Silver', 2],
    ]);
    expect(events.of(MercanciaIngresada)[0].ingreso).toEqual({
      ...curren,
      estilo: 'Black Silver',
      categoria: 'Reloj',
      stock: 2,
      renombradoDesde: null,
    });
    expect(events.of(StockAgotado)).toHaveLength(0);
  });

  it('venta con un estilo que no tiene fila en un modelo desglosado explica que no hay stock de ese estilo', async () => {
    const { service, repo } = makeServiceConFilas([
      fila('Black Gold', 1),
      fila('Black Silver', 1),
    ]);

    await expect(
      service.salidaPorVentaManual({ ...curren, estilo: ' Rojo ' }),
    ).rejects.toThrow(
      new BusinessRuleViolation(
        'No hay stock registrado del estilo Rojo de Curren 8365.',
      ),
    );
    expect(repo.descontar).not.toHaveBeenCalled();
  });
});

// Repositorio en memoria con las mismas reglas que el de Prisma: el modelo se
// compara exacto (filasDelModelo, sin distinguir mayúsculas) y el estilo
// normalizado.
function makeServiceEnMemoria(filas: Fila[]) {
  const ctx = makeService();
  const { repo } = ctx;
  let seq = 0;
  const delEstilo = (modelo: string, estilo: string) =>
    filas.find((f) => f.modelo === modelo && mismoEstilo(f.estilo, estilo)) ??
    null;
  const porId = (id: string) => filas.find((f) => f.id === id)!;

  repo.findByModeloEstilo.mockImplementation((m: string, e: string) =>
    Promise.resolve(delEstilo(m, e)),
  );
  repo.filasDelModelo.mockImplementation((m: string) =>
    Promise.resolve(
      filas.filter((f) => f.modelo.toLowerCase() === m.toLowerCase()),
    ),
  );
  repo.incrementar.mockImplementation((id: string, cantidad: number) => {
    const f = porId(id);
    f.stock += cantidad;
    return Promise.resolve(f.stock);
  });
  repo.ajustarStockPorModelo.mockImplementation(
    (m: string, e: string, delta: number) => {
      const f = delEstilo(m, e);
      if (f) f.stock += delta;
      return Promise.resolve(f);
    },
  );
  repo.corregirPorModelo.mockImplementation(
    (
      m: string,
      e: string,
      d: { deltaStock: number; costoUnitario: number },
    ) => {
      const f = delEstilo(m, e);
      if (f) {
        f.stock += d.deltaStock;
        f.costoUnitario = d.costoUnitario;
      }
      return Promise.resolve(f);
    },
  );
  repo.registrarIngreso.mockImplementation((d: IngresoData) => {
    const f = delEstilo(d.modelo, d.estilo);
    if (f) f.stock += d.cantidad;
    else
      filas.push({
        ...submariner,
        id: `inv-nueva-${++seq}`,
        marca: d.marca ?? '',
        modelo: d.modelo,
        estilo: d.estilo.trim(),
        stock: d.cantidad,
      });
    return Promise.resolve();
  });
  repo.asignarEstilo.mockImplementation((id: string, estilo: string) => {
    porId(id).estilo = estilo;
    return Promise.resolve();
  });
  repo.borrar.mockImplementation((id: string) => {
    filas.splice(filas.indexOf(porId(id)), 1);
    return Promise.resolve();
  });
  return { ...ctx, filas };
}

const compraCurren = (estilo: string, cantidad: number) => ({
  ...curren,
  estilo,
  cantidad,
  costoUnitario: 90000,
  categoria: 'Reloj',
});

describe('MovimientosService corrección de una compra anterior al desglose', () => {
  const mensaje =
    'Esta compra es anterior al desglose por estilo; su stock ya está repartido: no se puede cambiar su estilo ni su modelo.';

  it('cambiar el estilo de una compra sin estilo en un modelo desglosado se rechaza sin mover stock', async () => {
    const { service, repo, filas } = makeServiceEnMemoria([
      fila('Black Gold', 0),
      fila('Black Silver', 1),
    ]);

    await expect(
      service.correccionDeCompra({
        anterior: { ...curren, estilo: '', cantidad: 2 },
        nueva: compraCurren('Black Gold', 2),
        filaCambio: true,
        identidadCambio: false,
      }),
    ).rejects.toThrow(new BusinessRuleViolation(mensaje));
    expect(repo.registrarIngreso).not.toHaveBeenCalled();
    expect(filas.map((f) => [f.estilo, f.stock])).toEqual([
      ['Black Gold', 0],
      ['Black Silver', 1],
    ]);
  });

  it('cambiar el modelo de una compra sin estilo de un modelo desglosado también se rechaza', async () => {
    const { service, repo, filas } = makeServiceEnMemoria([
      fila('Black Gold', 0),
      fila('Black Silver', 1),
    ]);

    await expect(
      service.correccionDeCompra({
        anterior: { ...curren, estilo: '', cantidad: 2 },
        nueva: { ...compraCurren('Black Gold', 2), modelo: '8366' },
        filaCambio: true,
        identidadCambio: true,
      }),
    ).rejects.toThrow(new BusinessRuleViolation(mensaje));
    expect(repo.registrarIngreso).not.toHaveBeenCalled();
    expect(filas).toHaveLength(2);
  });

  it('corregir fecha, costo o cantidad sobre la misma fila sigue igual', async () => {
    const { service, repo } = makeServiceEnMemoria([
      fila('Black Gold', 0),
      fila('Black Silver', 1),
    ]);

    await expect(
      service.correccionDeCompra({
        anterior: { ...curren, estilo: '', cantidad: 2 },
        nueva: compraCurren('', 3),
        filaCambio: false,
        identidadCambio: false,
      }),
    ).resolves.toBeUndefined();
    expect(repo.corregirPorModelo).toHaveBeenCalledWith('8365', '', {
      marca: 'Curren',
      deltaStock: 1,
      costoUnitario: 90000,
      categoria: 'Reloj',
    });
  });
});

describe('MovimientosService corrección que deja la fila en 0', () => {
  it('con cambio de estilo, la fila anterior en 0 publica StockAgotado con su estilo', async () => {
    const { service, events } = makeServiceEnMemoria([
      fila('Black Gold', 2),
      fila('Black Silver', 0),
    ]);

    await service.correccionDeCompra({
      anterior: { ...curren, estilo: 'Black Gold', cantidad: 2 },
      nueva: compraCurren('Black Silver', 2),
      filaCambio: true,
      identidadCambio: false,
    });

    expect(events.of(StockAgotado).map((e) => e.ref)).toEqual([
      { ...curren, estilo: 'Black Gold', nombreProducto: null },
    ]);
  });

  it('sobre la misma fila, bajar la cantidad hasta 0 publica StockAgotado', async () => {
    const { service, events } = makeServiceEnMemoria([fila('Black Gold', 2)]);

    await service.correccionDeCompra({
      anterior: { ...curren, estilo: 'Black Gold', cantidad: 3 },
      nueva: compraCurren('Black Gold', 1),
      filaCambio: false,
      identidadCambio: false,
    });

    expect(events.of(StockAgotado).map((e) => e.ref)).toEqual([
      { ...curren, estilo: 'Black Gold', nombreProducto: null },
    ]);
  });

  it('si la fila conserva stock, no publica StockAgotado', async () => {
    const { service, events } = makeServiceEnMemoria([fila('Black Gold', 5)]);

    await service.correccionDeCompra({
      anterior: { ...curren, estilo: 'Black Gold', cantidad: 3 },
      nueva: compraCurren('Black Gold', 1),
      filaCambio: false,
      identidadCambio: false,
    });

    expect(events.of(StockAgotado)).toHaveLength(0);
  });
});

describe('MovimientosService estilo nuevo en un modelo con fila sin estilo', () => {
  it('con unidades sin estilo y sin estiloExistente, rechaza y no toca stock', async () => {
    const { service, filas, events } = makeServiceEnMemoria([fila('', 3)]);

    await expect(
      service.ingresoPorCompra(compraCurren('Black Gold', 1)),
    ).rejects.toThrow(
      new BusinessRuleViolation(
        'Curren 8365 tiene 3 unidades sin estilo: indica de qué estilo son antes de registrar un estilo nuevo.',
      ),
    );
    expect(filas.map((f) => [f.estilo, f.stock])).toEqual([['', 3]]);
    expect(events.publish).not.toHaveBeenCalled();
  });

  it('con estiloExistente distinto, renombra la fila sin estilo, crea la del estilo nuevo y repone el existente', async () => {
    const { service, filas, events } = makeServiceEnMemoria([fila('', 3)]);

    await service.ingresoPorCompra({
      ...compraCurren('Black Gold', 1),
      estiloExistente: ' Black Silver ',
    });

    expect(filas.map((f) => [f.estilo, f.stock])).toEqual([
      ['Black Silver', 3],
      ['Black Gold', 1],
    ]);
    expect(events.of(StockRepuesto).map((e) => e.ref)).toEqual([
      { ...curren, estilo: 'Black Silver', nombreProducto: null },
    ]);
    expect(events.of(MercanciaIngresada)[0].ingreso).toMatchObject({
      estilo: 'Black Gold',
      stock: 1,
    });
  });

  it('con estiloExistente igual al de la compra, la fila renombrada recibe la compra', async () => {
    const { service, filas, events } = makeServiceEnMemoria([fila('', 3)]);

    await service.ingresoPorCompra({
      ...compraCurren('Black Gold', 2),
      estiloExistente: 'black gold',
    });

    expect(filas.map((f) => [f.estilo, f.stock])).toEqual([['black gold', 5]]);
    expect(events.of(StockRepuesto)).toHaveLength(1);
    expect(events.of(MercanciaIngresada)[0].ingreso).toMatchObject({
      estilo: 'black gold',
      stock: 5,
    });
  });

  it('si ya existe una fila del estiloExistente, le suma las unidades sin estilo y borra la fila vacía', async () => {
    const { service, filas } = makeServiceEnMemoria([
      fila('', 3),
      fila('Black Silver', 1),
    ]);

    await service.ingresoPorCompra({
      ...compraCurren('Black Gold', 1),
      estiloExistente: 'black silver',
    });

    expect(filas.map((f) => [f.estilo, f.stock])).toEqual([
      ['Black Silver', 4],
      ['Black Gold', 1],
    ]);
  });

  it('con la fila sin estilo en 0, la borra y sigue como siempre', async () => {
    const { service, filas, events } = makeServiceEnMemoria([fila('', 0)]);

    await service.ingresoPorCompra(compraCurren('Black Gold', 1));

    expect(filas.map((f) => [f.estilo, f.stock])).toEqual([['Black Gold', 1]]);
    expect(events.of(StockRepuesto)).toHaveLength(0);
  });

  it('una compra sin estilo se rechaza aunque el modelo tenga una fila legada sin estilo', async () => {
    const { service, filas } = makeServiceEnMemoria([fila('', 3)]);

    await expect(service.ingresoPorCompra(compraCurren('', 2))).rejects.toThrow(
      new BusinessRuleViolation('Indica el estilo de Curren 8365.'),
    );
    expect(filas.map((f) => [f.estilo, f.stock])).toEqual([['', 3]]);
  });

  it('corregir una compra sin estilo a un estilo nuevo aplica la misma regla', async () => {
    const sinDato = makeServiceEnMemoria([fila('', 5)]);
    await expect(
      sinDato.service.correccionDeCompra({
        anterior: { ...curren, estilo: '', cantidad: 2 },
        nueva: compraCurren('Black Gold', 2),
        filaCambio: true,
        identidadCambio: false,
      }),
    ).rejects.toThrow(
      new BusinessRuleViolation(
        'Curren 8365 tiene 3 unidades sin estilo: indica de qué estilo son antes de registrar un estilo nuevo.',
      ),
    );

    const conDato = makeServiceEnMemoria([fila('', 5)]);
    await conDato.service.correccionDeCompra({
      anterior: { ...curren, estilo: '', cantidad: 2 },
      nueva: {
        ...compraCurren('Black Gold', 2),
        estiloExistente: 'Black Silver',
      },
      filaCambio: true,
      identidadCambio: false,
    });
    expect(conDato.filas.map((f) => [f.estilo, f.stock])).toEqual([
      ['Black Silver', 3],
      ['Black Gold', 2],
    ]);
  });
});

describe('MovimientosService ingreso sin estilo', () => {
  const mensaje = 'Indica el estilo de Curren 8365.';

  it('compra sin estilo de un modelo desglosado lanza "Indica el estilo de Curren 8365." y no ingresa nada', async () => {
    const { service, repo, filas, events } = makeServiceEnMemoria([
      fila('Black Gold', 1),
      fila('Black Silver', 1),
    ]);

    await expect(service.ingresoPorCompra(compraCurren('', 2))).rejects.toThrow(
      new BusinessRuleViolation(mensaje),
    );
    expect(repo.registrarIngreso).not.toHaveBeenCalled();
    expect(filas.map((f) => [f.estilo, f.stock])).toEqual([
      ['Black Gold', 1],
      ['Black Silver', 1],
    ]);
    expect(events.publish).not.toHaveBeenCalled();
  });

  it('corrección que quita el estilo en un modelo desglosado lanza y no mueve stock', async () => {
    const { service, repo, filas } = makeServiceEnMemoria([
      fila('Black Gold', 2),
      fila('Black Silver', 1),
    ]);

    await expect(
      service.correccionDeCompra({
        anterior: { ...curren, estilo: 'Black Gold', cantidad: 2 },
        nueva: compraCurren('', 2),
        filaCambio: true,
        identidadCambio: false,
      }),
    ).rejects.toThrow(new BusinessRuleViolation(mensaje));
    expect(repo.registrarIngreso).not.toHaveBeenCalled();
    expect(repo.ajustarStockPorModelo).not.toHaveBeenCalled();
    expect(filas.map((f) => [f.estilo, f.stock])).toEqual([
      ['Black Gold', 2],
      ['Black Silver', 1],
    ]);
  });

  it('inventario nunca crea ni suma a una fila sin estilo, aunque el modelo tenga una legada', async () => {
    const { service, filas } = makeServiceEnMemoria([
      fila('', 3),
      fila('Black Gold', 1),
    ]);

    await expect(
      service.ingresoPorCompra(compraCurren(' n/a ', 2)),
    ).rejects.toThrow(
      new BusinessRuleViolation('Indica el estilo de Curren 8365.'),
    );
    expect(filas.map((f) => [f.estilo, f.stock])).toEqual([
      ['', 3],
      ['Black Gold', 1],
    ]);
  });
});

describe('MovimientosService.renombrarEstilo', () => {
  const renombre = {
    modelo: '8291',
    nombre: 'Curren 8291',
    anterior: 'Brown',
    nuevo: 'Café',
  };

  it('renombra la fila del estilo anterior, buscando el modelo con el nombre legado', async () => {
    const brown = { ...fila('brown', 2), modelo: '8291' };
    const { service, repo } = makeServiceConFilas([brown]);

    await service.renombrarEstilo(renombre);

    expect(repo.filasDelModelo).toHaveBeenCalledWith('8291', 'Curren 8291');
    expect(repo.asignarEstilo).toHaveBeenCalledWith(brown.id, 'Café');
  });

  it('un cambio solo de mayúsculas renombra la misma fila', async () => {
    const gold = fila('black gold', 1);
    const { service, repo } = makeServiceConFilas([gold]);

    await service.renombrarEstilo({
      ...renombre,
      anterior: 'black gold',
      nuevo: 'Black Gold',
    });

    expect(repo.asignarEstilo).toHaveBeenCalledWith(gold.id, 'Black Gold');
  });

  it('sin fila del estilo anterior no hace nada', async () => {
    const { service, repo } = makeServiceConFilas([fila('Azul', 1)]);

    await service.renombrarEstilo(renombre);

    expect(repo.asignarEstilo).not.toHaveBeenCalled();
  });

  it('rechaza si el modelo ya tiene fila del estilo nuevo', async () => {
    const { service, repo } = makeServiceConFilas([
      fila('Brown', 1),
      fila('café', 2),
    ]);

    await expect(service.renombrarEstilo(renombre)).rejects.toBeInstanceOf(
      BusinessRuleViolation,
    );
    expect(repo.asignarEstilo).not.toHaveBeenCalled();
  });
});
