import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { HttpError, jsonResponse } from "../_shared/verify-admin.ts";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SUPABASE_SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const ADMIN_TELEGRAM_ID = Deno.env.get("ADMIN_TELEGRAM_ID")!;

interface ModeratorProfile {
  userId: string;
  telegramId: number;
  isAdmin: boolean;
  isStarosta: boolean;
}

async function verifyStarostaOrAdmin(
  req: Request,
  supabase: ReturnType<typeof createClient>
): Promise<ModeratorProfile> {
  const authHeader = req.headers.get("Authorization") || "";
  if (!authHeader.startsWith("Bearer ")) {
    throw new HttpError(401, "Потрібна авторизація через Telegram");
  }

  const token = authHeader.slice(7);
  const {
    data: { user },
    error: userError,
  } = await supabase.auth.getUser(token);

  if (userError || !user) {
    throw new HttpError(401, "Недійсна або прострочена сесія");
  }

  const { data: tgUser, error: tgError } = await supabase
    .from("telegram_users")
    .select("telegram_id, is_starosta")
    .eq("id", user.id)
    .single();

  if (tgError || !tgUser) {
    throw new HttpError(403, "Профіль Telegram не знайдено");
  }

  const telegramId = Number(tgUser.telegram_id);
  const isAdmin = String(telegramId) === ADMIN_TELEGRAM_ID;
  let isStarosta = isAdmin || Boolean(tgUser.is_starosta);

  if (!isStarosta) {
    const { data: roleRow } = await supabase
      .from("starosta_roles")
      .select("telegram_id")
      .eq("telegram_id", telegramId)
      .maybeSingle();
    if (roleRow) isStarosta = true;
  }

  if (!isStarosta) {
    throw new HttpError(403, "Доступ дозволено лише старостам та адміністратору");
  }

  return { userId: user.id, telegramId, isAdmin, isStarosta };
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response(null, {
      status: 204,
      headers: {
        "Access-Control-Allow-Origin": "*",
        "Access-Control-Allow-Headers": "Authorization, Content-Type, apikey",
        "Access-Control-Allow-Methods": "POST, OPTIONS",
      },
    });
  }

  if (req.method !== "POST") {
    return jsonResponse(405, { error: "Method not allowed" });
  }

  try {
    const supabase = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY);
    const caller = await verifyStarostaOrAdmin(req, supabase);
    const body = await req.json().catch(() => ({}));
    const action = String(body.action || "");

    if (action === "inspect") {
      const targetUserId = String(body.user_id || "").trim();
      if (!targetUserId) {
        throw new HttpError(400, "Не вказано користувача");
      }

      const { data: entry, error } = await supabase
        .from("rating_entries")
        .select("*")
        .eq("user_id", targetUserId)
        .maybeSingle();

      if (error || !entry) {
        throw new HttpError(404, "Запис не знайдено");
      }

      const { data: tgInfo } = await supabase
        .from("telegram_users")
        .select("username, first_name, last_name")
        .eq("id", targetUserId)
        .maybeSingle();

      return jsonResponse(200, {
        ok: true,
        entry,
        telegram_user: tgInfo || null,
      });
    }

    if (action === "delete") {
      const targetUserId = String(body.user_id || "").trim();
      if (!targetUserId) {
        throw new HttpError(400, "Не вказано користувача");
      }

      const { error } = await supabase
        .from("rating_entries")
        .delete()
        .eq("user_id", targetUserId);

      if (error) {
        throw new HttpError(500, "Не вдалося видалити запис");
      }

      return jsonResponse(200, { ok: true, user_id: targetUserId });
    }

    if (action === "update_quota") {
      if (!caller.isAdmin) {
        throw new HttpError(403, "Змінювати квоту може лише адміністратор");
      }

      const track = String(body.track || "");
      const quota = Number(body.stipend_quota);
      const budgetTotal = Number(body.budget_total);

      if (!["full", "sk"].includes(track)) {
        throw new HttpError(400, "Некоректна гілка рейтингу");
      }
      if (!Number.isInteger(quota) || quota < 0 || quota > 200) {
        throw new HttpError(400, "Некоректна кількість стипендійних місць");
      }

      const patch: Record<string, unknown> = {
        stipend_quota: quota,
        updated_at: new Date().toISOString(),
      };
      if (Number.isInteger(budgetTotal) && budgetTotal >= 0 && budgetTotal <= 500) {
        patch.budget_total = budgetTotal;
      }

      const { data, error } = await supabase
        .from("rating_tracks")
        .update(patch)
        .eq("track", track)
        .select("*")
        .single();

      if (error) {
        throw new HttpError(500, "Не вдалося оновити квоту");
      }

      return jsonResponse(200, { ok: true, track: data });
    }

    throw new HttpError(400, "Невідома дія");
  } catch (err) {
    if (err instanceof HttpError) {
      return jsonResponse(err.status, { error: err.message });
    }
    console.error("Unexpected error in rating-moderate:", err);
    return jsonResponse(500, { error: "Internal server error" });
  }
});
