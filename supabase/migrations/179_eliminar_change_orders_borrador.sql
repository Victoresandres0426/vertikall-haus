-- Permite eliminar un change order que todavía es borrador interno
-- (detectado o en_estimacion). Los enviados/aprobados no se pueden borrar:
-- ya tienen efecto en presupuesto, cronograma y facturas (se corrigen o reabren).
DROP POLICY IF EXISTS "dueno_elimina_change_orders_borrador" ON change_orders;
CREATE POLICY "dueno_elimina_change_orders_borrador" ON change_orders
  FOR DELETE USING (
    proyecto_id IN (SELECT id FROM proyectos WHERE empresa_id = get_empresa_id()) AND
    get_rol_usuario() IN ('dueno', 'superadmin', 'administrador') AND
    estado IN ('detectado', 'en_estimacion')
  );

NOTIFY pgrst, 'reload schema';
