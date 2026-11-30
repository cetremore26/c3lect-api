import {
  claveModelo,
  mismoEstilo,
  mismoModelo,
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

const claveVariante = (modelo: string, estilo: string | null) =>
  JSON.stringify([claveModelo(modelo), normalizarEstilo(estilo).toLowerCase()]);

const etiqueta = (modelo: string, estilo: string | null) =>
  `${modelo.trim()} (${normalizarEstilo(estilo)})`;

const plural = (n: number, uno: string, varios: string) =>
  `${n} ${n === 1 ? uno : varios}`;

/** Cuenta por clave conservando la primera escritura vista para el mensaje. */
function contador() {
  const conteo = new Map<string, { texto: string; n: number }>();
  return {
    sumar(clave: string, texto: string) {
      const previo = conteo.get(clave);
      if (previo) previo.n += 1;
      else conteo.set(clave, { texto, n: 1 });
    },
    valores: () => [...conteo.values()],
  };
}

/**
 * Stock de cada variante (modelo, estilo): lo comprado menos lo vendido. El
 * modelo y el estilo se comparan recortados y sin distinguir mayúsculas. Las
 * compras llegan en orden cronológico; costo, marca y forma de escribir el
 * modelo y el estilo son los de la compra más reciente de la variante. Toda
 * venta (incluso Uso Personal con precio 0) descuenta una unidad. Las ventas
 * de modelos sin ninguna compra se ignoran: no están rastreados.
 *
 * Toda compra y toda venta llevan estilo, y la venta escribe el modelo igual
 * que alguna de sus compras. Si el histórico no es coherente (algo sin
 * estilo, una venta con el modelo escrito distinto, ventas de un estilo sin
 * compras, más vendidas que compradas) devuelve `{ problemas }` y ninguna
 * variante: el recálculo es todo o nada.
 */
export function recalcularVariantes(
  compras: CompraParaAgrupar[],
  ventas: VentaParaContar[],
): { variantes: VarianteRecalculada[] } | { problemas: string[] } {
  const variantes = new Map<string, VarianteRecalculada>();
  /** Modelo (clave) → cómo lo escriben sus compras, recortado. */
  const escrituras = new Map<string, Set<string>>();
  for (const c of compras) {
    const modelo = c.modelo.trim();
    const clave = claveVariante(modelo, c.estilo);
    const v = variantes.get(clave) ?? {
      modelo,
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
    v.modelo = modelo;
    v.estilo = normalizarEstilo(c.estilo);
    variantes.set(clave, v);
    const deEste = escrituras.get(claveModelo(modelo)) ?? new Set<string>();
    deEste.add(modelo);
    escrituras.set(claveModelo(modelo), deEste);
  }

  const comprasSinEstilo = contador();
  for (const c of compras) {
    if (normalizarEstilo(c.estilo) === '') {
      comprasSinEstilo.sumar(claveModelo(c.modelo), c.modelo.trim());
    }
  }

  const ventasSinEstilo = contador();
  const ventasModeloDistinto = new Map<
    string,
    { modelo: string; deCompras: string[]; n: number }
  >();
  const ventasSinCompraDelEstilo = contador();
  for (const venta of ventas) {
    const deEste = escrituras.get(claveModelo(venta.modelo));
    if (!deEste) continue; // modelo sin compras: no rastreado
    const modelo = venta.modelo.trim();
    if (!deEste.has(modelo)) {
      // Coincide con compras solo ignorando mayúsculas o espacios: no se
      // suma en silencio, hay que corregir cómo quedó escrita la venta.
      const previo = ventasModeloDistinto.get(venta.modelo);
      if (previo) previo.n += 1;
      else
        ventasModeloDistinto.set(venta.modelo, {
          modelo,
          deCompras: [...deEste],
          n: 1,
        });
      continue;
    }
    if (normalizarEstilo(venta.estilo) === '') {
      ventasSinEstilo.sumar(claveModelo(modelo), modelo);
      continue;
    }
    const clave = claveVariante(modelo, venta.estilo);
    const v = variantes.get(clave);
    if (v) v.vendidos += 1;
    else ventasSinCompraDelEstilo.sumar(clave, etiqueta(modelo, venta.estilo));
  }

  const problemas: string[] = [
    ...comprasSinEstilo
      .valores()
      .map(
        ({ texto, n }) =>
          `${texto}: ${plural(n, 'compra', 'compras')} sin estilo; toda compra debe indicar su estilo.`,
      ),
    ...ventasSinEstilo
      .valores()
      .map(
        ({ texto, n }) =>
          `${texto}: ${plural(n, 'venta', 'ventas')} sin estilo; toda venta debe indicar su estilo.`,
      ),
    ...[...ventasModeloDistinto.values()].map(
      ({ modelo, deCompras, n }) =>
        `${modelo}: ${plural(n, 'venta', 'ventas')} con el modelo escrito distinto al de sus compras (${deCompras.join(', ')}); corrige la venta.`,
    ),
    ...ventasSinCompraDelEstilo
      .valores()
      .map(
        ({ texto, n }) =>
          `${texto}: ${plural(n, 'venta', 'ventas')} de un estilo sin compras registradas.`,
      ),
  ];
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

/**
 * Cómo dejar el inventario con exactamente `filas` (una por variante): a qué
 * fila existente va cada una (mismo modelo y estilo, recortados y sin
 * distinguir mayúsculas; primero la escrita igual) y qué filas sobran. Una
 * fila sobra si su variante ya no tiene compras, incluido todo modelo sin
 * compras. `destinos[i]` es el id existente para `filas[i]`, o null si hay
 * que crearla.
 */
export function planSeed(
  existentes: { id: string; modelo: string; estilo: string }[],
  filas: { modelo: string; estilo: string }[],
): { destinos: (string | null)[]; sobrantes: string[] } {
  const usadas = new Set<string>();
  const destinos = filas.map((fila) => {
    const candidatas = existentes.filter(
      (e) =>
        !usadas.has(e.id) &&
        mismoModelo(e.modelo, fila.modelo) &&
        mismoEstilo(e.estilo, fila.estilo),
    );
    const existente =
      candidatas.find(
        (e) =>
          e.modelo === fila.modelo &&
          e.estilo === normalizarEstilo(fila.estilo),
      ) ?? candidatas[0];
    if (!existente) return null;
    usadas.add(existente.id);
    return existente.id;
  });
  return {
    destinos,
    sobrantes: existentes.filter((e) => !usadas.has(e.id)).map((e) => e.id),
  };
}

/**
 * Filas con unidades cuya variante no tiene compras: recalcular las borraría
 * y se perderían. Las que están en 0 sí se pueden borrar.
 */
export function filasConStockSinCompras<
  T extends { modelo: string; estilo: string; stock: number },
>(existentes: T[], variantes: { modelo: string; estilo: string }[]): T[] {
  const conCompras = new Set(
    variantes.map((v) => claveVariante(v.modelo, v.estilo)),
  );
  return existentes.filter(
    (e) => e.stock > 0 && !conCompras.has(claveVariante(e.modelo, e.estilo)),
  );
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
