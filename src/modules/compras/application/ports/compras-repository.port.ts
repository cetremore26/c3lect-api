import type { CompraParaComparar } from '../../domain/importar-compras.util';
import type {
  CompraExistente,
  CompraUpdatePlan,
} from '../../domain/compras.util';

export const COMPRAS_REPOSITORY = Symbol('COMPRAS_REPOSITORY');

export interface Compra extends CompraExistente {
  id: string;
  costoTotal: number;
  createdAt: Date;
}

export interface NewCompraData {
  fecha: Date;
  marca: string;
  modelo: string;
  estilo: string;
  cantidad: number;
  costoUnitario: number;
  costoTotal: number;
  categoria: string;
}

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

// Único dueño de la tabla purchases. Stock, precios y catálogo reaccionan a
// CompraRegistrada / CompraCorregida en sus propios módulos.
export interface ComprasRepositoryPort {
  findById(id: string): Promise<Compra | null>;
  create(data: NewCompraData): Promise<Compra>;
  update(id: string, plan: CompraUpdatePlan): Promise<Compra>;
  findAllParaInventario(): Promise<
    Pick<
      Compra,
      'marca' | 'modelo' | 'estilo' | 'cantidad' | 'costoUnitario' | 'categoria'
    >[]
  >;
  findMarcas(): Promise<string[]>;
  /**
   * Bloqueo de la transacción en curso que serializa las importaciones de
   * compras; se libera solo al terminar la transacción.
   */
  bloquearImportacion(): Promise<void>;
  /** Compras registradas en esas fechas, para detectar repetidas al importar. */
  findEnFechas(fechas: Date[]): Promise<CompraParaComparar[]>;
  /** Cambia el estilo de las compras de la variante; devuelve cuántas. */
  renombrarEstilo(renombre: RenombreDeEstilo): Promise<number>;
}
