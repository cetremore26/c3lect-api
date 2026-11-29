-- Precios por estilo.
--
-- Cada variante (modelo + estilo) pasa a tener su propia fila de precios: dos
-- colores del mismo modelo pueden costar y venderse distinto. Se agrega
-- `estilo` con '' como valor por defecto (nunca NULL; las filas existentes
-- quedan en '' hasta que el script de datos les asigne su estilo) y la
-- unicidad pasa de `modelo` a (modelo, estilo).
--
-- Orden de despliegue:
--   1. Esta migración (`prisma migrate deploy`), con el backend anterior
--      desplegado.
--   2. El script de datos, todavía con el backend anterior: separa cada
--      fila de precios en una por estilo (y une modelos que solo cambiaban
--      de color en un modelo con varios estilos).
--   3. El backend nuevo, que busca por (modelo, estilo).
--
-- Por qué el backend anterior aguanta los pasos 1 y 2:
--   - Solo busca por modelo con findUnique. Sin el índice único en la base,
--     eso es un SELECT ... WHERE modelo = $1 LIMIT 1: devuelve una de las
--     filas del modelo. Donde el script copió la fila del modelo a cada
--     estilo, todas las copias tienen el mismo costo, así que cualquiera da
--     el mismo costo de venta y la misma respuesta.
--   - Crea filas sin estilo (quedan en ''; (modelo, '') sigue siendo único)
--     y actualiza o borra por id, o por modelo al borrar huérfanos.
--   - Riesgo acotado a la ventana entre 2 y 3: en un modelo unido cuyos
--     estilos cuestan distinto (p. ej. 9094 (Dama) Silver y Silver Green),
--     una venta web o una corrección de compra hecha con el backend anterior
--     puede tomar el costo de otro estilo, y un recálculo de inventario con
--     ese backend actualizaría una sola fila del modelo. Por eso no se
--     recalcula inventario ni se corrigen compras de esos modelos hasta que
--     esté el backend nuevo.
--
-- La tabla ya tiene RLS (migración 20261110000200_rls_versionado, que la
-- activa en todas las tablas de public): agregar una columna no cambia sus
-- políticas ni privilegios.

ALTER TABLE "calculo_precios" ADD COLUMN "estilo" TEXT NOT NULL DEFAULT '';

CREATE UNIQUE INDEX "calculo_precios_modelo_estilo_key" ON "calculo_precios"("modelo", "estilo");

DROP INDEX IF EXISTS "calculo_precios_modelo_key";
