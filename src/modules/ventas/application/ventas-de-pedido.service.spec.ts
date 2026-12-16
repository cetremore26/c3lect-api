import { fakeEventBus } from '../../../shared/testing/fakes';
import { VentasDePedidoAnuladas } from '../domain/venta-events';
import { VentasDePedidoService } from './ventas-de-pedido.service';

function makeService() {
  const repo = {
    createMany: jest.fn(),
    findByOrderId: jest.fn().mockResolvedValue([]),
    removeByOrderId: jest.fn(),
  };
  const events = fakeEventBus();
  // Por defecto, precios da el costo unitario + 25028 de empaque y envío.
  const costos = {
    costoTotal: jest.fn(
      (_modelo: string, _estilo: string | null, costoUnitario: number) =>
        Promise.resolve(costoUnitario + 25028),
    ),
    costoTotalSiExiste: jest.fn().mockResolvedValue(null),
  };
  const service = new VentasDePedidoService(repo as any, events, costos);
  return { service, repo, events, costos };
}

describe('VentasDePedidoService', () => {
  afterEach(() => jest.useRealTimers());

  it('la fecha de la venta es el día de Bogotá', async () => {
    jest.useFakeTimers().setSystemTime(new Date('2026-11-11T03:30:00Z'));
    const { service, repo } = makeService();

    await service.registrar({
      orderId: 'order-1',
      cliente: 'Cliente Test',
      celular: null,
      lineas: [
        {
          marca: 'Rolex',
          modelo: 'Submariner',
          estilo: null,
          cantidad: 1,
          precioUnitario: 1000,
          costoUnitario: 600,
        },
      ],
    });

    const [filas] = repo.createMany.mock.calls[0];
    expect(filas[0].fecha.toISOString()).toBe('2026-11-10T00:00:00.000Z');
  });

  it('registra una venta "Plataforma" pagada por cada unidad del pedido', async () => {
    const { service, repo } = makeService();

    await service.registrar({
      orderId: 'order-1',
      cliente: 'Cliente Test',
      celular: '3000000000',
      lineas: [
        {
          marca: 'Rolex',
          modelo: 'Submariner',
          estilo: 'Black Gold',
          cantidad: 2,
          precioUnitario: 100000,
          costoUnitario: 60000,
        },
      ],
    });

    const [filas] = repo.createMany.mock.calls[0];
    expect(filas).toHaveLength(2);
    expect(filas[0]).toEqual(
      expect.objectContaining({
        orderId: 'order-1',
        cliente: 'Cliente Test',
        celular: '3000000000',
        marca: 'Rolex',
        modelo: 'Submariner',
        estilo: 'Black Gold',
        precioVenta: 100000,
        costoProducto: 85028,
        abono: 100000,
        saldoPendiente: 0,
        gananciaNeta: 14972,
        fuente: 'Plataforma',
        estado: 'Pagado',
      }),
    );
  });

  it('el costo de cada unidad es el costo total de precios, no el unitario de inventario', async () => {
    const { service, repo, costos } = makeService();
    // Caso real: Fossil BQ1420 con costo adicional de 30000 fijado a mano.
    costos.costoTotal.mockResolvedValue(488000);

    await service.registrar({
      orderId: 'order-1',
      cliente: 'Cliente Test',
      celular: null,
      lineas: [
        {
          marca: 'Fossil',
          modelo: 'BQ1420',
          estilo: 'Oro Rosa',
          cantidad: 1,
          precioUnitario: 636650,
          costoUnitario: 458000,
        },
      ],
    });

    expect(costos.costoTotal).toHaveBeenCalledWith(
      'BQ1420',
      'Oro Rosa',
      458000,
    );
    const [filas] = repo.createMany.mock.calls[0];
    expect(filas[0]).toEqual(
      expect.objectContaining({
        costoProducto: 488000,
        gananciaNeta: 148650,
      }),
    );
  });

  it('anular borra las ventas del pedido y publica lo despachado agrupado', async () => {
    const { service, repo, events } = makeService();
    repo.findByOrderId.mockResolvedValue([
      { marca: 'Rolex', modelo: 'Submariner', estilo: 'Black Gold' },
      { marca: 'Rolex', modelo: 'Submariner', estilo: 'black gold' },
    ]);
    await service.anular('order-1');
    expect(repo.removeByOrderId).toHaveBeenCalledWith('order-1');
    expect(events.of(VentasDePedidoAnuladas)[0].anulacion).toEqual({
      orderId: 'order-1',
      lineas: [
        {
          marca: 'Rolex',
          modelo: 'Submariner',
          estilo: 'Black Gold',
          cantidad: 2,
        },
      ],
    });
  });

  it('anular sin ventas no publica nada', async () => {
    const { service, repo, events } = makeService();
    repo.findByOrderId.mockResolvedValue([]);
    await service.anular('order-1');
    expect(events.publish).not.toHaveBeenCalled();
  });
});
