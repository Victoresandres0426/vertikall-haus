-- ============================================================
-- 168 — Facturas de subcontratistas: crear/enviar desde su portal,
--        aprobar/rechazar, pagos parciales, retención y resumen
-- ============================================================
-- · perfiles_usuario / invitaciones: subcontratista_id (a qué compañía
--   pertenece el usuario de portal con rol 'subcontratista').
-- · subcontratos.retencion_pct: % que se retiene de cada factura.
-- · subcontrato_facturas (+ líneas) y subcontrato_pagos.
-- · El subcontratista NO toca las tablas: solo usa funciones
--   SECURITY DEFINER (sub_*), igual que el resto del portal.
-- · Bucket privado 'subcontratista-facturas' (PDF/foto de cada factura).
-- ============================================================

-- ── Vínculo usuario de portal ↔ compañía ────────────────────
ALTER TABLE perfiles_usuario ADD COLUMN IF NOT EXISTS subcontratista_id UUID REFERENCES subcontratistas(id) ON DELETE SET NULL;
ALTER TABLE invitaciones     ADD COLUMN IF NOT EXISTS subcontratista_id UUID REFERENCES subcontratistas(id) ON DELETE SET NULL;

CREATE OR REPLACE FUNCTION activar_invitacion(
  p_token UUID,
  p_user_id UUID,
  p_email TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  v_inv invitaciones%ROWTYPE;
BEGIN
  SELECT * INTO v_inv
  FROM invitaciones
  WHERE token = p_token
    AND email = p_email
    AND activa = true
    AND used_at IS NULL
    AND expires_at > NOW();

  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'error', 'Invitación no válida o expirada');
  END IF;

  INSERT INTO perfiles_usuario (id, empresa_id, nombre_completo, email, rol, proyecto_id, titulo_colaborador, subcontratista_id)
  VALUES (p_user_id, v_inv.empresa_id, v_inv.nombre_completo, p_email, v_inv.rol, v_inv.proyecto_id, v_inv.titulo_colaborador, v_inv.subcontratista_id)
  ON CONFLICT (id) DO NOTHING;

  UPDATE invitaciones SET used_at = NOW(), activa = false WHERE id = v_inv.id;

  RETURN jsonb_build_object('ok', true, 'rol', v_inv.rol, 'nombre', v_inv.nombre_completo);
END;
$$;

CREATE OR REPLACE FUNCTION get_subcontratista_id()
RETURNS UUID AS $$
  SELECT subcontratista_id FROM perfiles_usuario WHERE id = auth.uid();
$$ LANGUAGE SQL SECURITY DEFINER STABLE SET search_path = public;

-- ── Retención por contrato ──────────────────────────────────
ALTER TABLE subcontratos ADD COLUMN IF NOT EXISTS retencion_pct NUMERIC(5,2) NOT NULL DEFAULT 0
  CHECK (retencion_pct >= 0 AND retencion_pct < 100);

-- ── Facturas ────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS subcontrato_facturas (
  id                UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  empresa_id        UUID NOT NULL REFERENCES empresas(id) ON DELETE CASCADE,
  subcontrato_id    UUID NOT NULL REFERENCES subcontratos(id) ON DELETE CASCADE,
  subcontratista_id UUID NOT NULL REFERENCES subcontratistas(id) ON DELETE CASCADE,
  proyecto_id       UUID NOT NULL REFERENCES proyectos(id) ON DELETE CASCADE,
  numero            TEXT NOT NULL,
  fecha             DATE NOT NULL DEFAULT CURRENT_DATE,
  descripcion       TEXT,
  monto_bruto       NUMERIC(14,2) NOT NULL DEFAULT 0 CHECK (monto_bruto >= 0),
  retencion_pct     NUMERIC(5,2) NOT NULL DEFAULT 0,
  retencion_monto   NUMERIC(14,2) NOT NULL DEFAULT 0,
  monto_neto        NUMERIC(14,2) NOT NULL DEFAULT 0,
  pagado_total      NUMERIC(14,2) NOT NULL DEFAULT 0,
  estado            TEXT NOT NULL DEFAULT 'borrador'
                    CHECK (estado IN ('borrador','enviada','aprobada','rechazada','pagada_parcial','pagada')),
  motivo_rechazo    TEXT,
  archivo_path      TEXT,
  archivo_nombre    TEXT,
  origen            TEXT NOT NULL DEFAULT 'portal' CHECK (origen IN ('portal','manual')),
  creada_por        UUID REFERENCES perfiles_usuario(id),
  enviada_at        TIMESTAMPTZ,
  aprobada_at       TIMESTAMPTZ,
  aprobada_por      UUID REFERENCES perfiles_usuario(id),
  created_at        TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at        TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_sub_fact_subcontrato ON subcontrato_facturas(subcontrato_id);
CREATE INDEX IF NOT EXISTS idx_sub_fact_subcontratista ON subcontrato_facturas(subcontratista_id);
CREATE INDEX IF NOT EXISTS idx_sub_fact_empresa_estado ON subcontrato_facturas(empresa_id, estado);

CREATE TABLE IF NOT EXISTS subcontrato_factura_lineas (
  id         UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  factura_id UUID NOT NULL REFERENCES subcontrato_facturas(id) ON DELETE CASCADE,
  concepto   TEXT NOT NULL,
  monto      NUMERIC(14,2) NOT NULL DEFAULT 0,
  orden      INT NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_sub_fact_lineas ON subcontrato_factura_lineas(factura_id);

-- ── Pagos (y liberaciones de retención) ─────────────────────
CREATE TABLE IF NOT EXISTS subcontrato_pagos (
  id             UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  empresa_id     UUID NOT NULL REFERENCES empresas(id) ON DELETE CASCADE,
  subcontrato_id UUID NOT NULL REFERENCES subcontratos(id) ON DELETE CASCADE,
  factura_id     UUID REFERENCES subcontrato_facturas(id) ON DELETE CASCADE,
  tipo           TEXT NOT NULL DEFAULT 'pago' CHECK (tipo IN ('pago','liberacion_retencion')),
  fecha          DATE NOT NULL DEFAULT CURRENT_DATE,
  monto          NUMERIC(14,2) NOT NULL CHECK (monto > 0),
  metodo         TEXT,
  referencia     TEXT,
  notas          TEXT,
  creado_por     UUID REFERENCES perfiles_usuario(id),
  created_at     TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_sub_pagos_factura ON subcontrato_pagos(factura_id);
CREATE INDEX IF NOT EXISTS idx_sub_pagos_subcontrato ON subcontrato_pagos(subcontrato_id);

DROP TRIGGER IF EXISTS update_sub_facturas_updated_at ON subcontrato_facturas;
CREATE TRIGGER update_sub_facturas_updated_at BEFORE UPDATE ON subcontrato_facturas
  FOR EACH ROW EXECUTE PROCEDURE update_updated_at_column();

-- Mantiene pagado_total y el estado de la factura al registrar/borrar pagos.
CREATE OR REPLACE FUNCTION recalcular_pagos_factura_sub()
RETURNS TRIGGER AS $$
DECLARE
  v_id UUID := COALESCE(NEW.factura_id, OLD.factura_id);
  v_pagado NUMERIC(14,2);
  v_f subcontrato_facturas%ROWTYPE;
BEGIN
  IF v_id IS NULL THEN RETURN COALESCE(NEW, OLD); END IF;
  SELECT * INTO v_f FROM subcontrato_facturas WHERE id = v_id;
  IF NOT FOUND THEN RETURN COALESCE(NEW, OLD); END IF;

  SELECT COALESCE(SUM(monto), 0) INTO v_pagado
  FROM subcontrato_pagos WHERE factura_id = v_id AND tipo = 'pago';

  UPDATE subcontrato_facturas
  SET pagado_total = v_pagado,
      estado = CASE
        WHEN estado IN ('aprobada','pagada_parcial','pagada') THEN
          CASE WHEN v_pagado >= v_f.monto_neto AND v_f.monto_neto > 0 THEN 'pagada'
               WHEN v_pagado > 0 THEN 'pagada_parcial'
               ELSE 'aprobada' END
        ELSE estado END
  WHERE id = v_id;
  RETURN COALESCE(NEW, OLD);
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public;

DROP TRIGGER IF EXISTS trg_recalcular_pagos_factura_sub ON subcontrato_pagos;
CREATE TRIGGER trg_recalcular_pagos_factura_sub
  AFTER INSERT OR UPDATE OR DELETE ON subcontrato_pagos
  FOR EACH ROW EXECUTE PROCEDURE recalcular_pagos_factura_sub();

-- ── RLS: personal de gestión (el subcontratista usa solo funciones) ──
ALTER TABLE subcontrato_facturas ENABLE ROW LEVEL SECURITY;
ALTER TABLE subcontrato_factura_lineas ENABLE ROW LEVEL SECURITY;
ALTER TABLE subcontrato_pagos ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "sub_fact_select" ON subcontrato_facturas;
CREATE POLICY "sub_fact_select" ON subcontrato_facturas FOR SELECT USING (
  empresa_id = get_empresa_id() AND get_rol_usuario() IN ('administrador','project_manager','dueno','superadmin'));
DROP POLICY IF EXISTS "sub_fact_insert" ON subcontrato_facturas;
CREATE POLICY "sub_fact_insert" ON subcontrato_facturas FOR INSERT WITH CHECK (
  empresa_id = get_empresa_id() AND get_rol_usuario() IN ('administrador','dueno','superadmin'));
DROP POLICY IF EXISTS "sub_fact_update" ON subcontrato_facturas;
CREATE POLICY "sub_fact_update" ON subcontrato_facturas FOR UPDATE
  USING (empresa_id = get_empresa_id() AND get_rol_usuario() IN ('administrador','dueno','superadmin'))
  WITH CHECK (empresa_id = get_empresa_id() AND get_rol_usuario() IN ('administrador','dueno','superadmin'));
DROP POLICY IF EXISTS "sub_fact_delete" ON subcontrato_facturas;
CREATE POLICY "sub_fact_delete" ON subcontrato_facturas FOR DELETE USING (
  empresa_id = get_empresa_id() AND get_rol_usuario() IN ('administrador','dueno','superadmin'));

DROP POLICY IF EXISTS "sub_lineas_select" ON subcontrato_factura_lineas;
CREATE POLICY "sub_lineas_select" ON subcontrato_factura_lineas FOR SELECT USING (
  EXISTS (SELECT 1 FROM subcontrato_facturas f WHERE f.id = factura_id AND f.empresa_id = get_empresa_id())
  AND get_rol_usuario() IN ('administrador','project_manager','dueno','superadmin'));
DROP POLICY IF EXISTS "sub_lineas_write" ON subcontrato_factura_lineas;
CREATE POLICY "sub_lineas_write" ON subcontrato_factura_lineas FOR ALL
  USING (EXISTS (SELECT 1 FROM subcontrato_facturas f WHERE f.id = factura_id AND f.empresa_id = get_empresa_id())
         AND get_rol_usuario() IN ('administrador','dueno','superadmin'))
  WITH CHECK (EXISTS (SELECT 1 FROM subcontrato_facturas f WHERE f.id = factura_id AND f.empresa_id = get_empresa_id())
         AND get_rol_usuario() IN ('administrador','dueno','superadmin'));

DROP POLICY IF EXISTS "sub_pagos_select" ON subcontrato_pagos;
CREATE POLICY "sub_pagos_select" ON subcontrato_pagos FOR SELECT USING (
  empresa_id = get_empresa_id() AND get_rol_usuario() IN ('administrador','project_manager','dueno','superadmin'));
DROP POLICY IF EXISTS "sub_pagos_insert" ON subcontrato_pagos;
CREATE POLICY "sub_pagos_insert" ON subcontrato_pagos FOR INSERT WITH CHECK (
  empresa_id = get_empresa_id() AND get_rol_usuario() IN ('administrador','dueno','superadmin'));
DROP POLICY IF EXISTS "sub_pagos_delete" ON subcontrato_pagos;
CREATE POLICY "sub_pagos_delete" ON subcontrato_pagos FOR DELETE USING (
  empresa_id = get_empresa_id() AND get_rol_usuario() IN ('administrador','dueno','superadmin'));

-- ── Storage: bucket privado, carpeta = id de la compañía ────
INSERT INTO storage.buckets (id, name, public)
VALUES ('subcontratista-facturas', 'subcontratista-facturas', false)
ON CONFLICT (id) DO NOTHING;

DROP POLICY IF EXISTS "sub_sube_sus_facturas" ON storage.objects;
CREATE POLICY "sub_sube_sus_facturas" ON storage.objects FOR INSERT WITH CHECK (
  bucket_id = 'subcontratista-facturas' AND
  get_rol_usuario() = 'subcontratista' AND
  (storage.foldername(name))[1]::uuid = get_subcontratista_id()
);
DROP POLICY IF EXISTS "sub_ve_sus_facturas" ON storage.objects;
CREATE POLICY "sub_ve_sus_facturas" ON storage.objects FOR SELECT USING (
  bucket_id = 'subcontratista-facturas' AND
  get_rol_usuario() = 'subcontratista' AND
  (storage.foldername(name))[1]::uuid = get_subcontratista_id()
);
DROP POLICY IF EXISTS "sub_borra_sus_facturas" ON storage.objects;
CREATE POLICY "sub_borra_sus_facturas" ON storage.objects FOR DELETE USING (
  bucket_id = 'subcontratista-facturas' AND
  get_rol_usuario() = 'subcontratista' AND
  (storage.foldername(name))[1]::uuid = get_subcontratista_id()
);
DROP POLICY IF EXISTS "gestion_ve_facturas_sub" ON storage.objects;
CREATE POLICY "gestion_ve_facturas_sub" ON storage.objects FOR SELECT USING (
  bucket_id = 'subcontratista-facturas' AND
  get_rol_usuario() IN ('administrador','project_manager','dueno','superadmin') AND
  (storage.foldername(name))[1]::uuid IN (SELECT id FROM subcontratistas WHERE empresa_id = get_empresa_id())
);
DROP POLICY IF EXISTS "gestion_sube_facturas_sub" ON storage.objects;
CREATE POLICY "gestion_sube_facturas_sub" ON storage.objects FOR INSERT WITH CHECK (
  bucket_id = 'subcontratista-facturas' AND
  get_rol_usuario() IN ('administrador','dueno','superadmin') AND
  (storage.foldername(name))[1]::uuid IN (SELECT id FROM subcontratistas WHERE empresa_id = get_empresa_id())
);
DROP POLICY IF EXISTS "gestion_borra_facturas_sub" ON storage.objects;
CREATE POLICY "gestion_borra_facturas_sub" ON storage.objects FOR DELETE USING (
  bucket_id = 'subcontratista-facturas' AND
  get_rol_usuario() IN ('administrador','dueno','superadmin') AND
  (storage.foldername(name))[1]::uuid IN (SELECT id FROM subcontratistas WHERE empresa_id = get_empresa_id())
);

-- ============================================================
-- Funciones para el PORTAL del subcontratista
-- ============================================================

-- Contratos activos de su compañía en el proyecto de su cuenta
CREATE OR REPLACE FUNCTION sub_mis_contratos()
RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER STABLE SET search_path = public
AS $$
DECLARE
  v_sid UUID := get_subcontratista_id();
  v_pid UUID := get_proyecto_cliente();
BEGIN
  IF get_rol_usuario() <> 'subcontratista' THEN RAISE EXCEPTION 'acceso_denegado'; END IF;
  IF v_sid IS NULL THEN
    RETURN jsonb_build_object('subcontratista_id', NULL, 'contratos', '[]'::jsonb);
  END IF;

  RETURN jsonb_build_object(
    'subcontratista_id', v_sid,
    'contratos', COALESCE((
      SELECT jsonb_agg(jsonb_build_object(
        'id', c.id,
        'alcance', c.alcance,
        'monto_contrato', c.monto_contrato,
        'estado', c.estado,
        'facturado', COALESCE((SELECT SUM(f.monto_bruto) FROM subcontrato_facturas f
                               WHERE f.subcontrato_id = c.id AND f.estado IN ('enviada','aprobada','pagada_parcial','pagada')), 0)
      ) ORDER BY c.created_at)
      FROM subcontratos c
      WHERE c.subcontratista_id = v_sid AND c.proyecto_id = v_pid AND c.estado = 'activo'
    ), '[]'::jsonb)
  );
END;
$$;

-- Sus facturas con líneas y pagos
CREATE OR REPLACE FUNCTION sub_mis_facturas()
RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER STABLE SET search_path = public
AS $$
DECLARE
  v_sid UUID := get_subcontratista_id();
  v_pid UUID := get_proyecto_cliente();
BEGIN
  IF get_rol_usuario() <> 'subcontratista' THEN RAISE EXCEPTION 'acceso_denegado'; END IF;
  IF v_sid IS NULL THEN RETURN '[]'::jsonb; END IF;

  RETURN COALESCE((
    SELECT jsonb_agg(jsonb_build_object(
      'id', f.id,
      'subcontrato_id', f.subcontrato_id,
      'alcance', c.alcance,
      'numero', f.numero,
      'fecha', f.fecha,
      'descripcion', f.descripcion,
      'monto_bruto', f.monto_bruto,
      'retencion_monto', f.retencion_monto,
      'monto_neto', f.monto_neto,
      'pagado_total', f.pagado_total,
      'estado', f.estado,
      'motivo_rechazo', f.motivo_rechazo,
      'archivo_path', f.archivo_path,
      'archivo_nombre', f.archivo_nombre,
      'lineas', COALESCE((SELECT jsonb_agg(jsonb_build_object('concepto', l.concepto, 'monto', l.monto) ORDER BY l.orden)
                          FROM subcontrato_factura_lineas l WHERE l.factura_id = f.id), '[]'::jsonb)
    ) ORDER BY f.created_at DESC)
    FROM subcontrato_facturas f
    JOIN subcontratos c ON c.id = f.subcontrato_id
    WHERE f.subcontratista_id = v_sid AND f.proyecto_id = v_pid
  ), '[]'::jsonb);
END;
$$;

-- Crear/editar una factura (borrador o rechazada) y opcionalmente enviarla
CREATE OR REPLACE FUNCTION sub_guardar_factura(
  p_factura_id UUID,
  p_subcontrato_id UUID,
  p_numero TEXT,
  p_fecha DATE,
  p_descripcion TEXT,
  p_lineas JSONB,
  p_archivo_path TEXT,
  p_archivo_nombre TEXT,
  p_enviar BOOLEAN
)
RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
DECLARE
  v_sid UUID := get_subcontratista_id();
  v_pid UUID := get_proyecto_cliente();
  v_c subcontratos%ROWTYPE;
  v_emp UUID;
  v_bruto NUMERIC(14,2) := 0;
  v_l JSONB;
  v_id UUID;
  v_estado TEXT;
  v_n INT := 0;
BEGIN
  IF get_rol_usuario() <> 'subcontratista' THEN RETURN jsonb_build_object('ok', false, 'error', 'Acceso denegado'); END IF;
  IF v_sid IS NULL THEN RETURN jsonb_build_object('ok', false, 'error', 'Tu cuenta aún no está ligada a una compañía. Pídele al administrador que la configure.'); END IF;

  SELECT * INTO v_c FROM subcontratos WHERE id = p_subcontrato_id AND subcontratista_id = v_sid AND proyecto_id = v_pid AND estado = 'activo';
  IF NOT FOUND THEN RETURN jsonb_build_object('ok', false, 'error', 'Contrato no válido'); END IF;
  SELECT empresa_id INTO v_emp FROM subcontratistas WHERE id = v_sid;

  IF COALESCE(trim(p_numero), '') = '' THEN RETURN jsonb_build_object('ok', false, 'error', 'Escribe el número de factura'); END IF;
  IF p_lineas IS NULL OR jsonb_typeof(p_lineas) <> 'array' OR jsonb_array_length(p_lineas) = 0 THEN
    RETURN jsonb_build_object('ok', false, 'error', 'Agrega al menos un concepto');
  END IF;

  FOR v_l IN SELECT * FROM jsonb_array_elements(p_lineas) LOOP
    IF COALESCE(trim(v_l->>'concepto'), '') = '' OR COALESCE((v_l->>'monto')::numeric, 0) <= 0 THEN
      RETURN jsonb_build_object('ok', false, 'error', 'Cada concepto necesita descripción y un monto mayor a cero');
    END IF;
    v_bruto := v_bruto + round((v_l->>'monto')::numeric, 2);
  END LOOP;

  v_estado := CASE WHEN p_enviar THEN 'enviada' ELSE 'borrador' END;

  IF p_factura_id IS NULL THEN
    INSERT INTO subcontrato_facturas (empresa_id, subcontrato_id, subcontratista_id, proyecto_id, numero, fecha, descripcion,
                                      monto_bruto, monto_neto, estado, archivo_path, archivo_nombre, origen, creada_por,
                                      enviada_at)
    VALUES (v_emp, p_subcontrato_id, v_sid, v_pid, trim(p_numero), COALESCE(p_fecha, CURRENT_DATE), NULLIF(trim(p_descripcion), ''),
            v_bruto, v_bruto, v_estado, p_archivo_path, p_archivo_nombre, 'portal', auth.uid(),
            CASE WHEN p_enviar THEN NOW() END)
    RETURNING id INTO v_id;
  ELSE
    UPDATE subcontrato_facturas SET
      subcontrato_id = p_subcontrato_id, numero = trim(p_numero), fecha = COALESCE(p_fecha, CURRENT_DATE),
      descripcion = NULLIF(trim(p_descripcion), ''), monto_bruto = v_bruto, monto_neto = v_bruto,
      estado = v_estado, motivo_rechazo = NULL,
      archivo_path = COALESCE(p_archivo_path, archivo_path), archivo_nombre = COALESCE(p_archivo_nombre, archivo_nombre),
      enviada_at = CASE WHEN p_enviar THEN NOW() ELSE enviada_at END
    WHERE id = p_factura_id AND subcontratista_id = v_sid AND estado IN ('borrador','rechazada')
    RETURNING id INTO v_id;
    IF v_id IS NULL THEN RETURN jsonb_build_object('ok', false, 'error', 'Esta factura ya no se puede editar'); END IF;
    DELETE FROM subcontrato_factura_lineas WHERE factura_id = v_id;
  END IF;

  FOR v_l IN SELECT * FROM jsonb_array_elements(p_lineas) LOOP
    INSERT INTO subcontrato_factura_lineas (factura_id, concepto, monto, orden)
    VALUES (v_id, trim(v_l->>'concepto'), round((v_l->>'monto')::numeric, 2), v_n);
    v_n := v_n + 1;
  END LOOP;

  RETURN jsonb_build_object('ok', true, 'id', v_id, 'estado', v_estado);
END;
$$;

CREATE OR REPLACE FUNCTION sub_eliminar_factura(p_factura_id UUID)
RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
DECLARE
  v_sid UUID := get_subcontratista_id();
  v_path TEXT;
BEGIN
  IF get_rol_usuario() <> 'subcontratista' OR v_sid IS NULL THEN RETURN jsonb_build_object('ok', false, 'error', 'Acceso denegado'); END IF;
  DELETE FROM subcontrato_facturas
  WHERE id = p_factura_id AND subcontratista_id = v_sid AND estado IN ('borrador','rechazada')
  RETURNING archivo_path INTO v_path;
  IF NOT FOUND THEN RETURN jsonb_build_object('ok', false, 'error', 'Solo se pueden borrar facturas en borrador o rechazadas'); END IF;
  RETURN jsonb_build_object('ok', true, 'archivo_path', v_path);
END;
$$;

REVOKE ALL ON FUNCTION sub_mis_contratos() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION sub_mis_facturas() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION sub_guardar_factura(UUID, UUID, TEXT, DATE, TEXT, JSONB, TEXT, TEXT, BOOLEAN) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION sub_eliminar_factura(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION sub_mis_contratos() TO authenticated;
GRANT EXECUTE ON FUNCTION sub_mis_facturas() TO authenticated;
GRANT EXECUTE ON FUNCTION sub_guardar_factura(UUID, UUID, TEXT, DATE, TEXT, JSONB, TEXT, TEXT, BOOLEAN) TO authenticated;
GRANT EXECUTE ON FUNCTION sub_eliminar_factura(UUID) TO authenticated;

NOTIFY pgrst, 'reload schema';
