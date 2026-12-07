import { authorizeAdmin } from "./auth.js";

const json = (data, status = 200) => new Response(JSON.stringify(data), {
  status,
  headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" }
});
const nowIso = () => new Date().toISOString();

function clean(value, label, max, required = false) {
  if (value === undefined || value === null) value = "";
  if (typeof value !== "string") throw new Error(`El campo ${label} no es válido.`);
  const result = value.trim();
  if (required && !result) throw new Error(`El campo ${label} es obligatorio.`);
  if (result.length > max) throw new Error(`El campo ${label} supera ${max} caracteres.`);
  return result || null;
}

async function list(env) {
  const result = await env.DB.prepare(
    `SELECT id, full_name, specialty, phone, notes, is_active, created_at, updated_at
     FROM technicians ORDER BY is_active DESC, full_name COLLATE NOCASE`
  ).all();
  return json({ technicians: result.results || [] });
}

async function create(request, env, session) {
  const body = await request.json().catch(() => null);
  if (!body || typeof body !== "object" || Array.isArray(body)) return json({ error: "Datos del técnico no válidos." }, 400);
  let fullName, specialty, phone, notes;
  try {
    fullName = clean(body.full_name, "nombre", 160, true);
    specialty = clean(body.specialty, "especialidad", 120);
    phone = clean(body.phone, "teléfono", 30);
    notes = clean(body.notes, "notas", 1000);
  } catch (error) { return json({ error: error.message }, 400); }
  const timestamp = nowIso();
  const id = crypto.randomUUID();
  await env.DB.batch([
    env.DB.prepare(
      `INSERT INTO technicians (id, full_name, specialty, phone, notes, is_active, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, 1, ?, ?)`
    ).bind(id, fullName, specialty, phone, notes, timestamp, timestamp),
    env.DB.prepare(
      `INSERT INTO admin_audit_log (id, admin_user_id, action, entity_type, entity_id, details_json, created_at)
       VALUES (?, ?, 'technician_created', 'technician', ?, ?, ?)`
    ).bind(crypto.randomUUID(), session.admin_user_id, id, JSON.stringify({ full_name: fullName }), timestamp)
  ]);
  return json({ ok: true, id }, 201);
}

async function update(request, env, session, id) {
  const body = await request.json().catch(() => null);
  if (!body || typeof body !== "object" || Array.isArray(body)) return json({ error: "Datos del técnico no válidos." }, 400);
  const current = await env.DB.prepare("SELECT * FROM technicians WHERE id = ? LIMIT 1").bind(id).first();
  if (!current) return json({ error: "Técnico no encontrado." }, 404);
  let fullName, specialty, phone, notes, isActive;
  try {
    fullName = clean(body.full_name === undefined ? current.full_name : body.full_name, "nombre", 160, true);
    specialty = clean(body.specialty === undefined ? current.specialty : body.specialty, "especialidad", 120);
    phone = clean(body.phone === undefined ? current.phone : body.phone, "teléfono", 30);
    notes = clean(body.notes === undefined ? current.notes : body.notes, "notas", 1000);
    isActive = body.is_active === undefined ? current.is_active : body.is_active;
    if (![0, 1, false, true].includes(isActive)) throw new Error("El estado del técnico no es válido.");
    isActive = isActive ? 1 : 0;
  } catch (error) { return json({ error: error.message }, 400); }
  const timestamp = nowIso();
  await env.DB.batch([
    env.DB.prepare(
      `UPDATE technicians SET full_name = ?, specialty = ?, phone = ?, notes = ?, is_active = ?, updated_at = ?
       WHERE id = ?`
    ).bind(fullName, specialty, phone, notes, isActive, timestamp, id),
    env.DB.prepare(
      `INSERT INTO admin_audit_log (id, admin_user_id, action, entity_type, entity_id, details_json, created_at)
       VALUES (?, ?, 'technician_updated', 'technician', ?, ?, ?)`
    ).bind(crypto.randomUUID(), session.admin_user_id, id,
      JSON.stringify({ full_name: fullName, is_active: isActive }), timestamp)
  ]);
  return json({ ok: true });
}

export async function handleTechnicians(request, env, pathname) {
  const collection = pathname === "/api/admin/technicians";
  const match = pathname.match(/^\/api\/admin\/technicians\/([a-f0-9-]{36})$/i);
  if (!collection && !match) return null;
  const write = request.method === "POST" || request.method === "PATCH";
  if (!(collection && (request.method === "GET" || request.method === "POST")) &&
      !(match && request.method === "PATCH")) return json({ error: "Método no permitido." }, 405);
  const body = write ? await request.clone().json().catch(() => null) : null;
  const authorization = await authorizeAdmin(request, env, { write, csrfToken: body?.csrf_token });
  if (authorization instanceof Response) return authorization;
  if (collection && request.method === "GET") return list(env);
  if (collection && request.method === "POST") return create(request, env, authorization);
  if (match && request.method === "PATCH") return update(request, env, authorization, match[1]);
  return json({ error: "Método no permitido." }, 405);
}
