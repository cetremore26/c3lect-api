import {
  BusinessRuleViolation,
  ConflictError,
  NotFoundError,
} from '../../../shared/domain/domain-error';
import { fakeEventBus, fakeUnitOfWork } from '../../../shared/testing/fakes';
import { VentaEliminada, VentaManualRegistrada } from '../domain/venta-events';
import { VentasService } from './ventas.service';

function makeService() {
  const repository = {
    findById: jest.fn(),
    findByOrderId: jest.fn(),
    create: jest.fn(),
    createMany: jest.fn(),
    update: jest.fn(),
    remove: jest.fn(),
    removeByOrderId: jest.fn(),
    modelosVendidos: jest.fn(),
    renombrarEstilo: jest.fn().mockResolvedValue(0),
    findEnFechas: jest.fn().mockResolvedValue([]),
    bloquearImportacion: jest.fn().mockResolvedValue(undefined),
  };
  const costos = {
    costoTotal: jest.fn(),
    costoTotalSiExiste: jest.fn().mockResolvedValue(50000),
  };
  const uow = fakeUnitOfWork();
  const events = fakeEventBus();
  const audit = { log: jest.fn().mockResolvedValue(undefined) };
  const service = new VentasService(repository, uow, events, audit, costos);
  return { service, repository, uow, events, audit, costos };
}

const dtoBase = {
  fecha: '2026-01-01',
  cliente: 'Ana Gomez',
  marca: 'Rolex',
  modelo: 'Submariner',
  estilo: 'Negro',
  precioVenta: 1000,
  costoProducto: 600,
  costoEnvio: 0,
  abono: 1000,
  estado: 'Pagado',
} as any;

describe('VentasService.create', () => {
  it('calcula saldoPendiente y lo pasa al repositorio', async () => {
    const { service, repository } = makeService();
    repository.create.mockResolvedValue({ id: 'venta-1' });

    await service.create({ ...dtoBase, abono: 400 });

    expect(repository.create).toHaveBeenCalledWith(
      expect.objectContaining({ saldoPendiente: 600 }),
    );
  });

  it('registra la creacion en auditoria', async () => {
    const { service, repository, audit } = makeService();
    repository.create.mockResolvedValue({ id: 'venta-1' });

    await service.create(dtoBase, 'user-1');

    expect(audit.log).toHaveBeenCalledWith(
      'CREAR',
      'venta',
      'venta-1',
      expect.stringContaining('Rolex Submariner'),
      'user-1',
    );
  });

  it('publica VentaManualRegistrada dentro de la transaccion (inventario descuenta stock)', async () => {
    const { service, repository, uow, events } = makeService();
    repository.create.mockResolvedValue({ id: 'venta-1' });

    await service.create(dtoBase);

    expect(uow.run).toHaveBeenCalledTimes(1);
    expect(events.of(VentaManualRegistrada)[0].venta).toEqual(
      expect.objectContaining({
        ventaId: 'venta-1',
        marca: 'Rolex',
        modelo: 'Submariner',
        precioVenta: 1000,
      }),
    );
  });

  it('publica VentaManualRegistrada con el estilo recortado', async () => {
    const { service, repository, events } = makeService();
    repository.create.mockResolvedValue({ id: 'venta-1' });

    await service.create({ ...dtoBase, estilo: ' Black Gold ' });

    expect(events.of(VentaManualRegistrada).map((e) => e.venta.estilo)).toEqual(
      ['Black Gold'],
    );
  });

  it('sin estilo, rechaza sin escribir', async () => {
    const { service, repository, uow } = makeService();

    await expect(service.create({ ...dtoBase, estilo: '  ' })).rejects.toThrow(
      'Indica el estilo de la venta.',
    );
    expect(uow.run).not.toHaveBeenCalled();
    expect(repository.create).not.toHaveBeenCalled();
  });

  it('marca la venta como elegible para Meta solo con canal digital y celular', async () => {
    const { service, repository, events } = makeService();
    repository.create.mockResolvedValue({ id: 'venta-1' });

    await service.create({
      ...dtoBase,
      fuente: 'WhatsApp',
      celular: '3000000000',
    });
    await service.create({ ...dtoBase, fuente: 'WhatsApp' });

    expect(
      events.of(VentaManualRegistrada).map((e) => e.venta.elegibleMetaOffline),
    ).toEqual([true, false]);
  });
});

describe('VentasService.update', () => {
  it('propaga NotFoundError si no existe', async () => {
    const { service, repository } = makeService();
    repository.findById.mockResolvedValue(null);

    await expect(service.update('x', {})).rejects.toThrow(NotFoundError);
    expect(repository.update).not.toHaveBeenCalled();
  });

  it('pasa el plan calculado al repositorio', async () => {
    const { service, repository } = makeService();
    repository.findById.mockResolvedValue({
      fecha: new Date('2026-01-01'),
      cliente: 'Ana',
      celular: null,
      marca: 'Rolex',
      modelo: 'Submariner',
      estilo: null,
      precioVenta: 1000,
      costoProducto: 600,
      costoEnvio: 0,
      abono: 400,
      fuente: null,
      estado: 'Abonado',
    });
    repository.update.mockResolvedValue({
      id: 'venta-1',
      modelo: 'Submariner',
      cliente: 'Ana',
    });

    await service.update('venta-1', { abono: 1000 });

    expect(repository.update).toHaveBeenCalledWith(
      'venta-1',
      expect.objectContaining({
        abono: 1000,
        estado: 'Pagado',
        saldoPendiente: 0,
      }),
    );
  });

  it('registra la edicion en auditoria', async () => {
    const { service, repository, audit } = makeService();
    repository.findById.mockResolvedValue({
      fecha: new Date('2026-01-01'),
      cliente: 'Ana',
      celular: null,
      marca: 'Rolex',
      modelo: 'Submariner',
      estilo: null,
      precioVenta: 1000,
      costoProducto: 600,
      costoEnvio: 0,
      abono: 400,
      fuente: null,
      estado: 'Abonado',
    });
    repository.update.mockResolvedValue({
      id: 'venta-1',
      modelo: 'Submariner',
      cliente: 'Ana',
    });

    await service.update('venta-1', { abono: 1000 }, 'user-1');

    expect(audit.log).toHaveBeenCalledWith(
      'EDITAR',
      'venta',
      'venta-1',
      expect.stringContaining('Submariner'),
      'user-1',
    );
  });
});

describe('VentasService.remove', () => {
  it('no borra una venta que viene de un pedido', async () => {
    const { service, repository, events } = makeService();
    repository.findById.mockResolvedValue({
      id: 'v1',
      orderId: 'order-1',
      marca: 'Rolex',
      modelo: 'Submariner',
      cliente: 'Ana',
    });

    await expect(service.remove('v1')).rejects.toThrow(BusinessRuleViolation);
    expect(repository.remove).not.toHaveBeenCalled();
    expect(events.publish).not.toHaveBeenCalled();
  });

  it('propaga NotFoundError si no existe', async () => {
    const { service, repository } = makeService();
    repository.findById.mockResolvedValue(null);

    await expect(service.remove('x')).rejects.toThrow(NotFoundError);
    expect(repository.remove).not.toHaveBeenCalled();
  });

  it('elimina, publica VentaEliminada y audita usando los datos previos', async () => {
    const { service, repository, events, audit } = makeService();
    repository.findById.mockResolvedValue({
      id: 'venta-1',
      marca: 'Rolex',
      modelo: 'Submariner',
      estilo: 'Black Gold',
      cliente: 'Ana',
    });

    const result = await service.remove('venta-1', 'user-1');

    expect(repository.remove).toHaveBeenCalledWith('venta-1');
    expect(events.of(VentaEliminada)[0].venta).toEqual({
      ventaId: 'venta-1',
      marca: 'Rolex',
      modelo: 'Submariner',
      estilo: 'Black Gold',
    });
    expect(audit.log).toHaveBeenCalledWith(
      'ELIMINAR',
      'venta',
      'venta-1',
      expect.stringContaining('Submariner'),
      'user-1',
    );
    expect(result).toEqual({ mensaje: 'Venta eliminada correctamente' });
  });
});

describe('VentasService.renombrarEstilo', () => {
  it('delega el renombre de la variante al repositorio', async () => {
    const { service, repository } = makeService();
    const renombre = {
      modelo: '8291',
      nombre: 'Curren 8291',
      anterior: 'Brown',
      nuevo: 'Café',
    };

    await service.renombrarEstilo(renombre);

    expect(repository.renombrarEstilo).toHaveBeenCalledWith(renombre);
  });
});

describe('VentasService importación', () => {
  const fila = {
    fecha: '2026-01-05',
    cliente: 'James Toro',
    celular: '',
    marca: 'Lattafa',
    modelo: 'Art Of Universe 3.4 EDP U',
    estilo: 'Cítrico',
    precioVenta: 100000,
    costoProducto: 40000,
    costoEnvio: 0,
    abono: 100000,
    fuente: 'whatsapp',
    estado: 'pagado',
  };
  const otra = {
    ...fila,
    cliente: 'Ana Gómez',
    abono: 30000,
    estado: 'Abonado',
  };
  const guardada = {
    id: 'v-vieja',
    orderId: null,
    fecha: new Date('2026-01-05'),
    cliente: 'James Toro',
    modelo: 'Art Of Universe 3.4 EDP U',
    estilo: 'Cítrico',
    precioVenta: 100000,
    abono: 20000,
    estado: 'Abonado',
    createdAt: new Date('2026-01-05T10:00:00Z'),
  };
  const existenteCompleta = {
    fecha: new Date('2026-01-05'),
    cliente: 'James Toro',
    celular: null,
    marca: 'Lattafa',
    modelo: 'Art Of Universe 3.4 EDP U',
    estilo: 'Cítrico',
    precioVenta: 100000,
    costoProducto: 50000,
    costoEnvio: 0,
    abono: 20000,
    fuente: null,
    estado: 'Abonado',
  };

  it('revisarImportacion pide el costo por fila y consulta solo las fechas pegadas', async () => {
    const { service, repository, costos } = makeService();

    const r = await service.revisarImportacion([
      fila,
      otra,
      { ...fila, fecha: '2026-01-06' },
    ]);

    expect(repository.findEnFechas).toHaveBeenCalledWith([
      new Date('2026-01-05'),
      new Date('2026-01-06'),
    ]);
    expect(costos.costoTotalSiExiste).toHaveBeenCalledTimes(3);
    expect(costos.costoTotalSiExiste).toHaveBeenCalledWith(
      'Art Of Universe 3.4 EDP U',
      'Cítrico',
    );
    expect(r.filas.map((f) => f.estado)).toEqual(['nueva', 'nueva', 'nueva']);
  });

  it('importar rechaza con "Fila N" si alguna tiene error, sin abrir la transacción', async () => {
    const { service, uow } = makeService();

    const error = await service
      .importar([{ ...fila, cliente: ' ' }], [0])
      .catch((e: unknown) => e);

    expect(error).toBeInstanceOf(BusinessRuleViolation);
    expect((error as Error).message).toContain('Fila 1: ');
    expect(uow.run).not.toHaveBeenCalled();
  });

  it('importar rechaza con ConflictError si alguna ya está registrada y no escribe', async () => {
    const { service, repository, uow } = makeService();
    repository.findEnFechas.mockResolvedValue([{ ...guardada, abono: 100000 }]);

    const error = await service.importar([fila], [0]).catch((e: unknown) => e);

    expect(error).toBeInstanceOf(ConflictError);
    expect((error as Error).message).toBe(
      'Algunas ventas ya están registradas; vuelve a revisar.',
    );
    expect(uow.run).not.toHaveBeenCalled();
  });

  it('una fila vieja con menos abono que la app no actualiza nada', async () => {
    const { service, repository } = makeService();
    repository.findEnFechas.mockResolvedValue([guardada]);

    await expect(
      service.importar([{ ...fila, abono: 10000, estado: 'Abonado' }], [0]),
    ).rejects.toBeInstanceOf(ConflictError);
    expect(repository.update).not.toHaveBeenCalled();
    expect(repository.create).not.toHaveBeenCalled();
  });

  it('importar toma el bloqueo, vuelve a revisar y recién entonces escribe, en una uow con timeout 60000', async () => {
    const { service, repository, uow } = makeService();
    const orden: string[] = [];
    repository.bloquearImportacion.mockImplementation(() => {
      orden.push('bloqueo');
      return Promise.resolve();
    });
    repository.findEnFechas.mockImplementation(() => {
      orden.push('revision');
      return Promise.resolve([]);
    });
    repository.create.mockImplementation(() => {
      orden.push('escritura');
      return Promise.resolve({ id: 'v' });
    });

    await service.importar([fila], [0]);

    expect(orden).toEqual(['revision', 'bloqueo', 'revision', 'escritura']);
    expect(uow.run).toHaveBeenCalledTimes(1);
    expect(uow.run).toHaveBeenCalledWith(expect.any(Function), {
      timeout: 60000,
    });
  });

  it('si la re-revisión dentro del bloqueo da repetida, 409 y ninguna escritura', async () => {
    const { service, repository } = makeService();
    repository.findEnFechas
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([{ ...guardada, abono: 100000 }]);

    await expect(service.importar([fila], [0])).rejects.toBeInstanceOf(
      ConflictError,
    );
    expect(repository.bloquearImportacion).toHaveBeenCalledTimes(1);
    expect(repository.create).not.toHaveBeenCalled();
    expect(repository.update).not.toHaveBeenCalled();
  });

  it('una fila nueva se crea con el costo de la revisión, estado final, fuente canónica y VentaManualRegistrada', async () => {
    const { service, repository, events } = makeService();
    repository.create.mockResolvedValue({ id: 'v1' });

    await service.importar([{ ...fila, estado: 'abonado' }], [0]);

    expect(repository.create).toHaveBeenCalledWith(
      expect.objectContaining({
        cliente: 'James Toro',
        celular: null,
        costoProducto: 50000,
        estado: 'Pagado',
        fuente: 'WhatsApp',
        estilo: 'Cítrico',
        saldoPendiente: 0,
      }),
    );
    expect(events.of(VentaManualRegistrada)).toHaveLength(1);
  });

  it('una fila cambia_abono actualiza abono y estado por la ruta de update, sin eventos', async () => {
    const { service, repository, events } = makeService();
    repository.findEnFechas.mockResolvedValue([guardada]);
    repository.findById.mockResolvedValue(existenteCompleta);
    repository.update.mockResolvedValue({
      id: 'v-vieja',
      modelo: 'Art Of Universe 3.4 EDP U',
      cliente: 'James Toro',
    });

    await expect(service.importar([fila], [0])).resolves.toEqual({
      creadas: 0,
      actualizadas: 1,
    });

    expect(repository.update).toHaveBeenCalledWith(
      'v-vieja',
      expect.objectContaining({ abono: 100000, estado: 'Pagado' }),
    );
    expect(repository.create).not.toHaveBeenCalled();
    expect(events.publish).not.toHaveBeenCalled();
  });

  it('un rechazo de inventario en la fila k nombra la venta y propaga (la transacción se revierte)', async () => {
    const { service, repository, events, audit } = makeService();
    repository.create.mockResolvedValue({ id: 'v' });
    events.publish.mockRejectedValueOnce(
      new BusinessRuleViolation('Sin stock suficiente.'),
    );

    const error = await service
      .importar([fila, otra], [0, 1])
      .catch((e: unknown) => e);

    expect(error).toBeInstanceOf(BusinessRuleViolation);
    expect(
      (error as Error).message.startsWith(
        'Lattafa Art Of Universe 3.4 EDP U (Cítrico) — James Toro: ',
      ),
    ).toBe(true);
    expect((error as Error).message).toContain('Sin stock suficiente.');
    expect(audit.log).not.toHaveBeenCalled();
  });

  it('audita después de la transacción con el texto de create y de update', async () => {
    const { service, repository, audit, uow } = makeService();
    repository.findEnFechas.mockResolvedValue([guardada]);
    repository.findById.mockResolvedValue(existenteCompleta);
    repository.update.mockResolvedValue({
      id: 'v-vieja',
      modelo: 'Art Of Universe 3.4 EDP U',
      cliente: 'James Toro',
    });
    repository.create.mockResolvedValue({ id: 'v-nueva' });
    let auditoriasAntesDeCerrar = -1;
    uow.run.mockImplementationOnce(async (work: () => Promise<unknown>) => {
      const r = await work();
      auditoriasAntesDeCerrar = audit.log.mock.calls.length;
      return r;
    });

    await expect(
      service.importar([fila, otra], [0, 1], 'user-1'),
    ).resolves.toEqual({
      creadas: 1,
      actualizadas: 1,
    });

    expect(auditoriasAntesDeCerrar).toBe(0);
    expect(audit.log).toHaveBeenCalledWith(
      'CREAR',
      'venta',
      'v-nueva',
      'Nueva venta: Lattafa Art Of Universe 3.4 EDP U — Ana Gómez (Abonado)',
      'user-1',
    );
    expect(audit.log).toHaveBeenCalledWith(
      'EDITAR',
      'venta',
      'v-vieja',
      'Venta editada: Art Of Universe 3.4 EDP U — James Toro | Abono: 100000 | Estado: Pagado',
      'user-1',
    );
  });

  describe('filas incluidas', () => {
    const sinAbono = { ...fila, abono: 0, estado: 'Pendiente' };
    const vendida = { ...guardada, abono: 0, estado: 'Pendiente' };

    it('app [S abono 0], filas [0, 0], incluida solo la segunda: crea una y no da 409', async () => {
      const { service, repository } = makeService();
      repository.findEnFechas.mockResolvedValue([vendida]);
      repository.create.mockResolvedValue({ id: 'v2' });

      await expect(
        service.importar([sinAbono, { ...sinAbono }], [1]),
      ).resolves.toEqual({ creadas: 1, actualizadas: 0 });

      expect(repository.create).toHaveBeenCalledTimes(1);
      expect(repository.update).not.toHaveBeenCalled();
    });

    it('app [S abono 0], filas [0, 50000], incluida solo la segunda: crea y no sube el abono de S', async () => {
      const { service, repository } = makeService();
      repository.findEnFechas.mockResolvedValue([vendida]);
      repository.create.mockResolvedValue({ id: 'v2' });

      await expect(
        service.importar(
          [sinAbono, { ...sinAbono, abono: 50000, estado: 'Abonado' }],
          [1],
        ),
      ).resolves.toEqual({ creadas: 1, actualizadas: 0 });

      expect(repository.create).toHaveBeenCalledTimes(1);
      expect(repository.update).not.toHaveBeenCalled();
    });

    it('una incluida repetida da 409; una repetida no incluida no bloquea', async () => {
      const { service, repository } = makeService();
      repository.findEnFechas.mockResolvedValue([
        { ...guardada, abono: 100000 },
      ]);
      repository.create.mockResolvedValue({ id: 'v' });

      await expect(service.importar([fila], [0])).rejects.toBeInstanceOf(
        ConflictError,
      );
      await expect(service.importar([fila, otra], [1])).resolves.toEqual({
        creadas: 1,
        actualizadas: 0,
      });
    });

    it('una incluida con error da 400 "Fila N"; una con error no incluida no bloquea', async () => {
      const { service, repository, uow } = makeService();
      repository.create.mockResolvedValue({ id: 'v' });
      const mala = { ...fila, cliente: ' ' };

      const error = await service.importar([fila, mala], [1]).catch((e) => e);
      expect(error).toBeInstanceOf(BusinessRuleViolation);
      expect((error as Error).message).toContain('Fila 2: ');
      expect(uow.run).not.toHaveBeenCalled();

      await expect(service.importar([mala, otra], [1])).resolves.toEqual({
        creadas: 1,
        actualizadas: 0,
      });
    });

    it.each([
      ['vacías', []],
      ['fuera de rango', [2]],
      ['negativas', [-1]],
      ['repetidas', [0, 0]],
      ['no enteras', [0.5]],
    ])('índices incluidos %s dan 400 sin escribir', async (_n, incluidas) => {
      const { service, repository, uow } = makeService();

      await expect(
        service.importar([fila, otra], incluidas),
      ).rejects.toBeInstanceOf(BusinessRuleViolation);
      expect(uow.run).not.toHaveBeenCalled();
      expect(repository.create).not.toHaveBeenCalled();
    });
  });
});
