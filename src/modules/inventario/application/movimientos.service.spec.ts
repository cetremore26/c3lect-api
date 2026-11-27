import { Logger } from '@nestjs/common';
import { BusinessRuleViolation } from '../../../shared/domain/domain-error';
import { fakeEventBus } from '../../../shared/testing/fakes';
import {
  MercanciaIngresada,
  SalidaPorPedidoRegistrada,
  StockAgotado,
  StockRepuesto,
} from '../domain/inventario-events';
import { MovimientosService } from './movimientos.service';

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
    findByModeloEstilo: jest.fn().mockResolvedValue(item),
    filasDelModelo: jest.fn().mockResolvedValue(item ? [item] : []),
    descontar: jest.fn().mockResolvedValue(3),
    incrementar: jest.fn().mockResolvedValue(7),
    ajustarStockPorModelo: jest.fn(),
    registrarIngreso: jest.fn(),
    corregirPorModelo: jest.fn(),
    applySeed: jest.fn(),
    modelosDesglosados: jest.fn(),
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
  const ref = { marca: 'Rolex', modelo: 'Submariner', estilo: null };

  it('una venta manual descuenta 1 unidad del modelo', async () => {
    const { service, repo } = makeService();

    await service.salidaPorVentaManual(ref);

    expect(repo.descontar).toHaveBeenCalledWith('inv-1', 1);
  });

  it('sin stock, la venta manual se rechaza con el nombre "marca modelo"', async () => {
    const { service, repo } = makeService();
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
    const { service, events } = makeService();

    await service.salidaPorVentaManual(ref);

    expect(events.publish).not.toHaveBeenCalled();
  });

  it('al borrar la venta devuelve la unidad y, con stock positivo, avisa StockRepuesto', async () => {
    const { service, repo, events } = makeService();

    await service.revertirVentaManual(ref);

    expect(repo.incrementar).toHaveBeenCalledWith('inv-1', 1);
    expect(events.of(StockRepuesto)[0].ref).toEqual({
      ...ref,
      nombreProducto: null,
    });
  });

  it('revertirVentaManual busca sin distinguir mayúsculas e incrementa por id', async () => {
    const { service, repo, events } = makeService();
    await service.revertirVentaManual({
      marca: 'Rolex',
      modelo: 'submariner',
      estilo: null,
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
    estilo: '',
  };

  it('una compra suma stock y avisa al catalogo con el stock resultante', async () => {
    const { service, repo, events } = makeService();

    await service.ingresoPorCompra(compra);

    expect(repo.registrarIngreso).toHaveBeenCalledWith(compra);
    expect(events.of(MercanciaIngresada)[0].ingreso).toEqual({
      marca: 'Rolex',
      modelo: 'Submariner',
      estilo: null,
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

    expect(repo.corregirPorModelo).toHaveBeenCalledWith('Submariner', '', {
      marca: 'Rolex',
      deltaStock: 3,
      costoUnitario: 900,
      categoria: 'Reloj',
    });
    expect(repo.registrarIngreso).not.toHaveBeenCalled();
  });

  it('cambiar el modelo descuenta del viejo, suma al nuevo y avisa el renombre', async () => {
    const { service, repo, events } = makeService();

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

    expect(repo.ajustarStockPorModelo).toHaveBeenCalledWith(
      'Submariner',
      '',
      -5,
    );
    expect(repo.registrarIngreso).toHaveBeenCalledWith(
      expect.objectContaining({ modelo: 'Daytona', cantidad: 2 }),
    );
    expect(events.of(MercanciaIngresada)[0].ingreso.renombradoDesde).toEqual({
      marca: 'Rolex',
      modelo: 'Submariner',
    });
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

  it('venta con estilo sobre fila sin estilo agota con estilo null', async () => {
    const { service, events } = makeServiceConFilas([fila('', 1)]);

    await service.salidaPorVentaManual({ ...curren, estilo: 'Negro' });

    expect(events.of(StockAgotado)[0].ref).toEqual({
      ...curren,
      estilo: null,
      nombreProducto: null,
    });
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
    const { service, repo, events } = makeService(fila('Black Silver', 2));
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
    expect(repo.findByModeloEstilo).toHaveBeenCalledWith(
      '8365',
      'Black Silver',
    );
    expect(events.of(MercanciaIngresada)[0].ingreso).toEqual({
      ...curren,
      estilo: 'Black Silver',
      categoria: 'Reloj',
      stock: 2,
      renombradoDesde: null,
    });
  });
});
