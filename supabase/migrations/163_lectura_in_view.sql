-- ============================================================
-- 163 — Lectura para In View (solo lectura)
-- ============================================================
-- In View (el asistente financiero) lee de aquí, una vez por hora como
-- mucho, las cifras de cada obra para cruzarlas con lo que de verdad
-- entró y salió de los bancos:
--   * obras: contrato, change orders aprobados, avance y costo registrado
--   * facturas al cliente (no borradores): monto, vencimiento, cobrado
--   * facturas de proveedores y recibos de compra
--   * nómina: neto por trabajador y período (solo el nombre del trabajador)
--
-- Se crea un esquema aparte (in_view) con vistas, y un usuario que SOLO
-- puede leer esas vistas: no ve las tablas, ni datos personales, ni puede
-- escribir nada (sus sesiones son de solo lectura).
--
-- La contraseña NO va en este archivo. Después de ejecutarlo, en el SQL
-- Editor y a mano:
--     ALTER ROLE in_view_lector WITH PASSWORD 'la-que-usted-elija';
-- ============================================================

CREATE SCHEMA IF NOT EXISTS in_view;

-- ── Obras ────────────────────────────────────────────────────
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
  -- Avance ponderado por costo (el mismo criterio de la facturación semanal)
  COALESCE(av.avance_pct, 0) AS avance_pct,
  COALESCE(av.plan_pct, 0)   AS plan_pct,
  COALESCE(av.costo_presupuestado, 0) AS costo_presupuestado,
  COALESCE((SELECT SUM(c.impacto_costo) FROM change_orders c
            WHERE c.proyecto_id = p.id AND c.estado IN ('aprobado', 'facturado', 'cobrado')), 0) AS change_orders_aprobados,
  COALESCE((SELECT SUM(cr.monto) FROM costos_reales cr WHERE cr.proyecto_id = p.id), 0) AS costo_real
FROM proyectos p
LEFT JOIN LATERAL (
  SELECT
    SUM(COALESCE(a.avance_porcentaje, 0) * GREATEST(COALESCE(a.costo_presupuesto, 0), 1))
      / NULLIF(SUM(GREATEST(COALESCE(a.costo_presupuesto, 0), 1)), 0) AS avance_pct,
    SUM((CASE
          WHEN a.fecha_inicio_plan IS NULL OR a.fecha_fin_plan IS NULL THEN 0
          WHEN CURRENT_DATE >= a.fecha_fin_plan THEN 100
          WHEN CURRENT_DATE <= a.fecha_inicio_plan THEN 0
          ELSE (CURRENT_DATE - a.fecha_inicio_plan)::DECIMAL / NULLIF(a.fecha_fin_plan - a.fecha_inicio_plan, 0) * 100
        END) * GREATEST(COALESCE(a.costo_presupuesto, 0), 1))
      / NULLIF(SUM(GREATEST(COALESCE(a.costo_presupuesto, 0), 1)), 0) AS plan_pct,
    SUM(COALESCE(a.costo_presupuesto, 0)) AS costo_presupuestado
  FROM actividades a
  WHERE a.proyecto_id = p.id AND a.activa IS NOT FALSE AND a.excluir_de_avance = FALSE
) av ON TRUE;

-- ── Facturas al cliente (sin borradores: esas todavía no existen para el cliente) ──
CREATE OR REPLACE VIEW in_view.facturas_cliente AS
SELECT
  f.id,
  f.proyecto_id,
  f.numero,
  f.descripcion,
  f.fecha_emision,
  f.fecha_vencimiento,
  f.periodo_inicio,
  f.periodo_fin,
  f.monto,
  f.retencion,
  f.amortizacion_anticipo,
  f.es_anticipo,
  f.change_order_id,
  f.estado::TEXT AS estado,
  f.monto_cobrado,
  f.fecha_cobro
FROM facturas_cliente f
WHERE f.estado::TEXT <> 'borrador';

-- ── Facturas de proveedores ───────────────────────────────────
CREATE OR REPLACE VIEW in_view.facturas_proveedor AS
SELECT
  f.id,
  f.proyecto_id,
  pr.nombre AS proveedor,
  f.numero,
  f.monto,
  f.fecha_recepcion,
  f.fecha_vencimiento,
  f.fecha_pago,
  f.estado::TEXT AS estado,
  f.monto_pagado
FROM facturas_proveedor f
LEFT JOIN proveedores pr ON pr.id = f.proveedor_id;

-- ── Recibos de compra (Home Depot, etc.) ─────────────────────
CREATE OR REPLACE VIEW in_view.gastos AS
SELECT g.id, g.proyecto_id, g.fecha, g.lugar, g.total
FROM facturas_gasto g;

-- ── Nómina: neto por trabajador y período (solo el nombre) ───
CREATE OR REPLACE VIEW in_view.nomina AS
SELECT
  l.id,
  pn.id AS periodo_id,
  pn.fecha_inicio,
  pn.fecha_fin,
  pn.estado AS estado_periodo,
  t.nombre_completo AS trabajador,
  l.neto_a_pagar,
  l.distribucion_proyectos
FROM lineas_nomina l
JOIN periodos_nomina pn ON pn.id = l.periodo_id
JOIN trabajadores t ON t.id = l.trabajador_id;

-- ── El usuario de solo lectura ───────────────────────────────
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'in_view_lector') THEN
    CREATE ROLE in_view_lector LOGIN NOINHERIT NOCREATEDB NOCREATEROLE;
  END IF;
END $$;

ALTER ROLE in_view_lector SET default_transaction_read_only = on;
ALTER ROLE in_view_lector SET statement_timeout = '20s';
ALTER ROLE in_view_lector CONNECTION LIMIT 5;

REVOKE ALL ON SCHEMA in_view FROM PUBLIC;
GRANT USAGE ON SCHEMA in_view TO in_view_lector;
REVOKE ALL ON ALL TABLES IN SCHEMA in_view FROM PUBLIC, anon, authenticated;
GRANT SELECT ON ALL TABLES IN SCHEMA in_view TO in_view_lector;

-- Comprobación (en el SQL Editor no se puede usar SET ROLE):
--   SELECT codigo, nombre, avance_pct FROM in_view.obras;
--   SELECT has_table_privilege('in_view_lector', 'in_view.obras', 'SELECT'),        -- true
--          has_table_privilege('in_view_lector', 'public.trabajadores', 'SELECT'); -- false
