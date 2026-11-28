-- Stock por estilo (migración A).
--
-- Cada variante (estilo) de un modelo pasa a tener su propia fila de inventario.
-- Se agrega `estilo` a inventario_maestro y purchases con '' como valor de "sin
-- estilo" (nunca NULL), y la unicidad pasa a ser por (modelo, estilo). El índice
-- único por modelo se conserva hasta la migración B, cuando ya esté desglosado.

ALTER TABLE "inventario_maestro" ADD COLUMN "estilo" TEXT NOT NULL DEFAULT '';
ALTER TABLE "purchases" ADD COLUMN "estilo" TEXT NOT NULL DEFAULT '';

CREATE UNIQUE INDEX "inventario_maestro_modelo_estilo_key" ON "inventario_maestro"("modelo", "estilo");

-- La vista cruza el stock primero por modelo+estilo, luego por la fila sin
-- estilo y por último por el nombre legado. Si el modelo está en inventario
-- pero no hay fila para la variante, el stock es 0 (no NULL, que la tienda lee
-- como ilimitado). Con todas las filas en '' da el mismo resultado que antes.
-- Misma lista de columnas y mismo orden que la definición original.
-- GEMELO: inventario.repository.ts (filasDelModelo) + inventario.util.ts
-- (elegirFila).
CREATE OR REPLACE VIEW "public"."catalogo_publico" WITH (security_invoker = false) AS
WITH visibles AS (
  SELECT
    p.*,
    CASE
      WHEN p.marca IS NOT NULL
        AND left(lower(p.nombre), length(p.marca)) = lower(p.marca)
        AND btrim(substr(p.nombre, length(p.marca) + 1), E' \t\n\r') <> ''
      THEN btrim(substr(p.nombre, length(p.marca) + 1), E' \t\n\r')
      ELSE p.nombre
    END AS modelo_derivado,
    -- Algunos perfumes importados de la planilla tienen estilo "N/A".
    (btrim(p.estilo) = '' OR upper(btrim(p.estilo)) = 'N/A') AS estilo_vacio
  FROM "public"."productos" p
  -- Solo productos completos: con precio, estilo e imágenes.
  WHERE p.precio > 0
    AND p.estilo <> ''
    AND cardinality(p.imgs) > 0
),
con_stock AS (
  SELECT
    v.*,
    COALESCE(
      -- 1) Fila del mismo modelo y del mismo estilo (sin distinguir
      --    mayúsculas ni espacios, tabuladores o saltos de línea en los bordes).
      (SELECT i.stock FROM "public"."inventario_maestro" i
        WHERE lower(i.modelo) = lower(v.modelo_derivado)
          AND lower(btrim(i.estilo, E' \t\n\r')) = lower(btrim(v.estilo, E' \t\n\r')) LIMIT 1),
      -- 2) Fila del modelo sin estilo (inventario no desglosado).
      (SELECT i.stock FROM "public"."inventario_maestro" i
        WHERE lower(i.modelo) = lower(v.modelo_derivado)
          AND i.estilo = '' LIMIT 1),
      -- 3) Fallback legado: filas de inventario aún sin marca/modelo separados.
      CASE WHEN lower(v.modelo_derivado) <> lower(v.nombre) THEN
        (SELECT i.stock FROM "public"."inventario_maestro" i
          WHERE lower(i.modelo) = lower(v.nombre)
            AND i.estilo = '' LIMIT 1)
      END,
      -- 4) El modelo está en inventario pero sin fila para esta variante
      --    (desglosado por estilo): no hay stock.
      CASE WHEN EXISTS (SELECT 1 FROM "public"."inventario_maestro" i
        WHERE lower(i.modelo) = lower(v.modelo_derivado)) THEN 0 END,
      -- 5) Lo mismo por el nombre legado.
      CASE WHEN lower(v.modelo_derivado) <> lower(v.nombre)
        AND EXISTS (SELECT 1 FROM "public"."inventario_maestro" i
          WHERE lower(i.modelo) = lower(v.nombre)) THEN 0 END
    ) AS stock
  FROM visibles v
),
con_descuento AS (
  SELECT
    s.*,
    d.descuento_invitado,
    d.descuento_cuenta
  FROM con_stock s
  CROSS JOIN LATERAL (
    -- Mejor promoción vigente que aplica (nunca se acumulan). Las de
    -- solo_cuenta_activa solo cuentan para compradores con sesión.
    SELECT
      COALESCE(MAX(pr.porcentaje) FILTER (WHERE NOT pr.solo_cuenta_activa), 0) AS descuento_invitado,
      COALESCE(MAX(pr.porcentaje), 0) AS descuento_cuenta
    FROM "public"."promociones" pr
    WHERE pr.activo
      AND now() >= pr.fecha_inicio
      AND now() <= pr.fecha_fin
      AND NOT (s.id = ANY (pr.excluidos))
      AND CASE pr.alcance::text
        WHEN 'TODOS' THEN true
        WHEN 'CATEGORIA' THEN pr.categoria IS NOT NULL AND pr.categoria = s.cat
        WHEN 'MARCA' THEN pr.marca IS NOT NULL AND pr.marca = s.marca
        WHEN 'PRODUCTO' THEN s.id = ANY (pr.productos_incluidos)
        ELSE false
      END
  ) d
)
SELECT
  c.id,
  c.nombre,
  CASE WHEN c.estilo_vacio THEN '' ELSE c.estilo END AS estilo,
  CASE WHEN c.estilo_vacio THEN c.nombre ELSE c.display END AS display,
  c.precio,
  c.disponible,
  c.destacado,
  c.destacado_orden,
  c.cat,
  c.marca,
  c.genero,
  c.imgs,
  c.spec_movimiento,
  c.spec_dimensiones,
  c.spec_caja,
  c.spec_correa,
  c.spec_cristal,
  c.spec_funciones,
  c.spec_resistencia_agua,
  c.spec_peso,
  c.spec_bateria,
  c.spec_reserva_marcha,
  c.spec_observaciones,
  c.notas_descripcion,
  c.notas_top,
  c.notas_corazon,
  c.notas_base,
  c.stock,
  c.descuento_invitado,
  c.descuento_cuenta,
  CASE WHEN c.descuento_invitado <= 0 THEN c.precio
       ELSE round(c.precio * (1 - c.descuento_invitado / 100.0))::int END AS precio_final_invitado,
  CASE WHEN c.descuento_cuenta <= 0 THEN c.precio
       ELSE round(c.precio * (1 - c.descuento_cuenta / 100.0))::int END AS precio_final_cuenta
FROM con_descuento c;

-- Se usa CREATE OR REPLACE (y no DROP + CREATE) para que Postgres conserve los
-- permisos y las opciones de la vista fijados en 20261105000100 y 20261110000200.
