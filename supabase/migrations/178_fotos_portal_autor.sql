-- Las fotos del portal ahora incluyen quién las subió.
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
      'proceso_orden', pr.orden,
      'subido_por_nombre', pu.nombre_completo
    ) ORDER BY a.created_at DESC
  ), '[]'::jsonb) INTO v_result
  FROM proyecto_archivos a
  LEFT JOIN procesos pr ON pr.id = a.proceso_id
  LEFT JOIN perfiles_usuario pu ON pu.id = a.subido_por
  WHERE a.proyecto_id = v_proyecto_id AND a.categoria = 'fotos';

  RETURN v_result;
END;
$$;

NOTIFY pgrst, 'reload schema';
