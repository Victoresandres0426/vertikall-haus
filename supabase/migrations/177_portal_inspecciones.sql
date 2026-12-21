-- Vista de solo lectura de las inspecciones para cliente, colaborador externo
-- y subcontratista (del proyecto actual de la cuenta).
CREATE OR REPLACE FUNCTION portal_ver_inspecciones()
RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER STABLE SET search_path = public
AS $$
DECLARE
  v_proyecto_id UUID;
  v_permiso JSONB;
  v_lista JSONB;
BEGIN
  IF get_rol_usuario()::text NOT IN ('cliente', 'colaborador_externo', 'subcontratista') THEN
    RAISE EXCEPTION 'acceso_denegado';
  END IF;
  v_proyecto_id := get_proyecto_cliente();
  IF v_proyecto_id IS NULL THEN
    RAISE EXCEPTION 'sin_proyecto_asignado';
  END IF;

  SELECT jsonb_build_object(
    'jurisdiccion', pp.jurisdiccion,
    'numero_permiso', pp.numero_permiso,
    'direccion', pp.direccion,
    'fecha_emision', pp.fecha_emision
  ) INTO v_permiso
  FROM proyecto_permisos pp
  WHERE pp.proyecto_id = v_proyecto_id
  ORDER BY pp.created_at DESC LIMIT 1;

  SELECT COALESCE(jsonb_agg(
    jsonb_build_object(
      'id', i.id, 'etapa', i.etapa, 'etapa_orden', i.etapa_orden, 'area', i.area,
      'codigo', i.codigo, 'nombre', i.nombre, 'estado', i.estado,
      'fecha_solicitud', i.fecha_solicitud, 'fecha_inspeccion', i.fecha_inspeccion
    ) ORDER BY i.etapa_orden, i.orden
  ), '[]'::jsonb) INTO v_lista
  FROM proyecto_inspecciones i
  WHERE i.proyecto_id = v_proyecto_id AND i.estado <> 'no_aplica';

  RETURN jsonb_build_object('permiso', v_permiso, 'inspecciones', v_lista);
END;
$$;

REVOKE ALL ON FUNCTION portal_ver_inspecciones() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION portal_ver_inspecciones() TO authenticated;
NOTIFY pgrst, 'reload schema';
