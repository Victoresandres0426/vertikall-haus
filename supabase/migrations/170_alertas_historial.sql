-- ============================================================
-- 170 — Historial de alertas (para aprender de cada proyecto)
-- ============================================================
-- Las alertas nunca se borran: cuando se resuelven solas, se archivan o se
-- descartan quedan en la tabla. Aquí se agregan los datos para poder hacer
-- un análisis integral al final del proyecto:
--   resultado    -> cómo terminó la alerta
--                   resuelta_con_accion : se tomó una decisión / se atendió
--                   resuelta_sola       : la desviación desapareció sin intervención
--                   sin_solucion        : pasó y no hubo solución
--                   no_aplica           : ya no aplicaba / falsa alarma
--   nota_cierre  -> comentario libre de quien la archivó (qué pasó, qué se aprendió)
--   cerrada_at   -> cuándo se cerró
--   archivada    -> true si una persona la archivó (el motor ya no la vuelve a
--                   crear mientras no empeore)
--   archivada_por-> quién la archivó
-- ============================================================

ALTER TABLE alertas
  ADD COLUMN IF NOT EXISTS resultado TEXT
    CHECK (resultado IN ('resuelta_con_accion', 'resuelta_sola', 'sin_solucion', 'no_aplica')),
  ADD COLUMN IF NOT EXISTS nota_cierre TEXT,
  ADD COLUMN IF NOT EXISTS cerrada_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS archivada BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS archivada_por UUID REFERENCES perfiles_usuario(id);

-- Alertas que ya estaban cerradas antes de esta migración
UPDATE alertas
SET cerrada_at = updated_at,
    resultado = CASE WHEN decision_tomada_id IS NOT NULL THEN 'resuelta_con_accion' ELSE 'resuelta_sola' END
WHERE estado = 'resuelta' AND cerrada_at IS NULL;

UPDATE alertas
SET cerrada_at = updated_at,
    resultado = 'no_aplica'
WHERE estado = 'descartada' AND cerrada_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_alertas_proyecto_cerrada ON alertas(proyecto_id, cerrada_at);

NOTIFY pgrst, 'reload schema';
