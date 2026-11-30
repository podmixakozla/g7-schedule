-- =====================================================
-- 014_scholarship_rating.sql
-- Scholarship rating system (NTU "Dnipro Polytechnic")
-- Formula: R = 0.94 * (sum(t_i * O_i) / sum(t_i)) + b
-- =====================================================

-- 1. Rating tracks (full term AR-26-1+AR-26-2, shortened AR-26sk-1)
CREATE TABLE IF NOT EXISTS rating_tracks (
  track text PRIMARY KEY CHECK (track IN ('full', 'sk')),
  label text NOT NULL,
  semester_label text NOT NULL,
  budget_total int NOT NULL DEFAULT 35 CHECK (budget_total >= 0),
  stipend_quota int NOT NULL DEFAULT 15 CHECK (stipend_quota >= 0),
  academic_weight numeric(4,2) NOT NULL DEFAULT 0.94,
  max_bonus numeric(4,2) NOT NULL DEFAULT 6.00,
  updated_at timestamptz NOT NULL DEFAULT now()
);

INSERT INTO rating_tracks (track, label, semester_label, budget_total, stipend_quota, academic_weight, max_bonus)
VALUES
  ('full', 'АР-26-1 / АР-26-2', '1 курс · 1 семестр', 35, 15, 0.94, 6.00),
  ('sk',   'АР-26ск-1',         '1 курс · 1 семестр',  5,  2, 0.94, 6.00)
ON CONFLICT (track) DO NOTHING;

ALTER TABLE rating_tracks ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Public read rating_tracks" ON rating_tracks;
CREATE POLICY "Public read rating_tracks" ON rating_tracks
  FOR SELECT USING (true);

-- 2. Subjects & ECTS credits per track
CREATE TABLE IF NOT EXISTS rating_subjects (
  id text PRIMARY KEY,
  track text NOT NULL REFERENCES rating_tracks(track) ON DELETE CASCADE,
  name text NOT NULL,
  department text NOT NULL DEFAULT '',
  credits numeric(4,1) NOT NULL CHECK (credits > 0),
  sort_order int NOT NULL DEFAULT 0,
  is_active boolean NOT NULL DEFAULT true
);

INSERT INTO rating_subjects (id, track, name, department, credits, sort_order)
VALUES
  ('full_s1_math',     'full', 'Вища математика', 'Прикладної математики', 3.5, 1),
  ('full_s1_intro',    'full', 'Вступ до фаху', 'Кіберфізичних та інформаційно-вимірювальних систем', 4.0, 2),
  ('full_s1_graphics', 'full', 'Інженерна та комп''ютерна графіка', 'Конструювання, технічної естетики і дизайну', 4.0, 3),
  ('full_s1_lang',     'full', 'Іноземна мова професійного спрямування', 'Іноземних мов', 2.5, 4),
  ('full_s1_prog',     'full', 'Комп''ютерні технології та програмування', 'Кіберфізичних та інформаційно-вимірювальних систем', 4.0, 5),
  ('full_s1_physics',  'full', 'Фізика', 'Фізики', 5.0, 6),
  ('full_s1_pe',       'full', 'Фізична культура і спорт', 'Фізичного виховання та спорту', 1.0, 7),
  ('full_s1_history',  'full', 'Цивілізаційні процеси в українському суспільстві', 'Історії та політичної теорії', 3.0, 8)
ON CONFLICT (id) DO NOTHING;

ALTER TABLE rating_subjects ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Public read rating_subjects" ON rating_subjects;
CREATE POLICY "Public read rating_subjects" ON rating_subjects
  FOR SELECT USING (true);

-- 3. Student rating entries (raw per-subject grades stay private!)
CREATE TABLE IF NOT EXISTS rating_entries (
  user_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  telegram_id bigint NOT NULL,
  track text NOT NULL REFERENCES rating_tracks(track) DEFAULT 'full',
  group_code text NOT NULL CHECK (group_code IN ('AR-26-1', 'AR-26-2', 'AR-26sk-1')),
  display_name text NOT NULL,
  funding_type text NOT NULL CHECK (funding_type IN ('budget', 'contract')) DEFAULT 'budget',
  grades jsonb NOT NULL DEFAULT '{}'::jsonb,
  bonus_points numeric(4,2) NOT NULL DEFAULT 0 CHECK (bonus_points >= 0 AND bonus_points <= 6),
  weighted_avg numeric(6,2) NOT NULL DEFAULT 0,
  academic_score numeric(6,2) NOT NULL DEFAULT 0,
  total_score numeric(6,2) NOT NULL DEFAULT 0,
  filled_count int NOT NULL DEFAULT 0,
  total_subjects int NOT NULL DEFAULT 0,
  filled_credits numeric(6,2) NOT NULL DEFAULT 0,
  has_debt boolean NOT NULL DEFAULT false,
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_rating_entries_track ON rating_entries(track, total_score DESC);

ALTER TABLE rating_entries ENABLE ROW LEVEL SECURITY;

-- Only the owner can SELECT their own row (including private grades JSONB).
-- Public leaderboard is served through get_rating_leaderboard() without grades.
DROP POLICY IF EXISTS "Owner read own rating_entry" ON rating_entries;
CREATE POLICY "Owner read own rating_entry" ON rating_entries
  FOR SELECT USING (auth.uid() = user_id);

-- 4. Public leaderboard RPC (excludes private per-subject grades)
CREATE OR REPLACE FUNCTION get_rating_leaderboard(p_track text DEFAULT 'full')
RETURNS TABLE (
  user_id uuid,
  track text,
  group_code text,
  display_name text,
  funding_type text,
  bonus_points numeric,
  weighted_avg numeric,
  academic_score numeric,
  total_score numeric,
  filled_count int,
  total_subjects int,
  filled_credits numeric,
  has_debt boolean,
  updated_at timestamptz
)
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
AS $$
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
    e.updated_at ASC;
$$;

GRANT EXECUTE ON FUNCTION get_rating_leaderboard(text) TO anon;
GRANT EXECUTE ON FUNCTION get_rating_leaderboard(text) TO authenticated;

-- 5. Upsert own rating RPC (server-side validation & exact NTU DP formula)
CREATE OR REPLACE FUNCTION upsert_my_rating(
  p_display_name text,
  p_group_code text,
  p_funding_type text,
  p_grades jsonb,
  p_bonus_points numeric DEFAULT 0
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid;
  v_tg_id bigint;
  v_track text;
  v_name text;
  v_bonus numeric(4,2);
  v_weight numeric(4,2);
  v_max_bonus numeric(4,2);
  v_clean_grades jsonb := '{}'::jsonb;
  v_subj record;
  v_val_text text;
  v_grade numeric;
  v_weighted_sum numeric := 0;
  v_credits_sum numeric := 0;
  v_filled_count int := 0;
  v_total_subjects int := 0;
  v_has_debt boolean := false;
  v_raw_avg numeric := 0;
  v_weighted_avg numeric(6,2) := 0;
  v_academic_score numeric(6,2) := 0;
  v_total_score numeric(6,2) := 0;
BEGIN
  v_uid := auth.uid();
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Потрібна авторизація через Telegram';
  END IF;

  IF p_group_code NOT IN ('AR-26-1', 'AR-26-2', 'AR-26sk-1') THEN
    RAISE EXCEPTION 'Некоректна група';
  END IF;

  IF p_funding_type NOT IN ('budget', 'contract') THEN
    RAISE EXCEPTION 'Некоректна форма навчання';
  END IF;

  v_name := trim(COALESCE(p_display_name, ''));
  IF length(v_name) < 2 OR length(v_name) > 80 THEN
    RAISE EXCEPTION 'Вкажіть прізвище та ім''я (від 2 до 80 символів)';
  END IF;

  SELECT telegram_id INTO v_tg_id
  FROM telegram_users
  WHERE id = v_uid;

  IF v_tg_id IS NULL THEN
    RAISE EXCEPTION 'Профіль Telegram не знайдено';
  END IF;

  v_track := CASE WHEN p_group_code = 'AR-26sk-1' THEN 'sk' ELSE 'full' END;

  SELECT academic_weight, max_bonus
  INTO v_weight, v_max_bonus
  FROM rating_tracks
  WHERE track = v_track;

  v_weight := COALESCE(v_weight, 0.94);
  v_max_bonus := COALESCE(v_max_bonus, 6.00);
  v_bonus := ROUND(COALESCE(p_bonus_points, 0)::numeric, 2);

  IF v_bonus < 0 OR v_bonus > v_max_bonus THEN
    RAISE EXCEPTION 'Додатковий бал має бути від 0 до %', v_max_bonus;
  END IF;

  FOR v_subj IN
    SELECT id, credits
    FROM rating_subjects
    WHERE track = v_track AND is_active = true
    ORDER BY sort_order ASC
  LOOP
    v_total_subjects := v_total_subjects + 1;
    IF p_grades IS NOT NULL AND p_grades ? v_subj.id THEN
      v_val_text := trim(COALESCE(p_grades ->> v_subj.id, ''));
      IF v_val_text <> '' THEN
        BEGIN
          v_grade := v_val_text::numeric;
        EXCEPTION WHEN OTHERS THEN
          RAISE EXCEPTION 'Оцінка має бути числом від 0 до 100';
        END;

        IF v_grade < 0 OR v_grade > 100 THEN
          RAISE EXCEPTION 'Оцінка має бути в межах від 0 до 100';
        END IF;

        v_grade := ROUND(v_grade, 1);
        v_clean_grades := v_clean_grades || jsonb_build_object(v_subj.id, v_grade);
        v_weighted_sum := v_weighted_sum + (v_grade * v_subj.credits);
        v_credits_sum := v_credits_sum + v_subj.credits;
        v_filled_count := v_filled_count + 1;
        IF v_grade < 60 THEN
          v_has_debt := true;
        END IF;
      END IF;
    END IF;
  END LOOP;

  IF v_total_subjects = 0 THEN
    RAISE EXCEPTION 'Для цієї групи предмети ще не додано';
  END IF;

  IF v_filled_count = 0 THEN
    RAISE EXCEPTION 'Введіть оцінку хоча б з одного предмета';
  END IF;

  v_raw_avg := v_weighted_sum / v_credits_sum;
  v_weighted_avg := ROUND(v_raw_avg, 2);
  v_academic_score := ROUND(v_weight * v_raw_avg, 2);
  v_total_score := LEAST(100.00, ROUND(v_weight * v_raw_avg + v_bonus, 2));

  INSERT INTO rating_entries (
    user_id, telegram_id, track, group_code, display_name, funding_type,
    grades, bonus_points, weighted_avg, academic_score, total_score,
    filled_count, total_subjects, filled_credits, has_debt, updated_at
  )
  VALUES (
    v_uid, v_tg_id, v_track, p_group_code, v_name, p_funding_type,
    v_clean_grades, v_bonus, v_weighted_avg, v_academic_score, v_total_score,
    v_filled_count, v_total_subjects, v_credits_sum, v_has_debt, now()
  )
  ON CONFLICT (user_id) DO UPDATE SET
    telegram_id = EXCLUDED.telegram_id,
    track = EXCLUDED.track,
    group_code = EXCLUDED.group_code,
    display_name = EXCLUDED.display_name,
    funding_type = EXCLUDED.funding_type,
    grades = EXCLUDED.grades,
    bonus_points = EXCLUDED.bonus_points,
    weighted_avg = EXCLUDED.weighted_avg,
    academic_score = EXCLUDED.academic_score,
    total_score = EXCLUDED.total_score,
    filled_count = EXCLUDED.filled_count,
    total_subjects = EXCLUDED.total_subjects,
    filled_credits = EXCLUDED.filled_credits,
    has_debt = EXCLUDED.has_debt,
    updated_at = now();

  RETURN jsonb_build_object(
    'ok', true,
    'track', v_track,
    'weighted_avg', v_weighted_avg,
    'academic_score', v_academic_score,
    'total_score', v_total_score,
    'bonus_points', v_bonus,
    'filled_count', v_filled_count,
    'total_subjects', v_total_subjects,
    'has_debt', v_has_debt
  );
END;
$$;

GRANT EXECUTE ON FUNCTION upsert_my_rating(text, text, text, jsonb, numeric) TO authenticated;

-- 6. Delete own rating RPC
CREATE OR REPLACE FUNCTION delete_my_rating()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid;
BEGIN
  v_uid := auth.uid();
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Потрібна авторизація через Telegram';
  END IF;

  DELETE FROM rating_entries WHERE user_id = v_uid;
  RETURN jsonb_build_object('ok', true);
END;
$$;

GRANT EXECUTE ON FUNCTION delete_my_rating() TO authenticated;
