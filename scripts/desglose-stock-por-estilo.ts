/**
 * Desglose único del stock por estilo (herramienta de operación).
 *
 * Reparte la fila sin estilo ('') de los modelos con varios estilos en una
 * fila por estilo, según el conteo físico confirmado por el usuario. Además
 * vuelve a dejar visible el producto `r-curren-8365-black-gold`, que se había
 * ocultado a mano mientras el stock era compartido entre estilos.
 *
 * Requiere la migración B (20261128000100_inventario_quitar_unico_modelo):
 * sin ella el índice único por modelo impide tener varias filas por modelo.
 *
 * Uso (el script NO carga .env: quien lo corre fija DATABASE_URL):
 *   DATABASE_URL=postgresql://... npx ts-node scripts/desglose-stock-por-estilo.ts [--dry-run|--aplicar]
 *   DATABASE_URL=postgresql://... pnpm desglose:estilo [--dry-run|--aplicar]
 *
 *   --dry-run  (por defecto) Solo lee e imprime el plan. No escribe nada.
 *   --aplicar  Aplica el plan en UNA transacción: vuelve a leer las filas y a
 *              validar el plan dentro de ella, crea las filas por estilo, borra
 *              las filas sin estilo, muestra el producto y registra todo en
 *              audit_log. Cualquier error revierte todo.
 *
 * Es idempotente: un modelo que ya tiene filas con estilo se omite, así que
 * correrlo de nuevo no cambia nada.
 */
import { Prisma, PrismaClient } from '@prisma/client';
import { PrismaPg } from '@prisma/adapter-pg';
import { Pool } from 'pg';
import {
  ConteoPorEstilo,
  PlanDesglose,
  planDesglose,
} from '../src/modules/inventario/domain/desglose';

// Producción, consulta de solo lectura 2026-11-28. Claves = inventario_maestro.modelo
// exacto; estilos = productos.estilo exacto. Conteo confirmado por el usuario.
// Skeleton Kosmo no tiene fila de inventario: no se toca.
const CONTEO: ConteoPorEstilo = {
  '8365': { 'Black Silver': 1, 'Black Gold': 0 },
  '8329': { Café: 1, 'Azul Bronce': 0, 'Black & Gold': 0 },
  'NF 7105': { Café: 2, Gris: 0, Negro: 0 },
  'NF6108 (Dama)': { 'Dorado - Beige': 1, 'Rose gold - Salmón': 1 },
  '8291': { Azul: 0, 'Azul Bronce': 0, Café: 0, 'Negro Rojo': 0 },
  '8488 (Rectangular)': { 'Blue Gold': 0, Negro: 0 },
  // Geneva: el modelo es literalmente '(Set Dama)'.
  '(Set Dama)': {
    'Cuadrado Oro': 0,
    'Cuadrado Plata': 0,
    'Rectangular Plata': 0,
  },
};

const PRODUCTO_A_MOSTRAR = 'r-curren-8365-black-gold';
const AUTOR = 'script desglose-stock-por-estilo';

type Cliente = PrismaClient | Prisma.TransactionClient;

interface FilaInventario {
  id: string;
  marca: string | null;
  modelo: string;
  estilo: string;
  stock: number;
  costoUnitario: number;
  categoria: string;
}

function leerModo(argv: string[]): 'dry-run' | 'aplicar' {
  const args = argv.filter((a) => a !== '--');
  const desconocidos = args.filter(
    (a) => a !== '--dry-run' && a !== '--aplicar',
  );
  if (desconocidos.length > 0 || args.length > 1) {
    throw new Error(
      `Argumentos inválidos: ${args.join(' ')}. Uso: [--dry-run|--aplicar]`,
    );
  }
  return args[0] === '--aplicar' ? 'aplicar' : 'dry-run';
}

/** Destino de la conexión sin la contraseña. */
function destinoEnmascarado(url: string): string {
  const u = new URL(url);
  if (u.password) u.password = '****';
  return `${u.protocol}//${u.username ? `${u.username}${u.password ? `:${u.password}` : ''}@` : ''}${u.host}${u.pathname}`;
}

function leerFilas(client: Cliente): Promise<FilaInventario[]> {
  return client.inventarioMaestro.findMany({
    where: { modelo: { in: Object.keys(CONTEO) } },
    select: {
      id: true,
      marca: true,
      modelo: true,
      estilo: true,
      stock: true,
      costoUnitario: true,
      categoria: true,
    },
    orderBy: [{ modelo: 'asc' }, { estilo: 'asc' }],
  });
}

function leerProducto(client: Cliente) {
  return client.product.findUnique({
    where: { id: PRODUCTO_A_MOSTRAR },
    select: { id: true, ocultoPorAdmin: true },
  });
}

function descripcionDesglose(
  modelo: string,
  stockAnterior: number,
  plan: PlanDesglose,
): string {
  const estilos = plan.crear
    .filter((c) => c.modelo === modelo)
    .map((c) => `${c.estilo}: ${c.stock}`)
    .join(', ');
  return `Desglose de stock por estilo del modelo "${modelo}" (conteo físico): ${estilos}. Reemplaza la fila sin estilo con stock ${stockAnterior}.`;
}

function imprimirPlan(
  filas: FilaInventario[],
  plan: PlanDesglose,
  producto: { ocultoPorAdmin: boolean } | null,
): void {
  const omitidos = Object.keys(CONTEO).filter(
    (m) =>
      !plan.borrarSinEstilo.includes(m) && filas.some((f) => f.modelo === m),
  );

  if (plan.crear.length === 0) {
    console.log('\nNo hay modelos por desglosar.');
  } else {
    console.log('\nFilas por estilo a crear:');
    console.table(
      plan.crear.map((c) => ({
        modelo: c.modelo,
        estilo: c.estilo,
        stock: c.stock,
      })),
    );
    console.log('Filas sin estilo a borrar:');
    console.table(
      plan.borrarSinEstilo.map((modelo) => ({
        modelo,
        stock: filas.find((f) => f.modelo === modelo && f.estilo === '')?.stock,
      })),
    );
  }
  if (omitidos.length > 0) {
    console.log(`Ya desglosados (se omiten): ${omitidos.join(', ')}`);
  }

  if (!producto) {
    console.log(`Producto ${PRODUCTO_A_MOSTRAR}: NO EXISTE (se abortaría).`);
  } else if (producto.ocultoPorAdmin) {
    console.log(
      `Producto ${PRODUCTO_A_MOSTRAR}: oculto_por_admin = true → se pondría en false.`,
    );
  } else {
    console.log(
      `Producto ${PRODUCTO_A_MOSTRAR}: ya visible (oculto_por_admin = false), no se toca.`,
    );
  }
}

async function aplicar(prisma: PrismaClient): Promise<void> {
  const resumen = await prisma.$transaction(
    async (tx) => {
      // Se vuelve a leer y a validar dentro de la transacción.
      const filas = await leerFilas(tx);
      const plan = planDesglose(filas, CONTEO);
      if ('error' in plan) throw new Error(`Plan inválido: ${plan.error}`);
      const producto = await leerProducto(tx);
      if (!producto) {
        throw new Error(`No existe el producto ${PRODUCTO_A_MOSTRAR}`);
      }

      for (const modelo of plan.borrarSinEstilo) {
        const sinEstilo = filas.find(
          (f) => f.modelo === modelo && f.estilo === '',
        );
        if (!sinEstilo)
          throw new Error(`"${modelo}": falta la fila sin estilo`);

        await tx.inventarioMaestro.createMany({
          data: plan.crear
            .filter((c) => c.modelo === modelo)
            .map((c) => ({
              marca: sinEstilo.marca,
              modelo,
              estilo: c.estilo,
              stock: c.stock,
              costoUnitario: sinEstilo.costoUnitario,
              categoria: sinEstilo.categoria,
            })),
        });
        // Se borra solo si el stock sigue siendo el validado.
        const { count } = await tx.inventarioMaestro.deleteMany({
          where: { id: sinEstilo.id, estilo: '', stock: sinEstilo.stock },
        });
        if (count !== 1) {
          throw new Error(
            `"${modelo}": la fila sin estilo cambió durante el desglose`,
          );
        }
        await tx.auditLog.create({
          data: {
            accion: 'EDITAR',
            entidad: 'inventario',
            entidadId: modelo,
            descripcion: descripcionDesglose(modelo, sinEstilo.stock, plan),
            userName: AUTOR,
          },
        });
      }

      let productoMostrado = false;
      if (producto.ocultoPorAdmin) {
        await tx.product.update({
          where: { id: PRODUCTO_A_MOSTRAR },
          data: { ocultoPorAdmin: false },
        });
        await tx.auditLog.create({
          data: {
            accion: 'EDITAR',
            entidad: 'producto',
            entidadId: PRODUCTO_A_MOSTRAR,
            descripcion:
              'Deja de estar oculto por el admin (oculto_por_admin = false) tras el desglose de stock por estilo del modelo "8365"; su disponibilidad la vuelve a manejar el stock.',
            userName: AUTOR,
          },
        });
        productoMostrado = true;
      }

      return {
        filasCreadas: plan.crear.length,
        modelos: plan.borrarSinEstilo,
        productoMostrado,
      };
    },
    { timeout: 30_000 },
  );

  if (resumen.modelos.length === 0 && !resumen.productoMostrado) {
    console.log('\nNada que aplicar: el desglose ya estaba hecho.');
    return;
  }
  console.log(
    `\nAplicado: ${resumen.filasCreadas} fila(s) por estilo creadas, filas sin estilo borradas de ${resumen.modelos.length} modelo(s)${resumen.modelos.length ? ` (${resumen.modelos.join(', ')})` : ''}; producto ${PRODUCTO_A_MOSTRAR} ${resumen.productoMostrado ? 'visible de nuevo' : 'sin cambios'}.`,
  );
}

async function main(): Promise<void> {
  const modo = leerModo(process.argv.slice(2));
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error('Falta DATABASE_URL en el entorno');

  console.log(`Base de datos: ${destinoEnmascarado(url)}`);
  console.log(`Modo: ${modo === 'aplicar' ? '--aplicar' : '--dry-run'}`);

  const pool = new Pool({ connectionString: url });
  const prisma = new PrismaClient({ adapter: new PrismaPg(pool) });
  try {
    const filas = await leerFilas(prisma);
    const plan = planDesglose(filas, CONTEO);
    if ('error' in plan) {
      throw new Error(`Plan inválido, no se escribe nada: ${plan.error}`);
    }
    imprimirPlan(filas, plan, await leerProducto(prisma));

    if (modo === 'aplicar') {
      await aplicar(prisma);
    } else {
      console.log(
        '\nDry-run: no se escribió nada. Usa --aplicar para aplicar.',
      );
    }
  } finally {
    await prisma.$disconnect();
    await pool.end();
  }
}

main().catch((e: unknown) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
