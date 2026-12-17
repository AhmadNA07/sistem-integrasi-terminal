import type { Context, Hono } from "npm:hono";
import { bodyLimit } from "npm:hono/body-limit";
import { createClient } from "npm:@supabase/supabase-js@2";

const prefix = "/make-server-e0cbfb34";
const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function registerOtp(app: Hono) {
  const limit = bodyLimit({ maxSize: 2048, onError: c => c.json({ error: "invalid_input" }, 413) });
  app.post(`${prefix}/send-otp`, limit, c => handle(c, "send"));
  app.post(`${prefix}/verify-otp`, limit, c => handle(c, "verify"));
}

async function handle(c: Context, operation: "send" | "verify") {
  c.header("Cache-Control", "no-store");
  const body = await c.req.json<{ email?: unknown; otp?: unknown }>().catch(() => null);
  const email = typeof body?.email === "string" ? body.email.trim().toLowerCase() : "";
  const otp = typeof body?.otp === "string" ? body.otp : "";
  if (email.length > 254 || !emailPattern.test(email) || (operation === "verify" && !/^\d{6}$/.test(otp))) {
    return c.json({ error: "invalid_input" }, 400);
  }

  const url = Deno.env.get("SUPABASE_URL");
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
  const secret = Deno.env.get("AUTH0_OTP_CLIENT_SECRET");
  if (!url || !serviceKey || !anonKey || !secret) return c.json({ error: "otp_unavailable" }, 503);

  try {
    const encoder = new TextEncoder();
    const hashingKey = await crypto.subtle.importKey("raw", encoder.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
    const hash = await crypto.subtle.sign("HMAC", hashingKey, encoder.encode(`terminal-otp:${email}`));
    const emailKey = Array.from(new Uint8Array(hash), byte => byte.toString(16).padStart(2, "0")).join("");
    const service = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
    const { data: config, error: configError } = await service.rpc("terminal_claim_otp", {
      operation_name: operation, email_key: emailKey,
    }).maybeSingle<{ issuer: string; client_id: string; allowed: boolean }>();
    if (configError || !config || !/^https:\/\/[a-z0-9.-]+\/$/i.test(config.issuer)) {
      return c.json({ error: "otp_unavailable" }, 503);
    }
    if (!config.allowed) return c.json({ error: "rate_limited" }, 429);

    const send = operation === "send";
    const credentials = { client_id: config.client_id, client_secret: secret };
    const response = await fetch(new URL(send ? "passwordless/start" : "oauth/token", config.issuer), {
      method: "POST", headers: { "Content-Type": "application/json" },
      signal: AbortSignal.timeout(12_000), redirect: "error",
      body: JSON.stringify(send
        ? { ...credentials, connection: "email", email, send: "code" }
        : { ...credentials, grant_type: "http://auth0.com/oauth/grant-type/passwordless/otp", username: email, otp, realm: "email", scope: "openid profile email" }),
    });
    if (response.status === 429) return c.json({ error: "rate_limited" }, 429);
    if (send && response.ok) return c.json({ accepted: true }, 202);

    const result = await response.json().catch(() => null);
    if (!response.ok) {
      if (send && ["user_not_found", "signup_disabled", "invalid_user"].includes(result?.error)) return c.json({ accepted: true }, 202);
      if (!send && ["invalid_grant", "invalid_otp", "expired_otp", "access_denied"].includes(result?.error)) return c.json({ error: "invalid_otp" }, 401);
      if (!send && result?.error === "mfa_required") return c.json({ error: "use_hosted_login" }, 403);
      return c.json({ error: "otp_unavailable" }, 502);
    }

    const token: unknown = result?.id_token;
    if (typeof token !== "string" || token.length > 16000) return c.json({ error: "otp_unavailable" }, 502);
    const parts = token.split(".");
    if (parts.length !== 3) return c.json({ error: "otp_unavailable" }, 502);
    const payload = parts[1].replace(/-/g, "+").replace(/_/g, "/");
    const claims = JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(payload), s => s.charCodeAt(0))));
    if (typeof claims.sub !== "string" || typeof claims.exp !== "number" || claims.exp <= Date.now() / 1000 ||
        typeof claims.email !== "string" || claims.email.trim().toLowerCase() !== email || claims.email_verified !== true) {
      return c.json({ error: "otp_unavailable" }, 502);
    }
    const name = typeof claims.name === "string" ? claims.name.slice(0, 80) : "Pengguna";
    // Decoding alone does not authenticate claims. Supabase verifies the
    // signature, then this RPC enforces tenant, audience, role and verified email.
    const account = createClient(url, anonKey, { accessToken: async () => token });
    const { data: profile, error } = await account.rpc("terminal_ensure_profile", { display_name: name }).single<{ active: boolean }>();
    if (error || !profile) return c.json({ error: "otp_unavailable" }, 502);
    if (!profile.active) return c.json({ error: "account_inactive" }, 403);
    return c.json({ idToken: token, expiresAt: claims.exp * 1000, user: { sub: claims.sub, email, email_verified: true, name } });
  } catch {
    return c.json({ error: "otp_unavailable" }, 502);
  }
}
