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
const validAvailability = new Set(["available", "out_of_stock", "consult"]);
const validCurrencies = new Set(["CUP", "USD", "USDT"]);

function parsePrices(value) {
  if (value === undefined || value === null) return [];
  if (typeof value !== "object" || Array.isArray(value)) throw new Error("Los precios no son válidos.");
  const prices = [];
  for (const currency of validCurrencies) {
    const raw = value[currency];
    if (raw === undefined || raw === null || String(raw).trim() === "") continue;
    if (typeof raw !== "string" && typeof raw !== "number") throw new Error("El precio no es válido.");
    const normalized = String(raw).trim().replace(",", ".");
    if (!/^\d{1,12}(?:\.\d{1,2})?$/.test(normalized)) {
      throw new Error(`El precio en ${currency} debe ser un número positivo con hasta dos decimales.`);
    }
    const amountMinor = Math.round(Number(normalized) * 100);
    if (!Number.isSafeInteger(amountMinor) || amountMinor <= 0) {
      throw new Error(`El precio en ${currency} debe ser mayor que cero.`);
    }
    prices.push({ currency, amount_minor: amountMinor });
  }
  for (const key of Object.keys(value)) {
    if (!validCurrencies.has(key)) throw new Error("Se recibió una moneda no admitida.");
  }
  return prices;
}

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
            p.name, p.short_description, p.description, p.status, p.availability,
            p.is_featured, p.created_at, p.updated_at
     FROM products p
     JOIN categories c ON c.id = p.category_id
     ORDER BY p.updated_at DESC, p.name COLLATE NOCASE`
  ).all();
  const products = result.results || [];
  if (!products.length) return [];
  const pricesResult = await env.DB.prepare(
    "SELECT product_id, currency, amount_minor FROM product_prices WHERE is_active = 1 ORDER BY currency"
  ).all();
  const pricesByProduct = new Map();
  for (const price of pricesResult.results || []) {
    if (!pricesByProduct.has(price.product_id)) pricesByProduct.set(price.product_id, {});
    pricesByProduct.get(price.product_id)[price.currency] = (price.amount_minor / 100).toFixed(2);
  }
  return products.map(product => ({
    ...product,
    prices: pricesByProduct.get(product.id) || {}
  }));
}

async function createProduct(request, env, session) {
  const body = await request.json().catch(() => null);
  if (!body || typeof body !== "object" || Array.isArray(body)) return json({ error: "Datos del producto no válidos." }, 400);

  let name, categoryId, sku, shortDescription, description, status, featured, availability, prices;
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
    availability = body.availability === undefined ? "consult" : body.availability;
    if (!validAvailability.has(availability)) throw new Error("La disponibilidad no es válida.");
    prices = parsePrices(body.prices);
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
    await env.DB.batch([
        env.DB.prepare(
          `INSERT INTO products
           (id, category_id, sku, slug, name, short_description, description, status,
            availability, is_featured, created_at, updated_at, created_by)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        ).bind(id, categoryId, sku, slug, name, shortDescription, description,
          status, availability, featured, timestamp, timestamp, session.admin_user_id),
        env.DB.prepare("UPDATE product_prices SET is_active = 0, updated_at = ? WHERE product_id = ?")
          .bind(timestamp, id),
        ...prices.map(price => env.DB.prepare(
          `INSERT INTO product_prices (id, product_id, currency, amount_minor, is_active, created_at, updated_at)
           VALUES (?, ?, ?, ?, 1, ?, ?)`
        ).bind(crypto.randomUUID(), id, price.currency, price.amount_minor, timestamp, timestamp))
      ]);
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

  let categoryId, sku, name, shortDescription, description, status, featured, availability, prices;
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
    availability = body.availability === undefined ? (current.availability || "consult") : body.availability;
    if (!validAvailability.has(availability)) throw new Error("La disponibilidad no es válida.");
    prices = body.prices === undefined ? null : parsePrices(body.prices);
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
    const statements = [
      env.DB.prepare(
        `UPDATE products
         SET category_id = ?, sku = ?, slug = ?, name = ?, short_description = ?, description = ?,
             status = ?, availability = ?, is_featured = ?, updated_at = ?
         WHERE id = ?`
      ).bind(categoryId, sku, slug, name, shortDescription, description,
        status, availability, featured, timestamp, productId)
    ];
    if (prices !== null) {
      statements.push(
        env.DB.prepare("UPDATE product_prices SET is_active = 0, updated_at = ? WHERE product_id = ?")
          .bind(timestamp, productId),
        ...prices.map(price => env.DB.prepare(
          `INSERT INTO product_prices (id, product_id, currency, amount_minor, is_active, created_at, updated_at)
           VALUES (?, ?, ?, ?, 1, ?, ?)
           ON CONFLICT(product_id, currency) DO UPDATE SET
             amount_minor = excluded.amount_minor,
             is_active = 1,
             updated_at = excluded.updated_at`
        ).bind(crypto.randomUUID(), productId, price.currency, price.amount_minor, timestamp, timestamp))
      );
    }
    await env.DB.batch(statements);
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


const MAX_PRODUCT_IMAGE_BYTES = 5 * 1024 * 1024;
const IMAGE_TYPES = new Map([
  ["image/jpeg", "jpg"],
  ["image/png", "png"],
  ["image/webp", "webp"]
]);

function validImageSignature(bytes, mime) {
  if (mime === "image/jpeg") return bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
  if (mime === "image/png") return bytes.length >= 8 &&
    [137, 80, 78, 71, 13, 10, 26, 10].every((value, index) => bytes[index] === value);
  if (mime === "image/webp") {
    return bytes.length >= 12 &&
      String.fromCharCode(...bytes.slice(0, 4)) === "RIFF" &&
      String.fromCharCode(...bytes.slice(8, 12)) === "WEBP";
  }
  return false;
}

async function listProductImages(env, productId) {
  const result = await env.DB.prepare(
    "SELECT id, alt_text, sort_order FROM product_images WHERE product_id = ? ORDER BY sort_order, created_at, id"
  ).bind(productId).all();
  return (result.results || []).map(image => ({
    ...image,
    image_url: `/api/admin/images/${image.id}/content`
  }));
}

/**
 * Gestión de imágenes: todas las operaciones requieren sesión administrativa.
 * Las escrituras validan Origin y CSRF mediante authorizeAdmin.
 */
export async function handleProductImages(request, env, pathname) {
  const productMatch = pathname.match(/^\/api\/admin\/products\/([a-f0-9-]{36})\/images$/i);
  const imageContentMatch = pathname.match(/^\/api\/admin\/images\/([a-f0-9-]{36})\/content$/i);
  const imageMatch = pathname.match(/^\/api\/admin\/images\/([a-f0-9-]{36})$/i);
  if (!productMatch && !imageMatch && !imageContentMatch) return null;

  const isUpload = Boolean(productMatch) && request.method === "POST";
  const isList = Boolean(productMatch) && request.method === "GET";
  const isDelete = Boolean(imageMatch) && request.method === "DELETE";
  const isSetPrimary = Boolean(imageMatch) && request.method === "PATCH";
  const isAdminPreview = Boolean(imageContentMatch) && request.method === "GET";
  if (!isUpload && !isList && !isDelete && !isSetPrimary && !isAdminPreview) {
    return json({ error: "Método no permitido." }, 405);
  }

  let form = null;
  let body = null;
  if (isDelete || isSetPrimary) {
    body = await request.json().catch(() => null);
  }

  const authorization = await authorizeAdmin(request, env, {
    write: isUpload || isDelete || isSetPrimary,
    csrfToken: isUpload ? request.headers.get("X-CSRF-Token") : body?.csrf_token
  });
  if (authorization instanceof Response) return authorization;

  if (isUpload) {
    const contentLength = Number(request.headers.get("Content-Length") || 0);
    if (contentLength > MAX_PRODUCT_IMAGE_BYTES + 65536) {
      return json({ error: "La solicitud supera el tamaño permitido para una imagen." }, 413);
    }
    form = await request.formData().catch(() => null);
    if (!form) return json({ error: "Formulario de imagen no válido." }, 400);
  }

  if (!env.PRODUCT_IMAGES) {
    return json({ error: "El almacenamiento de imágenes no está configurado." }, 503);
  }

  if (isAdminPreview) {
    const image = await env.DB.prepare(
      "SELECT r2_key FROM product_images WHERE id = ? LIMIT 1"
    ).bind(imageContentMatch[1]).first();
    if (!image) return new Response(null, { status: 404 });
    const object = await env.PRODUCT_IMAGES.get(image.r2_key);
    if (!object) return new Response(null, { status: 404 });
    return new Response(object.body, {
      status: 200,
      headers: {
        "content-type": object.httpMetadata?.contentType || "application/octet-stream",
        "cache-control": "private, no-store",
        "x-content-type-options": "nosniff"
      }
    });
  }

  if (isList) {
    const product = await env.DB.prepare("SELECT id FROM products WHERE id = ? LIMIT 1")
      .bind(productMatch[1]).first();
    if (!product) return json({ error: "Producto no encontrado." }, 404);
    return json({ images: await listProductImages(env, productMatch[1]) });
  }

  if (isUpload) {
    const productId = productMatch[1];
    const product = await env.DB.prepare("SELECT id FROM products WHERE id = ? LIMIT 1")
      .bind(productId).first();
    if (!product) return json({ error: "Producto no encontrado." }, 404);

    const file = form.get("image");
    if (!file || typeof file.arrayBuffer !== "function" || typeof file.size !== "number") {
      return json({ error: "Selecciona una imagen válida." }, 400);
    }
    if (file.size < 1 || file.size > MAX_PRODUCT_IMAGE_BYTES) {
      return json({ error: "Cada imagen debe pesar como máximo 5 MB." }, 400);
    }
    const extension = IMAGE_TYPES.get(file.type);
    if (!extension) return json({ error: "Formato no permitido. Usa JPG, PNG o WebP." }, 415);

    const bytes = new Uint8Array(await file.arrayBuffer());
    if (!validImageSignature(bytes, file.type)) {
      return json({ error: "El archivo no coincide con un formato de imagen permitido." }, 415);
    }

    let altText;
    try {
      altText = cleanText(form.get("alt_text") || "", 180, "texto alternativo", { optional: true });
    } catch (error) {
      return json({ error: error.message }, 400);
    }

    const id = crypto.randomUUID();
    const key = `${productId}/${id}.${extension}`;
    const timestamp = nowIso();
    await env.PRODUCT_IMAGES.put(key, bytes, {
      httpMetadata: {
        contentType: file.type,
        cacheControl: "public, max-age=3600"
      }
    });

    try {
      const order = await env.DB.prepare(
        "SELECT COALESCE(MAX(sort_order), -1) + 1 AS next_order FROM product_images WHERE product_id = ?"
      ).bind(productId).first();
      await env.DB.prepare(
        "INSERT INTO product_images (id, product_id, r2_key, alt_text, sort_order, created_at) VALUES (?, ?, ?, ?, ?, ?)"
      ).bind(id, productId, key, altText, Number(order?.next_order || 0), timestamp).run();
    } catch (error) {
      await env.PRODUCT_IMAGES.delete(key);
      throw error;
    }

    return json({
      ok: true,
      image: { id, alt_text: altText, sort_order: Number((await env.DB.prepare(
        "SELECT sort_order FROM product_images WHERE id = ?"
      ).bind(id).first())?.sort_order || 0), image_url: `/media/${id}` }
    }, 201);
  }

  const image = await env.DB.prepare(
    "SELECT id, product_id, r2_key FROM product_images WHERE id = ? LIMIT 1"
  ).bind(imageMatch[1]).first();
  if (!image) return json({ error: "Imagen no encontrada." }, 404);

  if (isSetPrimary) {
    await env.DB.prepare(
      "UPDATE product_images SET sort_order = sort_order + 1 WHERE product_id = ? AND id <> ?"
    ).bind(image.product_id, image.id).run();
    await env.DB.prepare(
      "UPDATE product_images SET sort_order = 0 WHERE id = ?"
    ).bind(image.id).run();
    return json({ ok: true });
  }

  await env.PRODUCT_IMAGES.delete(image.r2_key);
  await env.DB.prepare("DELETE FROM product_images WHERE id = ?").bind(image.id).run();

  // Reindex the remaining gallery so its first image is always the primary image.
  const remainingImages = await env.DB.prepare(
    "SELECT id FROM product_images WHERE product_id = ? ORDER BY sort_order, created_at, id"
  ).bind(image.product_id).all();
  const reorderStatements = (remainingImages.results || []).map((item, index) =>
    env.DB.prepare("UPDATE product_images SET sort_order = ? WHERE id = ?").bind(index, item.id)
  );
  if (reorderStatements.length) await env.DB.batch(reorderStatements);

  return json({ ok: true });
}

/**
 * Las imágenes solo se sirven públicamente si pertenecen a un producto publicado
 * dentro de una categoría activa.
 */
export async function handlePublicImage(request, env, pathname) {
  const match = pathname.match(/^\/media\/([a-f0-9-]{36})$/i);
  if (!match) return null;
  if (request.method !== "GET" && request.method !== "HEAD") {
    return new Response(null, { status: 405, headers: { "allow": "GET, HEAD", "cache-control": "no-store" } });
  }
  if (!env.PRODUCT_IMAGES) return new Response(null, { status: 404 });

  const row = await env.DB.prepare(
    `SELECT i.r2_key
     FROM product_images i
     INNER JOIN products p ON p.id = i.product_id
     INNER JOIN categories c ON c.id = p.category_id
     WHERE i.id = ? AND p.status = 'published' AND c.is_active = 1
     LIMIT 1`
  ).bind(match[1]).first();
  if (!row) return new Response(null, { status: 404 });

  const object = await env.PRODUCT_IMAGES.get(row.r2_key);
  if (!object) return new Response(null, { status: 404 });
  const headers = new Headers({
    "content-type": object.httpMetadata?.contentType || "application/octet-stream",
    "cache-control": "public, max-age=3600",
    "x-content-type-options": "nosniff"
  });
  if (object.httpMetadata?.contentDisposition) {
    headers.set("content-disposition", object.httpMetadata.contentDisposition);
  }
  return new Response(request.method === "HEAD" ? null : object.body, { status: 200, headers });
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
    `SELECT p.id, p.slug, p.name, p.short_description, p.description,
            p.is_featured, p.availability, c.name AS category_name
     FROM products p
     INNER JOIN categories c ON c.id = p.category_id
     WHERE p.status = 'published' AND c.is_active = 1
     ORDER BY p.is_featured DESC, p.updated_at DESC, p.name COLLATE NOCASE`
  ).all();

  const products = result.results || [];
  if (products.length === 0) return json({ products: [] });

  const pricesResult = await env.DB.prepare(
    "SELECT product_id, currency, amount_minor FROM product_prices WHERE is_active = 1 ORDER BY currency"
  ).all();
  const pricesByProduct = new Map();
  for (const price of pricesResult.results || []) {
    if (!pricesByProduct.has(price.product_id)) pricesByProduct.set(price.product_id, []);
    pricesByProduct.get(price.product_id).push({
      currency: price.currency,
      amount: (price.amount_minor / 100).toFixed(2)
    });
  }

  const imagesResult = await env.DB.prepare(
    `SELECT i.id, i.product_id, i.alt_text, i.sort_order
     FROM product_images i
     INNER JOIN products p ON p.id = i.product_id
     INNER JOIN categories c ON c.id = p.category_id
     WHERE p.status = 'published' AND c.is_active = 1
     ORDER BY i.sort_order, i.created_at, i.id`
  ).all();
  const imagesByProduct = new Map();
  for (const image of imagesResult.results || []) {
    if (!imagesByProduct.has(image.product_id)) imagesByProduct.set(image.product_id, []);
    imagesByProduct.get(image.product_id).push({
      alt_text: image.alt_text || "",
      sort_order: image.sort_order,
      image_url: `/media/${image.id}`
    });
  }

  return json({
    products: products.map(({ id, ...product }) => ({
      ...product,
      prices: pricesByProduct.get(id) || [],
      images: imagesByProduct.get(id) || []
    }))
  });
}


/** Consulta pública de un único producto publicado por su slug. */
export async function handlePublicProductDetail(request, env, pathname) {
  const match = pathname.match(/^\/api\/products\/([a-z0-9-]{1,100})\/?$/i);
  if (!match) return null;
  if (request.method !== "GET") return json({ error: "Método no permitido." }, 405);

  const product = await env.DB.prepare(
    `SELECT p.slug, p.name, p.short_description, p.description, p.availability,
            c.name AS category_name
     FROM products p
     INNER JOIN categories c ON c.id = p.category_id
     WHERE p.slug = ? AND p.status = 'published' AND c.is_active = 1
     LIMIT 1`
  ).bind(match[1]).first();
  if (!product) return json({ error: "Producto no encontrado." }, 404);

  const [pricesResult, imagesResult] = await Promise.all([
    env.DB.prepare(
      "SELECT currency, amount_minor FROM product_prices WHERE product_id = (SELECT id FROM products WHERE slug = ?) AND is_active = 1 ORDER BY currency"
    ).bind(match[1]).all(),
    env.DB.prepare(
      `SELECT i.alt_text, i.sort_order, i.id
       FROM product_images i
       INNER JOIN products p ON p.id = i.product_id
       INNER JOIN categories c ON c.id = p.category_id
       WHERE p.slug = ? AND p.status = 'published' AND c.is_active = 1
       ORDER BY i.sort_order, i.created_at, i.id`
    ).bind(match[1]).all()
  ]);

  return json({ product: {
    ...product,
    prices: (pricesResult.results || []).map(price => ({
      currency: price.currency,
      amount: (price.amount_minor / 100).toFixed(2)
    })),
    images: (imagesResult.results || []).map(image => ({
      alt_text: image.alt_text || "",
      sort_order: image.sort_order,
      image_url: `/media/${image.id}`
    }))
  } });
}
