-- 161: Auditoría contable -- asignaciones de facturas manuales.
-- Una factura manual (ej. un "saldo del 70%") no dice qué actividades cubre.
-- Esta tabla guarda, por factura, a qué concepto del contrato corresponde cada
-- parte y cuánto VALOR DE TRABAJO cubre (el valor completo, incluyendo la parte
-- que ya estaba pagada por anticipo). La auditoría compara eso contra lo contratado.

CREATE TABLE IF NOT EXISTS factura_cliente_asignaciones (
  id               UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  factura_id       UUID NOT NULL REFERENCES facturas_cliente(id) ON DELETE CASCADE,
  proyecto_id      UUID NOT NULL REFERENCES proyectos(id) ON DELETE CASCADE,
  tipo             TEXT NOT NULL CHECK (tipo IN ('actividad','change_order','indirectos','utilidad','otro')),
  actividad_id     UUID REFERENCES actividades(id) ON DELETE SET NULL,
  change_order_id  UUID REFERENCES change_orders(id) ON DELETE SET NULL,
  concepto         TEXT,
  valor_trabajo    NUMERIC(15,2) NOT NULL,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_fca_factura  ON factura_cliente_asignaciones (factura_id);
CREATE INDEX IF NOT EXISTS idx_fca_proyecto ON factura_cliente_asignaciones (proyecto_id);

ALTER TABLE factura_cliente_asignaciones ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "fca_select" ON factura_cliente_asignaciones;
CREATE POLICY "fca_select" ON factura_cliente_asignaciones
  FOR SELECT USING (
    proyecto_id IN (SELECT id FROM proyectos WHERE empresa_id = get_empresa_id())
    AND get_rol_usuario() IN ('dueno','superadmin','administrador')
  );

DROP POLICY IF EXISTS "fca_insert" ON factura_cliente_asignaciones;
CREATE POLICY "fca_insert" ON factura_cliente_asignaciones
  FOR INSERT WITH CHECK (
    proyecto_id IN (SELECT id FROM proyectos WHERE empresa_id = get_empresa_id())
    AND get_rol_usuario() IN ('dueno','superadmin','administrador')
  );

DROP POLICY IF EXISTS "fca_update" ON factura_cliente_asignaciones;
CREATE POLICY "fca_update" ON factura_cliente_asignaciones
  FOR UPDATE USING (
    proyecto_id IN (SELECT id FROM proyectos WHERE empresa_id = get_empresa_id())
    AND get_rol_usuario() IN ('dueno','superadmin','administrador')
  ) WITH CHECK (
    proyecto_id IN (SELECT id FROM proyectos WHERE empresa_id = get_empresa_id())
    AND get_rol_usuario() IN ('dueno','superadmin','administrador')
  );

DROP POLICY IF EXISTS "fca_delete" ON factura_cliente_asignaciones;
CREATE POLICY "fca_delete" ON factura_cliente_asignaciones
  FOR DELETE USING (
    proyecto_id IN (SELECT id FROM proyectos WHERE empresa_id = get_empresa_id())
    AND get_rol_usuario() IN ('dueno','superadmin','administrador')
  );

NOTIFY pgrst, 'reload schema';
