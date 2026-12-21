-- ============================================================
-- 174 — Información financiera solo para el cliente
-- ============================================================
-- Colaboradores externos y subcontratistas ya no reciben el monto contratado
-- (presupuesto_venta) ni los datos de pago de la empresa.
-- Las facturas y change orders del cliente ya eran solo para 'cliente'.
-- ============================================================

CREATE OR REPLACE FUNCTION cliente_ver_proyecto()
RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER STABLE
AS $$
DECLARE
  v_proyecto_id UUID;
  v_idioma TEXT;
  v_rol TEXT;
  v_result JSONB;
BEGIN
  v_rol := get_rol_usuario()::text;
  IF v_rol NOT IN ('cliente', 'colaborador_externo', 'subcontratista') THEN
    RAISE EXCEPTION 'acceso_denegado';
  END IF;

  v_proyecto_id := get_proyecto_cliente();
  IF v_proyecto_id IS NULL THEN
    RAISE EXCEPTION 'sin_proyecto_asignado';
  END IF;

  SELECT COALESCE(pu.idioma_portal, p.idioma_cliente, 'es') INTO v_idioma
  FROM proyectos p
  LEFT JOIN perfiles_usuario pu ON pu.id = auth.uid()
  WHERE p.id = v_proyecto_id;

  SELECT jsonb_build_object(
    'id', p.id,
    'codigo', p.codigo,
    'nombre', p.nombre,
    'descripcion', p.descripcion,
    'ubicacion', p.ubicacion,
    'estado', p.estado,
    'fecha_inicio_plan', p.fecha_inicio_plan,
    'fecha_fin_plan', p.fecha_fin_plan,
    'fecha_inicio_real', p.fecha_inicio_real,
    'fecha_fin_forecast', p.fecha_fin_forecast,
    'presupuesto_venta', CASE WHEN v_rol = 'cliente' THEN p.presupuesto_venta ELSE NULL END,
    'idioma_cliente', v_idioma,
    'empresa_nombre', e.nombre,
    'empresa_logo_url', e.logo_url
  ) INTO v_result
  FROM proyectos p
  JOIN empresas e ON e.id = p.empresa_id
  WHERE p.id = v_proyecto_id;

  RETURN v_result;
END;
$$;

CREATE OR REPLACE FUNCTION cliente_ver_datos_pago()
RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER STABLE
AS $$
DECLARE
  v_proyecto_id UUID;
  v_datos JSONB;
BEGIN
  IF get_rol_usuario()::text <> 'cliente' THEN
    RAISE EXCEPTION 'acceso_denegado';
  END IF;
  v_proyecto_id := get_proyecto_cliente();
  IF v_proyecto_id IS NULL THEN
    RAISE EXCEPTION 'sin_proyecto_asignado';
  END IF;

  SELECT e.configuracion -> 'datos_pago' INTO v_datos
  FROM proyectos p JOIN empresas e ON e.id = p.empresa_id
  WHERE p.id = v_proyecto_id;

  RETURN COALESCE(v_datos, '{}'::jsonb);
END;
$$;

NOTIFY pgrst, 'reload schema';

-- ------------------------------------------------------------
-- DIAGNÓSTICO (opcional): políticas de tablas financieras que NO
-- limitan por rol y por tanto podrían dejar leer a un capataz.
-- Revisa el resultado: lo ideal es que 'qual' mencione get_rol_usuario().
-- ------------------------------------------------------------
-- SELECT tablename, policyname, cmd, qual
-- FROM pg_policies
-- WHERE schemaname = 'public'
--   AND tablename IN ('presupuestos','partidas_presupuesto','facturas','pagos','costos_reales',
--                     'change_orders','subcontratos','subcontrato_facturas','subcontrato_pagos')
--   AND cmd IN ('SELECT','ALL')
-- ORDER BY tablename;
