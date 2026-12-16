-- ============================================================
-- 166 — Archivos del proyecto organizados por división del presupuesto
-- ============================================================
-- Cada archivo (planos, fotos, etc.) puede asignarse a una división
-- (procesos) del presupuesto del proyecto = "subcarpeta". NULL = sin
-- división. Solo es organización: no cambia dónde se guarda el archivo
-- en Storage ni qué puede ver cada rol.
-- ============================================================

ALTER TABLE proyecto_archivos
  ADD COLUMN IF NOT EXISTS proceso_id UUID REFERENCES procesos(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_proyecto_archivos_proceso ON proyecto_archivos(proceso_id);

-- Mover un archivo de división = UPDATE de la fila (antes no había política
-- de UPDATE). Solo el personal de la empresa, nunca cliente/colaborador.
DROP POLICY IF EXISTS "empresa_actualiza_metadata_archivos" ON proyecto_archivos;
CREATE POLICY "empresa_actualiza_metadata_archivos" ON proyecto_archivos
  FOR UPDATE
  USING (
    get_rol_usuario() NOT IN ('cliente', 'colaborador_externo', 'subcontratista') AND
    proyecto_id IN (SELECT id FROM proyectos WHERE empresa_id = get_empresa_id())
  )
  WITH CHECK (
    get_rol_usuario() NOT IN ('cliente', 'colaborador_externo', 'subcontratista') AND
    proyecto_id IN (SELECT id FROM proyectos WHERE empresa_id = get_empresa_id())
  );

NOTIFY pgrst, 'reload schema';
