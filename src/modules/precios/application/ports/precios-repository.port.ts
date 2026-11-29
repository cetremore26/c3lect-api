export const PRECIOS_REPOSITORY = Symbol('PRECIOS_REPOSITORY');

export interface PrecioProducto {
  id: string;
  marca: string | null;
  modelo: string;
  /** Estilo de la variante; `''` = dato anterior a los precios por estilo. */
  estilo: string;
  costoUnitario: number;
  costoAdicional: number;
  costoTotal: number;
  precioPublico: number | null;
  precioCierre: number | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface PrecioProductoData {
  marca: string | null;
  modelo: string;
  estilo: string;
  costoUnitario: number;
  costoAdicional: number;
  costoTotal: number;
  precioPublico?: number | null;
  precioCierre?: number | null;
}

/** Variante (modelo exacto, estilo) de la tabla de precios. */
export interface VariantePrecio {
  modelo: string;
  estilo: string;
}

// Único dueño de la tabla calculo_precios: una fila por (modelo, estilo).
export interface PreciosRepositoryPort {
  findAll(): Promise<PrecioProducto[]>;
  findById(id: string): Promise<PrecioProducto | null>;
  /**
   * Fila del modelo exacto cuyo estilo coincide recortado y sin distinguir
   * mayúsculas (el índice único sí las distingue), o null.
   */
  findByModeloEstilo(
    modelo: string,
    estilo: string,
  ): Promise<PrecioProducto | null>;
  create(data: PrecioProductoData): Promise<PrecioProducto>;
  update(
    id: string,
    data: Partial<PrecioProductoData>,
  ): Promise<PrecioProducto>;
  /** Borra las variantes fuera de la lista que no tengan precios manuales. */
  borrarHuerfanosSinPrecioManual(activas: VariantePrecio[]): Promise<void>;
}
