import 'reflect-metadata';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { ImportarComprasDto } from './importar-compras.dto';

const fila = {
  fecha: '2026-10-26',
  marca: 'Curren',
  modelo: '8365',
  estilo: 'Black Gold',
  cantidad: 2,
  costoUnitario: 90000,
  categoria: 'Reloj',
};

const validar = (body: unknown) =>
  validate(plainToInstance(ImportarComprasDto, body), { whitelist: true });

describe('ImportarComprasDto', () => {
  it('acepta un cuerpo válido de 1 fila', async () => {
    expect(await validar({ filas: [fila] })).toEqual([]);
  });

  it('acepta estilo vacío y una categoría no canónica', async () => {
    expect(
      await validar({ filas: [{ ...fila, estilo: '', categoria: 'xyz' }] }),
    ).toEqual([]);
  });

  it('rechaza filas vacías', async () => {
    expect(await validar({ filas: [] })).not.toEqual([]);
  });

  it('rechaza más de 200 filas', async () => {
    const filas = Array.from({ length: 201 }, () => fila);
    expect(await validar({ filas })).not.toEqual([]);
  });

  it('rechaza una fila sin modelo', async () => {
    const sinModelo: Partial<typeof fila> = { ...fila };
    delete sinModelo.modelo;
    expect(await validar({ filas: [sinModelo] })).not.toEqual([]);
  });

  it('rechaza una fecha con formato distinto de YYYY-MM-DD', async () => {
    expect(
      await validar({ filas: [{ ...fila, fecha: '26/10/2026' }] }),
    ).not.toEqual([]);
  });
});
