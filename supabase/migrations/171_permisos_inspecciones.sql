-- ============================================================
-- 171 — Permisos e inspecciones por proyecto
-- ============================================================
-- proyecto_permisos     : datos del permiso de construcción (número, dirección,
--                         enlace/teléfonos para pedir inspecciones, retenciones).
-- proyecto_inspecciones : inspecciones requeridas por el permiso, ligadas a
--                         actividades del proyecto. Cuando todas las actividades
--                         ligadas llegan al umbral de avance real (90%), la app
--                         avisa que toca pedir la inspección.
-- ============================================================

CREATE TABLE IF NOT EXISTS proyecto_permisos (
  id                    UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  empresa_id            UUID NOT NULL REFERENCES empresas(id) ON DELETE CASCADE,
  proyecto_id           UUID NOT NULL REFERENCES proyectos(id) ON DELETE CASCADE,
  jurisdiccion          TEXT NOT NULL DEFAULT 'Miami-Dade County',
  numero_permiso        TEXT NOT NULL,
  numero_proceso        TEXT,
  folio                 TEXT,
  direccion             TEXT,
  fecha_emision         DATE,
  url_solicitud         TEXT NOT NULL DEFAULT 'https://www.miamidade.gov/building',
  telefono_inspecciones TEXT DEFAULT '(786) 315-2100',
  telefono_bomberos     TEXT DEFAULT '(786) 315-2770',
  retenciones           JSONB NOT NULL DEFAULT '[]',
  notas                 TEXT,
  created_at            TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at            TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (proyecto_id, numero_permiso)
);
CREATE INDEX IF NOT EXISTS idx_permisos_proyecto ON proyecto_permisos(proyecto_id);

CREATE TABLE IF NOT EXISTS proyecto_inspecciones (
  id              UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  empresa_id      UUID NOT NULL REFERENCES empresas(id) ON DELETE CASCADE,
  proyecto_id     UUID NOT NULL REFERENCES proyectos(id) ON DELETE CASCADE,
  permiso_id      UUID NOT NULL REFERENCES proyecto_permisos(id) ON DELETE CASCADE,
  etapa           TEXT NOT NULL,
  etapa_orden     INT  NOT NULL DEFAULT 0,
  area            TEXT NOT NULL,
  codigo          TEXT NOT NULL,
  nombre          TEXT NOT NULL,
  orden           INT  NOT NULL DEFAULT 0,
  actividades_ids UUID[] NOT NULL DEFAULT '{}',
  umbral_pct      INT  NOT NULL DEFAULT 90 CHECK (umbral_pct BETWEEN 1 AND 100),
  depende_de      UUID[] NOT NULL DEFAULT '{}',
  estado          TEXT NOT NULL DEFAULT 'pendiente'
                  CHECK (estado IN ('pendiente','solicitada','aprobada','rechazada','no_aplica')),
  fecha_solicitud DATE,
  fecha_inspeccion DATE,
  nota            TEXT,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_inspecciones_proyecto ON proyecto_inspecciones(proyecto_id, estado);
CREATE INDEX IF NOT EXISTS idx_inspecciones_permiso ON proyecto_inspecciones(permiso_id);

DROP TRIGGER IF EXISTS update_permisos_updated_at ON proyecto_permisos;
CREATE TRIGGER update_permisos_updated_at BEFORE UPDATE ON proyecto_permisos
  FOR EACH ROW EXECUTE PROCEDURE update_updated_at_column();
DROP TRIGGER IF EXISTS update_inspecciones_updated_at ON proyecto_inspecciones;
CREATE TRIGGER update_inspecciones_updated_at BEFORE UPDATE ON proyecto_inspecciones
  FOR EACH ROW EXECUTE PROCEDURE update_updated_at_column();

ALTER TABLE proyecto_permisos ENABLE ROW LEVEL SECURITY;
ALTER TABLE proyecto_inspecciones ENABLE ROW LEVEL SECURITY;

-- Lectura: cualquiera que vea el proyecto (usuario_ve_proyecto ya limita a PM/capataz asignados).
-- Escritura: dueño, superadmin, administrador y project manager.
DROP POLICY IF EXISTS "permisos_select" ON proyecto_permisos;
CREATE POLICY "permisos_select" ON proyecto_permisos FOR SELECT USING (
  empresa_id = get_empresa_id() AND usuario_ve_proyecto(proyecto_id));
DROP POLICY IF EXISTS "permisos_write" ON proyecto_permisos;
CREATE POLICY "permisos_write" ON proyecto_permisos FOR ALL
  USING (empresa_id = get_empresa_id() AND usuario_ve_proyecto(proyecto_id)
         AND get_rol_usuario() IN ('dueno','superadmin','administrador','project_manager'))
  WITH CHECK (empresa_id = get_empresa_id() AND usuario_ve_proyecto(proyecto_id)
         AND get_rol_usuario() IN ('dueno','superadmin','administrador','project_manager'));

DROP POLICY IF EXISTS "inspecciones_select" ON proyecto_inspecciones;
CREATE POLICY "inspecciones_select" ON proyecto_inspecciones FOR SELECT USING (
  empresa_id = get_empresa_id() AND usuario_ve_proyecto(proyecto_id));
DROP POLICY IF EXISTS "inspecciones_write" ON proyecto_inspecciones;
CREATE POLICY "inspecciones_write" ON proyecto_inspecciones FOR ALL
  USING (empresa_id = get_empresa_id() AND usuario_ve_proyecto(proyecto_id)
         AND get_rol_usuario() IN ('dueno','superadmin','administrador','project_manager'))
  WITH CHECK (empresa_id = get_empresa_id() AND usuario_ve_proyecto(proyecto_id)
         AND get_rol_usuario() IN ('dueno','superadmin','administrador','project_manager'));

NOTIFY pgrst, 'reload schema';
