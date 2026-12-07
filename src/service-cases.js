import { authorizeAdmin } from "./auth.js";

const json = (data, status = 200) => new Response(JSON.stringify(data), {
  status,
  headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" }
});
const nowIso = () => new Date().toISOString();
const CASE_STATUSES = new Set([
  "requested", "received", "diagnosing", "quote_pending", "approved",
  "in_progress", "ready", "delivered", "cancelled"
]);
const TRANSITIONS = {
  requested: new Set(["received", "cancelled"]),
  received: new Set(["diagnosing", "cancelled"]),
  diagnosing: new Set(["quote_pending", "approved", "in_progress", "cancelled"]),
  quote_pending: new Set(["approved", "cancelled"]),
  approved: new Set(["in_progress", "cancelled"]),
  in_progress: new Set(["ready", "cancelled"]),
  ready: new Set(["in_progress", "delivered", "cancelled"]),
  delivered: new Set(),
  cancelled: new Set()
};

function textField(value, label, max, required = false) {
  if (value === undefined || value === null) value = "";
  if (typeof value !== "string") throw new Error(`El campo ${label} no es válido.`);
  const result = value.trim();
  if (required && !result) throw new Error(`El campo ${label} es obligatorio.`);
  if (result.length > max) throw new Error(`El campo ${label} supera ${max} caracteres.`);
  return result || null;
}

function normalizePhone(value) {
  const phone = textField(value, "teléfono", 30, true);
  const normalized = phone.replace(/[\s().-]/g, "");
  if (!/^\+?[0-9]{8,15}$/.test(normalized)) {
    throw new Error("Introduce un teléfono válido con código de país cuando corresponda.");
  }
  return normalized;
}

function makeCaseNumber() {
  const date = new Date();
  const day = [
    date.getUTCFullYear(),
    String(date.getUTCMonth() + 1).padStart(2, "0"),
    String(date.getUTCDate()).padStart(2, "0")
  ].join("");
  const random = Array.from(crypto.getRandomValues(new Uint8Array(4)))
    .map(value => (value % 36).toString(36)).join("").toUpperCase();
  return `GV-${day}-${random}`;
}

async function findOrCreateCustomer(db, name, phone, timestamp) {
  const normalizedPhone = phone.replace(/^\\+/, "");
  const existing = await db.prepare(
    "SELECT id FROM customers WHERE phone_normalized = ? ORDER BY created_at LIMIT 1"
  ).bind(normalizedPhone).first();
  if (existing) {
    await db.prepare("UPDATE customers SET full_name = ?, phone = ?, updated_at = ? WHERE id = ?")
      .bind(name, phone, timestamp, existing.id).run();
    return existing.id;
  }
  const id = crypto.randomUUID();
  await db.prepare(
    "INSERT INTO customers (id, full_name, phone, phone_normalized, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)"
  ).bind(id, name, phone, normalizedPhone, timestamp, timestamp).run();
  return id;
}

function parseIntake(body) {
  const customerName = textField(body.customer_name, "nombre", 160, true);
  const phone = normalizePhone(body.phone);
  const equipmentType = textField(body.equipment_type, "tipo de equipo", 120, true);
  const brand = textField(body.brand, "marca", 100);
  const model = textField(body.model, "modelo", 120);
  const serial = textField(body.serial_number, "número de serie", 120);
  const issue = textField(body.reported_issue, "avería reportada", 3000, true);
  return { customerName, phone, equipmentType, brand, model, serial, issue };
}

async function createPublicRequest(request, env) {
  if (request.headers.get("Origin") !== new URL(request.url).origin) {
    return json({ error: "Solicitud no válida." }, 403);
  }
  const length = Number(request.headers.get("Content-Length") || 0);
  if (length > 16000) return json({ error: "La solicitud es demasiado grande." }, 413);
  const body = await request.json().catch(() => null);
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return json({ error: "Formulario no válido." }, 400);
  }
  // Campo trampa para bots; no se revela al usuario si fue activado.
  if (typeof body.website === "string" && body.website.trim()) {
    return json({ ok: true, case_number: makeCaseNumber(), message: "Solicitud recibida." }, 201);
  }
  if (body.consent !== true) return json({ error: "Debes aceptar el aviso de privacidad para enviar la solicitud." }, 400);

  let intake;
  try { intake = parseIntake(body); }
  catch (error) { return json({ error: error.message }, 400); }

  const timestamp = nowIso();
  const customerId = await findOrCreateCustomer(env.DB, intake.customerName, intake.phone, timestamp);
  let caseNumber = makeCaseNumber();
  const id = crypto.randomUUID();
  try {
    await env.DB.batch([
      env.DB.prepare(
        `INSERT INTO service_cases
         (id, case_number, customer_id, equipment_type, brand, model, serial_number,
          reported_issue, status, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'requested', ?, ?)`
      ).bind(id, caseNumber, customerId, intake.equipmentType, intake.brand,
        intake.model, intake.serial, intake.issue, timestamp, timestamp),
      env.DB.prepare(
        `INSERT INTO service_case_history
         (id, service_case_id, previous_status, new_status, changed_by, note, created_at)
         VALUES (?, ?, NULL, 'requested', NULL, 'Solicitud recibida desde el formulario público.', ?)`
      ).bind(crypto.randomUUID(), id, timestamp)
    ]);
  } catch (error) {
    if (String(error).includes("UNIQUE")) {
      caseNumber = makeCaseNumber();
      await env.DB.batch([
        env.DB.prepare(
          `INSERT INTO service_cases
           (id, case_number, customer_id, equipment_type, brand, model, serial_number,
            reported_issue, status, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'requested', ?, ?)`
        ).bind(id, caseNumber, customerId, intake.equipmentType, intake.brand,
          intake.model, intake.serial, intake.issue, timestamp, timestamp),
        env.DB.prepare(
          `INSERT INTO service_case_history
           (id, service_case_id, previous_status, new_status, changed_by, note, created_at)
           VALUES (?, ?, NULL, 'requested', NULL, 'Solicitud recibida desde el formulario público.', ?)`
        ).bind(crypto.randomUUID(), id, timestamp)
      ]);
    } else throw error;
  }
  return json({
    ok: true,
    case_number: caseNumber,
    message: "Solicitud recibida. Guarda el número de expediente y contacta con GuasoVolt para coordinar la entrega del equipo."
  }, 201);
}

async function createAdminCase(request, env, session) {
  const body = await request.json().catch(() => null);
  if (!body || typeof body !== "object" || Array.isArray(body)) return json({ error: "Datos de recepción no válidos." }, 400);
  let intake;
  try { intake = parseIntake(body); }
  catch (error) { return json({ error: error.message }, 400); }

  const timestamp = nowIso();
  const customerId = await findOrCreateCustomer(env.DB, intake.customerName, intake.phone, timestamp);
  const id = crypto.randomUUID();
  const caseNumber = makeCaseNumber();
  try {
    await env.DB.batch([
      env.DB.prepare(
        `INSERT INTO service_cases
         (id, case_number, customer_id, equipment_type, brand, model, serial_number,
          reported_issue, status, received_at, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'received', ?, ?, ?)`
      ).bind(id, caseNumber, customerId, intake.equipmentType, intake.brand,
        intake.model, intake.serial, intake.issue, timestamp, timestamp, timestamp),
      env.DB.prepare(
        `INSERT INTO service_case_history
         (id, service_case_id, previous_status, new_status, changed_by, note, created_at)
         VALUES (?, ?, NULL, 'received', ?, 'Recepción registrada por el taller.', ?)`
      ).bind(crypto.randomUUID(), id, session.admin_user_id, timestamp),
      env.DB.prepare(
        `INSERT INTO admin_audit_log
         (id, admin_user_id, action, entity_type, entity_id, details_json, created_at)
         VALUES (?, ?, 'service_case_created', 'service_case', ?, ?, ?)`
      ).bind(crypto.randomUUID(), session.admin_user_id, id,
        JSON.stringify({ case_number: caseNumber }), timestamp)
    ]);
  } catch (error) {
    if (String(error).includes("UNIQUE")) return json({ error: "No se pudo generar un número de expediente único. Inténtalo otra vez." }, 409);
    throw error;
  }
  return json({ ok: true, id, case_number: caseNumber }, 201);
}

async function listCases(env, url) {
  const status = url.searchParams.get("status");
  const search = (url.searchParams.get("q") || "").trim().slice(0, 100);
  if (status && !CASE_STATUSES.has(status)) return json({ error: "Filtro de estado no válido." }, 400);
  let query = `SELECT s.id, s.case_number, s.equipment_type, s.brand, s.model, s.status,
                      s.priority, s.technician_id, s.due_date, t.full_name AS technician_name,
                      s.created_at, s.updated_at, c.full_name AS customer_name, c.phone
               FROM service_cases s
               JOIN customers c ON c.id = s.customer_id
               LEFT JOIN technicians t ON t.id = s.technician_id`;
  const conditions = [];
  const values = [];
  if (status) { conditions.push("s.status = ?"); values.push(status); }
  if (search) {
    conditions.push("(s.case_number LIKE ? OR c.full_name LIKE ? OR c.phone LIKE ? OR s.equipment_type LIKE ? OR s.brand LIKE ? OR s.model LIKE ?)");
    const term = `%${search}%`;
    values.push(term, term, term, term, term, term);
  }
  if (conditions.length) query += " WHERE " + conditions.join(" AND ");
  query += " ORDER BY CASE s.status WHEN 'requested' THEN 0 WHEN 'received' THEN 1 WHEN 'diagnosing' THEN 2 WHEN 'quote_pending' THEN 3 WHEN 'approved' THEN 4 WHEN 'in_progress' THEN 5 WHEN 'ready' THEN 6 ELSE 7 END, s.updated_at DESC LIMIT 200";
  const result = await env.DB.prepare(query).bind(...values).all();
  return json({ cases: result.results || [] });
}

async function getCase(env, id) {
  const serviceCase = await env.DB.prepare(
    `SELECT s.*, c.full_name AS customer_name, c.phone, t.full_name AS technician_name
     FROM service_cases s
     JOIN customers c ON c.id = s.customer_id
     LEFT JOIN technicians t ON t.id = s.technician_id
     WHERE s.id = ? LIMIT 1`
  ).bind(id).first();
  if (!serviceCase) return json({ error: "Expediente no encontrado." }, 404);
  const history = await env.DB.prepare(
    `SELECT h.id, h.previous_status, h.new_status, h.note, h.created_at,
            u.display_name AS changed_by_name
     FROM service_case_history h
     LEFT JOIN admin_users u ON u.id = h.changed_by
     WHERE h.service_case_id = ? ORDER BY h.created_at, h.id`
  ).bind(id).all();
  return json({ service_case: serviceCase, history: history.results || [] });
}

async function updateCase(request, env, session, id) {
  const body = await request.json().catch(() => null);
  if (!body || typeof body !== "object" || Array.isArray(body)) return json({ error: "Datos de actualización no válidos." }, 400);
  const current = await env.DB.prepare("SELECT * FROM service_cases WHERE id = ? LIMIT 1").bind(id).first();
  if (!current) return json({ error: "Expediente no encontrado." }, 404);

  let diagnosis, proposedWork, estimateNote, status, note, priority, technicianId, dueDate;
  try {
    diagnosis = textField(body.diagnosis, "diagnóstico", 5000);
    proposedWork = textField(body.proposed_work, "trabajo propuesto", 5000);
    estimateNote = textField(body.estimate_note, "nota del presupuesto", 2000);
    note = textField(body.note, "nota del historial", 1000);
    priority = body.priority === undefined ? current.priority : body.priority;
    if (!["low", "normal", "high", "urgent"].includes(priority)) {
      throw new Error("La prioridad indicada no es válida.");
    }
    technicianId = body.technician_id === undefined ? current.technician_id : body.technician_id;
    if (technicianId === "") technicianId = null;
    if (technicianId !== null && typeof technicianId !== "string") {
      throw new Error("El técnico asignado no es válido.");
    }
    if (technicianId && technicianId !== current.technician_id) {
      const technician = await env.DB.prepare(
        "SELECT id FROM technicians WHERE id = ? AND is_active = 1 LIMIT 1"
      ).bind(technicianId).first();
      if (!technician) throw new Error("El técnico seleccionado no existe o está inactivo.");
    }
    dueDate = body.due_date === undefined ? current.due_date : body.due_date;
    if (dueDate === "") dueDate = null;
    if (dueDate !== null && (typeof dueDate !== "string" ||
        !/^\d{4}-\d{2}-\d{2}$/.test(dueDate) ||
        new Date(dueDate + "T00:00:00Z").toISOString().slice(0, 10) !== dueDate)) {
      throw new Error("La fecha compromiso no es válida.");
    }
    status = body.status;
    if (!CASE_STATUSES.has(status)) throw new Error("El estado indicado no es válido.");
    if (status !== current.status && !TRANSITIONS[current.status]?.has(status)) {
      throw new Error(`No se permite cambiar de "${current.status}" a "${status}".`);
    }
    if (status === "approved" && current.status !== "approved" && body.customer_approved !== true) {
      throw new Error("Confirma que el cliente aprobó el presupuesto antes de marcar la reparación como aprobada.");
    }
  } catch (error) { return json({ error: error.message }, 400); }

  const timestamp = nowIso();
  const receivedAt = status === "received" && !current.received_at ? timestamp : current.received_at;
  const deliveredAt = status === "delivered" ? timestamp : current.delivered_at;
  const approvedAt = status === "approved" && !current.customer_approved_at ? timestamp : current.customer_approved_at;
  const metadataChanges = [];
  if (priority !== current.priority) metadataChanges.push(`Prioridad: ${current.priority || "normal"} → ${priority}`);
  if (technicianId !== (current.technician_id || null)) {
    const assigned = technicianId
      ? await env.DB.prepare("SELECT full_name FROM technicians WHERE id = ?").bind(technicianId).first()
      : null;
    metadataChanges.push("Responsable: " + (assigned?.full_name || "Sin asignar"));
  }
  if (dueDate !== (current.due_date || null)) metadataChanges.push("Fecha compromiso: " + (dueDate || "Sin fecha"));
  const historyNote = note || (status === "approved" && current.status !== "approved"
    ? "Aprobación del cliente confirmada por el taller."
    : metadataChanges.length ? metadataChanges.join(" · ") : null);
  const statements = [
    env.DB.prepare(
      `UPDATE service_cases SET diagnosis = ?, proposed_work = ?, estimate_note = ?,
       status = ?, received_at = ?, customer_approved_at = ?, delivered_at = ?,
       priority = ?, technician_id = ?, due_date = ?, updated_at = ?
       WHERE id = ?`
    ).bind(diagnosis, proposedWork, estimateNote, status, receivedAt, approvedAt,
      deliveredAt, priority, technicianId, dueDate, timestamp, id)
  ];
  if (status !== current.status) {
    statements.push(env.DB.prepare(
      `INSERT INTO service_case_history
       (id, service_case_id, previous_status, new_status, changed_by, note, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`
    ).bind(crypto.randomUUID(), id, current.status, status, session.admin_user_id, historyNote, timestamp));
  } else if (note || metadataChanges.length) {
    statements.push(env.DB.prepare(
      `INSERT INTO service_case_history
       (id, service_case_id, previous_status, new_status, changed_by, note, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`
    ).bind(crypto.randomUUID(), id, current.status, current.status, session.admin_user_id, historyNote, timestamp));
  }
  statements.push(env.DB.prepare(
    `INSERT INTO admin_audit_log
     (id, admin_user_id, action, entity_type, entity_id, details_json, created_at)
     VALUES (?, ?, 'service_case_updated', 'service_case', ?, ?, ?)`
  ).bind(crypto.randomUUID(), session.admin_user_id, id,
    JSON.stringify({
      from: current.status, to: status,
      priority: { from: current.priority || "normal", to: priority },
      technician_id: { from: current.technician_id || null, to: technicianId },
      due_date: { from: current.due_date || null, to: dueDate }
    }), timestamp));
  await env.DB.batch(statements);
  return json({ ok: true });
}

export async function handlePublicServiceRequests(request, env, pathname) {
  if (pathname !== "/api/service-requests") return null;
  if (request.method !== "POST") return json({ error: "Método no permitido." }, 405);
  return createPublicRequest(request, env);
}

export async function handleServiceCases(request, env, pathname, url) {
  const collection = pathname === "/api/admin/service-cases";
  const match = pathname.match(/^\/api\/admin\/service-cases\/([a-f0-9-]{36})$/i);
  if (!collection && !match) return null;
  const write = request.method === "POST" || request.method === "PATCH";
  if (!(collection && (request.method === "GET" || request.method === "POST")) &&
      !(match && (request.method === "GET" || request.method === "PATCH"))) {
    return json({ error: "Método no permitido." }, 405);
  }
  const body = write ? await request.clone().json().catch(() => null) : null;
  const authorization = await authorizeAdmin(request, env, {
    write,
    csrfToken: body?.csrf_token
  });
  if (authorization instanceof Response) return authorization;
  if (collection && request.method === "GET") return listCases(env, url);
  if (collection && request.method === "POST") return createAdminCase(request, env, authorization);
  if (match && request.method === "GET") return getCase(env, match[1]);
  if (match && request.method === "PATCH") return updateCase(request, env, authorization, match[1]);
  return json({ error: "Método no permitido." }, 405);
}
