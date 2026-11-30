import { Logger } from '@nestjs/common';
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

/** Repositorio en memoria: findByModeloEstilo compara modelo y estilo como el real. */
function makeService(filas: Fila[] = []) {
  const buscar = (modelo: string, estilo: string) =>
    filas.find(
      (f) =>
        f.modelo.toLowerCase() === modelo.trim().toLowerCase() &&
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
      costoUnitario: 50000,
      costoTotal: 80000,
    });
    expect(repo.create).not.toHaveBeenCalled();
  });

  it('dos compras del mismo estilo, una se corrige a otro estilo: la fila original queda intacta con su costo adicional manual', async () => {
    const original = fila('Silver', {
      costoAdicional: 30000,
      costoTotal: 75000,
    });
    const { service, repo } = makeService([original]);

    await service.compraCorregida({
      anterior: { modelo: '9094 (Dama)', estilo: 'Silver' },
      nueva: compra('Silver Green', 55000),
      actualizarPrecio: true,
    });

    // Nunca se mueve ni se toca la fila anterior: la otra compra sigue en ella.
    expect(repo.update).not.toHaveBeenCalled();
    expect(original).toMatchObject({
      estilo: 'Silver',
      costoAdicional: 30000,
      costoTotal: 75000,
    });
    // La variante nueva nace con el costo adicional de la anterior, sin precios manuales.
    expect(repo.create).toHaveBeenCalledWith({
      marca: 'Curren',
      modelo: '9094 (Dama)',
      estilo: 'Silver Green',
      costoUnitario: 55000,
      costoAdicional: 30000,
      costoTotal: 85000,
    });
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
      expect.objectContaining({ costoUnitario: 55000, costoTotal: 80028 }),
    );
    expect(repo.create).not.toHaveBeenCalled();
  });

  it('sin fila en ninguna de las dos variantes crea la nueva con el costo adicional por defecto', async () => {
    const { service, repo } = makeService();

    await service.compraCorregida({
      anterior: { modelo: '9094 (Dama)', estilo: 'Silver' },
      nueva: compra('Silver Green', 55000),
      actualizarPrecio: true,
    });

    expect(repo.create).toHaveBeenCalledWith(
      expect.objectContaining({
        estilo: 'Silver Green',
        costoAdicional: 25028,
        costoTotal: 80028,
      }),
    );
  });

  it('encuentra la variante aunque el modelo venga con otras mayusculas o espacios', async () => {
    const { service, repo } = makeService([fila('Silver')]);

    await service.compraCorregida({
      anterior: { modelo: '9094 (dama) ', estilo: 'Silver' },
      nueva: { ...compra('silver', 50000), modelo: '9094 (DAMA)' },
      actualizarPrecio: true,
    });

    expect(repo.update).toHaveBeenCalledWith(
      'p-Silver',
      expect.objectContaining({ costoUnitario: 50000 }),
    );
    expect(repo.create).not.toHaveBeenCalled();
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

  it('sin fila de la variante no escribe nada y lo deja registrado', async () => {
    const warn = jest.spyOn(Logger.prototype, 'warn').mockImplementation();
    const { service, repo } = makeService([fila('Silver')]);

    await service.estiloRenombrado(renombre);

    expect(repo.update).not.toHaveBeenCalled();
    expect(warn).toHaveBeenCalledWith(
      expect.stringContaining('Curren 9094 (Dama)'),
    );
    warn.mockRestore();
  });

  it('busca el modelo sin distinguir mayusculas y, si no aparece, por el nombre completo', async () => {
    const legada = fila('Green', {
      id: 'p-legada',
      modelo: 'Curren 9094 (Dama)',
    });
    const { service, repo } = makeService([legada]);

    await service.estiloRenombrado({ ...renombre, modelo: '9094 (DAMA)' });

    expect(repo.findByModeloEstilo).toHaveBeenCalledWith(
      '9094 (DAMA)',
      'Green',
    );
    expect(repo.findByModeloEstilo).toHaveBeenCalledWith(
      'Curren 9094 (Dama)',
      'Green',
    );
    expect(repo.update).toHaveBeenCalledWith('p-legada', {
      estilo: 'Silver Green',
    });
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
