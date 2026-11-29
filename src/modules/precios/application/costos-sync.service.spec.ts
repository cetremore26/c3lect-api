import { BusinessRuleViolation } from '../../../shared/domain/domain-error';
import { CostosSyncService } from './costos-sync.service';

type Fila = {
  id: string;
  marca: string | null;
  modelo: string;
  estilo: string;
  costoUnitario: number;
  costoAdicional: number;
  costoTotal: number;
};

/** Repositorio en memoria: findByModeloEstilo compara el estilo como el real. */
function makeService(filas: Fila[] = []) {
  const buscar = (modelo: string, estilo: string) =>
    filas.find(
      (f) =>
        f.modelo === modelo &&
        f.estilo.trim().toLowerCase() === estilo.trim().toLowerCase(),
    ) ?? null;
  const repo = {
    findAll: jest.fn(),
    findById: jest.fn(),
    findByModeloEstilo: jest.fn((m: string, e: string) =>
      Promise.resolve(buscar(m, e)),
    ),
    create: jest.fn(),
    update: jest.fn(),
    borrarHuerfanosSinPrecioManual: jest.fn(),
  };
  const service = new CostosSyncService(repo as any);
  return { service, repo };
}

const fila = (estilo: string, extra: Partial<Fila> = {}): Fila => ({
  id: `p-${estilo}`,
  marca: 'Curren',
  modelo: '9094 (Dama)',
  estilo,
  costoUnitario: 45000,
  costoAdicional: 25028,
  costoTotal: 70028,
  ...extra,
});

const compra = (estilo: string, costoUnitario = 45000) => ({
  marca: 'Curren',
  modelo: '9094 (Dama)',
  estilo,
  costoUnitario,
});

describe('CostosSyncService.compraRegistrada', () => {
  it('la primera compra de una variante crea su fila con el costo adicional por defecto', async () => {
    const { service, repo } = makeService([fila('Silver')]);

    await service.compraRegistrada(compra('Silver Green', 55000));

    expect(repo.create).toHaveBeenCalledWith({
      marca: 'Curren',
      modelo: '9094 (Dama)',
      estilo: 'Silver Green',
      costoUnitario: 55000,
      costoAdicional: 25028,
      costoTotal: 80028,
    });
  });

  it('las siguientes compras de la variante no tocan su fila', async () => {
    const { service, repo } = makeService([fila('Silver')]);

    await service.compraRegistrada(compra('silver ', 99));

    expect(repo.create).not.toHaveBeenCalled();
    expect(repo.update).not.toHaveBeenCalled();
  });
});

describe('CostosSyncService.compraCorregida', () => {
  it('sin cambio de precio no hace nada', async () => {
    const { service, repo } = makeService([fila('Silver')]);

    await service.compraCorregida({
      anterior: { modelo: '9094 (Dama)', estilo: 'Silver' },
      nueva: compra('Silver', 50000),
      actualizarPrecio: false,
    });

    expect(repo.update).not.toHaveBeenCalled();
    expect(repo.create).not.toHaveBeenCalled();
  });

  it('un cambio de costo actualiza la fila de la variante con su costo adicional', async () => {
    const { service, repo } = makeService([
      fila('Silver', { costoAdicional: 30000 }),
    ]);

    await service.compraCorregida({
      anterior: { modelo: '9094 (Dama)', estilo: 'Silver' },
      nueva: compra('Silver', 50000),
      actualizarPrecio: true,
    });

    expect(repo.update).toHaveBeenCalledWith('p-Silver', {
      marca: 'Curren',
      modelo: '9094 (Dama)',
      estilo: 'Silver',
      costoUnitario: 50000,
      costoTotal: 80000,
    });
  });

  it('un cambio de estilo a una variante sin fila mueve la fila anterior', async () => {
    const { service, repo } = makeService([fila('Silver')]);

    await service.compraCorregida({
      anterior: { modelo: '9094 (Dama)', estilo: 'Silver' },
      nueva: compra('Silver Green', 55000),
      actualizarPrecio: true,
    });

    expect(repo.update).toHaveBeenCalledWith(
      'p-Silver',
      expect.objectContaining({ estilo: 'Silver Green', costoTotal: 80028 }),
    );
    expect(repo.create).not.toHaveBeenCalled();
  });

  it('un cambio de estilo a una variante que ya tiene fila actualiza esa y deja la anterior', async () => {
    const { service, repo } = makeService([
      fila('Silver'),
      fila('Silver Green'),
    ]);

    await service.compraCorregida({
      anterior: { modelo: '9094 (Dama)', estilo: 'Silver' },
      nueva: compra('silver green', 55000),
      actualizarPrecio: true,
    });

    expect(repo.update).toHaveBeenCalledTimes(1);
    expect(repo.update).toHaveBeenCalledWith(
      'p-Silver Green',
      expect.objectContaining({ estilo: 'Silver Green', costoUnitario: 55000 }),
    );
  });

  it('sin fila en ninguna de las dos variantes crea la nueva', async () => {
    const { service, repo } = makeService();

    await service.compraCorregida({
      anterior: { modelo: '9094 (Dama)', estilo: 'Silver' },
      nueva: compra('Silver Green', 55000),
      actualizarPrecio: true,
    });

    expect(repo.create).toHaveBeenCalledWith(
      expect.objectContaining({ estilo: 'Silver Green', costoTotal: 80028 }),
    );
  });
});

describe('CostosSyncService.inventarioRecalculado', () => {
  it('borra huerfanas por variante, crea las que faltan y respeta el costo adicional del admin', async () => {
    const { service, repo } = makeService([
      fila('Silver', { costoAdicional: 30000 }),
    ]);

    await service.inventarioRecalculado({
      variantes: [compra('Silver', 50000), compra('Silver Green', 55000)],
    });

    expect(repo.borrarHuerfanosSinPrecioManual).toHaveBeenCalledWith([
      { modelo: '9094 (Dama)', estilo: 'Silver' },
      { modelo: '9094 (Dama)', estilo: 'Silver Green' },
    ]);
    expect(repo.update).toHaveBeenCalledWith('p-Silver', {
      marca: 'Curren',
      costoUnitario: 50000,
      costoTotal: 80000,
    });
    expect(repo.create).toHaveBeenCalledWith(
      expect.objectContaining({
        estilo: 'Silver Green',
        costoAdicional: 25028,
        costoTotal: 80028,
      }),
    );
  });
});

describe('CostosSyncService.estiloRenombrado', () => {
  const renombre = {
    modelo: '9094 (Dama)',
    nombre: 'Curren 9094 (Dama)',
    anterior: 'Green',
    nuevo: 'Silver Green',
  };

  it('renombra la fila de la variante', async () => {
    const { service, repo } = makeService([fila('Green')]);

    await service.estiloRenombrado(renombre);

    expect(repo.update).toHaveBeenCalledWith('p-Green', {
      estilo: 'Silver Green',
    });
  });

  it('un cambio solo de mayusculas renombra la misma fila', async () => {
    const { service, repo } = makeService([fila('green')]);

    await service.estiloRenombrado({
      ...renombre,
      anterior: 'green',
      nuevo: 'Green',
    });

    expect(repo.update).toHaveBeenCalledWith('p-green', { estilo: 'Green' });
  });

  it('sin fila de la variante no hace nada', async () => {
    const { service, repo } = makeService([fila('Silver')]);

    await service.estiloRenombrado(renombre);

    expect(repo.update).not.toHaveBeenCalled();
  });

  it('rechaza si el modelo ya tiene precios del estilo nuevo', async () => {
    const { service, repo } = makeService([
      fila('Green'),
      fila('Silver Green'),
    ]);

    await expect(service.estiloRenombrado(renombre)).rejects.toBeInstanceOf(
      BusinessRuleViolation,
    );
    expect(repo.update).not.toHaveBeenCalled();
  });
});
