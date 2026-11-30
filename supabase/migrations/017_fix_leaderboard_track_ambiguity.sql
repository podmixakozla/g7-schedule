-- Fix ambiguous column reference "track" in get_rating_leaderboard PL/pgSQL body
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
