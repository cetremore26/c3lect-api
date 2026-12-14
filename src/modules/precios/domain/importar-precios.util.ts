import { BusinessRuleViolation } from '../../../shared/domain/domain-error';

/** Mismo tope que compras; se repite aquí porque precios no importa de compras en dominio. */
export const MAX_FILAS_IMPORTACION = 200;

/** Rechaza un lote vacío o mayor al tope. */
export function exigirLimiteImportacion(n: number): void {
  if (n === 0) {
    throw new BusinessRuleViolation('No hay filas para importar.');
  }
  if (n > MAX_FILAS_IMPORTACION) {
    throw new BusinessRuleViolation(
      `Se pueden importar hasta ${MAX_FILAS_IMPORTACION} filas a la vez.`,
    );
  }
}

/** Fila de precios pegada desde el Excel. */
export interface FilaPrecioImport {
  marca: string;
  modelo: string;
  estilo: string;
  costoUnitario?: number | null;
  costoAdicional?: number | null;
  precioPublico?: number | null;
  precioCierre?: number | null;
}

export type CampoPrecio = 'costoAdicional' | 'precioPublico' | 'precioCierre';

export interface CambioPrecio {
  campo: CampoPrecio;
  antes: number | null;
  despues: number;
}

export type EstadoFilaPrecio =
  | 'cambia'
  | 'sin_cambios'
  | 'sin_compra'
  | 'error';

export interface RevisionFilaPrecio {
  indice: number;
  estado: EstadoFilaPrecio;
  mensajes: string[];
  cambios: CambioPrecio[];
  avisoCostoUnitario: { excel: number; app: number } | null;
  noPublicado: boolean;
}

/** Valores actuales en la app (subconjunto de PrecioProducto). */
export interface PrecioActual {
  costoUnitario: number;
  costoAdicional: number;
  precioPublico: number | null;
  precioCierre: number | null;
}

const CAMPOS_CAMBIABLES: CampoPrecio[] = [
  'costoAdicional',
  'precioPublico',
  'precioCierre',
];

const esVacio = (v: number | null | undefined): v is null | undefined =>
  v === null || v === undefined;

const esPesosValidos = (v: number): boolean => Number.isInteger(v) && v >= 0;

/**
 * Revisa una fila de precios pegada contra el precio actual de la app.
 * Solo costoAdicional, precioPublico y precioCierre pueden cambiar; el costo
 * unitario solo genera un aviso. Un valor vacío nunca cuenta como cambio.
 */
export function revisarFilaPrecio(
  indice: number,
  fila: FilaPrecioImport,
  actual: PrecioActual | null,
  publicado: boolean,
): RevisionFilaPrecio {
  const base = {
    indice,
    cambios: [] as CambioPrecio[],
    avisoCostoUnitario: null,
    noPublicado: false,
  };

  if (!actual) {
    return {
      ...base,
      estado: 'sin_compra',
      mensajes: ['Sin compra registrada: importa primero la compra.'],
    };
  }

  const mensajes: string[] = [];
  const campos: Array<'costoUnitario' | CampoPrecio> = [
    'costoUnitario',
    ...CAMPOS_CAMBIABLES,
  ];
  for (const campo of campos) {
    const v = fila[campo];
    if (!esVacio(v) && !esPesosValidos(v)) {
      mensajes.push(
        `${campo}: debe ser un número entero de pesos mayor o igual a cero.`,
      );
    }
  }
  if (mensajes.length > 0) {
    return { ...base, estado: 'error', mensajes };
  }

  const cambios: CambioPrecio[] = [];
  for (const campo of CAMPOS_CAMBIABLES) {
    const nuevo = fila[campo];
    if (esVacio(nuevo)) continue;
    if (nuevo !== actual[campo]) {
      cambios.push({ campo, antes: actual[campo], despues: nuevo });
    }
  }

  const avisoCostoUnitario =
    !esVacio(fila.costoUnitario) && fila.costoUnitario !== actual.costoUnitario
      ? { excel: fila.costoUnitario, app: actual.costoUnitario }
      : null;

  const noPublicado =
    !publicado && cambios.some((c) => c.campo === 'precioPublico');

  return {
    indice,
    estado: cambios.length > 0 ? 'cambia' : 'sin_cambios',
    mensajes,
    cambios,
    avisoCostoUnitario,
    noPublicado,
  };
}
