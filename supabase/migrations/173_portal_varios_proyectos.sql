-- ============================================================
-- 173 — Una cuenta del portal con acceso a VARIOS proyectos
-- ============================================================
-- Diseño: perfiles_usuario.proyecto_id sigue siendo el "proyecto actual"
-- (todo el portal -- RPCs, RLS, storage -- ya lo lee por get_proyecto_cliente()),
-- y la nueva tabla perfil_proyectos guarda la lista de proyectos a los que la
-- persona PUEDE entrar. Para cambiar de proyecto, la persona usa
-- portal_cambiar_proyecto(), que solo acepta proyectos de su lista.
-- ============================================================

CREATE TABLE IF NOT EXISTS perfil_proyectos (
  usuario_id  UUID NOT NULL REFERENCES perfiles_usuario(id) ON DELETE CASCADE,
  proyecto_id UUID NOT NULL REFERENCES proyectos(id) ON DELETE CASCADE,
  empresa_id  UUID NOT NULL REFERENCES empresas(id) ON DELETE CASCADE,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (usuario_id, proyecto_id)
);
CREATE INDEX IF NOT EXISTS idx_perfil_proyectos_proyecto ON perfil_proyectos(proyecto_id);

ALTER TABLE perfil_proyectos ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "perfil_proyectos_select" ON perfil_proyectos;
CREATE POLICY "perfil_proyectos_select" ON perfil_proyectos FOR SELECT USING (
  usuario_id = auth.uid()
  OR (empresa_id = get_empresa_id() AND get_rol_usuario() IN ('dueno','superadmin','administrador'))
);

DROP POLICY IF EXISTS "perfil_proyectos_write" ON perfil_proyectos;
CREATE POLICY "perfil_proyectos_write" ON perfil_proyectos FOR ALL
  USING (empresa_id = get_empresa_id() AND get_rol_usuario() IN ('dueno','superadmin','administrador'))
  WITH CHECK (empresa_id = get_empresa_id() AND get_rol_usuario() IN ('dueno','superadmin','administrador'));

-- Las cuentas de portal que ya existen conservan su proyecto actual.
INSERT INTO perfil_proyectos (usuario_id, proyecto_id, empresa_id)
SELECT id, proyecto_id, empresa_id
FROM perfiles_usuario
WHERE proyecto_id IS NOT NULL
  AND rol::text IN ('cliente', 'colaborador_externo', 'subcontratista')
ON CONFLICT DO NOTHING;

-- Lista de proyectos de la persona (con nombre, porque el portal no puede
-- leer la tabla proyectos directamente).
CREATE OR REPLACE FUNCTION portal_mis_proyectos()
RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER STABLE SET search_path = public
AS $$
DECLARE
  v_actual UUID;
  v_rol TEXT;
BEGIN
  SELECT proyecto_id, rol::text INTO v_actual, v_rol FROM perfiles_usuario WHERE id = auth.uid();
  IF v_rol IS NULL OR v_rol NOT IN ('cliente', 'colaborador_externo', 'subcontratista') THEN
    RETURN '[]'::jsonb;
  END IF;

  RETURN COALESCE((
    SELECT jsonb_agg(
      jsonb_build_object('id', p.id, 'codigo', p.codigo, 'nombre', p.nombre, 'actual', p.id = v_actual)
      ORDER BY p.nombre
    )
    FROM proyectos p
    WHERE p.id = v_actual
       OR p.id IN (SELECT pp.proyecto_id FROM perfil_proyectos pp WHERE pp.usuario_id = auth.uid())
  ), '[]'::jsonb);
END;
$$;

-- Cambia el proyecto actual (solo a uno de su lista).
CREATE OR REPLACE FUNCTION portal_cambiar_proyecto(p_proyecto_id UUID)
RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
DECLARE
  v_actual UUID;
  v_rol TEXT;
BEGIN
  SELECT proyecto_id, rol::text INTO v_actual, v_rol FROM perfiles_usuario WHERE id = auth.uid();
  IF v_rol IS NULL OR v_rol NOT IN ('cliente', 'colaborador_externo', 'subcontratista') THEN
    RETURN jsonb_build_object('ok', false, 'error', 'Acceso denegado');
  END IF;

  IF p_proyecto_id IS DISTINCT FROM v_actual
     AND NOT EXISTS (SELECT 1 FROM perfil_proyectos WHERE usuario_id = auth.uid() AND proyecto_id = p_proyecto_id) THEN
    RETURN jsonb_build_object('ok', false, 'error', 'No tienes acceso a ese proyecto');
  END IF;

  UPDATE perfiles_usuario SET proyecto_id = p_proyecto_id WHERE id = auth.uid();
  RETURN jsonb_build_object('ok', true);
END;
$$;

REVOKE ALL ON FUNCTION portal_mis_proyectos() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION portal_cambiar_proyecto(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION portal_mis_proyectos() TO authenticated;
GRANT EXECUTE ON FUNCTION portal_cambiar_proyecto(UUID) TO authenticated;

-- Al activar una invitación de portal, el proyecto también entra a la lista.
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

  IF v_inv.proyecto_id IS NOT NULL AND v_inv.rol::text IN ('cliente', 'colaborador_externo', 'subcontratista') THEN
    INSERT INTO perfil_proyectos (usuario_id, proyecto_id, empresa_id)
    VALUES (p_user_id, v_inv.proyecto_id, v_inv.empresa_id)
    ON CONFLICT DO NOTHING;
  END IF;

  UPDATE invitaciones SET used_at = NOW(), activa = false WHERE id = v_inv.id;

  RETURN jsonb_build_object('ok', true, 'rol', v_inv.rol, 'nombre', v_inv.nombre_completo);
END;
$$;

NOTIFY pgrst, 'reload schema';
