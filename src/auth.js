/**
 * GuasoVolt — autenticación de administrador.
 * Contraseña PBKDF2-SHA-256, segundo factor TOTP RFC 6238,
 * secreto TOTP cifrado con AES-256-GCM y sesiones opacas.
 *
 * Requiere secrets de Worker:
 * - ADMIN_BOOTSTRAP_TOKEN: token aleatorio de un solo uso lógico para crear el primer owner.
 * - AUTH_ENCRYPTION_KEY: 32 bytes aleatorios codificados en Base64.
 */
const SESSION_COOKIE = "__Host-guaso_admin";
const PASSWORD_ITERATIONS = 100000;
const SESSION_HOURS = 8;
const MAX_FAILURES = 5;
const LOCK_MINUTES = 15;

const json = (data, status = 200, headers = {}) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", ...headers }
  });

const nowIso = () => new Date().toISOString();
const randomBytes = (length) => crypto.getRandomValues(new Uint8Array(length));
const toBase64 = (bytes) => btoa(String.fromCharCode(...bytes));
const fromBase64 = (value) => Uint8Array.from(atob(value), (c) => c.charCodeAt(0));
const toHex = (bytes) => Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
const equalBytes = (a, b) => {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a[i] ^ b[i];
  return diff === 0;
};
const sha256 = async (value) =>
  new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value)));
const hashToken = async (value) => toHex(await sha256(value));
const base32Alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";

function base32Encode(bytes) {
  let bits = 0;
  let value = 0;
  let output = "";
  for (const byte of bytes) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      output += base32Alphabet[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) output += base32Alphabet[(value << (5 - bits)) & 31];
  return output;
}

function base32Decode(input) {
  const clean = input.toUpperCase().replace(/=+$/g, "").replace(/\s/g, "");
  let bits = 0;
  let value = 0;
  const output = [];
  for (const char of clean) {
    const index = base32Alphabet.indexOf(char);
    if (index < 0) throw new Error("Invalid base32");
    value = (value << 5) | index;
    bits += 5;
    if (bits >= 8) {
      output.push((value >>> (bits - 8)) & 255);
      bits -= 8;
    }
  }
  return new Uint8Array(output);
}

async function derivePasswordHash(password, salt, iterations = PASSWORD_ITERATIONS) {
  const material = await crypto.subtle.importKey(
    "raw", new TextEncoder().encode(password), "PBKDF2", false, ["deriveBits"]
  );
  const bits = await crypto.subtle.deriveBits(
    { name: "PBKDF2", hash: "SHA-256", salt, iterations }, material, 256
  );
  return new Uint8Array(bits);
}

async function makePasswordRecord(password) {
  const salt = randomBytes(16);
  const derived = await derivePasswordHash(password, salt);
  return `pbkdf2-sha256$${PASSWORD_ITERATIONS}$${toBase64(salt)}$${toBase64(derived)}`;
}

async function verifyPassword(password, record) {
  if (typeof record !== "string") return false;
  const [scheme, iterationsText, saltText, hashText] = record.split("$");
  const iterations = Number(iterationsText);
  if (scheme !== "pbkdf2-sha256" || !Number.isInteger(iterations) ||
      iterations < 100000 || iterations > 100000 || !saltText || !hashText) return false;
  try {
    const actual = await derivePasswordHash(password, fromBase64(saltText), iterations);
    return equalBytes(actual, fromBase64(hashText));
  } catch {
    return false;
  }
}

async function encryptionKey(env) {
  if (!env.AUTH_ENCRYPTION_KEY) throw new Error("AUTH_ENCRYPTION_KEY is not configured");
  const raw = fromBase64(env.AUTH_ENCRYPTION_KEY);
  if (raw.length !== 32) throw new Error("AUTH_ENCRYPTION_KEY must decode to 32 bytes");
  return crypto.subtle.importKey("raw", raw, "AES-GCM", false, ["encrypt", "decrypt"]);
}

async function encryptSecret(secret, env) {
  const iv = randomBytes(12);
  const key = await encryptionKey(env);
  const encrypted = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv }, key, new TextEncoder().encode(secret)
  );
  const combined = new Uint8Array(iv.length + encrypted.byteLength);
  combined.set(iv);
  combined.set(new Uint8Array(encrypted), iv.length);
  return toBase64(combined);
}

async function decryptSecret(value, env) {
  const combined = fromBase64(value);
  const iv = combined.slice(0, 12);
  const ciphertext = combined.slice(12);
  const key = await encryptionKey(env);
  const decrypted = await crypto.subtle.decrypt({ name: "AES-GCM", iv }, key, ciphertext);
  return new TextDecoder().decode(decrypted);
}

async function totpCode(secret, step) {
  const key = await crypto.subtle.importKey(
    "raw", base32Decode(secret), { name: "HMAC", hash: "SHA-1" }, false, ["sign"]
  );
  const counter = new Uint8Array(8);
  let value = BigInt(step);
  for (let i = 7; i >= 0; i--) {
    counter[i] = Number(value & 255n);
    value >>= 8n;
  }
  const mac = new Uint8Array(await crypto.subtle.sign("HMAC", key, counter));
  const offset = mac[mac.length - 1] & 15;
  const binary = ((mac[offset] & 127) << 24) |
    ((mac[offset + 1] & 255) << 16) |
    ((mac[offset + 2] & 255) << 8) |
    (mac[offset + 3] & 255);
  return String(binary % 1000000).padStart(6, "0");
}

async function verifyTotp(secret, code, now = Date.now()) {
  const currentStep = Math.floor(now / 30000);
  for (const step of [currentStep - 1, currentStep, currentStep + 1]) {
    if (equalBytes(new TextEncoder().encode(await totpCode(secret, step)), new TextEncoder().encode(code))) {
      return step;
    }
  }
  return null;
}

function originIsSame(request) {
  const origin = request.headers.get("Origin");
  if (!origin) return false;
  try {
    return new URL(origin).origin === new URL(request.url).origin;
  } catch {
    return false;
  }
}

async function readJson(request) {
  try {
    return await request.json();
  } catch {
    return null;
  }
}

function setSessionCookie(token, expires) {
  return `${SESSION_COOKIE}=${token}; Path=/; HttpOnly; Secure; SameSite=Strict; Expires=${new Date(expires).toUTCString()}`;
}

function clearSessionCookie() {
  return `${SESSION_COOKIE}=; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=0`;
}

function getCookie(request, name) {
  const cookies = request.headers.get("Cookie") || "";
  for (const part of cookies.split(";")) {
    const index = part.indexOf("=");
    if (index >= 0 && part.slice(0, index).trim() === name) return part.slice(index + 1).trim();
  }
  return null;
}

async function getSession(request, env) {
  const token = getCookie(request, SESSION_COOKIE);
  if (!token || token.length < 40) return null;
  const tokenHash = await hashToken(token);
  const row = await env.DB.prepare(
    `SELECT s.id AS session_id, s.admin_user_id, s.csrf_token_hash, s.expires_at,
            u.username, u.display_name, u.role, u.is_active
     FROM admin_sessions s
     JOIN admin_users u ON u.id = s.admin_user_id
     WHERE s.token_hash = ? AND s.revoked_at IS NULL AND s.expires_at > ? AND u.is_active = 1`
  ).bind(tokenHash, nowIso()).first();
  return row || null;
}

export async function authorizeAdmin(request, env, { write = false, csrfToken = null } = {}) {
  if (write && !originIsSame(request)) {
    return json({ error: "Solicitud no válida." }, 403);
  }
  const session = await getSession(request, env);
  if (!session) return json({ error: "Sesión no válida. Inicia sesión nuevamente." }, 401);

  if (write) {
    if (typeof csrfToken !== "string" || !csrfToken) {
      return json({ error: "Falta la verificación de seguridad de la solicitud." }, 403);
    }
    const suppliedHash = await hashToken(csrfToken);
    if (!session.csrf_token_hash || suppliedHash !== session.csrf_token_hash) {
      return json({ error: "Verificación CSRF fallida." }, 403);
    }
  }
  return session;
}

async function bootstrap(request, env) {
  if (!originIsSame(request)) return json({ error: "Solicitud no válida" }, 403);
  if (!env.ADMIN_BOOTSTRAP_TOKEN) return json({ error: "Configuración inicial no habilitada" }, 404);
  const body = await readJson(request);
  if (!body || typeof body.token !== "string" || typeof body.password !== "string") {
    return json({ error: "Datos incompletos" }, 400);
  }
  const supplied = await sha256(body.token);
  const expected = await sha256(env.ADMIN_BOOTSTRAP_TOKEN);
  if (!equalBytes(supplied, expected)) return json({ error: "No autorizado" }, 401);
  if (body.password.length < 14 || body.password.length > 256) {
    return json({ error: "La contraseña debe tener entre 14 y 256 caracteres" }, 400);
  }
  if (!env.AUTH_ENCRYPTION_KEY) return json({ error: "Falta configurar la clave de cifrado" }, 503);

  const existing = await env.DB.prepare("SELECT COUNT(*) AS total FROM admin_users").first();
  if (existing?.total > 0) return json({ error: "La configuración inicial ya fue completada" }, 409);

  const userId = crypto.randomUUID();
  const secret = base32Encode(randomBytes(20));
  const pendingCiphertext = await encryptSecret(secret, env);
  const passwordHash = await makePasswordRecord(body.password);
  const timestamp = nowIso();

  try {
    await env.DB.prepare(
      `INSERT INTO admin_users
       (id, username, display_name, auth_provider, auth_subject, role, is_active,
        created_at, updated_at, password_hash, totp_pending_secret_ciphertext, totp_pending_expires_at)
       VALUES (?, 'Leovidc98', 'Administrador GuasoVolt', 'local', 'leovidc98',
               'owner', 1, ?, ?, ?, ?, ?)`
    ).bind(userId, timestamp, timestamp, passwordHash, pendingCiphertext,
      new Date(Date.now() + 15 * 60 * 1000).toISOString()).run();
  } catch {
    return json({ error: "No se pudo crear la cuenta inicial" }, 409);
  }

  const label = encodeURIComponent("GuasoVolt:Leovidc98");
  const issuer = encodeURIComponent("GuasoVolt");
  const otpauth = `otpauth://totp/${label}?secret=${secret}&issuer=${issuer}&algorithm=SHA1&digits=6&period=30`;
  return json({
    ok: true,
    setup_required: true,
    secret,
    otpauth_uri: otpauth,
    message: "Escanea el QR o introduce la clave manualmente y confirma con el código de tu aplicación."
  }, 201);
}

async function resumeTotpSetup(request, env) {
  if (!originIsSame(request)) return json({ error: "Solicitud no válida" }, 403);
  if (!env.ADMIN_BOOTSTRAP_TOKEN || !env.AUTH_ENCRYPTION_KEY) {
    return json({ error: "Configuración inicial no disponible" }, 503);
  }
  const body = await readJson(request);
  if (!body || typeof body.token !== "string") return json({ error: "Token requerido" }, 400);
  if (!equalBytes(await sha256(body.token), await sha256(env.ADMIN_BOOTSTRAP_TOKEN))) {
    return json({ error: "No autorizado" }, 401);
  }
  const user = await env.DB.prepare(
    "SELECT id, totp_enabled_at FROM admin_users WHERE username = 'Leovidc98' COLLATE NOCASE LIMIT 1"
  ).first();
  if (!user || user.totp_enabled_at) return json({ error: "La cuenta ya tiene 2FA activado" }, 409);
  const secret = base32Encode(randomBytes(20));
  const encrypted = await encryptSecret(secret, env);
  const expiry = new Date(Date.now() + 15 * 60 * 1000).toISOString();
  await env.DB.prepare(
    "UPDATE admin_users SET totp_pending_secret_ciphertext = ?, totp_pending_expires_at = ?, updated_at = ? WHERE id = ? AND totp_enabled_at IS NULL"
  ).bind(encrypted, expiry, nowIso(), user.id).run();
  const label = encodeURIComponent("GuasoVolt:Leovidc98");
  const issuer = encodeURIComponent("GuasoVolt");
  const otpauth = `otpauth://totp/${label}?secret=${secret}&issuer=${issuer}&algorithm=SHA1&digits=6&period=30`;
  return json({ ok: true, secret, otpauth_uri: otpauth, message: "Introduce esta clave en tu aplicación y confirma el código." });
}

async function confirmTotp(request, env) {
  if (!originIsSame(request)) return json({ error: "Solicitud no válida" }, 403);
  const body = await readJson(request);
  if (!body || typeof body.code !== "string" || !/^\d{6}$/.test(body.code)) {
    return json({ error: "Introduce el código de seis dígitos" }, 400);
  }
  const user = await env.DB.prepare(
    `SELECT id, totp_pending_secret_ciphertext, totp_pending_expires_at, totp_enabled_at,
            failed_login_attempts, locked_until
     FROM admin_users WHERE username = 'Leovidc98' COLLATE NOCASE LIMIT 1`
  ).first();
  if (!user || user.totp_enabled_at || !user.totp_pending_secret_ciphertext ||
      !user.totp_pending_expires_at || user.totp_pending_expires_at <= nowIso()) {
    return json({ error: "La configuración no está disponible o ha vencido" }, 409);
  }

  let secret;
  try {
    secret = await decryptSecret(user.totp_pending_secret_ciphertext, env);
  } catch {
    return json({ error: "No se pudo validar la configuración" }, 500);
  }
  if (user.failed_login_attempts >= MAX_FAILURES &&
      user.locked_until && user.locked_until > nowIso()) {
    return json({ error: "Configuración temporalmente bloqueada. Inténtalo más tarde." }, 429);
  }
  const step = await verifyTotp(secret, body.code);
  if (step === null) {
    const lockedUntil = new Date(Date.now() + LOCK_MINUTES * 60000).toISOString();
    await env.DB.prepare(
      `UPDATE admin_users
       SET failed_login_attempts = failed_login_attempts + 1,
           locked_until = CASE WHEN failed_login_attempts + 1 >= ? THEN ? ELSE NULL END,
           updated_at = ?
       WHERE id = ?`
    ).bind(MAX_FAILURES, lockedUntil, nowIso(), user.id).run();
    return json({ error: "Código incorrecto o vencido" }, 401);
  }

  const recoveryCodes = Array.from({ length: 10 }, () =>
    base32Encode(randomBytes(10)).match(/.{1,4}/g).join("-")
  );
  const activated = await env.DB.prepare(
    `UPDATE admin_users
     SET totp_secret_ciphertext = ?, totp_pending_secret_ciphertext = NULL,
         totp_pending_expires_at = NULL, totp_enabled_at = ?, totp_last_used_step = ?,
         failed_login_attempts = 0, locked_until = NULL, updated_at = ?
     WHERE id = ? AND totp_enabled_at IS NULL`
  ).bind(user.totp_pending_secret_ciphertext, nowIso(), step, nowIso(), user.id).run();
  if (!activated.meta || activated.meta.changes !== 1) {
    return json({ error: "La activación ya fue completada. Inicia sesión." }, 409);
  }
  try {
    await env.DB.batch(await Promise.all(recoveryCodes.map(async (code) => env.DB.prepare(
      "INSERT INTO admin_recovery_codes (id, admin_user_id, code_hash, created_at) VALUES (?, ?, ?, ?)"
    ).bind(crypto.randomUUID(), user.id, await hashToken(code.replace(/-/g, "")), nowIso()))));
  } catch {
    // La cuenta permanece protegida por TOTP; no mostramos códigos que no se hayan guardado.
    return json({ error: "2FA quedó activado, pero no se pudieron generar los códigos de recuperación. Solicita regenerarlos antes de usar el panel." }, 500);
  }
  return json({
    ok: true,
    totp_enabled: true,
    recovery_codes: recoveryCodes,
    message: "Guarda estos códigos ahora. No volverán a mostrarse."
  });
}

async function login(request, env) {
  if (!originIsSame(request)) return json({ error: "Solicitud no válida" }, 403);
  const body = await readJson(request);
  if (!body || typeof body.username !== "string" ||
      typeof body.password !== "string" || typeof body.code !== "string" ||
      body.code.length < 6 || body.code.length > 24) {
    return json({ error: "Usuario, contraseña y código de autenticación son obligatorios" }, 400);
  }

  const user = await env.DB.prepare(
    `SELECT * FROM admin_users WHERE username = ? COLLATE NOCASE LIMIT 1`
  ).bind(body.username.trim()).first();
  if (!user || !user.is_active || !user.password_hash || !user.totp_secret_ciphertext) {
    return json({ error: "Credenciales o código incorrectos" }, 401);
  }
  if (user.locked_until && user.locked_until > nowIso()) {
    return json({ error: "Acceso temporalmente bloqueado. Inténtalo más tarde." }, 429);
  }

  let validPassword = false;
  try { validPassword = await verifyPassword(body.password, user.password_hash); } catch {}
  let validStep = null;
  let validRecovery = false;
  if (validPassword && /^\d{6}$/.test(body.code)) {
    try {
      const secret = await decryptSecret(user.totp_secret_ciphertext, env);
      validStep = await verifyTotp(secret, body.code);
    } catch {}
  } else if (validPassword && typeof body.code === "string") {
    const normalized = body.code.toUpperCase().replace(/[-\s]/g, "");
    if (/^[A-Z2-7]{16}$/.test(normalized)) {
      const recoveryHash = await hashToken(normalized);
      const consumed = await env.DB.prepare(
        "UPDATE admin_recovery_codes SET used_at = ? WHERE admin_user_id = ? AND code_hash = ? AND used_at IS NULL"
      ).bind(nowIso(), user.id, recoveryHash).run();
      validRecovery = Boolean(consumed.meta && consumed.meta.changes === 1);
    }
  }
  const replayedTotp = validStep !== null &&
    user.totp_last_used_step !== null && user.totp_last_used_step !== undefined &&
    validStep <= user.totp_last_used_step;
  if (!validPassword || (!validRecovery && (validStep === null || replayedTotp))) {
    const lockedUntil = new Date(Date.now() + LOCK_MINUTES * 60000).toISOString();
    await env.DB.prepare(
      `UPDATE admin_users
       SET failed_login_attempts = failed_login_attempts + 1,
           locked_until = CASE WHEN failed_login_attempts + 1 >= ? THEN ? ELSE NULL END,
           updated_at = ?
       WHERE id = ?`
    ).bind(MAX_FAILURES, lockedUntil, nowIso(), user.id).run();
    return json({ error: "Credenciales o código incorrectos" }, 401);
  }

  const sessionToken = toBase64(randomBytes(32)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
  const csrfToken = toBase64(randomBytes(32)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
  const sessionId = crypto.randomUUID();
  const created = Date.now();
  const expires = created + SESSION_HOURS * 60 * 60 * 1000;
  const sessionExpiry = new Date(expires).toISOString();
  if (validStep !== null) {
    const stepUpdate = await env.DB.prepare(
      `UPDATE admin_users
       SET failed_login_attempts = 0, locked_until = NULL, totp_last_used_step = ?, updated_at = ?
       WHERE id = ? AND (totp_last_used_step IS NULL OR totp_last_used_step < ?)`
    ).bind(validStep, nowIso(), user.id, validStep).run();
    if (!stepUpdate.meta || stepUpdate.meta.changes !== 1) {
      return json({ error: "Código ya utilizado. Espera al siguiente código." }, 401);
    }
  } else {
    await env.DB.prepare(
      "UPDATE admin_users SET failed_login_attempts = 0, locked_until = NULL, updated_at = ? WHERE id = ?"
    ).bind(nowIso(), user.id).run();
  }
  await env.DB.prepare(
    `INSERT INTO admin_sessions (id, admin_user_id, token_hash, csrf_token_hash, created_at, expires_at)
     VALUES (?, ?, ?, ?, ?, ?)`
  ).bind(sessionId, user.id, await hashToken(sessionToken), await hashToken(csrfToken), nowIso(), sessionExpiry).run();

  return json({
    ok: true,
    user: { username: user.username, display_name: user.display_name, role: user.role },
    csrf_token: csrfToken,
    expires_at: sessionExpiry
  }, 200, { "set-cookie": setSessionCookie(sessionToken, expires) });
}

async function logout(request, env) {
  if (!originIsSame(request)) return json({ error: "Solicitud no válida" }, 403);
  const session = await getSession(request, env);
  if (session) {
    const body = await readJson(request);
    const csrfHash = body && typeof body.csrf_token === "string" ? await hashToken(body.csrf_token) : "";
    if (!csrfHash || csrfHash !== session.csrf_token_hash) {
      return json({ error: "Verificación CSRF fallida" }, 403);
    }
    await env.DB.prepare("UPDATE admin_sessions SET revoked_at = ? WHERE id = ?")
      .bind(nowIso(), session.session_id).run();
  }
  return json({ ok: true }, 200, { "set-cookie": clearSessionCookie() });
}

export async function handleAuth(request, env, pathname) {
  if (request.method === "POST" && pathname === "/api/auth/bootstrap") return bootstrap(request, env);
  if (request.method === "POST" && pathname === "/api/auth/resume-totp-setup") return resumeTotpSetup(request, env);
  if (request.method === "POST" && pathname === "/api/auth/confirm-totp") return confirmTotp(request, env);
  if (request.method === "POST" && pathname === "/api/auth/login") return login(request, env);
  if (request.method === "POST" && pathname === "/api/auth/logout") return logout(request, env);

  if (request.method === "GET" && pathname === "/api/auth/status") {
    const row = await env.DB.prepare(
      "SELECT COUNT(*) AS total, SUM(CASE WHEN totp_enabled_at IS NULL THEN 1 ELSE 0 END) AS pending FROM admin_users"
    ).first();
    return json({
      configured: Number(row?.total || 0) > 0,
      setup_pending: Number(row?.pending || 0) > 0
    });
  }
  if (request.method === "POST" && pathname === "/api/auth/csrf") {
    if (!originIsSame(request)) return json({ error: "Solicitud no válida" }, 403);
    const session = await getSession(request, env);
    if (!session) return json({ error: "Sesión no válida" }, 401);
    const csrfToken = toBase64(randomBytes(32)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
    await env.DB.prepare("UPDATE admin_sessions SET csrf_token_hash = ? WHERE id = ?")
      .bind(await hashToken(csrfToken), session.session_id).run();
    return json({ csrf_token: csrfToken });
  }

  if (request.method === "GET" && pathname === "/api/auth/me") {
    const session = await getSession(request, env);
    if (!session) return json({ authenticated: false }, 401);
    return json({
      authenticated: true,
      user: { username: session.username, display_name: session.display_name, role: session.role }
    });
  }
  return null;
}
