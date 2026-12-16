import 'reflect-metadata';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import {
  ConfirmarImportacionVentasDto,
  ImportarVentasDto,
} from './importar-ventas.dto';

const fila = {
  fecha: '2026-10-26',
  cliente: 'Ana Pérez',
  celular: '3001234567',
  marca: 'Curren',
  modelo: '8365',
  estilo: 'Black Gold',
  precioVenta: 150000,
  costoProducto: 90000,
  costoEnvio: 0,
  abono: 150000,
  fuente: 'WhatsApp',
  estado: 'Pagado',
};

const validar = (body: unknown) =>
  validate(plainToInstance(ImportarVentasDto, body), { whitelist: true });
const validarConfirmar = (body: unknown) =>
  validate(plainToInstance(ConfirmarImportacionVentasDto, body), {
    whitelist: true,
  });

describe('ImportarVentasDto', () => {
  it('acepta una fila válida', async () => {
    expect(await validar({ filas: [fila] })).toEqual([]);
  });

  it('acepta costoProducto y fuente null u omitidos, y celular omitido', async () => {
    expect(
      await validar({
        filas: [{ ...fila, costoProducto: null, fuente: null }],
      }),
    ).toEqual([]);
    const { costoProducto, fuente, celular, ...resto } = fila;
    void costoProducto;
    void fuente;
    void celular;
    expect(await validar({ filas: [resto] })).toEqual([]);
  });

  it('rechaza filas vacías y más de 200', async () => {
    expect(await validar({ filas: [] })).not.toEqual([]);
    const filas = Array.from({ length: 201 }, () => fila);
    expect(await validar({ filas })).not.toEqual([]);
  });

  it.each(['precioVenta', 'costoEnvio', 'abono', 'costoProducto'])(
    'rechaza %s negativo o decimal',
    async (campo) => {
      expect(await validar({ filas: [{ ...fila, [campo]: -1 }] })).not.toEqual(
        [],
      );
      expect(await validar({ filas: [{ ...fila, [campo]: 1.5 }] })).not.toEqual(
        [],
      );
    },
  );

  it.each([
    ['cliente', 151],
    ['marca', 151],
    ['modelo', 151],
    ['estilo', 151],
    ['celular', 31],
    ['fuente', 51],
    ['estado', 51],
  ])('rechaza %s de más de lo permitido', async (campo, largo) => {
    expect(
      await validar({ filas: [{ ...fila, [campo]: 'x'.repeat(largo) }] }),
    ).not.toEqual([]);
  });

  it('rechaza una fecha con formato distinto de YYYY-MM-DD', async () => {
    expect(
      await validar({ filas: [{ ...fila, fecha: '26/10/2026' }] }),
    ).not.toEqual([]);
  });
});

describe('ConfirmarImportacionVentasDto', () => {
  it('acepta incluidas válidas', async () => {
    expect(
      await validarConfirmar({ filas: [fila, fila], incluidas: [0, 1] }),
    ).toEqual([]);
  });

  it.each([[[]], [[-1]], [[1.5]], [[0, 0]], [['a']]])(
    'rechaza incluidas %j',
    async (incluidas) => {
      expect(await validarConfirmar({ filas: [fila], incluidas })).not.toEqual(
        [],
      );
    },
  );

  it('rechaza incluidas ausentes', async () => {
    expect(await validarConfirmar({ filas: [fila] })).not.toEqual([]);
  });
});
