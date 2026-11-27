// Plan del desglose único del stock por estilo: reparte la fila sin estilo
// ('') de cada modelo en una fila por estilo, según un conteo físico. Función
// pura (sin Nest ni Prisma) para que la use el script de scripts/.

export interface FilaStock {
  modelo: string;
  estilo: string;
  stock: number;
}

/** Conteo físico: modelo exacto de inventario → estilo exacto → unidades. */
export type ConteoPorEstilo = Record<string, Record<string, number>>;

export interface PlanDesglose {
  crear: FilaStock[];
  /** Modelos cuya fila sin estilo se borra al crear las filas por estilo. */
  borrarSinEstilo: string[];
}

/**
 * Calcula qué filas crear y qué filas sin estilo borrar. Un modelo que ya
 * tiene filas con estilo se omite (correr el desglose dos veces no hace nada).
 * Cualquier inconsistencia devuelve `{ error }` y no se planifica nada: el
 * desglose es todo o nada.
 */
export function planDesglose(
  filasActuales: FilaStock[],
  conteo: ConteoPorEstilo,
): PlanDesglose | { error: string } {
  const errores: string[] = [];
  const plan: PlanDesglose = { crear: [], borrarSinEstilo: [] };

  for (const [modelo, porEstilo] of Object.entries(conteo)) {
    const filas = filasActuales.filter((f) => f.modelo === modelo);
    if (filas.some((f) => f.estilo.trim() !== '')) continue;

    const sinEstilo = filas.find((f) => f.estilo === '');
    if (!sinEstilo) {
      errores.push(`"${modelo}": no tiene fila en inventario`);
      continue;
    }

    const estilos = Object.entries(porEstilo);
    const invalidos = estilos.filter(
      ([estilo, n]) => estilo.trim() === '' || !Number.isInteger(n) || n < 0,
    );
    if (estilos.length === 0 || invalidos.length > 0) {
      errores.push(
        `"${modelo}": conteo inválido (se esperan estilos no vacíos con cantidades enteras >= 0)`,
      );
      continue;
    }

    const suma = estilos.reduce((acc, [, n]) => acc + n, 0);
    if (suma !== sinEstilo.stock) {
      errores.push(
        `"${modelo}": el conteo suma ${suma} y el stock actual sin estilo es ${sinEstilo.stock}`,
      );
      continue;
    }

    for (const [estilo, stock] of estilos) {
      plan.crear.push({ modelo, estilo, stock });
    }
    plan.borrarSinEstilo.push(modelo);
  }

  if (errores.length > 0) return { error: errores.join('; ') };
  return plan;
}
