import 'reflect-metadata';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { ImportarPreciosDto } from './importar-precios.dto';

const fila = {
  marca: 'Curren',
  modelo: '8365',
  estilo: 'Black Gold',
  costoUnitario: 90000,
  costoAdicional: 25028,
  precioPublico: 250000,
  precioCierre: 220000,
};

const validar = (body: unknown) =>
  validate(plainToInstance(ImportarPreciosDto, body), { whitelist: true });

describe('ImportarPreciosDto', () => {
  it('acepta un cuerpo válido de 1 fila', async () => {
    expect(await validar({ filas: [fila] })).toEqual([]);
  });

  it('acepta estilo vacío y números omitidos', async () => {
    expect(
      await validar({
        filas: [{ marca: 'Curren', modelo: '8365', estilo: '' }],
      }),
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

  it('rechaza un número negativo o decimal', async () => {
    expect(
      await validar({ filas: [{ ...fila, precioCierre: -1 }] }),
    ).not.toEqual([]);
    expect(
      await validar({ filas: [{ ...fila, costoAdicional: 1.5 }] }),
    ).not.toEqual([]);
  });
});
