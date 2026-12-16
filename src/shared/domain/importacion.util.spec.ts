import { BusinessRuleViolation } from './domain-error';
import { exigirLimiteImportacion } from './importacion.util';

describe('exigirLimiteImportacion', () => {
  it('rechaza 0 y más de 200 filas', () => {
    expect(() => exigirLimiteImportacion(201)).toThrow(BusinessRuleViolation);
    expect(() => exigirLimiteImportacion(0)).toThrow(BusinessRuleViolation);
    expect(() => exigirLimiteImportacion(200)).not.toThrow();
  });
});
