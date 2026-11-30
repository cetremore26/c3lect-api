import type { DomainEvent } from '../../../shared/domain/domain-event';

// Hechos que publica compras. Inventario suma el stock, precios crea o
// actualiza el costo y el catálogo habilita el producto — cada uno en sus
// propias tablas, dentro de la transacción de la compra.

export interface CompraData {
  marca: string | null;
  modelo: string;
  /** Estilo normalizado; '' si la compra no lo trae. */
  estilo: string;
  cantidad: number;
  costoUnitario: number;
  categoria: string;
  /**
   * De qué estilo son las unidades que el modelo ya tenía sin estilo. Solo
   * viaja hasta inventario (no se guarda en la compra) y solo cuando el admin
   * lo indicó al agregar un estilo nuevo.
   */
  estiloExistente?: string;
}

export class CompraRegistrada implements DomainEvent {
  static readonly NAME = 'compras.compra-registrada';
  readonly name = CompraRegistrada.NAME;

  constructor(readonly compra: CompraData & { compraId: string }) {}
}

export class CompraCorregida implements DomainEvent {
  static readonly NAME = 'compras.compra-corregida';
  readonly name = CompraCorregida.NAME;

  constructor(
    readonly correccion: {
      compraId: string;
      anterior: {
        marca: string | null;
        modelo: string;
        estilo: string;
        cantidad: number;
      };
      nueva: CompraData;
      /** Cambió el modelo o el estilo: el stock pasa de una fila a otra. */
      filaCambio: boolean;
      /** Cambió marca y/o modelo: el producto del catálogo se renombra. */
      identidadCambio: boolean;
      /** Cambió el costo, el modelo o el estilo: hay que tocar la tabla de precios. */
      actualizarPrecio: boolean;
    },
  ) {}
}
