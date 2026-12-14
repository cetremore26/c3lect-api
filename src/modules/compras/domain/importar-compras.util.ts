import { BusinessRuleViolation } from '../../../shared/domain/domain-error';
import { mismoEstilo, mismoModelo } from '../../../shared/domain/estilo.util';
import { MAX_FILAS_IMPORTACION } from '../../../shared/domain/importacion.util';
import { exigirEstiloDeCompra } from './compras.util';

export interface FilaCompraImport {
  fecha: string;
  marca: string;
  modelo: string;
  estilo: string;
  cantidad: number;
  costoUnitario: number;
  categoria: string;
}

export type EstadoFilaCompra =
  | 'nueva'
  | 'repetida'
  | 'repetida_en_lo_pegado'
  | 'error';

export interface RevisionFilaCompra {
  indice: number;
  estado: EstadoFilaCompra;
  mensajes: string[];
}

export interface CompraParaComparar {
  fecha: Date;
  modelo: string;
  estilo: string;
  cantidad: number;
  costoUnitario: number;
}

const CATEGORIAS = ['Reloj', 'Perfume', 'Accesorio'] as const;

/** Forma canónica de la categoría (sin distinguir mayúsculas), o null si no es válida. */
export function categoriaCanonica(
  categoria: string,
): 'Reloj' | 'Perfume' | 'Accesorio' | null {
  const clave = (categoria ?? '').trim().toLowerCase();
  return CATEGORIAS.find((c) => c.toLowerCase() === clave) ?? null;
}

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

function fechaValida(fecha: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(fecha ?? '')) return false;
  const d = new Date(`${fecha}T00:00:00.000Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === fecha;
}

function mensajesDeError(f: FilaCompraImport): string[] {
  const mensajes: string[] = [];
  if (!fechaValida(f.fecha)) mensajes.push('La fecha no es válida.');
  if ((f.marca ?? '').trim() === '') mensajes.push('Indica la marca.');
  if ((f.modelo ?? '').trim() === '') mensajes.push('Indica el modelo.');
  try {
    exigirEstiloDeCompra(f.estilo);
  } catch (e) {
    mensajes.push((e as Error).message);
  }
  if (categoriaCanonica(f.categoria) === null) {
    mensajes.push('La categoría debe ser Reloj, Perfume o Accesorio.');
  }
  if (!Number.isInteger(f.cantidad) || f.cantidad <= 0) {
    mensajes.push('La cantidad debe ser un entero mayor que cero.');
  }
  if (!Number.isFinite(f.costoUnitario) || f.costoUnitario < 0) {
    mensajes.push('El costo no puede ser negativo.');
  }
  return mensajes;
}

type Clave = Pick<
  FilaCompraImport,
  'fecha' | 'modelo' | 'estilo' | 'cantidad' | 'costoUnitario'
>;

/** Colapsa los espacios internos (solo para comparar; no cambia lo que se guarda). */
function colapsar(texto: string): string {
  return (texto ?? '').replace(/\s+/g, ' ');
}

function mismaCompra(a: Clave, b: Clave): boolean {
  return (
    a.fecha === b.fecha &&
    mismoModelo(colapsar(a.modelo), colapsar(b.modelo)) &&
    mismoEstilo(colapsar(a.estilo), colapsar(b.estilo)) &&
    a.cantidad === b.cantidad &&
    a.costoUnitario === b.costoUnitario
  );
}

/**
 * Clasifica cada fila pegada: nueva, repetida (ya existe una compra igual),
 * repetida_en_lo_pegado (igual a una fila anterior válida) o error. No lanza
 * por filas malas: junta los motivos en `mensajes`.
 */
export function revisarFilasCompra(
  filas: FilaCompraImport[],
  existentes: CompraParaComparar[],
): RevisionFilaCompra[] {
  const yaVistas: Clave[] = [];
  const guardadas: Clave[] = existentes.map((e) => ({
    ...e,
    fecha: e.fecha.toISOString().slice(0, 10),
  }));
  return filas.map((f, indice) => {
    const mensajes = mensajesDeError(f);
    if (mensajes.length > 0) return { indice, estado: 'error', mensajes };
    if (guardadas.some((g) => mismaCompra(g, f))) {
      return { indice, estado: 'repetida', mensajes: [] };
    }
    if (yaVistas.some((v) => mismaCompra(v, f))) {
      return { indice, estado: 'repetida_en_lo_pegado', mensajes: [] };
    }
    yaVistas.push(f);
    return { indice, estado: 'nueva', mensajes: [] };
  });
}
