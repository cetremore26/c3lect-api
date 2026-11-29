// Vocabulario del catálogo, sin Prisma ni Nest.
import { BusinessRuleViolation } from '../../../shared/domain/domain-error';
import { normalizarEstilo } from '../../../shared/domain/estilo.util';

export interface ProductData {
  id: string;
  nombre: string;
  estilo: string;
  display: string;
  precio: number;
  disponible?: boolean;
  destacado?: boolean;
  destacadoOrden?: number;
  cat: string;
  marca?: string;
  genero?: string;
  imgs?: string[];
  specMovimiento?: string;
  specDimensiones?: string;
  specCaja?: string;
  specCorrea?: string;
  specCristal?: string;
  specFunciones?: string;
  specResistenciaAgua?: string;
  specPeso?: string;
  specBateria?: string;
  specReservaMarcha?: string;
  specObservaciones?: string;
  notasDescripcion?: string;
  notasTop?: string;
  notasCorazon?: string;
  notasBase?: string;
}

/** Producto tal como está guardado: los opcionales del alta vienen como null. */
export type Product = {
  [K in keyof ProductData]-?: undefined extends ProductData[K]
    ? Exclude<ProductData[K], undefined> | null
    : ProductData[K];
} & {
  disponible: boolean;
  ocultoPorAdmin: boolean;
  destacado: boolean;
  imgs: string[];
};

/** Cambios aplicables a un producto; `ocultoPorAdmin` lo deduce la API. */
export type ProductChanges = Partial<Omit<ProductData, 'id'>> & {
  ocultoPorAdmin?: boolean;
};

/**
 * Si el admin cambió `disponible` a mano, el producto queda (o deja de quedar)
 * oculto por él. `undefined` = no tocar (el formulario reenvía `disponible`
 * sin cambios al guardar otros campos).
 */
export function ocultoPorAdminTrasCambio(
  actual: { disponible: boolean },
  cambios: { disponible?: boolean },
): boolean | undefined {
  if (cambios.disponible === undefined) return undefined;
  if (cambios.disponible === actual.disponible) return undefined;
  return !cambios.disponible;
}

/**
 * Todo producto tiene estilo (también los accesorios): inventario, precios,
 * compras y ventas identifican cada variante por modelo y estilo.
 */
export function exigirEstiloDeProducto(estilo: string | null | undefined) {
  if (normalizarEstilo(estilo) === '') {
    throw new BusinessRuleViolation(
      'Indica el estilo del producto: inventario, precios, compras y ventas identifican cada variante por su estilo.',
    );
  }
}

/**
 * El cambio de estilo de una variante que ya tenía uno, o null si no lo
 * cambia (incluye escribirlo igual con otros espacios). Nunca puede quedar
 * sin estilo.
 */
export function renombreDeEstilo(
  actual: { estilo: string },
  cambios: { estilo?: string },
): { anterior: string; nuevo: string } | null {
  if (cambios.estilo === undefined) return null;
  exigirEstiloDeProducto(cambios.estilo);
  const anterior = normalizarEstilo(actual.estilo);
  const nuevo = normalizarEstilo(cambios.estilo);
  if (anterior === '' || nuevo === anterior) return null;
  return { anterior, nuevo };
}

/**
 * Producto pendiente por completar (sin precio, estilo o imágenes): no se
 * publica en la tienda. La misma regla la aplican el filtro `incompletos`
 * (product-query.ts) y la vista catalogo_publico.
 */
export function estaIncompleto(p: {
  precio: number;
  estilo: string;
  imgs: string[];
}): boolean {
  return p.precio === 0 || p.estilo === '' || p.imgs.length === 0;
}

export enum RangoPrecio {
  BAJO = '0-150',
  MEDIO = '150-300',
  ALTO = '300+',
}

export enum ProductSortBy {
  PRECIO = 'precio',
}

export enum SortOrder {
  ASC = 'asc',
  DESC = 'desc',
}

export interface ProductFilter {
  categoria?: string;
  marca?: string;
  genero?: string;
  rangoPrecio?: RangoPrecio;
  soloDisponibles?: boolean;
  destacado?: boolean;
  /** Pendientes por completar: sin precio, imágenes o estilo. */
  incompletos?: boolean;
  /** Solo publicados (disponibles) y completos. Lo fuerza el servicio a no-admin. */
  soloPublicados?: boolean;
}

export interface ProductSort {
  sortBy?: ProductSortBy;
  sortOrder?: SortOrder;
}

export function limitesDeRango(rango: RangoPrecio): {
  gte: number;
  lte?: number;
} {
  switch (rango) {
    case RangoPrecio.BAJO:
      return { gte: 0, lte: 150 };
    case RangoPrecio.MEDIO:
      return { gte: 150, lte: 300 };
    case RangoPrecio.ALTO:
      return { gte: 300 };
  }
}
