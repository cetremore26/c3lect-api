import {
  BusinessRuleViolation,
  ConflictError,
  NotFoundError,
} from '../../../shared/domain/domain-error';
import { fakeUnitOfWork } from '../../../shared/testing/fakes';
import { calcularCostoTotal } from '../domain/precios.util';
import { PreciosService } from './precios.service';

const crearRepository = () => ({
  findAll: jest.fn(),
  findById: jest.fn(),
  findByModeloEstilo: jest.fn().mockResolvedValue(null),
  create: jest.fn(),
  update: jest.fn(),
});

describe('PreciosService', () => {
  let repository: ReturnType<typeof crearRepository>;
  let audit: { log: jest.Mock };
  let catalog: {
    actualizarPrecioPublico: jest.Mock;
    variantesPublicadas: jest.Mock;
  };
  let uow: ReturnType<typeof fakeUnitOfWork>;
  let service: PreciosService;

  beforeEach(() => {
    repository = crearRepository();
    audit = { log: jest.fn().mockResolvedValue(undefined) };
    catalog = {
      actualizarPrecioPublico: jest.fn().mockResolvedValue(undefined),
      variantesPublicadas: jest.fn().mockResolvedValue([]),
    };
    uow = fakeUnitOfWork();
    service = new PreciosService(repository as any, catalog, audit, uow);
  });

  describe('findAll', () => {
    it('calcula gananciaMinima como precioCierre menos costoTotal', async () => {
      repository.findAll.mockResolvedValue([
        { id: '1', modelo: 'Grant', costoTotal: 100000, precioCierre: 160000 },
      ]);

      const [item] = await service.findAll();

      expect(item.gananciaMinima).toBe(60000);
    });

    it('deja gananciaMinima en null cuando no hay precio de cierre', async () => {
      repository.findAll.mockResolvedValue([
        { id: '1', modelo: 'Grant', costoTotal: 100000, precioCierre: null },
      ]);

      const [item] = await service.findAll();

      expect(item.gananciaMinima).toBeNull();
    });

    it('reporta ganancia negativa cuando se cierra por debajo del costo', async () => {
      repository.findAll.mockResolvedValue([
        { id: '1', modelo: 'Grant', costoTotal: 100000, precioCierre: 80000 },
      ]);

      const [item] = await service.findAll();

      expect(item.gananciaMinima).toBe(-20000);
    });

    it('trata un precio de cierre de cero como valor valido, no como ausente', async () => {
      repository.findAll.mockResolvedValue([
        { id: '1', modelo: 'Grant', costoTotal: 50000, precioCierre: 0 },
      ]);

      const [item] = await service.findAll();

      expect(item.gananciaMinima).toBe(-50000);
    });
  });

  describe('create', () => {
    const dto = {
      marca: 'Fossil',
      modelo: 'Grant',
      estilo: ' Oro Rosa ',
      costoUnitario: 120000,
      costoAdicional: 25028,
      precioPublico: 250000,
    } as any;

    beforeEach(() => {
      repository.create.mockResolvedValue({ id: 'p1' });
    });

    it('deriva costoTotal sumando costo unitario y adicional', async () => {
      await service.create(dto);

      expect(repository.create).toHaveBeenCalledWith(
        expect.objectContaining({ costoTotal: 145028 }),
      );
    });

    it('sin costo adicional, aplica el valor por defecto del dominio', async () => {
      await service.create({ ...dto, costoAdicional: undefined });

      expect(repository.create).toHaveBeenCalledWith(
        expect.objectContaining({ costoAdicional: 25028, costoTotal: 145028 }),
      );
    });

    it('respeta un costo adicional explicito', async () => {
      await service.create({ ...dto, costoAdicional: 10000 });

      expect(repository.create).toHaveBeenCalledWith(
        expect.objectContaining({ costoAdicional: 10000, costoTotal: 130000 }),
      );
    });

    it('guarda el estilo recortado de la variante', async () => {
      await service.create(dto);

      expect(repository.create).toHaveBeenCalledWith(
        expect.objectContaining({ modelo: 'Grant', estilo: 'Oro Rosa' }),
      );
    });

    it('sin estilo (o "N/A") se rechaza sin escribir', async () => {
      await expect(
        service.create({ ...dto, estilo: ' ' }),
      ).rejects.toBeInstanceOf(BusinessRuleViolation);
      await expect(
        service.create({ ...dto, estilo: 'N/A' }),
      ).rejects.toBeInstanceOf(BusinessRuleViolation);
      expect(repository.create).not.toHaveBeenCalled();
    });

    it('una variante que ya tiene fila se rechaza con conflicto', async () => {
      repository.findByModeloEstilo.mockResolvedValue({ id: 'otro' });

      await expect(service.create(dto)).rejects.toBeInstanceOf(ConflictError);
      expect(repository.findByModeloEstilo).toHaveBeenCalledWith(
        'Grant',
        'Oro Rosa',
      );
      expect(repository.create).not.toHaveBeenCalled();
    });

    it('propaga el precio publico a la variante del catalogo (marca mas modelo, estilo)', async () => {
      await service.create(dto);

      expect(catalog.actualizarPrecioPublico).toHaveBeenCalledWith(
        'Fossil Grant',
        'Oro Rosa',
        250000,
      );
    });

    it('no toca el catalogo cuando no se define precio publico', async () => {
      await service.create({ ...dto, precioPublico: undefined });

      expect(catalog.actualizarPrecioPublico).not.toHaveBeenCalled();
    });

    it('registra la creacion en auditoria', async () => {
      await service.create(dto, 'user-1');

      expect(audit.log).toHaveBeenCalledWith(
        'CREAR',
        'precio',
        'p1',
        expect.stringContaining('Fossil Grant'),
        'user-1',
      );
    });
  });

  describe('update', () => {
    const existente = {
      id: 'p1',
      marca: 'Fossil',
      modelo: 'Grant',
      estilo: 'Oro Rosa',
      costoUnitario: 100000,
      costoAdicional: 25028,
      precioPublico: 200000,
      precioCierre: 180000,
    };

    beforeEach(() => {
      repository.findById.mockResolvedValue(existente);
      repository.update.mockResolvedValue({ id: 'p1' });
    });

    it('lanza NotFoundError si el registro no existe', async () => {
      repository.findById.mockResolvedValue(null);

      await expect(service.update('inexistente', {})).rejects.toThrow(
        NotFoundError,
      );
      expect(repository.update).not.toHaveBeenCalled();
    });

    it('conserva los valores existentes que el dto no envia', async () => {
      await service.update('p1', { costoUnitario: 130000 });

      expect(repository.update).toHaveBeenCalledWith(
        'p1',
        expect.objectContaining({
          costoUnitario: 130000,
          costoAdicional: 25028,
          costoTotal: 155028,
        }),
      );
    });

    it('permite poner el precio de cierre en null explicitamente', async () => {
      await service.update('p1', { precioCierre: null });

      expect(repository.update).toHaveBeenCalledWith(
        'p1',
        expect.objectContaining({ precioCierre: null }),
      );
    });

    it('no propaga al catalogo si el precio publico llega en null', async () => {
      await service.update('p1', { precioPublico: null });

      expect(catalog.actualizarPrecioPublico).not.toHaveBeenCalled();
    });

    it('propaga a la variante almacenada (marca, modelo y estilo), no a la del dto', async () => {
      await service.update('p1', {
        precioPublico: 300000,
        marca: 'Casio',
      } as any);

      expect(catalog.actualizarPrecioPublico).toHaveBeenCalledWith(
        'Fossil Grant',
        'Oro Rosa',
        300000,
      );
    });
  });
  describe('importación', () => {
    const actual = {
      id: 'p1',
      marca: 'Fossil',
      modelo: 'Grant',
      estilo: 'Oro Rosa',
      costoUnitario: 100000,
      costoAdicional: 25028,
      precioPublico: 200000,
      precioCierre: 180000,
    };
    const fila = {
      marca: 'Fossil',
      modelo: 'Grant',
      estilo: 'Oro Rosa',
      precioPublico: 250000,
    };

    it('revisarImportacion busca cada fila por modelo y estilo y marca noPublicado según el catálogo', async () => {
      repository.findByModeloEstilo.mockResolvedValue(actual);
      catalog.variantesPublicadas.mockResolvedValue([
        { nombre: 'FOSSIL GRANT', estilo: 'oro rosa' },
      ]);

      const { filas } = await service.revisarImportacion([
        fila,
        { ...fila, modelo: 'Otro' },
      ]);

      expect(repository.findByModeloEstilo).toHaveBeenCalledWith(
        'Grant',
        'Oro Rosa',
      );
      expect(catalog.variantesPublicadas).toHaveBeenCalledTimes(1);
      expect(filas[0].noPublicado).toBe(false);
      expect(filas[1].noPublicado).toBe(true);
    });

    it('revisarImportacion marca error una fila sin estilo y no la busca', async () => {
      repository.findByModeloEstilo.mockResolvedValue(actual);
      catalog.variantesPublicadas.mockResolvedValue([]);

      const { filas } = await service.revisarImportacion([
        { ...fila, estilo: '  ' },
        { ...fila, estilo: 'N/A' },
      ]);

      expect(filas[0].estado).toBe('error');
      expect(filas[0].mensajes).toEqual(['Indica el estilo.']);
      expect(filas[1].estado).toBe('error');
      expect(repository.findByModeloEstilo).not.toHaveBeenCalled();
    });

    it('importar aplica solo las filas que cambian, en UNA uow con timeout 30000', async () => {
      repository.findByModeloEstilo.mockResolvedValue(actual);
      repository.update.mockResolvedValue({ id: 'p1' });
      repository.findById.mockResolvedValue(actual);

      const r = await service.importar([
        { ...fila, costoAdicional: 30000, precioPublico: undefined },
        { ...fila, modelo: 'Otro', precioPublico: 200000 },
      ]);

      expect(r).toEqual({ actualizados: 1 });
      expect(uow.run).toHaveBeenCalledTimes(1);
      expect(uow.run).toHaveBeenCalledWith(expect.any(Function), {
        timeout: 30000,
      });
      expect(repository.update).toHaveBeenCalledTimes(1);
      expect(repository.update).toHaveBeenCalledWith(
        'p1',
        expect.objectContaining({
          costoUnitario: 100000,
          costoAdicional: 30000,
          costoTotal: calcularCostoTotal(100000, 30000),
          precioPublico: 200000,
          precioCierre: 180000,
        }),
      );
    });

    it('importar llama a actualizarPrecioPublico solo si cambió el precio público', async () => {
      repository.findByModeloEstilo.mockResolvedValue(actual);
      repository.findById.mockResolvedValue(actual);
      repository.update.mockResolvedValue({ id: 'p1' });

      await service.importar([
        { ...fila, precioPublico: undefined, precioCierre: 170000 },
      ]);
      expect(catalog.actualizarPrecioPublico).not.toHaveBeenCalled();

      await service.importar([fila]);
      expect(catalog.actualizarPrecioPublico).toHaveBeenCalledWith(
        'Fossil Grant',
        'Oro Rosa',
        250000,
      );
    });

    it('importar rechaza con BusinessRuleViolation si alguna fila tiene error y no escribe', async () => {
      repository.findByModeloEstilo.mockResolvedValue(actual);

      await expect(
        service.importar([fila, { ...fila, precioCierre: -5 }]),
      ).rejects.toThrow(BusinessRuleViolation);
      expect(uow.run).not.toHaveBeenCalled();
      expect(repository.update).not.toHaveBeenCalled();
    });

    it('importar devuelve { actualizados: 0 } si nada cambia, sin abrir transacción', async () => {
      repository.findByModeloEstilo
        .mockResolvedValueOnce(actual)
        .mockResolvedValueOnce(null);

      const r = await service.importar([
        { ...fila, precioPublico: 200000 },
        { ...fila, modelo: 'Otro' },
      ]);

      expect(r).toEqual({ actualizados: 0 });
      expect(uow.run).not.toHaveBeenCalled();
    });

    it('importar audita una entrada EDITAR por fila cambiada, con el texto de update', async () => {
      repository.findByModeloEstilo.mockResolvedValue(actual);
      repository.findById.mockResolvedValue(actual);
      repository.update.mockResolvedValue({ id: 'p1' });

      await service.importar([fila], 'u1');

      expect(audit.log).toHaveBeenCalledTimes(1);
      expect(audit.log).toHaveBeenCalledWith(
        'EDITAR',
        'precio',
        'p1',
        'Precios editados: Fossil Grant (Oro Rosa)',
        'u1',
      );
    });
    it('revisarImportacion marca como error la variante repetida, sin distinguir mayúsculas', async () => {
      repository.findByModeloEstilo.mockResolvedValue(actual);

      const { filas } = await service.revisarImportacion([
        fila,
        { ...fila, modelo: ' grant ', estilo: 'ORO ROSA', precioCierre: 1 },
      ]);

      expect(filas[0].estado).toBe('cambia');
      expect(filas[1]).toEqual({
        indice: 1,
        estado: 'error',
        mensajes: ['La variante ya aparece en la fila 1.'],
        cambios: [],
        avisoCostoUnitario: null,
        noPublicado: false,
      });
    });

    it('importar rechaza con BusinessRuleViolation una variante repetida y no escribe', async () => {
      repository.findByModeloEstilo.mockResolvedValue(actual);

      await expect(
        service.importar([
          { ...fila, costoAdicional: 30000 },
          { ...fila, precioCierre: 1 },
        ]),
      ).rejects.toThrow(BusinessRuleViolation);
      expect(uow.run).not.toHaveBeenCalled();
      expect(repository.update).not.toHaveBeenCalled();
    });
  });
});
