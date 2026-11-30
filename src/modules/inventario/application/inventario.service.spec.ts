import { BusinessRuleViolation } from '../../../shared/domain/domain-error';
import { fakeEventBus, fakeUnitOfWork } from '../../../shared/testing/fakes';
import { InventarioRecalculado } from '../domain/inventario-events';
import { InventarioService } from './inventario.service';

function makeService() {
  const repository = {
    findAll: jest.fn().mockResolvedValue([]),
    findStockPublico: jest.fn(),
    applySeed: jest.fn(),
  };
  const compras = { listar: jest.fn() };
  const ventas = { modelosVendidos: jest.fn() };
  const uow = fakeUnitOfWork();
  const events = fakeEventBus();
  const audit = { log: jest.fn().mockResolvedValue(undefined) };
  const catalogo = { variantes: jest.fn().mockResolvedValue([]) };
  const service = new InventarioService(
    repository as any,
    compras,
    ventas,
    uow,
    events,
    audit,
    catalogo,
  );
  return {
    service,
    repository,
    compras,
    ventas,
    uow,
    events,
    audit,
    catalogo,
  };
}

describe('InventarioService.findAll', () => {
  it('agrega capitalItem como stock por costoUnitario', async () => {
    const { service, repository } = makeService();
    repository.findAll.mockResolvedValue([
      { id: '1', modelo: 'Submariner', stock: 3, costoUnitario: 600 },
    ]);

    const [item] = await service.findAll();

    expect(item.capitalItem).toBe(1800);
  });
});

describe('InventarioService.stockPublico', () => {
  it('delega directo al repositorio', async () => {
    const { service, repository } = makeService();
    repository.findStockPublico.mockResolvedValue([
      { modelo: 'Submariner', stock: 3 },
    ]);

    await expect(service.stockPublico()).resolves.toEqual([
      { modelo: 'Submariner', stock: 3 },
    ]);
    expect(repository.findStockPublico).toHaveBeenCalled();
  });
});

describe('InventarioService.seed', () => {
  const compra = (
    modelo: string,
    estilo: string,
    cantidad: number,
    costoUnitario = 100,
  ) => ({
    marca: 'Curren',
    modelo,
    estilo,
    cantidad,
    costoUnitario,
    categoria: 'Reloj',
  });

  it('arma una fila por variante (modelo, estilo) con comprado menos vendido', async () => {
    const { service, repository, compras, ventas } = makeService();
    compras.listar.mockResolvedValue([
      compra('8291', 'Azul', 2),
      compra('8291', 'Café', 3),
      { ...compra('Organizador', 'Negro', 2, 20), categoria: 'Accesorio' },
    ]);
    ventas.modelosVendidos.mockResolvedValue([
      { modelo: '8291', estilo: 'Café' },
      { modelo: 'Organizador', estilo: 'Negro' },
    ]);
    repository.applySeed.mockResolvedValue(3);

    await service.seed('admin-1');

    expect(repository.applySeed).toHaveBeenCalledWith([
      expect.objectContaining({ modelo: '8291', estilo: 'Azul', stock: 2 }),
      expect.objectContaining({ modelo: '8291', estilo: 'Café', stock: 2 }),
      expect.objectContaining({
        modelo: 'Organizador',
        estilo: 'Negro',
        stock: 1,
        categoria: 'Accesorio',
      }),
    ]);
  });

  it('si el historico no cuadra, rechaza con los problemas y no escribe nada', async () => {
    const { service, repository, compras, ventas, uow, audit } = makeService();
    compras.listar.mockResolvedValue([compra('8291', 'Azul', 1)]);
    ventas.modelosVendidos.mockResolvedValue([
      { modelo: '8291', estilo: 'Brown' },
    ]);

    const error = await service.seed().catch((e: Error) => e);

    expect(error).toBeInstanceOf(BusinessRuleViolation);
    expect((error as Error).message).toContain('8291 (Brown)');
    expect(uow.run).not.toHaveBeenCalled();
    expect(repository.applySeed).not.toHaveBeenCalled();
    expect(audit.log).not.toHaveBeenCalled();
  });

  it('rechaza, sin escribir, si borraria una fila con stock sin compras; una en 0 si se puede', async () => {
    const { service, repository, compras, ventas, uow } = makeService();
    compras.listar.mockResolvedValue([compra('8291', 'Azul', 1)]);
    ventas.modelosVendidos.mockResolvedValue([]);
    const fila = (modelo: string, estilo: string, stock: number) => ({
      marca: 'Curren',
      modelo,
      estilo,
      stock,
    });
    repository.findAll.mockResolvedValue([
      fila('8291', 'azul', 1),
      fila('8291', 'Café', 0),
      fila('9999', 'Negro', 2),
    ]);

    const error = await service.seed().catch((e: Error) => e);

    expect(error).toBeInstanceOf(BusinessRuleViolation);
    expect((error as Error).message).toContain('Curren 9999 (Negro): stock 2');
    expect((error as Error).message).not.toContain('8291');
    expect(uow.run).not.toHaveBeenCalled();
    expect(repository.applySeed).not.toHaveBeenCalled();
  });

  it('devuelve el conteo de variantes y la lista de modelos activos', async () => {
    const { service, repository, compras, ventas } = makeService();
    compras.listar.mockResolvedValue([
      compra('8291', 'Azul', 1),
      compra('8291', 'Café', 1),
    ]);
    ventas.modelosVendidos.mockResolvedValue([]);
    repository.applySeed.mockResolvedValue(2);

    await expect(service.seed()).resolves.toEqual({
      seeded: 2,
      modelos: ['8291'],
    });
  });

  it('registra en auditoria el recalculo con el userId y los conteos', async () => {
    const { service, repository, compras, ventas, audit } = makeService();
    compras.listar.mockResolvedValue([compra('8291', 'Azul', 1)]);
    ventas.modelosVendidos.mockResolvedValue([]);
    repository.applySeed.mockResolvedValue(1);

    await service.seed('admin-1');

    expect(audit.log).toHaveBeenCalledWith(
      'RECALCULAR',
      'inventario',
      'seed',
      expect.stringContaining('1 variante(s) de 1 modelo(s)'),
      'admin-1',
    );
  });

  it('sin compras, deja el inventario vacio y aun asi audita', async () => {
    const { service, repository, compras, ventas, audit } = makeService();
    compras.listar.mockResolvedValue([]);
    ventas.modelosVendidos.mockResolvedValue([]);
    repository.applySeed.mockResolvedValue(0);

    const result = await service.seed();

    expect(repository.applySeed).toHaveBeenCalledWith([]);
    expect(result).toEqual({ seeded: 0, modelos: [] });
    expect(audit.log).toHaveBeenCalledWith(
      'RECALCULAR',
      'inventario',
      'seed',
      expect.stringContaining('0 modelo(s)'),
      undefined,
    );
  });

  it('publica InventarioRecalculado por variante con el costo de su compra mas reciente', async () => {
    const { service, repository, compras, ventas, uow, events } = makeService();
    compras.listar.mockResolvedValue([
      compra('8291', 'Azul', 1, 100),
      compra('8291', 'Café', 1, 120),
    ]);
    ventas.modelosVendidos.mockResolvedValue([]);
    repository.applySeed.mockResolvedValue(2);

    await service.seed();

    expect(uow.run).toHaveBeenCalledWith(expect.any(Function), {
      timeout: 15000,
    });
    expect(events.of(InventarioRecalculado)[0].recalculo).toEqual({
      variantes: [
        { marca: 'Curren', modelo: '8291', estilo: 'Azul', costoUnitario: 100 },
        { marca: 'Curren', modelo: '8291', estilo: 'Café', costoUnitario: 120 },
      ],
    });
  });
});

describe('InventarioService.productosSinConectar', () => {
  it('cruza las variantes del catalogo con las filas de inventario', async () => {
    const { service, repository, catalogo } = makeService();
    catalogo.variantes.mockResolvedValue([
      {
        id: 'r-ok',
        nombre: 'Curren 8365',
        marca: 'Curren',
        estilo: 'Black Gold',
      },
      { id: 'r-rojo', nombre: 'Curren 8365', marca: 'Curren', estilo: 'Rojo' },
      { id: 'p-x', nombre: 'Lattafa X', marca: 'Lattafa', estilo: 'Dulce' },
    ]);
    repository.findAll.mockResolvedValue([
      { id: '1', modelo: '8365', estilo: 'Black Gold', stock: 1 },
    ]);

    await expect(service.productosSinConectar()).resolves.toEqual([
      { id: 'r-rojo', motivo: 'falta-estilo' },
      { id: 'p-x', motivo: 'no-rastreado' },
    ]);
  });
});
