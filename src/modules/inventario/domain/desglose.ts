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

/**
 * Modelos del conteo que el plan omite (ya tienen filas con estilo) pero que
 * todavía conservan una fila sin estilo con stock > 0. Esa fila sigue siendo
 * la que usa el catálogo como respaldo, así que conviene avisar.
 */
export function omitidosConSinEstilo(
  filasActuales: FilaStock[],
  conteo: ConteoPorEstilo,
  plan: PlanDesglose,
): { modelo: string; stock: number }[] {
  const avisos: { modelo: string; stock: number }[] = [];
  for (const modelo of Object.keys(conteo)) {
    if (plan.borrarSinEstilo.includes(modelo)) continue;
    const sinEstilo = filasActuales.find(
      (f) => f.modelo === modelo && f.estilo === '',
    );
    if (sinEstilo && sinEstilo.stock > 0) {
      avisos.push({ modelo, stock: sinEstilo.stock });
    }
  }
  return avisos;
}

/**
 * Modelos guardados que coinciden con una clave del conteo solo si se ignoran
 * las mayúsculas. El plan compara el modelo exacto, así que un modelo así se
 * quedaría sin desglosar en silencio.
 */
export function modelosConOtrasMayusculas(
  modelosGuardados: string[],
  conteo: ConteoPorEstilo,
): { guardado: string; contado: string }[] {
  const claves = Object.keys(conteo);
  const vistos = new Set<string>();
  const conflictos: { guardado: string; contado: string }[] = [];
  for (const guardado of modelosGuardados) {
    if (vistos.has(guardado)) continue;
    vistos.add(guardado);
    const contado = claves.find(
      (k) => k !== guardado && k.toLowerCase() === guardado.toLowerCase(),
    );
    if (contado !== undefined) conflictos.push({ guardado, contado });
  }
  return conflictos;
}

export interface ProductoCatalogo {
  nombre: string;
  estilo: string;
}

/**
 * Estilos del conteo que no tienen un producto del catálogo con el nombre del
 * modelo y el mismo estilo (comparación exacta, solo se recortan espacios).
 * `nombrePorModelo` da el nombre del catálogo de cada modelo (marca + ' ' +
 * modelo); si falta, todos los estilos de ese modelo se reportan.
 */
export function estilosSinProducto(
  conteo: ConteoPorEstilo,
  nombrePorModelo: Record<string, string>,
  productos: ProductoCatalogo[],
): { modelo: string; nombre: string | null; estilo: string }[] {
  const faltantes: { modelo: string; nombre: string | null; estilo: string }[] =
    [];
  for (const [modelo, porEstilo] of Object.entries(conteo)) {
    const nombre = nombrePorModelo[modelo] ?? null;
    for (const estilo of Object.keys(porEstilo)) {
      const existe =
        nombre !== null &&
        productos.some(
          (p) =>
            p.nombre.trim() === nombre.trim() &&
            p.estilo.trim() === estilo.trim(),
        );
      if (!existe) faltantes.push({ modelo, nombre, estilo });
    }
  }
  return faltantes;
}

/**
 * Decide si se vuelve a mostrar el producto que se ocultó mientras el stock de
 * `modelo` era compartido. Solo se muestra si ese modelo se desglosa en este
 * mismo plan: si se omite, conserva su fila sin estilo y mostrar el producto
 * lo dejaría comprable con el stock compartido (o anularía un ocultamiento
 * posterior del admin).
 */
export function decidirMostrarProducto(
  plan: PlanDesglose,
  modelo: string,
  producto: { ocultoPorAdmin: boolean } | null,
): { mostrar: boolean; motivo: string } | { error: string } {
  if (!plan.borrarSinEstilo.includes(modelo)) {
    return {
      mostrar: false,
      motivo: `el modelo "${modelo}" no se desglosa en esta corrida, así que no se toca el producto`,
    };
  }
  if (!producto) {
    return { error: `el producto del modelo "${modelo}" no existe` };
  }
  if (!producto.ocultoPorAdmin) {
    return {
      mostrar: false,
      motivo: 'ya está visible (oculto_por_admin = false), no se toca',
    };
  }
  return {
    mostrar: true,
    motivo: `el modelo "${modelo}" se desglosa ahora: oculto_por_admin pasa a false`,
  };
}
