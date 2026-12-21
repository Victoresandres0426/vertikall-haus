-- ============================================================
-- 172 — Portal: fotos organizadas por división (carpetas)
-- ============================================================
-- cliente_ver_fotos() ahora devuelve también la división (proceso) de cada
-- foto para poder agruparlas por carpeta en el portal. Se agrega
-- portal_divisiones() para que el subcontratista/colaborador elija la
-- carpeta al subir una foto.
-- ============================================================

CREATE OR REPLACE FUNCTION cliente_ver_fotos()
RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER STABLE
AS $$
DECLARE
  v_proyecto_id UUID;
  v_result JSONB;
BEGIN
  IF get_rol_usuario() NOT IN ('cliente', 'colaborador_externo', 'subcontratista') THEN
    RAISE EXCEPTION 'acceso_denegado';
  END IF;

  v_proyecto_id := get_proyecto_cliente();
  IF v_proyecto_id IS NULL THEN
    RAISE EXCEPTION 'sin_proyecto_asignado';
  END IF;

  SELECT COALESCE(jsonb_agg(
    jsonb_build_object(
      'id', a.id,
      'nombre_archivo', a.nombre_archivo,
      'storage_path', a.storage_path,
      'created_at', a.created_at,
      'proceso_id', a.proceso_id,
      'proceso', pr.nombre,
      'proceso_en', COALESCE(pr.nombre_en, pr.nombre),
      'proceso_orden', pr.orden
    ) ORDER BY a.created_at DESC
  ), '[]'::jsonb) INTO v_result
  FROM proyecto_archivos a
  LEFT JOIN procesos pr ON pr.id = a.proceso_id
  WHERE a.proyecto_id = v_proyecto_id AND a.categoria = 'fotos';

  RETURN v_result;
END;
$$;

CREATE OR REPLACE FUNCTION portal_divisiones()
RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER STABLE
AS $$
DECLARE
  v_proyecto_id UUID;
BEGIN
  IF get_rol_usuario() NOT IN ('colaborador_externo', 'subcontratista') THEN
    RAISE EXCEPTION 'acceso_denegado';
  END IF;

  v_proyecto_id := get_proyecto_cliente();
  IF v_proyecto_id IS NULL THEN
    RETURN '[]'::jsonb;
  END IF;

  RETURN COALESCE((
    SELECT jsonb_agg(
      jsonb_build_object(
        'id', pr.id,
        'codigo', pr.codigo,
        'nombre', pr.nombre,
        'nombre_en', COALESCE(pr.nombre_en, pr.nombre)
      ) ORDER BY pr.orden
    )
    FROM procesos pr
    WHERE pr.proyecto_id = v_proyecto_id
  ), '[]'::jsonb);
END;
$$;

REVOKE ALL ON FUNCTION portal_divisiones() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION portal_divisiones() TO authenticated;

NOTIFY pgrst, 'reload schema';
