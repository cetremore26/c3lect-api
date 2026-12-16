import { mismoEstilo, mismoModelo } from '../../../shared/domain/estilo.util';
import { exigirEstiloDeVenta } from './ventas.util';

export interface FilaVentaImport {
  fecha: string;
  cliente: string;
  celular?: string;
  marca: string;
  modelo: string;
  estilo: string;
  precioVenta: number;
  costoProducto?: number | null;
  costoEnvio: number;
  abono: number;
  fuente?: string | null;
  estado: string;
}

export type EstadoFilaVenta =
  | 'nueva'
  | 'cambia_abono'
  | 'repetida'
  | 'repetida_en_lo_pegado'
  | 'error';

export interface CambioAbono {
  ventaId: string;
  abonoAntes: number;
  abonoDespues: number;
  estadoAntes: string;
  estadoDespues: string;
}

export interface RevisionFilaVenta {
  indice: number;
  estado: EstadoFilaVenta;
  mensajes: string[];
  avisos: string[];
  costoProducto: number | null;
  estadoFinal: string | null;
  cambio: CambioAbono | null;
}

export interface VentaParaComparar {
  id: string;
  orderId: string | null;
  fecha: Date;
  cliente: string;
  modelo: string;
  estilo: string | null;
  precioVenta: number;
  abono: number;
  estado: string;
  createdAt: Date;
}

export const FUENTES_VENTA: readonly string[] = [
  'WhatsApp',
  'Presencial',
  'Referido',
  'Instagram',
  'Facebook',
  'Uso Personal',
];

/** Fuente de las ventas de la tienda web: solo se reconoce para emparejar. */
const FUENTE_TIENDA_WEB = 'Plataforma';

const ESTADOS_VENTA = ['Pagado', 'Abonado', 'Pendiente', 'Uso Personal'];

function buscarCanonico(
  lista: readonly string[],
  texto: string,
): string | undefined {
  const clave = texto.trim().toLowerCase();
  return lista.find((v) => v.toLowerCase() === clave);
}

/** Forma canónica de la fuente: '' o null → null; desconocida → undefined. */
export function fuenteCanonica(
  f: string | null | undefined,
): string | null | undefined {
  if ((f ?? '').trim() === '') return null;
  return buscarCanonico(FUENTES_VENTA, f as string);
}

function esFuenteTiendaWeb(f: string | null | undefined): boolean {
  return buscarCanonico([FUENTE_TIENDA_WEB], f ?? '') !== undefined;
}

export function estadoVentaCanonico(e: string): string | null {
  return buscarCanonico(ESTADOS_VENTA, e ?? '') ?? null;
}

/** "Pagado" si hay precio y el abono lo cubre; si no, el estado dado. */
export function estadoFinalVenta(
  precioVenta: number,
  abono: number,
  estado: string,
): string {
  return precioVenta > 0 && abono >= precioVenta ? 'Pagado' : estado;
}

function fechaValida(fecha: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(fecha ?? '')) return false;
  const d = new Date(`${fecha}T00:00:00.000Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === fecha;
}

/** Colapsa los espacios internos (solo para comparar). */
function colapsar(texto: string): string {
  return (texto ?? '').replace(/\s+/g, ' ');
}

function clienteClave(cliente: string): string {
  return colapsar((cliente ?? '').trim().toLowerCase());
}

function miles(n: number): string {
  return Math.round(n)
    .toString()
    .replace(/\B(?=(\d{3})+(?!\d))/g, '.');
}

interface Clave {
  fecha: string;
  cliente: string;
  modelo: string;
  estilo: string | null;
  precioVenta: number;
}

function mismaVenta(a: Clave, b: Clave): boolean {
  return (
    a.fecha === b.fecha &&
    clienteClave(a.cliente) === clienteClave(b.cliente) &&
    mismoModelo(colapsar(a.modelo), colapsar(b.modelo)) &&
    mismoEstilo(colapsar(a.estilo ?? ''), colapsar(b.estilo ?? '')) &&
    a.precioVenta === b.precioVenta
  );
}

function esNumero(n: unknown): n is number {
  return typeof n === 'number' && Number.isFinite(n);
}

function mensajesDeError(
  f: FilaVentaImport,
  costoApp: number | null,
): string[] {
  const mensajes: string[] = [];
  if (!fechaValida(f.fecha)) mensajes.push('La fecha no es válida.');
  if ((f.cliente ?? '').trim() === '') mensajes.push('Indica el cliente.');
  if ((f.marca ?? '').trim() === '') mensajes.push('Indica la marca.');
  if ((f.modelo ?? '').trim() === '') mensajes.push('Indica el modelo.');
  try {
    exigirEstiloDeVenta(f.estilo);
  } catch (e) {
    mensajes.push((e as Error).message);
  }
  const estado = estadoVentaCanonico(f.estado);
  if (estado === null) {
    mensajes.push(
      'El estado debe ser Pagado, Abonado, Pendiente o Uso Personal.',
    );
  }
  if (fuenteCanonica(f.fuente) === undefined && !esFuenteTiendaWeb(f.fuente)) {
    mensajes.push(
      `Fuente desconocida: ${(f.fuente ?? '').trim()}. Usa ${FUENTES_VENTA.join(', ')}.`,
    );
  }
  if (!esNumero(f.precioVenta) || f.precioVenta < 0) {
    mensajes.push('El precio no puede ser negativo.');
  } else if (estado === 'Uso Personal' && f.precioVenta !== 0) {
    mensajes.push('Uso Personal va con precio 0.');
  } else if (
    estado !== null &&
    estado !== 'Uso Personal' &&
    f.precioVenta === 0
  ) {
    mensajes.push('Precio 0 solo en Uso Personal.');
  }
  if (!esNumero(f.abono) || f.abono < 0) {
    mensajes.push('El abono no puede ser negativo.');
  }
  if (!esNumero(f.costoEnvio) || f.costoEnvio < 0) {
    mensajes.push('El costo de envío no puede ser negativo.');
  }
  if (esNumero(f.costoProducto) && f.costoProducto < 0) {
    mensajes.push('El costo no puede ser negativo.');
  }
  if (costoApp === null && !esNumero(f.costoProducto)) {
    mensajes.push('Sin costo: indícalo en la fila o cárgalo en precios.');
  }
  return mensajes;
}

/**
 * Clasifica cada fila pegada: nueva, cambia_abono (la venta ya está en la app
 * y el Excel trae más abono), repetida, repetida_en_lo_pegado o error. Las
 * filas con error no participan en el emparejamiento. No lanza: junta los
 * motivos en `mensajes` y los avisos informativos en `avisos`.
 */
export function revisarFilasVenta(
  filas: FilaVentaImport[],
  existentes: VentaParaComparar[],
  costosApp: (number | null)[],
): RevisionFilaVenta[] {
  const resultado: RevisionFilaVenta[] = filas.map((f, indice) => {
    const costoApp = costosApp[indice] ?? null;
    const mensajes = mensajesDeError(f, costoApp);
    if (mensajes.length > 0) {
      return {
        indice,
        estado: 'error',
        mensajes,
        avisos: [],
        costoProducto: null,
        estadoFinal: null,
        cambio: null,
      };
    }
    const avisos: string[] = [];
    let costoProducto: number;
    if (costoApp === null) {
      costoProducto = f.costoProducto as number;
      avisos.push('Sin costo en la app; se usa el del Excel.');
    } else {
      costoProducto = costoApp;
      if (esNumero(f.costoProducto) && f.costoProducto !== costoApp) {
        avisos.push(
          `Costo: Excel ${miles(f.costoProducto)} · app ${miles(costoApp)}; se usa el de la app.`,
        );
      }
    }
    const estadoFinal = estadoFinalVenta(
      f.precioVenta,
      f.abono,
      estadoVentaCanonico(f.estado) as string,
    );
    if (
      estadoFinal === 'Pagado' &&
      estadoVentaCanonico(f.estado) !== 'Pagado'
    ) {
      avisos.push('Se guarda como Pagado: el abono cubre el precio.');
    }
    return {
      indice,
      estado: 'nueva',
      mensajes: [],
      avisos,
      costoProducto,
      estadoFinal,
      cambio: null,
    };
  });

  const clave = (f: FilaVentaImport): Clave => f;
  const guardadas = existentes.map((e) => ({
    venta: e,
    clave: {
      fecha: e.fecha.toISOString().slice(0, 10),
      cliente: e.cliente,
      modelo: e.modelo,
      estilo: e.estilo,
      precioVenta: e.precioVenta,
    },
  }));

  const asignadas = new Set<number>();
  for (const r of resultado) {
    if (r.estado === 'error' || asignadas.has(r.indice)) continue;
    const base = clave(filas[r.indice]);
    const grupo = resultado
      .filter(
        (x) => x.estado !== 'error' && mismaVenta(clave(filas[x.indice]), base),
      )
      .sort(
        (a, b) =>
          filas[a.indice].abono - filas[b.indice].abono || a.indice - b.indice,
      );
    grupo.forEach((x) => asignadas.add(x.indice));
    const previas = guardadas
      .filter((g) => mismaVenta(g.clave, base))
      .map((g) => g.venta)
      .sort(
        (a, b) =>
          a.abono - b.abono || a.createdAt.getTime() - b.createdAt.getTime(),
      );

    grupo.forEach((x, pos) => {
      const f = filas[x.indice];
      const previa = previas[pos];
      if (!previa) {
        x.estado =
          previas.length === 0 && pos === 0 ? 'nueva' : 'repetida_en_lo_pegado';
        if (esFuenteTiendaWeb(f.fuente)) {
          x.estado = 'error';
          x.mensajes = ['Las ventas de la tienda web se registran solas.'];
          x.avisos = [];
          x.costoProducto = null;
          x.estadoFinal = null;
        }
        return;
      }
      x.estado = 'repetida';
      // Una fila emparejada no guarda nada (o solo el abono): sin avisos de
      // costo ni de Pagado.
      x.avisos = [];
      if (f.abono > previa.abono) {
        if (previa.orderId) {
          x.avisos.push(
            'Venta de la tienda web: no se cambia desde la importación.',
          );
        } else {
          x.estado = 'cambia_abono';
          x.cambio = {
            ventaId: previa.id,
            abonoAntes: previa.abono,
            abonoDespues: f.abono,
            estadoAntes: previa.estado,
            estadoDespues: x.estadoFinal as string,
          };
        }
      } else if (f.abono < previa.abono) {
        x.avisos.push(
          `En la app el abono es mayor (${miles(previa.abono)}); no se cambia.`,
        );
      }
    });
  }
  return resultado;
}
