import 'reflect-metadata';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { CreateCompraDto } from './create-compra.dto';
import { UpdateCompraDto } from './update-compra.dto';

const base = {
  fecha: '2026-11-28',
  marca: 'Curren',
  modelo: '8365',
  estilo: 'Black Gold',
  cantidad: 1,
  costoUnitario: 90000,
  categoria: 'Reloj',
};

// El ValidationPipe global usa whitelist: un campo sin decoradores se
// descarta sin avisar, así que estiloExistente debe estar declarado.
describe('DTOs de compra: estiloExistente', () => {
  it('create lo acepta y lo conserva', async () => {
    const dto = plainToInstance(CreateCompraDto, {
      ...base,
      estiloExistente: 'Black Silver',
    });
    expect(await validate(dto, { whitelist: true })).toEqual([]);
    expect(dto.estiloExistente).toBe('Black Silver');
  });

  it('update lo acepta y lo conserva', async () => {
    const dto = plainToInstance(UpdateCompraDto, {
      estilo: 'Black Gold',
      estiloExistente: 'Black Silver',
    });
    expect(await validate(dto, { whitelist: true })).toEqual([]);
    expect(dto.estiloExistente).toBe('Black Silver');
  });

  it.each([
    ['create', CreateCompraDto, base],
    ['update', UpdateCompraDto, {}],
  ] as const)(
    '%s rechaza un estiloExistente de más de 80 caracteres o que no es texto',
    async (_, Dto, datos) => {
      for (const estiloExistente of ['x'.repeat(81), 5]) {
        const errores = await validate(
          plainToInstance(Dto, { ...datos, estiloExistente }),
        );
        expect(errores.map((e) => e.property)).toEqual(['estiloExistente']);
      }
    },
  );
});
