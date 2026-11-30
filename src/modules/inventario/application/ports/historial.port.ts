export const HISTORIAL_COMPRAS = Symbol('HISTORIAL_COMPRAS');
export const HISTORIAL_VENTAS = Symbol('HISTORIAL_VENTAS');

export interface CompraHistorica {
  marca: string | null;
  modelo: string;
  /** `''` = sin estilo: dato anterior al estilo obligatorio, a corregir. */
  estilo: string;
  cantidad: number;
  costoUnitario: number;
  categoria: string;
}

export interface VentaHistorica {
  modelo: string;
  estilo: string | null;
}

// El recálculo de inventario parte de las compras y ventas históricas, que
// son de los contextos compras y ventas: se leen por estos puertos.
export interface HistorialComprasPort {
  /** En orden cronológico (la última es la más reciente). */
  listar(): Promise<CompraHistorica[]>;
}

export interface HistorialVentasPort {
  /** Una entrada por cada venta registrada. */
  modelosVendidos(): Promise<VentaHistorica[]>;
}
