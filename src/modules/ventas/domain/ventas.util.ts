import { BusinessRuleViolation } from '../../../shared/domain/domain-error';
import {
  mismoEstilo,
  normalizarEstilo,
} from '../../../shared/domain/estilo.util';
import { calcGananciaPorVenta } from './ganancia';

/**
 * Toda venta manual indica su estilo: inventario y precios identifican cada
 * variante por modelo y estilo, y el recálculo cuenta la venta en esa variante.
 */
export function exigirEstiloDeVenta(estilo: string | null | undefined): void {
  if (normalizarEstilo(estilo) === '') {
    throw new BusinessRuleViolation('Indica el estilo de la venta.');
  }
}

export function calcularSaldoPendiente(
  precioVenta: number,
  abono: number,
): number {
  return precioVenta > 0 ? Math.max(0, precioVenta - abono) : 0;
}

// Las ventas de plataforma se guardan una fila por unidad: esto las vuelve a
// juntar en líneas (marca, modelo, estilo, cantidad), en orden de primera
// aparición. El estilo se compara sin mayúsculas ni espacios sobrantes.
export function agruparUnidadesPorModelo(
  ventas: { marca: string | null; modelo: string; estilo: string | null }[],
): {
  marca: string | null;
  modelo: string;
  estilo: string | null;
  cantidad: number;
}[] {
  const lineas = new Map<
    string,
    {
      marca: string | null;
      modelo: string;
      estilo: string | null;
      cantidad: number;
    }
  >();
  for (const { marca, modelo, estilo } of ventas) {
    const clave = JSON.stringify([
      marca ?? '',
      modelo,
      normalizarEstilo(estilo).toLowerCase(),
    ]);
    const linea = lineas.get(clave);
    if (linea) linea.cantidad += 1;
    else lineas.set(clave, { marca, modelo, estilo, cantidad: 1 });
  }
  return [...lineas.values()];
}

const CANALES_DIGITALES = ['WhatsApp', 'Instagram', 'Facebook'];

// Le devuelve a Meta la señal de las ventas que se cierran por chat — sin
// esto, Meta solo ve las compras del checkout web y optimiza las campañas
// hacia el público equivocado. Condiciones: canal digital que la pauta pueda
// influir, celular para identificar al cliente, y venta real (precioVenta>0
// excluye "Uso Personal").
export function esElegibleParaMetaOffline(venta: {
  fuente?: string | null;
  celular?: string | null;
  precioVenta: number;
}): boolean {
  return Boolean(
    venta.fuente &&
    CANALES_DIGITALES.includes(venta.fuente) &&
    venta.celular &&
    venta.precioVenta > 0,
  );
}

export interface VentaExistente {
  fecha: Date;
  cliente: string;
  celular: string | null;
  marca: string | null;
  modelo: string;
  estilo: string | null;
  precioVenta: number;
  costoProducto: number;
  costoEnvio: number;
  abono: number;
  fuente: string | null;
  estado: string;
}

export interface VentaCambios {
  fecha?: string;
  cliente?: string;
  celular?: string;
  marca?: string;
  modelo?: string;
  estilo?: string;
  precioVenta?: number;
  costoProducto?: number;
  costoEnvio?: number;
  abono?: number;
  fuente?: string;
  estado?: string;
}

export interface VentaUpdatePlan {
  fecha: Date;
  cliente: string;
  celular: string | null;
  marca: string | null;
  modelo: string;
  estilo: string | null;
  fuente: string | null;
  precioVenta: number;
  costoProducto: number;
  costoEnvio: number;
  abono: number;
  saldoPendiente: number;
  gananciaNeta: number;
  estado: string;
}

// Igual que planCompraUpdate: toda la decisión de "con qué valores queda la
// venta tras el patch" en un solo lugar puro, incluido el auto-cierre a
// "Pagado" cuando el abono alcanza o supera el precio.
export function planVentaUpdate(
  existing: VentaExistente,
  dto: VentaCambios,
): VentaUpdatePlan {
  const normalizar = (v: string | null | undefined) =>
    (v ?? '').trim().toLowerCase();
  if (
    normalizar(dto.marca ?? existing.marca) !== normalizar(existing.marca) ||
    normalizar(dto.modelo ?? existing.modelo) !== normalizar(existing.modelo) ||
    (dto.estilo !== undefined && !mismoEstilo(dto.estilo, existing.estilo))
  ) {
    throw new BusinessRuleViolation(
      'No se puede cambiar la marca, el modelo ni el estilo de una venta: bórrala y créala de nuevo.',
    );
  }

  const precioVenta = dto.precioVenta ?? existing.precioVenta;
  const costoProducto = dto.costoProducto ?? existing.costoProducto;
  const costoEnvio = dto.costoEnvio ?? existing.costoEnvio;
  const abono = dto.abono ?? existing.abono;

  let estado = dto.estado ?? existing.estado;
  if (precioVenta > 0 && abono >= precioVenta) {
    estado = 'Pagado';
  }

  const saldoPendiente = calcularSaldoPendiente(precioVenta, abono);
  const gananciaNeta = calcGananciaPorVenta(
    estado,
    precioVenta,
    costoProducto,
    costoEnvio,
    abono,
  );

  return {
    fecha: dto.fecha ? new Date(dto.fecha) : existing.fecha,
    cliente: dto.cliente ?? existing.cliente,
    celular: dto.celular !== undefined ? dto.celular : existing.celular,
    marca: existing.marca,
    modelo: existing.modelo,
    estilo: existing.estilo,
    fuente: dto.fuente !== undefined ? dto.fuente : existing.fuente,
    precioVenta,
    costoProducto,
    costoEnvio,
    abono,
    saldoPendiente,
    gananciaNeta,
    estado,
  };
}
