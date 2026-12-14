import {
  BusinessRuleViolation,
  ConflictError,
  NotFoundError,
} from '../../../shared/domain/domain-error';
import { fakeEventBus, fakeUnitOfWork } from '../../../shared/testing/fakes';
import { CompraCorregida, CompraRegistrada } from '../domain/compra-events';
import { ComprasService } from './compras.service';

function makeService() {
  const repository = {
    findById: jest.fn(),
    create: jest.fn(),
    update: jest.fn(),
    findAllParaInventario: jest.fn(),
    findMarcas: jest.fn(),
    findEnFechas: jest.fn().mockResolvedValue([]),
    bloquearImportacion: jest.fn().mockResolvedValue(undefined),
    renombrarEstilo: jest.fn().mockResolvedValue(0),
  };
  const uow = fakeUnitOfWork();
  const events = fakeEventBus();
  const audit = { log: jest.fn().mockResolvedValue(undefined) };
  const service = new ComprasService(repository, uow, events, audit);
  return { service, repository, uow, events, audit };
}

const existente = {
  id: 'compra-1',
  fecha: new Date('2026-01-01'),
  marca: 'Rolex',
  modelo: 'Submariner',
  cantidad: 5,
  costoUnitario: 900,
  costoTotal: 4500,
  categoria: 'Reloj',
  estilo: 'Negro',
  createdAt: new Date('2026-01-01'),
};

describe('ComprasService.create', () => {
  const dto = {
    fecha: '2026-01-01',
    marca: 'Rolex',
    modelo: 'Submariner',
    estilo: 'Negro',
    cantidad: 5,
    costoUnitario: 900,
    categoria: 'Reloj',
  };

  it('calcula costoTotal y lo pasa al repositorio', async () => {
    const { service, repository } = makeService();
    repository.create.mockResolvedValue({ id: 'compra-1' });

    await service.create(dto);

    expect(repository.create).toHaveBeenCalledWith(
      expect.objectContaining({ costoTotal: 4500 }),
    );
  });

  it('publica CompraRegistrada dentro de la misma unidad de trabajo', async () => {
    const { service, repository, uow, events } = makeService();
    repository.create.mockResolvedValue({ id: 'compra-1' });

    await service.create(dto);

    expect(uow.run).toHaveBeenCalledTimes(1);
    expect(events.of(CompraRegistrada)).toEqual([
      new CompraRegistrada({
        compraId: 'compra-1',
        marca: 'Rolex',
        modelo: 'Submariner',
        estilo: 'Negro',
        cantidad: 5,
        costoUnitario: 900,
        categoria: 'Reloj',
      }),
    ]);
  });

  it('normaliza y persiste el estilo cuando viene', async () => {
    const { service, repository, events } = makeService();
    repository.create.mockResolvedValue({ id: 'compra-1' });

    await service.create({ ...dto, estilo: '  Café ' });

    expect(repository.create).toHaveBeenCalledWith(
      expect.objectContaining({ estilo: 'Café' }),
    );
    expect(events.of(CompraRegistrada)[0].compra.estilo).toBe('Café');
  });

  it('pasa estiloExistente normalizado en CompraRegistrada sin guardarlo en la compra', async () => {
    const { service, repository, events } = makeService();
    repository.create.mockResolvedValue({ id: 'compra-1' });

    await service.create({
      ...dto,
      estilo: 'Black Gold',
      estiloExistente: ' Black Silver ',
    });

    expect(events.of(CompraRegistrada)[0].compra.estiloExistente).toBe(
      'Black Silver',
    );
    expect(repository.create).toHaveBeenCalledWith(
      expect.not.objectContaining({ estiloExistente: expect.anything() }),
    );
  });

  it('sin estiloExistente, el evento no lo lleva', async () => {
    const { service, repository, events } = makeService();
    repository.create.mockResolvedValue({ id: 'compra-1' });

    await service.create({ ...dto, estiloExistente: '  ' });

    expect(events.of(CompraRegistrada)[0].compra).not.toHaveProperty(
      'estiloExistente',
    );
  });

  it('un accesorio también lleva estilo', async () => {
    const { service, repository } = makeService();
    repository.create.mockResolvedValue({ id: 'compra-1' });

    await service.create({ ...dto, categoria: 'Accesorio' });

    expect(repository.create).toHaveBeenCalledWith(
      expect.objectContaining({ estilo: 'Negro', categoria: 'Accesorio' }),
    );
  });

  it('sin estilo, rechaza sin escribir', async () => {
    const { service, repository, uow } = makeService();

    await expect(
      service.create({ ...dto, categoria: 'Accesorio', estilo: '  ' }),
    ).rejects.toBeInstanceOf(BusinessRuleViolation);
    expect(uow.run).not.toHaveBeenCalled();
    expect(repository.create).not.toHaveBeenCalled();
  });

  it('registra la creacion en auditoria con el total formateado', async () => {
    const { service, repository, audit } = makeService();
    repository.create.mockResolvedValue({ id: 'compra-1' });

    await service.create(dto, 'user-1');

    expect(audit.log).toHaveBeenCalledWith(
      'CREAR',
      'compra',
      'compra-1',
      expect.stringContaining('Rolex Submariner'),
      'user-1',
    );
  });
});

describe('ComprasService enteros', () => {
  const base = {
    fecha: '2026-01-01',
    marca: 'Rolex',
    modelo: 'Submariner',
    estilo: 'Negro',
    cantidad: 5,
    costoUnitario: 900,
    categoria: 'Reloj',
  };

  it('create rechaza un costo unitario con decimales sin escribir', async () => {
    const { service, repository } = makeService();

    await expect(
      service.create({ ...base, costoUnitario: 900.5 }),
    ).rejects.toThrow('El costo unitario debe ser un número entero de pesos.');
    expect(repository.create).not.toHaveBeenCalled();
  });

  it('create rechaza una cantidad con decimales sin escribir', async () => {
    const { service, repository } = makeService();

    await expect(service.create({ ...base, cantidad: 2.5 })).rejects.toThrow(
      'La cantidad debe ser un número entero.',
    );
    expect(repository.create).not.toHaveBeenCalled();
  });
});

describe('ComprasService.update', () => {
  it('arma el plan a partir de lo existente y lo pasa al repositorio', async () => {
    const { service, repository } = makeService();
    repository.findById.mockResolvedValue(existente);
    repository.update.mockResolvedValue({ id: 'compra-1' });

    await service.update('compra-1', { cantidad: 8 });

    expect(repository.update).toHaveBeenCalledWith(
      'compra-1',
      expect.objectContaining({ cantidad: 8, costoTotal: 7200 }),
    );
  });

  it('publica CompraCorregida con la identidad anterior y la nueva', async () => {
    const { service, repository, events } = makeService();
    repository.findById.mockResolvedValue(existente);
    repository.update.mockResolvedValue({ id: 'compra-1' });

    await service.update('compra-1', { modelo: 'Daytona', cantidad: 2 });

    const [evento] = events.of(CompraCorregida);
    expect(evento.correccion).toEqual({
      compraId: 'compra-1',
      anterior: {
        marca: 'Rolex',
        modelo: 'Submariner',
        estilo: 'Negro',
        cantidad: 5,
      },
      nueva: {
        marca: 'Rolex',
        modelo: 'Daytona',
        estilo: 'Negro',
        cantidad: 2,
        costoUnitario: 900,
        categoria: 'Reloj',
      },
      filaCambio: true,
      identidadCambio: true,
      actualizarPrecio: true,
    });
  });

  it('un cambio solo de estilo publica filaCambio y actualizarPrecio sin identidadCambio', async () => {
    const { service, repository, events } = makeService();
    repository.findById.mockResolvedValue({ ...existente, estilo: 'Café' });
    repository.update.mockResolvedValue({ id: 'compra-1' });

    await service.update('compra-1', { estilo: 'Gris' });

    const [evento] = events.of(CompraCorregida);
    expect(evento.correccion.anterior.estilo).toBe('Café');
    expect(evento.correccion.nueva.estilo).toBe('Gris');
    expect(evento.correccion.filaCambio).toBe(true);
    expect(evento.correccion.identidadCambio).toBe(false);
    // Los precios son por (modelo, estilo): la fila de precios se mueve.
    expect(evento.correccion.actualizarPrecio).toBe(true);
  });

  it('pasa estiloExistente normalizado en la compra nueva de CompraCorregida', async () => {
    const { service, repository, events } = makeService();
    repository.findById.mockResolvedValue(existente);
    repository.update.mockResolvedValue({ id: 'compra-1' });

    await service.update('compra-1', {
      estilo: 'Black Gold',
      estiloExistente: 'Black Silver ',
    });

    const [evento] = events.of(CompraCorregida);
    expect(evento.correccion.nueva.estiloExistente).toBe('Black Silver');
    expect(repository.update).toHaveBeenCalledWith(
      'compra-1',
      expect.not.objectContaining({ estiloExistente: expect.anything() }),
    );
  });

  it('registra la edicion en auditoria', async () => {
    const { service, repository, audit } = makeService();
    repository.findById.mockResolvedValue(existente);
    repository.update.mockResolvedValue({ id: 'compra-1' });

    await service.update('compra-1', { cantidad: 8 }, 'user-1');

    expect(audit.log).toHaveBeenCalledWith(
      'EDITAR',
      'compra',
      'compra-1',
      expect.stringContaining('Rolex Submariner'),
      'user-1',
    );
  });

  it('lanza NotFoundError si la compra no existe, sin tocar nada', async () => {
    const { service, repository, events } = makeService();
    repository.findById.mockResolvedValue(null);

    await expect(service.update('x', {})).rejects.toThrow(NotFoundError);
    expect(repository.update).not.toHaveBeenCalled();
    expect(events.publish).not.toHaveBeenCalled();
  });
});

describe('ComprasService.renombrarEstilo', () => {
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

describe('ComprasService importación', () => {
  const fila = {
    fecha: '2026-01-05',
    marca: 'Curren',
    modelo: '8427',
    estilo: 'Negro',
    cantidad: 2,
    costoUnitario: 50000,
    categoria: 'reloj',
  };
  const otra = { ...fila, modelo: '9094', estilo: 'Plata' };

  it('revisarImportacion consulta solo las fechas pegadas y devuelve la revisión', async () => {
    const { service, repository } = makeService();

    const r = await service.revisarImportacion([
      fila,
      otra,
      { ...fila, fecha: '2026-01-06' },
    ]);

    expect(repository.findEnFechas).toHaveBeenCalledWith([
      new Date('2026-01-05'),
      new Date('2026-01-06'),
    ]);
    expect(r.filas.map((f) => f.estado)).toEqual(['nueva', 'nueva', 'nueva']);
  });

  it('importar registra cada fila con CompraRegistrada en UNA uow con timeout 60000', async () => {
    const { service, repository, uow, events } = makeService();
    repository.create.mockResolvedValue({ id: 'c' });

    await expect(service.importar([fila, otra])).resolves.toEqual({
      importadas: 2,
    });

    expect(uow.run).toHaveBeenCalledTimes(1);
    expect(uow.run).toHaveBeenCalledWith(expect.any(Function), {
      timeout: 60000,
    });
    expect(repository.create).toHaveBeenCalledTimes(2);
    expect(repository.create).toHaveBeenCalledWith(
      expect.objectContaining({ categoria: 'Reloj', costoTotal: 100000 }),
    );
    expect(events.of(CompraRegistrada)).toHaveLength(2);
    expect(events.of(CompraRegistrada)[0].compra.categoria).toBe('Reloj');
  });

  it('importar rechaza con ConflictError si alguna fila ya está registrada y no escribe', async () => {
    const { service, repository } = makeService();
    repository.findEnFechas.mockResolvedValue([
      {
        fecha: new Date('2026-01-05'),
        modelo: '8427',
        estilo: 'Negro',
        cantidad: 2,
        costoUnitario: 50000,
      },
    ]);

    await expect(service.importar([fila, otra])).rejects.toBeInstanceOf(
      ConflictError,
    );
    expect(repository.create).not.toHaveBeenCalled();
  });

  it('importar toma el bloqueo, vuelve a revisar las repetidas y recién entonces escribe', async () => {
    const { service, repository } = makeService();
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
      return Promise.resolve({ id: 'c' });
    });

    await service.importar([fila]);

    // Primero la revisión de siempre (fuera de la transacción); dentro,
    // bloqueo → nueva revisión → escritura.
    expect(orden).toEqual(['revision', 'bloqueo', 'revision', 'escritura']);
  });

  it('importar rechaza con ConflictError si otra importación escribió las filas mientras esperaba el bloqueo', async () => {
    const { service, repository } = makeService();
    repository.findEnFechas.mockResolvedValueOnce([]).mockResolvedValueOnce([
      {
        fecha: new Date('2026-01-05'),
        modelo: '8427',
        estilo: 'Negro',
        cantidad: 2,
        costoUnitario: 50000,
      },
    ]);

    await expect(service.importar([fila])).rejects.toBeInstanceOf(
      ConflictError,
    );
    expect(repository.bloquearImportacion).toHaveBeenCalledTimes(1);
    expect(repository.create).not.toHaveBeenCalled();
  });

  it('importar rechaza con BusinessRuleViolation si alguna fila tiene error y no escribe', async () => {
    const { service, repository } = makeService();

    await expect(
      service.importar([fila, { ...otra, cantidad: 0 }]),
    ).rejects.toBeInstanceOf(BusinessRuleViolation);
    expect(repository.create).not.toHaveBeenCalled();
  });

  it('importar acepta filas repetidas_en_lo_pegado que el admin incluyó', async () => {
    const { service, repository } = makeService();
    repository.create.mockResolvedValue({ id: 'c' });

    await expect(service.importar([fila, { ...fila }])).resolves.toEqual({
      importadas: 2,
    });
  });

  it('importar nombra la fila cuando un efecto la rechaza', async () => {
    const { service, repository, events } = makeService();
    repository.create.mockResolvedValue({ id: 'c' });
    events.publish.mockRejectedValueOnce(new BusinessRuleViolation('X'));

    const error = await service.importar([fila]).catch((e: unknown) => e);

    expect(error).toBeInstanceOf(BusinessRuleViolation);
    expect((error as Error).message.startsWith('Curren 8427 (Negro): ')).toBe(
      true,
    );
    expect(
      (error as Error).message.endsWith(
        ' Regístrala con el formulario de compra.',
      ),
    ).toBe(true);
  });

  it('importar audita una entrada CREAR por compra después de la transacción', async () => {
    const { service, repository, audit } = makeService();
    repository.create
      .mockResolvedValueOnce({ id: 'c1' })
      .mockResolvedValueOnce({ id: 'c2' });

    await service.importar([fila, otra], 'user-1');

    expect(audit.log).toHaveBeenCalledTimes(2);
    expect(audit.log).toHaveBeenCalledWith(
      'CREAR',
      'compra',
      'c1',
      expect.stringContaining('Nueva compra: 2x Curren 8427'),
      'user-1',
    );
  });
});
