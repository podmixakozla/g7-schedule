-- =====================================================
-- 015_rating_unlock_gate.sql
-- Give-to-Get unlock gate for scholarship rating:
-- Nobody (including admin) sees scores until they submit >= 1 subject.
-- =====================================================

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_name = 'rating_tracks' AND column_name = 'min_subjects_to_unlock'
  ) THEN
    ALTER TABLE rating_tracks
      ADD COLUMN min_subjects_to_unlock int NOT NULL DEFAULT 1
      CHECK (min_subjects_to_unlock >= 1);
  END IF;
END $$;

-- Gate existing get_rating_leaderboard RPC so direct REST/RPC calls cannot bypass the lock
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
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_min int;
  v_unlocked boolean := false;
BEGIN
  SELECT COALESCE(min_subjects_to_unlock, 1) INTO v_min
  FROM rating_tracks
  WHERE track = p_track;
  v_min := COALESCE(v_min, 1);

  IF v_uid IS NOT NULL THEN
    SELECT EXISTS (
      SELECT 1
      FROM rating_entries me
      WHERE me.user_id = v_uid
        AND me.filled_count >= v_min
    ) INTO v_unlocked;
  END IF;

  IF NOT v_unlocked THEN
    RETURN;
  END IF;

  RETURN QUERY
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
END;
$$;

GRANT EXECUTE ON FUNCTION get_rating_leaderboard(text) TO anon;
GRANT EXECUTE ON FUNCTION get_rating_leaderboard(text) TO authenticated;

-- Unified RPC returning lock status + entries (empty array while locked)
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
BEGIN
  SELECT COALESCE(min_subjects_to_unlock, 1) INTO v_min
  FROM rating_tracks
  WHERE track = p_track;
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
  END IF;

  RETURN jsonb_build_object(
    'is_unlocked', v_unlocked,
    'min_subjects_to_unlock', v_min,
    'entries', v_entries
  );
END;
$$;

GRANT EXECUTE ON FUNCTION get_rating_state(text) TO anon;
GRANT EXECUTE ON FUNCTION get_rating_state(text) TO authenticated;
