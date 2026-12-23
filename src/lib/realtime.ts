/**
 * Server-side Supabase Realtime broadcast helper.
 * Purely an accelerator: every screen keeps polling, so the app works without Supabase too.
 * Uses the service role key on the server only; the key is never exposed to the browser.
 */
function supabaseConfig() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL?.replace(/\/$/, "");
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  return url && key ? { url, key } : null;
}

export function realtimeConfigured() {
  return supabaseConfig() !== null && !!process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
}

export async function broadcast(topic: string, event: string, payload: Record<string, unknown> = {}) {
  const config = supabaseConfig();
  if (!config) return;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 2_500);
  try {
    await fetch(`${config.url}/realtime/v1/api/broadcast`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        apikey: config.key,
        Authorization: `Bearer ${config.key}`,
      },
      body: JSON.stringify({ messages: [{ topic, event, payload, private: false }] }),
      signal: controller.signal,
      cache: "no-store",
    });
  } catch {
    // Realtime is best-effort; polling remains the source of truth.
  } finally {
    clearTimeout(timer);
  }
}
