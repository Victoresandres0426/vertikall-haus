-- ============================================================
-- 167 — Asistente de ayuda: límite de preguntas por persona y por día
-- ============================================================
-- El día se cuenta en hora de Miami (America/New_York). La tabla no tiene
-- políticas: solo se toca desde estas funciones (SECURITY DEFINER).
-- ============================================================

CREATE TABLE IF NOT EXISTS ayuda_uso (
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  fecha DATE NOT NULL,
  preguntas INT NOT NULL DEFAULT 0,
  PRIMARY KEY (user_id, fecha)
);
ALTER TABLE ayuda_uso ENABLE ROW LEVEL SECURITY;

-- Consume una pregunta. Devuelve cuántas le quedan hoy, o -1 si ya llegó al límite.
CREATE OR REPLACE FUNCTION ayuda_consumir_pregunta(p_limite INT DEFAULT 3)
RETURNS INT
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
DECLARE
  v_hoy DATE := (now() AT TIME ZONE 'America/New_York')::date;
  v_n INT;
BEGIN
  IF auth.uid() IS NULL THEN RETURN -1; END IF;

  INSERT INTO ayuda_uso (user_id, fecha, preguntas)
  VALUES (auth.uid(), v_hoy, 1)
  ON CONFLICT (user_id, fecha)
  DO UPDATE SET preguntas = ayuda_uso.preguntas + 1
  WHERE ayuda_uso.preguntas < p_limite
  RETURNING preguntas INTO v_n;

  IF v_n IS NULL THEN RETURN -1; END IF;
  RETURN p_limite - v_n;
END;
$$;

-- Devuelve una pregunta cuando la respuesta falló (error del servicio).
CREATE OR REPLACE FUNCTION ayuda_devolver_pregunta()
RETURNS VOID
LANGUAGE sql SECURITY DEFINER SET search_path = public
AS $$
  UPDATE ayuda_uso
  SET preguntas = GREATEST(preguntas - 1, 0)
  WHERE user_id = auth.uid()
    AND fecha = (now() AT TIME ZONE 'America/New_York')::date;
$$;

REVOKE ALL ON FUNCTION ayuda_consumir_pregunta(INT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION ayuda_devolver_pregunta() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION ayuda_consumir_pregunta(INT) TO authenticated;
GRANT EXECUTE ON FUNCTION ayuda_devolver_pregunta() TO authenticated;

NOTIFY pgrst, 'reload schema';
