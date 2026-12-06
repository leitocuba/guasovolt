import { authorizeAdmin } from "./auth.js";

const json = (data, status = 200) => new Response(JSON.stringify(data), {
  status,
  headers: {
    "content-type": "application/json; charset=utf-8",
    "cache-control": "no-store"
  }
});

const nowIso = () => new Date().toISOString();
const validStatuses = new Set(["draft", "published", "hidden"]);

function cleanText(value, maxLength, field, { optional = false } = {}) {
  if (value === undefined || value === null) {
    if (optional) return null;
    throw new Error(`El campo ${field} es obligatorio.`);
  }
  if (typeof value !== "string") throw new Error(`El campo ${field} no es válido.`);
  const cleaned = value.trim();
  if (!cleaned && optional) return null;
  if (!cleaned) throw new Error(`El campo ${field} es obligatorio.`);
  if (cleaned.length > maxLength) throw new Error(`El campo ${field} supera el máximo de ${maxLength} caracteres.`);
  return cleaned;
}

function slugBase(value) {
  return value.normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80) || "producto";
}

async function uniqueSlug(db, name, id) {
  const base = slugBase(name);
  const existing = await db.prepare("SELECT id FROM products WHERE slug = ? LIMIT 1").bind(base).first();
  return !existing || existing.id === id ? base : `${base}-${id.slice(0, 8)}`;
}

async function listCategories(env) {
  const result = await env.DB.prepare(
    "SELECT id, name, slug, sort_order FROM categories WHERE is_active = 1 ORDER BY sort_order, name"
  ).all();
  return result.results || [];
}

async function listProducts(env) {
  const result = await env.DB.prepare(
    `SELECT p.id, p.category_id, c.name AS category_name, p.sku, p.slug,
            p.name, p.short_description, p.description, p.status,
            p.is_featured, p.created_at, p.updated_at
     FROM products p
     JOIN categories c ON c.id = p.category_id
     ORDER BY p.updated_at DESC, p.name COLLATE NOCASE`
  ).all();
  return result.results || [];
}

async function createProduct(request, env, session) {
  const body = await request.json().catch(() => null);
  if (!body || typeof body !== "object" || Array.isArray(body)) return json({ error: "Datos del producto no válidos." }, 400);

  let name, categoryId, sku, shortDescription, description, status, featured;
  try {
    name = cleanText(body.name, 180, "nombre");
    categoryId = cleanText(body.category_id, 80, "categoría");
    sku = cleanText(body.sku, 80, "SKU", { optional: true });
    shortDescription = cleanText(body.short_description, 300, "descripción breve", { optional: true });
    description = cleanText(body.description, 10000, "descripción", { optional: true });
    status = body.status === undefined ? "draft" : body.status;
    if (!validStatuses.has(status)) throw new Error("El estado del producto no es válido.");
    featured = body.is_featured === true ? 1 : body.is_featured === false || body.is_featured === undefined ? 0 : null;
    if (featured === null) throw new Error("La condición de destacado no es válida.");
  } catch (error) {
    return json({ error: error.message }, 400);
  }

  const category = await env.DB.prepare(
    "SELECT id FROM categories WHERE id = ? AND is_active = 1 LIMIT 1"
  ).bind(categoryId).first();
  if (!category) return json({ error: "Selecciona una categoría activa." }, 400);

  const id = crypto.randomUUID();
  const slug = await uniqueSlug(env.DB, name, id);
  const timestamp = nowIso();
  try {
    await env.DB.prepare(
      `INSERT INTO products
       (id, category_id, sku, slug, name, short_description, description, status,
        is_featured, created_at, updated_at, created_by)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).bind(id, categoryId, sku, slug, name, shortDescription, description,
      status, featured, timestamp, timestamp, session.admin_user_id).run();
  } catch (error) {
    if (String(error).includes("UNIQUE")) return json({ error: "El SKU o el identificador público ya está en uso. Revisa los datos e inténtalo de nuevo." }, 409);
    throw error;
  }
  return json({ ok: true, product_id: id }, 201);
}

async function updateProduct(request, env, productId) {
  const body = await request.json().catch(() => null);
  if (!body || typeof body !== "object" || Array.isArray(body)) return json({ error: "Datos del producto no válidos." }, 400);

  const current = await env.DB.prepare("SELECT * FROM products WHERE id = ? LIMIT 1").bind(productId).first();
  if (!current) return json({ error: "Producto no encontrado." }, 404);

  let categoryId, sku, name, shortDescription, description, status, featured;
  try {
    name = cleanText(body.name, 180, "nombre");
    categoryId = cleanText(body.category_id, 80, "categoría");
    sku = cleanText(body.sku, 80, "SKU", { optional: true });
    shortDescription = cleanText(body.short_description, 300, "descripción breve", { optional: true });
    description = cleanText(body.description, 10000, "descripción", { optional: true });
    status = body.status;
    if (!validStatuses.has(status)) throw new Error("El estado del producto no es válido.");
    featured = body.is_featured === true ? 1 : body.is_featured === false ? 0 : null;
    if (featured === null) throw new Error("La condición de destacado no es válida.");
  } catch (error) {
    return json({ error: error.message }, 400);
  }

  const category = await env.DB.prepare(
    "SELECT id FROM categories WHERE id = ? AND (is_active = 1 OR id = ?) LIMIT 1"
  ).bind(categoryId, current.category_id).first();
  if (!category) return json({ error: "Selecciona una categoría activa." }, 400);

  const slug = name === current.name ? current.slug : await uniqueSlug(env.DB, name, productId);
  const timestamp = nowIso();
  try {
    await env.DB.prepare(
      `UPDATE products
       SET category_id = ?, sku = ?, slug = ?, name = ?, short_description = ?, description = ?,
           status = ?, is_featured = ?, updated_at = ?
       WHERE id = ?`
    ).bind(categoryId, sku, slug, name, shortDescription, description, status, featured, timestamp, productId).run();
  } catch (error) {
    if (String(error).includes("UNIQUE")) return json({ error: "El SKU o el identificador público ya está en uso. Revisa los datos e inténtalo de nuevo." }, 409);
    throw error;
  }
  return json({ ok: true, product_id: productId });
}

export async function handleProducts(request, env, pathname) {
  const isCollection = pathname === "/api/admin/products";
  const isCategories = pathname === "/api/admin/categories";
  const match = pathname.match(/^\/api\/admin\/products\/([a-f0-9-]{36})$/i);
  if (!isCollection && !isCategories && !match) return null;

  const write = request.method === "POST" || request.method === "PUT" || request.method === "PATCH" || request.method === "DELETE";
  if (!(request.method === "GET" && (isCollection || isCategories)) &&
      !(request.method === "POST" && isCollection) &&
      !(request.method === "PATCH" && match)) {
    return json({ error: "Método no permitido." }, 405);
  }

  let body = null;
  if (write) {
    body = await request.clone().json().catch(() => null);
  }
  const authorization = await authorizeAdmin(request, env, {
    write,
    csrfToken: body && body.csrf_token
  });
  if (authorization instanceof Response) return authorization;

  if (isCategories) return json({ categories: await listCategories(env) });
  if (isCollection && request.method === "GET") return json({ products: await listProducts(env) });
  if (isCollection && request.method === "POST") return createProduct(request, env, authorization);
  if (match && request.method === "PATCH") return updateProduct(request, env, match[1]);
  return json({ error: "Método no permitido." }, 405);
}


/**
 * Catálogo público: solo expone productos publicados de categorías activas.
 * No devuelve SKU, identificadores internos, datos de auditoría ni información administrativa.
 */
export async function handlePublicProducts(request, env, pathname) {
  if (pathname !== "/api/products") return null;
  if (request.method !== "GET") {
    return json({ error: "Método no permitido." }, 405);
  }

  const result = await env.DB.prepare(
    `SELECT p.slug, p.name, p.short_description, p.description,
            p.is_featured, c.name AS category_name
     FROM products p
     INNER JOIN categories c ON c.id = p.category_id
     WHERE p.status = 'published' AND c.is_active = 1
     ORDER BY p.is_featured DESC, p.updated_at DESC, p.name COLLATE NOCASE`
  ).all();

  return json({ products: result.results || [] });
}
