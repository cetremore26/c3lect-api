import type { VentaParaComparar } from '../../domain/importar-ventas.util';
import type { VentaUpdatePlan } from '../../domain/ventas.util';

export const VENTAS_REPOSITORY = Symbol('VENTAS_REPOSITORY');

export interface Venta {
  id: string;
  orderId: string | null;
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
  saldoPendiente: number;
  gananciaNeta: number | null;
  fuente: string | null;
  estado: string;
  createdAt: Date;
}

export type NuevaVenta = Omit<Venta, 'id' | 'createdAt' | 'orderId'> & {
  orderId?: string | null;
};

/**
 * Variante renombrada en el catálogo: `modelo` es el modelo derivado del
 * producto y `nombre` su nombre completo (marca + modelo), para las filas
 * legadas guardadas con el nombre completo como modelo.
 */
export interface RenombreDeEstilo {
  modelo: string;
  nombre: string;
  anterior: string;
  nuevo: string;
}

// Único dueño de historical_sales. El stock ya no se toca desde aquí.
export interface VentasRepositoryPort {
  findById(id: string): Promise<Venta | null>;
  findByOrderId(orderId: string): Promise<Venta[]>;
  create(data: NuevaVenta): Promise<Venta>;
  createMany(data: NuevaVenta[]): Promise<void>;
  update(id: string, plan: VentaUpdatePlan): Promise<Venta>;
  remove(id: string): Promise<void>;
  removeByOrderId(orderId: string): Promise<void>;
  modelosVendidos(): Promise<{ modelo: string; estilo: string | null }[]>;
  /** Toma el bloqueo (de transacción) que serializa las importaciones de ventas. */
  bloquearImportacion(): Promise<void>;
  /** Ventas de esos días, con los campos que sirven para compararlas. */
  findEnFechas(fechas: Date[]): Promise<VentaParaComparar[]>;
  /** Cambia el estilo de las ventas de la variante; devuelve cuántas. */
  renombrarEstilo(renombre: RenombreDeEstilo): Promise<number>;
}
