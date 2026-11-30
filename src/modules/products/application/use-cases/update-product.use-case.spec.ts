import {
  BusinessRuleViolation,
  NotFoundError,
} from '../../../../shared/domain/domain-error';
import { fakeEventBus, fakeUnitOfWork } from '../../../../shared/testing/fakes';
import { EstiloDeProductoRenombrado } from '../../domain/product-events';
import { UpdateProductUseCase } from './update-product.use-case';

const curren8291 = {
  id: 'r-curren-8291-brown',
  nombre: 'Curren 8291',
  marca: 'Curren',
  estilo: 'Brown',
  disponible: true,
};

function makeUseCase(
  actual: object | null = curren8291,
  variantes = [curren8291],
) {
  const repo = {
    findById: jest.fn().mockResolvedValue(actual),
    findByMarcaModelo: jest.fn().mockResolvedValue(variantes),
    update: jest.fn().mockResolvedValue({ id: 'p1', display: 'X' }),
  };
  const uow = fakeUnitOfWork();
  const events = fakeEventBus();
  const audit = { log: jest.fn().mockResolvedValue(undefined) };
  const useCase = new UpdateProductUseCase(repo as any, uow, events, audit);
  return { useCase, repo, uow, events, audit };
}

describe('UpdateProductUseCase', () => {
  it('lanza NotFoundError si el producto no existe', async () => {
    const { useCase, repo } = makeUseCase(null);

    await expect(useCase.execute('x', {})).rejects.toThrow(NotFoundError);
    expect(repo.update).not.toHaveBeenCalled();
  });

  it('fija ocultoPorAdmin al cambiar disponible', async () => {
    const { useCase, repo } = makeUseCase();

    await useCase.execute('p1', { disponible: false });

    expect(repo.update).toHaveBeenCalledWith('p1', {
      disponible: false,
      ocultoPorAdmin: true,
    });
  });

  it('sin cambio de disponible no toca ocultoPorAdmin', async () => {
    const { useCase, repo } = makeUseCase({ ...curren8291, disponible: false });

    await useCase.execute('p1', { disponible: false, precio: 100 });

    expect(repo.update.mock.calls[0][1]).not.toHaveProperty('ocultoPorAdmin');
  });

  it('cambiar el estilo publica el renombre con el modelo derivado, dentro de la transaccion', async () => {
    const { useCase, repo, uow, events } = makeUseCase();

    await useCase.execute('r-curren-8291-brown', { estilo: ' Café ' });

    expect(uow.run).toHaveBeenCalledTimes(1);
    expect(repo.findByMarcaModelo).toHaveBeenCalledWith('Curren', '8291');
    expect(events.of(EstiloDeProductoRenombrado)[0].renombre).toEqual({
      marca: 'Curren',
      modelo: '8291',
      nombre: 'Curren 8291',
      anterior: 'Brown',
      nuevo: 'Café',
    });
  });

  it('sin cambio de estilo no publica nada', async () => {
    const { useCase, events } = makeUseCase();

    await useCase.execute('r-curren-8291-brown', {
      estilo: 'Brown',
      precio: 1,
    });

    expect(events.publish).not.toHaveBeenCalled();
  });

  it('rechaza renombrar a un estilo que ya tiene otra variante del mismo producto', async () => {
    const { useCase, repo } = makeUseCase(curren8291, [
      curren8291,
      { ...curren8291, id: 'r-curren-8291-cafe', estilo: 'Café' },
    ]);

    await expect(
      useCase.execute('r-curren-8291-brown', { estilo: 'café' }),
    ).rejects.toBeInstanceOf(BusinessRuleViolation);
    expect(repo.update).not.toHaveBeenCalled();
  });

  it('registra la edicion en auditoria', async () => {
    const { useCase, audit } = makeUseCase();

    await useCase.execute('p1', { precio: 1 }, 'admin-1');

    expect(audit.log).toHaveBeenCalledWith(
      'EDITAR',
      'producto',
      'p1',
      'Producto editado: X',
      'admin-1',
    );
  });
});
