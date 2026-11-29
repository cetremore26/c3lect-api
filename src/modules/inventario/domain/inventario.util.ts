import {
  mismoEstilo,
  normalizarEstilo,
} from '../../../shared/domain/estilo.util';

export interface CompraParaAgrupar {
  marca: string | null;
  modelo: string;
  /** `''` = sin estilo: dato anterior al estilo obligatorio, a corregir. */
  estilo: string;
  cantidad: number;
  costoUnitario: number;
  categoria: string;
}

export interface VentaParaContar {
  modelo: string;
  estilo: string | null;
}

export interface ModeloAgrupado {
  marca: string | null;
  cantidad: number;
  costoUnitario: number;
  categoria: string;
}

/** Stock de una variante (modelo, estilo) según compras y ventas históricas. */
export interface VarianteRecalculada {
  modelo: string;
  /** Tal como lo escribió la compra más reciente. */
  estilo: string;
  marca: string | null;
  comprados: number;
  vendidos: number;
  costoUnitario: number;
  categoria: string;
}

// Agrupar compras por modelo. NOTA: mientras la llave de InventarioMaestro no incluya la
// marca (hoy es @@unique([modelo, estilo]), hasta que el backfill de marca esté completo),
// dos marcas distintas con el mismo modelo corto todavía colisionan en una sola fila —
// riesgo aceptado y documentado para esta ventana de transición.
// Las compras llegan en orden cronológico: la última gana costo y marca.
export function agruparComprasPorModelo(
  compras: Omit<CompraParaAgrupar, 'estilo'>[],
): Record<string, ModeloAgrupado> {
  const porModelo: Record<string, ModeloAgrupado> = {};
  for (const c of compras) {
    if (!porModelo[c.modelo]) {
      porModelo[c.modelo] = {
        marca: c.marca,
        cantidad: 0,
        costoUnitario: c.costoUnitario,
        categoria: c.categoria,
      };
    }
    porModelo[c.modelo].cantidad += c.cantidad;
    porModelo[c.modelo].costoUnitario = c.costoUnitario; // usa el más reciente
    porModelo[c.modelo].marca = c.marca ?? porModelo[c.modelo].marca; // usa la más reciente no nula
  }
  return porModelo;
}

const claveVariante = (modelo: string, estilo: string | null) =>
  JSON.stringify([modelo, normalizarEstilo(estilo).toLowerCase()]);

const etiqueta = (modelo: string, estilo: string | null) =>
  `${modelo} (${normalizarEstilo(estilo)})`;

/**
 * Stock de cada variante (modelo, estilo): lo comprado menos lo vendido. Las
 * compras llegan en orden cronológico; costo, marca y forma de escribir el
 * estilo son los de la compra más reciente de la variante. Toda venta
 * (incluso Uso Personal con precio 0) descuenta una unidad. Las ventas de
 * modelos sin ninguna compra se ignoran: no están rastreados.
 *
 * Toda compra y toda venta llevan estilo. Si el histórico no es coherente
 * (algo sin estilo, ventas de un estilo sin compras, más vendidas que
 * compradas) devuelve `{ problemas }` y ninguna variante: el recálculo es
 * todo o nada.
 */
export function recalcularVariantes(
  compras: CompraParaAgrupar[],
  ventas: VentaParaContar[],
): { variantes: VarianteRecalculada[] } | { problemas: string[] } {
  const variantes = new Map<string, VarianteRecalculada>();
  for (const c of compras) {
    const clave = claveVariante(c.modelo, c.estilo);
    const v = variantes.get(clave) ?? {
      modelo: c.modelo,
      estilo: normalizarEstilo(c.estilo),
      marca: c.marca,
      comprados: 0,
      vendidos: 0,
      costoUnitario: c.costoUnitario,
      categoria: c.categoria,
    };
    v.comprados += c.cantidad;
    v.costoUnitario = c.costoUnitario;
    v.categoria = c.categoria;
    v.marca = c.marca ?? v.marca;
    v.estilo = normalizarEstilo(c.estilo);
    variantes.set(clave, v);
  }

  const problemas: string[] = [];
  const modelosConCompras = new Set(compras.map((c) => c.modelo));

  const contar = (filas: { modelo: string; estilo: string | null }[]) => {
    const porModelo = new Map<string, number>();
    for (const f of filas) {
      if (normalizarEstilo(f.estilo) !== '') continue;
      porModelo.set(f.modelo, (porModelo.get(f.modelo) ?? 0) + 1);
    }
    return porModelo;
  };
  for (const [modelo, n] of contar(compras)) {
    problemas.push(
      `${modelo}: ${n} ${n === 1 ? 'compra' : 'compras'} sin estilo; toda compra debe indicar su estilo.`,
    );
  }
  for (const [modelo, n] of contar(
    ventas.filter((v) => modelosConCompras.has(v.modelo)),
  )) {
    problemas.push(
      `${modelo}: ${n} ${n === 1 ? 'venta' : 'ventas'} sin estilo; toda venta debe indicar su estilo.`,
    );
  }

  const sinCompraDelEstilo = new Map<string, { e: string; n: number }>();
  for (const venta of ventas) {
    if (!modelosConCompras.has(venta.modelo)) continue;
    if (normalizarEstilo(venta.estilo) === '') continue; // ya reportada
    const clave = claveVariante(venta.modelo, venta.estilo);
    const v = variantes.get(clave);
    if (v) {
      v.vendidos += 1;
    } else {
      const previo = sinCompraDelEstilo.get(clave);
      if (previo) previo.n += 1;
      else
        sinCompraDelEstilo.set(clave, {
          e: etiqueta(venta.modelo, venta.estilo),
          n: 1,
        });
    }
  }
  for (const { e, n } of sinCompraDelEstilo.values()) {
    problemas.push(
      `${e}: ${n} ${n === 1 ? 'venta' : 'ventas'} de un estilo sin compras registradas.`,
    );
  }

  for (const v of variantes.values()) {
    if (v.vendidos > v.comprados) {
      problemas.push(
        `${etiqueta(v.modelo, v.estilo)}: ${v.vendidos} vendidas y solo ${v.comprados} compradas.`,
      );
    }
  }

  if (problemas.length > 0) return { problemas };
  return { variantes: [...variantes.values()] };
}

export function capitalItem(stock: number, costoUnitario: number): number {
  return stock * costoUnitario;
}

export type FilaElegida<T> =
  | { tipo: 'fila'; item: T }
  | { tipo: 'falta-estilo' }
  | { tipo: 'no-rastreado' };

/**
 * Elige la fila de inventario de un (modelo, estilo) entre las filas del modelo:
 * 1. la del estilo (sin distinguir mayúsculas ni espacios), si se dio estilo;
 * 2. si no, la fila sin estilo (`''`): dato anterior al estilo obligatorio,
 *    que se sigue moviendo hasta que se corrija;
 * 3. si el modelo solo tiene filas con estilo, falta indicar cuál;
 * 4. sin filas, el modelo no está rastreado.
 */
export function elegirFila<T extends { estilo: string }>(
  filas: T[],
  estilo: string | null,
): FilaElegida<T> {
  if (filas.length === 0) return { tipo: 'no-rastreado' };

  if (normalizarEstilo(estilo) !== '') {
    const delEstilo = filas.find((f) => mismoEstilo(f.estilo, estilo));
    if (delEstilo) return { tipo: 'fila', item: delEstilo };
  }

  const sinEstilo = filas.find((f) => normalizarEstilo(f.estilo) === '');
  if (sinEstilo) return { tipo: 'fila', item: sinEstilo };

  return { tipo: 'falta-estilo' };
}
