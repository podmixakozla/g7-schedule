-- =====================================================
-- 018_open_grades_rating.sql
-- Approximate scholarship rating based on 5 open subjects
-- (Вступ до фаху 4.0, Вища математика 3.5, Програмування 4.0,
--  Фізика 5.0, ЦПУС 3.0) without bonus points (0.94 * R_avg).
-- Strictly gated behind the same unlock rule (>= 1 subject submitted).
-- =====================================================

CREATE TABLE IF NOT EXISTS rating_open_estimates (
  id text PRIMARY KEY,
  track text NOT NULL REFERENCES rating_tracks(track) ON DELETE CASCADE DEFAULT 'full',
  group_code text NOT NULL CHECK (group_code IN ('AR-26-1', 'AR-26-2', 'AR-26sk-1')),
  display_name text NOT NULL,
  funding_type text NOT NULL CHECK (funding_type IN ('budget', 'contract')) DEFAULT 'budget',
  grades jsonb NOT NULL DEFAULT '{}'::jsonb,
  weighted_avg numeric(6,2) NOT NULL DEFAULT 0,
  academic_score numeric(6,2) NOT NULL DEFAULT 0,
  filled_count int NOT NULL DEFAULT 0,
  total_subjects int NOT NULL DEFAULT 5,
  filled_credits numeric(6,2) NOT NULL DEFAULT 0,
  has_debt boolean NOT NULL DEFAULT false,
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_rating_open_estimates_track
  ON rating_open_estimates(track, has_debt ASC, academic_score DESC);

ALTER TABLE rating_open_estimates ENABLE ROW LEVEL SECURITY;

-- No public SELECT policy: data is served exclusively through get_rating_state() when unlocked.

INSERT INTO rating_open_estimates (
  id, track, group_code, display_name, funding_type,
  grades, weighted_avg, academic_score, filled_count, total_subjects, filled_credits, has_debt
)
VALUES
  ('full_01', 'full', 'AR-26-1', 'Боровець Володимир', 'contract', '{"physics": 73}'::jsonb, 73.00, 68.62, 1, 5, 5.0, false),
  ('full_02', 'full', 'AR-26-1', 'Бриль Данііл', 'budget', '{"intro": 85, "physics": 75, "math": 80, "prog": 85}'::jsonb, 80.91, 76.05, 4, 5, 16.5, false),
  ('full_03', 'full', 'AR-26-1', 'Волинський Міхаїл', 'budget', '{"intro": 83, "physics": 83, "prog": 90}'::jsonb, 85.15, 80.04, 3, 5, 13.0, false),
  ('full_04', 'full', 'AR-26-1', 'Галаган Владислав', 'budget', '{"intro": 95, "physics": 99, "math": 100, "prog": 75, "history": 100}'::jsonb, 93.59, 87.97, 5, 5, 19.5, false),
  ('full_05', 'full', 'AR-26-1', 'Горяний Олександр', 'budget', '{"intro": 92, "physics": 93, "math": 88, "prog": 90, "history": 96}'::jsonb, 91.74, 86.24, 5, 5, 19.5, false),
  ('full_06', 'full', 'AR-26-1', 'Даценко Тимур', 'budget', '{"physics": 69}'::jsonb, 69.00, 64.86, 1, 5, 5.0, false),
  ('full_07', 'full', 'AR-26-1', 'Дмитренко Платон', 'budget', '{"physics": 90, "prog": 85, "history": 96}'::jsonb, 89.83, 84.44, 3, 5, 12.0, false),
  ('full_08', 'full', 'AR-26-1', 'Ємець Артем', 'budget', '{"physics": 73}'::jsonb, 73.00, 68.62, 1, 5, 5.0, false),
  ('full_09', 'full', 'AR-26-1', 'Жук Іван', 'budget', '{"intro": 93, "physics": 94, "math": 95, "prog": 91, "history": 94}'::jsonb, 93.36, 87.76, 5, 5, 19.5, false),
  ('full_10', 'full', 'AR-26-1', 'Корнієнко Гліб', 'contract', '{"intro": 84}'::jsonb, 84.00, 78.96, 1, 5, 4.0, false),
  ('full_11', 'full', 'AR-26-1', 'Коротенко Данило', 'budget', '{"intro": 86, "physics": 93, "math": 82, "prog": 91}'::jsonb, 88.48, 83.18, 4, 5, 16.5, false),
  ('full_12', 'full', 'AR-26-1', 'Кошляк Іван', 'budget', '{"physics": 21}'::jsonb, 21.00, 19.74, 1, 5, 5.0, true),
  ('full_13', 'full', 'AR-26-1', 'Паршутін Ярослав', 'budget', '{"intro": 93, "physics": 94, "math": 100, "prog": 89, "history": 96}'::jsonb, 94.15, 88.50, 5, 5, 19.5, false),
  ('full_14', 'full', 'AR-26-1', 'Пирогова Анна', 'budget', '{"intro": 95, "physics": 100, "math": 92, "prog": 96, "history": 98}'::jsonb, 96.41, 90.63, 5, 5, 19.5, false),
  ('full_15', 'full', 'AR-26-1', 'Решетніков Олександр', 'budget', '{"intro": 71, "physics": 93, "math": 75, "prog": 92}'::jsonb, 83.61, 78.59, 4, 5, 16.5, false),
  ('full_16', 'full', 'AR-26-1', 'Селіванов Данило', 'budget', '{"intro": 71, "physics": 87, "prog": 86}'::jsonb, 81.77, 76.86, 3, 5, 13.0, false),
  ('full_17', 'full', 'AR-26-1', 'Сімонов Богдан', 'contract', '{"intro": 68, "physics": 85, "math": 75}'::jsonb, 76.76, 72.15, 3, 5, 12.5, false),
  ('full_18', 'full', 'AR-26-1', 'Стасенко Ренат', 'budget', '{"physics": 80, "prog": 56}'::jsonb, 69.33, 65.17, 2, 5, 9.0, true),
  ('full_19', 'full', 'AR-26-1', 'Халіл Ярослав', 'budget', '{"physics": 82, "math": 70, "prog": 73}'::jsonb, 75.76, 71.21, 3, 5, 12.5, false),
  ('full_20', 'full', 'AR-26-1', 'Чумаков Лев', 'budget', '{"intro": 85, "physics": 91, "math": 72, "prog": 92, "history": 98}'::jsonb, 87.64, 82.38, 5, 5, 19.5, false),
  ('full_21', 'full', 'AR-26-1', 'Шматок Сергій', 'budget', '{"intro": 73, "physics": 88, "math": 70, "prog": 92, "history": 60}'::jsonb, 78.21, 73.51, 5, 5, 19.5, false),
  ('full_22', 'full', 'AR-26-2', 'Бугаєнко Ірина', 'budget', '{"intro": 93, "physics": 87, "math": 95, "prog": 91, "history": 96}'::jsonb, 91.87, 86.36, 5, 5, 19.5, false),
  ('full_23', 'full', 'AR-26-2', 'Волочаєв Нікіта', 'budget', '{"physics": 63}'::jsonb, 63.00, 59.22, 1, 5, 5.0, false),
  ('full_24', 'full', 'AR-26-2', 'Гаюн Анна', 'budget', '{"intro": 72, "physics": 100, "math": 82, "prog": 92}'::jsonb, 87.45, 82.21, 4, 5, 16.5, false),
  ('full_25', 'full', 'AR-26-2', 'Грозь Ярослав', 'budget', '{"physics": 71, "prog": 75}'::jsonb, 72.78, 68.41, 2, 5, 9.0, false),
  ('full_26', 'full', 'AR-26-2', 'Деркач Ілля', 'budget', '{"intro": 92, "physics": 90, "math": 95, "prog": 91, "history": 98}'::jsonb, 92.74, 87.18, 5, 5, 19.5, false),
  ('full_27', 'full', 'AR-26-2', 'Євченко Тимофій', 'contract', '{"physics": 92}'::jsonb, 92.00, 86.48, 1, 5, 5.0, false),
  ('full_28', 'full', 'AR-26-2', 'Жиленко Кирило', 'budget', '{"intro": 90, "physics": 94, "math": 90, "prog": 92, "history": 96}'::jsonb, 92.36, 86.82, 5, 5, 19.5, false),
  ('full_29', 'full', 'AR-26-2', 'Ілларіонов Олександр', 'budget', '{"intro": 72, "physics": 92, "math": 72, "prog": 91}'::jsonb, 82.67, 77.71, 4, 5, 16.5, false),
  ('full_30', 'full', 'AR-26-2', 'Капацина Дмитро', 'contract', '{"intro": 72, "physics": 77}'::jsonb, 74.78, 70.29, 2, 5, 9.0, false),
  ('full_31', 'full', 'AR-26-2', 'Коряк Єгор', 'contract', '{"physics": 13}'::jsonb, 13.00, 12.22, 1, 5, 5.0, true),
  ('full_32', 'full', 'AR-26-2', 'Недочуков Дмитро', 'budget', '{"physics": 97}'::jsonb, 97.00, 91.18, 1, 5, 5.0, false),
  ('full_33', 'full', 'AR-26-2', 'Омельченко Максим', 'budget', '{"physics": 30, "prog": 88}'::jsonb, 55.78, 52.43, 2, 5, 9.0, true),
  ('full_34', 'full', 'AR-26-2', 'Петренко Владислав', 'contract', '{"intro": 75, "physics": 96, "math": 80, "prog": 92, "history": 96}'::jsonb, 88.00, 82.72, 5, 5, 19.5, false),
  ('full_35', 'full', 'AR-26-2', 'Підкупняк Мирослава', 'budget', '{"intro": 88, "physics": 92, "math": 75, "prog": 91, "history": 96}'::jsonb, 88.54, 83.23, 5, 5, 19.5, false),
  ('full_36', 'full', 'AR-26-2', 'Рябчий Михайло', 'budget', '{"intro": 93, "physics": 100, "math": 100, "prog": 93}'::jsonb, 96.61, 90.81, 4, 5, 16.5, false),
  ('full_37', 'full', 'AR-26-2', 'Савчук Артем', 'budget', '{"intro": 72, "physics": 73, "math": 75, "prog": 73, "history": 96}'::jsonb, 76.69, 72.09, 5, 5, 19.5, false),
  ('full_38', 'full', 'AR-26-2', 'Семенищев Захар', 'budget', '{"physics": 21, "prog": 18}'::jsonb, 19.67, 18.49, 2, 5, 9.0, true),
  ('full_39', 'full', 'AR-26-2', 'Сніжко Павло', 'budget', '{"intro": 74, "physics": 78, "math": 90, "prog": 92}'::jsonb, 82.97, 77.99, 4, 5, 16.5, false),
  ('full_40', 'full', 'AR-26-2', 'Степаненко Давид', 'contract', '{"physics": 73, "prog": 95}'::jsonb, 82.78, 77.81, 2, 5, 9.0, false),
  ('full_41', 'full', 'AR-26-2', 'Шевченко Михайло', 'budget', '{"intro": 79, "physics": 92, "math": 98, "prog": 92, "history": 100}'::jsonb, 91.64, 86.14, 5, 5, 19.5, false),
  ('full_42', 'full', 'AR-26-2', 'Шульгін Назар', 'budget', '{"intro": 73, "physics": 90, "math": 74, "prog": 90, "history": 96}'::jsonb, 84.56, 79.49, 5, 5, 19.5, false)
ON CONFLICT (id) DO UPDATE SET
  group_code = EXCLUDED.group_code,
  display_name = EXCLUDED.display_name,
  funding_type = EXCLUDED.funding_type,
  grades = EXCLUDED.grades,
  weighted_avg = EXCLUDED.weighted_avg,
  academic_score = EXCLUDED.academic_score,
  filled_count = EXCLUDED.filled_count,
  total_subjects = EXCLUDED.total_subjects,
  filled_credits = EXCLUDED.filled_credits,
  has_debt = EXCLUDED.has_debt,
  updated_at = now();

-- Extend get_rating_state() to also return open_entries ONLY when unlocked
CREATE OR REPLACE FUNCTION get_rating_state(p_track text DEFAULT 'full')
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_min int;
  v_unlocked boolean := false;
  v_entries jsonb := '[]'::jsonb;
  v_open_entries jsonb := '[]'::jsonb;
BEGIN
  SELECT COALESCE(rt.min_subjects_to_unlock, 1) INTO v_min
  FROM rating_tracks rt
  WHERE rt.track = p_track;
  v_min := COALESCE(v_min, 1);

  IF v_uid IS NOT NULL THEN
    SELECT EXISTS (
      SELECT 1
      FROM rating_entries me
      WHERE me.user_id = v_uid
        AND me.filled_count >= v_min
    ) INTO v_unlocked;
  END IF;

  IF v_unlocked THEN
    SELECT COALESCE(jsonb_agg(row_to_json(t)), '[]'::jsonb)
    INTO v_entries
    FROM (
      SELECT
        e.user_id,
        e.track,
        e.group_code,
        e.display_name,
        e.funding_type,
        e.bonus_points,
        e.weighted_avg,
        e.academic_score,
        e.total_score,
        e.filled_count,
        e.total_subjects,
        e.filled_credits,
        e.has_debt,
        e.updated_at
      FROM rating_entries e
      WHERE e.track = p_track
        AND e.filled_count > 0
      ORDER BY
        e.has_debt ASC,
        e.total_score DESC,
        e.weighted_avg DESC,
        e.filled_count DESC,
        e.updated_at ASC
    ) t;

    SELECT COALESCE(jsonb_agg(row_to_json(o)), '[]'::jsonb)
    INTO v_open_entries
    FROM (
      SELECT
        r.id,
        r.track,
        r.group_code,
        r.display_name,
        r.funding_type,
        r.grades,
        0::numeric AS bonus_points,
        r.weighted_avg,
        r.academic_score,
        r.academic_score AS total_score,
        r.filled_count,
        r.total_subjects,
        r.filled_credits,
        r.has_debt,
        r.updated_at
      FROM rating_open_estimates r
      WHERE r.track = p_track
        AND r.filled_count > 0
      ORDER BY
        r.has_debt ASC,
        r.academic_score DESC,
        r.weighted_avg DESC,
        r.filled_count DESC,
        r.display_name ASC
    ) o;
  END IF;

  RETURN jsonb_build_object(
    'is_unlocked', v_unlocked,
    'min_subjects_to_unlock', v_min,
    'entries', v_entries,
    'open_entries', v_open_entries
  );
END;
$$;

GRANT EXECUTE ON FUNCTION get_rating_state(text) TO anon;
GRANT EXECUTE ON FUNCTION get_rating_state(text) TO authenticated;
