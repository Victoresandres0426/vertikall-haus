-- ============================================================
-- 164 — In View: el avance y el plan, igual que en la ficha del proyecto
-- ============================================================
-- La vista in_view.obras (migración 163) calculaba el avance solo
-- ponderado por costo, y por eso In View mostraba otro número que la
-- ficha del proyecto (Radnor: 44 % y plan 92 % en In View; 50 % y plan
-- 84 % en la ficha). Aquí se usa la misma convención que la ficha, el
-- Dashboard, el portal del cliente y proyecto_avance_historico():
--   * mitad ponderado por costo_presupuesto y mitad por duracion_plan_dias
--     (una actividad sin costo o sin duración pesa 1 en ese criterio);
--   * las actividades «por tiempo» avanzan según sus fechas plan;
--   * el plan a hoy se calcula igual y nunca pasa del 100 %.
-- Mismas columnas que en la 163: los permisos de in_view_lector siguen.
-- ============================================================

CREATE OR REPLACE VIEW in_view.obras AS
SELECT
  p.id,
  p.codigo,
  p.nombre,
  p.cliente,
  p.ubicacion,
  p.estado,
  p.activo,
  p.fecha_inicio_plan,
  p.fecha_fin_plan,
  p.fecha_inicio_real,
  p.fecha_fin_forecast,
  p.presupuesto_base,
  p.presupuesto_venta,
  p.margen_objetivo,
  COALESCE(av.avance_pct, 0) AS avance_pct,
  COALESCE(av.plan_pct, 0)   AS plan_pct,
  COALESCE(cp.costo_presupuestado, 0) AS costo_presupuestado,
  COALESCE((SELECT SUM(c.impacto_costo) FROM change_orders c
            WHERE c.proyecto_id = p.id AND c.estado IN ('aprobado', 'facturado', 'cobrado')), 0) AS change_orders_aprobados,
  COALESCE((SELECT SUM(cr.monto) FROM costos_reales cr WHERE cr.proyecto_id = p.id), 0) AS costo_real
FROM proyectos p
LEFT JOIN LATERAL (
  SELECT
    (SUM(x.avance * x.peso_costo) / NULLIF(SUM(x.peso_costo), 0)
     + SUM(x.avance * x.peso_dur) / NULLIF(SUM(x.peso_dur), 0)) / 2 AS avance_pct,
    LEAST((SUM(x.plan * x.peso_costo) / NULLIF(SUM(x.peso_costo), 0)
           + SUM(x.plan * x.peso_dur) / NULLIF(SUM(x.peso_dur), 0)) / 2, 100) AS plan_pct
  FROM (
    SELECT
      y.peso_costo, y.peso_dur, y.plan,
      CASE WHEN y.por_tiempo THEN LEAST(y.plan, 100) ELSE y.avance_guardado END AS avance
    FROM (
      SELECT
        GREATEST(COALESCE(a.costo_presupuesto, 0), 1) AS peso_costo,
        GREATEST(COALESCE(a.duracion_plan_dias, 0), 1) AS peso_dur,
        COALESCE(a.avance_porcentaje, 0) AS avance_guardado,
        a.avance_por_tiempo AS por_tiempo,
        (CASE
          WHEN a.fecha_inicio_plan IS NULL OR a.fecha_fin_plan IS NULL THEN 0
          WHEN CURRENT_DATE >= a.fecha_fin_plan THEN 100
          WHEN CURRENT_DATE <= a.fecha_inicio_plan THEN 0
          ELSE (CURRENT_DATE - a.fecha_inicio_plan)::DECIMAL / NULLIF(a.fecha_fin_plan - a.fecha_inicio_plan, 0) * 100
        END) AS plan
      FROM actividades a
      WHERE a.proyecto_id = p.id AND a.activa IS NOT FALSE
    ) y
  ) x
) av ON TRUE
LEFT JOIN LATERAL (
  SELECT SUM(COALESCE(a.costo_presupuesto, 0)) AS costo_presupuestado
  FROM actividades a
  WHERE a.proyecto_id = p.id AND a.activa IS NOT FALSE AND a.excluir_de_avance = FALSE
) cp ON TRUE;

-- Comprobación (en el SQL Editor), debe dar lo mismo que la ficha del proyecto:
--   SELECT nombre, ROUND(avance_pct, 1) AS avance, ROUND(plan_pct, 1) AS plan FROM in_view.obras;
