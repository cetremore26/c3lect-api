-- Stock por estilo (migración B).
--
-- Retira el índice único por modelo: desde aquí un modelo puede tener varias
-- filas, una por estilo. La unicidad queda en (modelo, estilo), creada en la
-- migración A (20261128000000_stock_por_estilo). La vista catalogo_publico ya
-- cruza el stock por modelo+estilo desde la migración A, así que no cambia.
DROP INDEX IF EXISTS "inventario_maestro_modelo_key";
