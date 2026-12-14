import { BusinessRuleViolation } from '../../../shared/domain/domain-error';
import {
  mismoEstilo,
  normalizarEstilo,
} from '../../../shared/domain/estilo.util';

/**
 * Todo lo que se compra tiene estilo (color, familia olfativa…), también los
 * accesorios: así cada unidad cae en una sola fila de inventario y precios, y
 * el recálculo puede repartir el stock por estilo.
 */
export function exigirEstiloDeCompra(estilo: string | null | undefined): void {
  if (normalizarEstilo(estilo) === '') {
    throw new BusinessRuleViolation('Indica el estilo de la compra.');
  }
}

/** Las unidades y los pesos van enteros; los decimales son un error de captura. */
export function exigirEnterosDeCompra(
  cantidad: number,
  costoUnitario: number,
): void {
  if (!Number.isInteger(cantidad)) {
    throw new BusinessRuleViolation('La cantidad debe ser un número entero.');
  }
  if (!Number.isInteger(costoUnitario)) {
    throw new BusinessRuleViolation(
      'El costo unitario debe ser un número entero de pesos.',
    );
  }
}

export function costoTotalCompra(
  cantidad: number,
  costoUnitario: number,
): number {
  return cantidad * costoUnitario;
}

export interface CompraExistente {
  fecha: Date;
  marca: string | null;
  modelo: string;
  estilo: string;
  cantidad: number;
  costoUnitario: number;
  categoria: string;
}

export interface CompraCambios {
  fecha?: string;
  marca?: string;
  modelo?: string;
  estilo?: string;
  /** Ver `CompraData.estiloExistente`: no se guarda en la compra. */
  estiloExistente?: string;
  cantidad?: number;
  costoUnitario?: number;
  categoria?: string;
}

export interface CompraUpdatePlan {
  fecha: Date;
  marca: string | null;
  modelo: string;
  estilo: string;
  cantidad: number;
  costoUnitario: number;
  costoTotal: number;
  categoria: string;
  /** Cambió el modelo o el estilo — hay que mover el stock de una fila de inventario a otra. */
  filaCambio: boolean;
  /** Cambió marca y/o modelo — hay que renombrar (o crear) el Product asociado. */
  identidadCambio: boolean;
  /** Si hay que tocar PrecioProducto: cambió el costo, o cambió a qué variante (modelo, estilo) pertenece. */
  actualizarPrecio: boolean;
}

// Toda la decisión de "qué cambió y qué hay que tocar" en un solo lugar, pura
// y testeable sin Prisma — la transacción en el repositorio solo ejecuta lo
// que este plan ya decidió, sin volver a interpretar el dto.
export function planCompraUpdate(
  existing: CompraExistente,
  dto: CompraCambios,
): CompraUpdatePlan {
  const marca = dto.marca ?? existing.marca;
  const modelo = dto.modelo ?? existing.modelo;
  const estilo =
    dto.estilo === undefined ? existing.estilo : normalizarEstilo(dto.estilo);
  const cantidad = dto.cantidad ?? existing.cantidad;
  const costoUnitario = dto.costoUnitario ?? existing.costoUnitario;
  const categoria = dto.categoria ?? existing.categoria;
  exigirEstiloDeCompra(estilo);
  const modeloCambio = Boolean(dto.modelo && dto.modelo !== existing.modelo);
  const filaCambio = modeloCambio || !mismoEstilo(estilo, existing.estilo);
  // El estilo no cuenta: los productos no se renombran por estilo.
  const identidadCambio =
    modeloCambio || (dto.marca !== undefined && dto.marca !== existing.marca);

  return {
    fecha: dto.fecha ? new Date(dto.fecha) : existing.fecha,
    marca,
    modelo,
    estilo,
    cantidad,
    costoUnitario,
    costoTotal: costoTotalCompra(cantidad, costoUnitario),
    categoria,
    filaCambio,
    identidadCambio,
    actualizarPrecio:
      dto.costoUnitario !== undefined || identidadCambio || filaCambio,
  };
}
