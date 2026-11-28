import { Logger } from '@nestjs/common';
import { buildProductId } from '../domain/product-id';
import { CatalogSyncService } from './catalog-sync.service';

function makeService(variantes: object[] = []) {
  const repo = {
    setDisponibilidadPorNombre: jest.fn().mockResolvedValue(1),
    habilitarPorNombre: jest.fn().mockResolvedValue(1),
    renombrar: jest.fn().mockResolvedValue(0),
    findByMarcaModelo: jest.fn().mockResolvedValue(variantes),
    existsId: jest.fn().mockResolvedValue(false),
    createStub: jest.fn(),
    enable: jest.fn(),
    setMarca: jest.fn(),
  };
  const service = new CatalogSyncService(repo as any);
  return { service, repo };
}

const ingreso = {
  marca: 'Rolex',
  modelo: 'Submariner',
  categoria: 'Reloj',
  stock: 5,
  renombradoDesde: null,
};

describe('CatalogSyncService', () => {
  it('agotar deshabilita las variantes por el nombre exacto si viene, o por "marca modelo"', async () => {
    const { service, repo } = makeService();

    await service.agotar({
      marca: 'Rolex',
      modelo: 'Submariner',
      nombreProducto: 'ROLEX Submariner',
    });
    await service.agotar({
      marca: 'Rolex',
      modelo: 'Submariner',
      nombreProducto: null,
    });

    expect(repo.setDisponibilidadPorNombre.mock.calls).toEqual([
      ['ROLEX Submariner', false, undefined],
      ['Rolex Submariner', false, undefined],
    ]);
  });

  it('reponer solo habilita variantes no ocultas por el admin', async () => {
    const { service, repo } = makeService();

    await service.reponer({
      marca: null,
      modelo: 'Organizador',
      nombreProducto: null,
    });

    expect(repo.habilitarPorNombre).toHaveBeenCalledWith(
      'Organizador',
      undefined,
    );
    expect(repo.setDisponibilidadPorNombre).not.toHaveBeenCalled();
  });

  describe('por estilo', () => {
    const base = { marca: 'Curren', modelo: '8365', nombreProducto: null };

    it('agotar con estilo deshabilita solo esa variante', async () => {
      const { service, repo } = makeService();
      await service.agotar({ ...base, estilo: 'Black Gold' });
      expect(repo.setDisponibilidadPorNombre).toHaveBeenCalledWith(
        'Curren 8365',
        false,
        'Black Gold',
      );
    });

    it('agotar sin estilo deshabilita todas', async () => {
      const { service, repo } = makeService();
      await service.agotar({ ...base, estilo: null });
      expect(repo.setDisponibilidadPorNombre).toHaveBeenCalledWith(
        'Curren 8365',
        false,
        null,
      );
    });

    it('reponer con estilo pasa el estilo al repositorio', async () => {
      const { service, repo } = makeService();
      await service.reponer({ ...base, estilo: 'Black Gold' });
      expect(repo.habilitarPorNombre).toHaveBeenCalledWith(
        'Curren 8365',
        'Black Gold',
      );
    });

    const ing = {
      marca: 'Curren',
      modelo: '8365',
      categoria: 'Reloj',
      estilo: ' black gold ',
      stock: 2,
      renombradoDesde: null,
    };

    it('sincronizarIngreso con estilo existente habilita solo esa variante', async () => {
      const { service, repo } = makeService([
        {
          id: 'g',
          estilo: 'Black Gold',
          disponible: false,
          ocultoPorAdmin: false,
          marca: 'Curren',
        },
        {
          id: 's',
          estilo: 'Black Silver',
          disponible: false,
          ocultoPorAdmin: false,
          marca: 'Curren',
        },
      ]);
      await service.sincronizarIngreso(ing);
      expect(repo.enable).toHaveBeenCalledWith(['g']);
      expect(repo.createStub).not.toHaveBeenCalled();
    });

    it('sincronizarIngreso con estilo nuevo crea un borrador y no habilita otras variantes', async () => {
      const { service, repo } = makeService([
        {
          id: 's',
          estilo: 'Black Silver',
          disponible: false,
          ocultoPorAdmin: false,
          marca: 'Curren',
        },
      ]);
      await service.sincronizarIngreso({ ...ing, estilo: 'Black Gold' });
      expect(repo.createStub).toHaveBeenCalledWith({
        id: buildProductId('reloj', 'Curren', '8365', 'Black Gold'),
        nombre: 'Curren 8365',
        cat: 'reloj',
        marca: 'Curren',
        estilo: 'Black Gold',
      });
      expect(repo.enable).not.toHaveBeenCalled();
    });

    it('sincronizarIngreso con estilo nuevo no crea el borrador si el id ya existe', async () => {
      const { service, repo } = makeService([]);
      repo.existsId.mockResolvedValue(true);
      await service.sincronizarIngreso({ ...ing, estilo: 'Black Gold' });
      expect(repo.existsId).toHaveBeenCalledWith(
        buildProductId('reloj', 'Curren', '8365', 'Black Gold'),
      );
      expect(repo.createStub).not.toHaveBeenCalled();
    });

    it('con estilo que coincide con una variante ocultoPorAdmin no crea borrador ni habilita', async () => {
      const { service, repo } = makeService([
        {
          id: 'g',
          estilo: 'Black Gold',
          disponible: false,
          ocultoPorAdmin: true,
          marca: 'Curren',
        },
        {
          id: 's',
          estilo: 'Black Silver',
          disponible: false,
          ocultoPorAdmin: false,
          marca: 'Curren',
        },
      ]);
      await service.sincronizarIngreso(ing);
      expect(repo.createStub).not.toHaveBeenCalled();
      expect(repo.enable).not.toHaveBeenCalled();
    });

    describe('aviso sin variante', () => {
      let warn: jest.SpyInstance;
      beforeEach(() => {
        warn = jest.spyOn(Logger.prototype, 'warn').mockImplementation();
      });
      afterEach(() => warn.mockRestore());

      it('agotar y reponer avisan si el estilo no coincide con ninguna variante', async () => {
        const { service, repo } = makeService();
        repo.setDisponibilidadPorNombre.mockResolvedValue(0);
        repo.habilitarPorNombre.mockResolvedValue(0);
        await service.agotar({ ...base, estilo: 'Black Gold' });
        await service.reponer({ ...base, estilo: 'Black Gold' });
        expect(warn).toHaveBeenCalledTimes(2);
        expect(warn).toHaveBeenCalledWith(
          'No hay variante del catálogo con estilo "Black Gold" para "Curren 8365"; no se cambió la disponibilidad.',
        );
      });

      it('no avisa si hay coincidencia o si no hay estilo', async () => {
        const { service, repo } = makeService();
        await service.agotar({ ...base, estilo: 'Black Gold' });
        repo.setDisponibilidadPorNombre.mockResolvedValue(0);
        repo.habilitarPorNombre.mockResolvedValue(0);
        await service.agotar({ ...base, estilo: null });
        await service.reponer({ ...base, estilo: null });
        expect(warn).not.toHaveBeenCalled();
      });
    });

    it('sincronizarIngreso sin estilo habilita todas las variantes', async () => {
      const { service, repo } = makeService([
        {
          id: 'g',
          estilo: 'Black Gold',
          disponible: false,
          ocultoPorAdmin: false,
          marca: 'Curren',
        },
        {
          id: 's',
          estilo: 'Black Silver',
          disponible: false,
          ocultoPorAdmin: false,
          marca: 'Curren',
        },
      ]);
      await service.sincronizarIngreso({ ...ing, estilo: null });
      expect(repo.enable).toHaveBeenCalledWith(['g', 's']);
    });
  });

  describe('sincronizarIngreso', () => {
    it('un ingreso de mercancía no re-publica variantes ocultas por el admin', async () => {
      const { service, repo } = makeService([
        { id: 'a', disponible: false, ocultoPorAdmin: true, marca: 'Rolex' },
        { id: 'b', disponible: false, ocultoPorAdmin: false, marca: 'Rolex' },
      ]);
      await service.sincronizarIngreso(ingreso);
      expect(repo.enable).toHaveBeenCalledWith(['b']);
    });

    it('crea un producto stub pendiente si hay stock y no existe ninguna variante', async () => {
      const { service, repo } = makeService([]);

      await service.sincronizarIngreso(ingreso);

      expect(repo.createStub).toHaveBeenCalledWith({
        id: 'r-rolex-submariner',
        nombre: 'Rolex Submariner',
        cat: 'reloj',
        marca: 'Rolex',
        estilo: '',
      });
    });

    it('no crea el stub si el id ya existe (colision de slug), sin romper la transaccion', async () => {
      const { service, repo } = makeService([]);
      repo.existsId.mockResolvedValue(true);

      await service.sincronizarIngreso(ingreso);

      expect(repo.createStub).not.toHaveBeenCalled();
    });

    it('no crea producto si no hay stock disponible', async () => {
      const { service, repo } = makeService([]);

      await service.sincronizarIngreso({ ...ingreso, stock: 0 });
      await service.sincronizarIngreso({ ...ingreso, stock: null });

      expect(repo.findByMarcaModelo).not.toHaveBeenCalled();
      expect(repo.createStub).not.toHaveBeenCalled();
    });

    it('habilita variantes deshabilitadas y completa la marca faltante', async () => {
      const { service, repo } = makeService([
        { id: 'a', disponible: false, marca: null },
        { id: 'b', disponible: true, marca: 'Rolex' },
      ]);

      await service.sincronizarIngreso(ingreso);

      expect(repo.enable).toHaveBeenCalledWith(['a']);
      expect(repo.setMarca).toHaveBeenCalledWith(['a'], 'Rolex');
      expect(repo.createStub).not.toHaveBeenCalled();
    });

    it('con renombre, renombra el producto existente en vez de crear uno nuevo', async () => {
      const { service, repo } = makeService();
      repo.renombrar.mockResolvedValue(1);

      await service.sincronizarIngreso({
        ...ingreso,
        modelo: 'Daytona',
        renombradoDesde: { marca: 'Rolex', modelo: 'Submariner' },
      });

      expect(repo.renombrar).toHaveBeenCalledWith(
        'Rolex Submariner',
        'Rolex Daytona',
        'Rolex',
      );
      expect(repo.findByMarcaModelo).not.toHaveBeenCalled();
    });

    it('con renombre pero nada que renombrar, cae a la sincronizacion normal', async () => {
      const { service, repo } = makeService([]);

      await service.sincronizarIngreso({
        ...ingreso,
        modelo: 'Daytona',
        renombradoDesde: { marca: 'Rolex', modelo: 'Submariner' },
      });

      expect(repo.createStub).toHaveBeenCalledWith(
        expect.objectContaining({ nombre: 'Rolex Daytona' }),
      );
    });
  });
});
