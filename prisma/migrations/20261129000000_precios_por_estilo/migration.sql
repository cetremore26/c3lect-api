-- Precios por estilo.
--
-- Cada variante (modelo + estilo) pasa a tener su propia fila de precios: dos
-- colores del mismo modelo pueden costar y venderse distinto. Se agrega
-- `estilo` con '' como valor de "sin estilo" (nunca NULL; las filas existentes
-- quedan en '' hasta que el script de datos les asigne su estilo) y la
-- unicidad pasa de `modelo` a (modelo, estilo).
--
-- Compatible con el backend anterior mientras se despliega: ese backend solo
-- busca por modelo con findUnique (un SELECT ... WHERE modelo = $1, que no
-- necesita el índice), crea filas sin estilo (quedan en '') y actualiza o
-- borra por id. Con todas las filas en '', (modelo, estilo) es tan único como
-- modelo, así que nada cambia para él hasta que el script de datos separe
-- estilos, que se corre ya con el backend nuevo.
--
-- La tabla ya tiene RLS (migración 20261110000200_rls_versionado): agregar
-- una columna no cambia sus políticas ni privilegios.

ALTER TABLE "calculo_precios" ADD COLUMN "estilo" TEXT NOT NULL DEFAULT '';

CREATE UNIQUE INDEX "calculo_precios_modelo_estilo_key" ON "calculo_precios"("modelo", "estilo");

DROP INDEX IF EXISTS "calculo_precios_modelo_key";
