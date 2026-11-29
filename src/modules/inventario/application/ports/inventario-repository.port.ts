export const INVENTARIO_REPOSITORY = Symbol('INVENTARIO_REPOSITORY');

export interface InventarioItem {
  id: string;
  marca: string | null;
  modelo: string;
  /** Estilo (variante) tal como se escribió; `''` = sin estilo. */
  estilo: string;
  stock: number;
  costoUnitario: number;
  categoria: string;
  createdAt: Date;
  updatedAt: Date;
}

export interface SeedRow {
  modelo: string;
  /** `''` = sin estilo: dato anterior al estilo obligatorio, a corregir. */
  estilo: string;
  marca: string | null;
  stock: number;
  costoUnitario: number;
  categoria: string;
}

export interface IngresoData {
  marca: string | null;
  modelo: string;
  /** `''` = sin estilo. */
  estilo: string;
  cantidad: number;
  costoUnitario: number;
  categoria: string;
  /**
   * Estilo de las unidades que el modelo ya tenía sin estilo. Se pide cuando
   * la compra agrega un estilo a un modelo que solo tenía la fila `''` con
   * stock: esa fila pasa a ser la de este estilo.
   */
  estiloExistente?: string;
}

export interface InventarioRepositoryPort {
  findAll(): Promise<InventarioItem[]>;
  findStockPublico(): Promise<
    { modelo: string; estilo: string; stock: number }[]
  >;

  /**
   * Fila de modelo exacto cuyo estilo coincide normalizado (sin distinguir
   * mayúsculas ni espacios), o null.
   */
  findByModeloEstilo(
    modelo: string,
    estilo: string,
  ): Promise<InventarioItem | null>;

  /**
   * Todas las filas (una por estilo) del modelo, sin distinguir mayúsculas;
   * si no hay ninguna y el nombre completo legado es distinto, reintenta con
   * él. Ese fallback mantiene vivo el checkout mientras haya filas sin
   * marca/modelo separados. La fila a mover se elige con `elegirFila`.
   */
  filasDelModelo(
    modelo: string,
    nombreCompletoLegado: string,
  ): Promise<InventarioItem[]>;

  /**
   * Decremento atómico: solo aplica si hay al menos `cantidad` en stock (la
   * condición se evalúa en el mismo UPDATE, así dos confirmaciones
   * concurrentes no pueden vender la misma última unidad). Devuelve el stock
   * resultante, o null si no alcanzaba.
   */
  descontar(id: string, cantidad: number): Promise<number | null>;

  /** Incremento atómico. Devuelve el stock resultante. */
  incrementar(id: string, cantidad: number): Promise<number>;

  /**
   * Suma (o resta, con delta negativo) stock a la fila (modelo exacto, estilo
   * normalizado). Devuelve la fila ya ajustada, o null (sin tocar nada) si no
   * existe.
   */
  ajustarStockPorModelo(
    modelo: string,
    estilo: string,
    delta: number,
  ): Promise<InventarioItem | null>;

  /**
   * Suma `cantidad` a la fila (modelo, estilo) — el estilo se compara
   * normalizado, así una variante escrita distinto no duplica la fila — o la
   * crea con el estilo recortado si no existe.
   */
  registrarIngreso(data: IngresoData): Promise<void>;

  /**
   * Corrige datos de la fila (modelo, estilo normalizado) existente (sin
   * crearla). Devuelve la fila corregida, o null si no existe.
   */
  corregirPorModelo(
    modelo: string,
    estilo: string,
    data: {
      marca: string | null;
      deltaStock: number;
      costoUnitario: number;
      categoria: string;
    },
  ): Promise<InventarioItem | null>;

  /** Cambia el estilo de una fila (se guarda tal como llega). */
  asignarEstilo(id: string, estilo: string): Promise<void>;

  borrar(id: string): Promise<void>;

  /**
   * Deja el inventario exactamente con `filas`, una por (modelo, estilo): la
   * fila existente del mismo estilo (sin distinguir mayúsculas ni espacios)
   * se actualiza, la que falta se crea y toda fila que no esté en `filas` se
   * borra. Devuelve cuántas filas quedaron.
   */
  applySeed(filas: SeedRow[]): Promise<number>;
}
