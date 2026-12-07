import { handleAuth } from "./auth.js";
import { handleProducts, handlePublicProducts, handlePublicProductDetail, handleProductImages, handlePublicImage } from "./products.js";
import { handleServiceCases, handlePublicServiceRequests } from "./service-cases.js";
import { handleTechnicians } from "./technicians.js";

/**
 * Cabeceras HTTP de seguridad comunes para API y archivos estáticos.
 * CSP permite únicamente recursos propios y Google Fonts, utilizado por la página pública.
 */

function escapeHtml(value) {
  return String(value ?? "").replace(/[&<>"']/g, character => {
    const entities = {
      "&": "&amp;", "<": "&lt;", ">": "&gt;", "'": "&#39;",
      [String.fromCharCode(34)]: "&quot;"
    };
    return entities[character];
  });
}
function withSecurityHeaders(response) {
  const headers = new Headers(response.headers);

  headers.set("Content-Security-Policy",
    "default-src 'self'; base-uri 'self'; object-src 'none'; frame-ancestors 'none'; form-action 'self'; script-src 'self'; style-src 'self' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com; img-src 'self' data:; connect-src 'self'; manifest-src 'self'; worker-src 'self'; upgrade-insecure-requests"
  );
  headers.set("X-Content-Type-Options", "nosniff");
  headers.set("X-Frame-Options", "DENY");
  headers.set("Referrer-Policy", "strict-origin-when-cross-origin");
  headers.set("Permissions-Policy", "camera=(), microphone=(), geolocation=()");
  headers.set("Strict-Transport-Security", "max-age=31536000");

  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers
  });
}

/**
 * GuasoVolt — Worker.
 * API de salud, autenticación administrativa y gestión protegida de productos.
 * Los endpoints administrativos nunca se sirven como archivos públicos.
 */
export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    if (url.pathname.startsWith("/api/auth/")) {
      try {
        const response = await handleAuth(request, env, url.pathname);
        if (response) return withSecurityHeaders(response);
      } catch (error) {
        // Diagnóstico temporal: nunca registrar cuerpo, cookies ni variables secretas.
        const diagnosticId = request.headers.get("cf-ray") || "unavailable";
        console.error("[GuasoVolt auth diagnostic]", {
          diagnosticId,
          method: request.method,
          path: url.pathname,
          errorName: error instanceof Error ? error.name : "UnknownError"
        });
        // No exponer detalles internos al cliente; el ID permite localizar el log.
        return withSecurityHeaders(Response.json(
          {
            error: "Error interno del servicio de autenticación",
            error_id: diagnosticId
          },
          { status: 500, headers: { "cache-control": "no-store" } }
        ));
      }
    }

    if (url.pathname === "/api/service-requests") {
      try {
        const response = await handlePublicServiceRequests(request, env, url.pathname);
        if (response) return withSecurityHeaders(response);
      } catch (error) {
        const diagnosticId = request.headers.get("cf-ray") || "unavailable";
        console.error("[GuasoVolt public service request diagnostic]", {
          diagnosticId, method: request.method, path: url.pathname,
          errorName: error instanceof Error ? error.name : "UnknownError"
        });
        return withSecurityHeaders(Response.json(
          { error: "No fue posible registrar la solicitud.", error_id: diagnosticId },
          { status: 500, headers: { "cache-control": "no-store" } }
        ));
      }
    }

    if (url.pathname.startsWith("/api/admin/technicians")) {
      try {
        const response = await handleTechnicians(request, env, url.pathname);
        if (response) return withSecurityHeaders(response);
      } catch (error) {
        const diagnosticId = request.headers.get("cf-ray") || "unavailable";
        console.error("[GuasoVolt admin technicians diagnostic]", {
          diagnosticId, method: request.method, path: url.pathname,
          errorName: error instanceof Error ? error.name : "UnknownError"
        });
        return withSecurityHeaders(Response.json(
          { error: "Error interno al gestionar los técnicos.", error_id: diagnosticId },
          { status: 500, headers: { "cache-control": "no-store" } }
        ));
      }
    }

    if (url.pathname.startsWith("/api/admin/service-cases")) {
      try {
        const response = await handleServiceCases(request, env, url.pathname, url);
        if (response) return withSecurityHeaders(response);
      } catch (error) {
        const diagnosticId = request.headers.get("cf-ray") || "unavailable";
        console.error("[GuasoVolt admin service cases diagnostic]", {
          diagnosticId, method: request.method, path: url.pathname,
          errorName: error instanceof Error ? error.name : "UnknownError"
        });
        return withSecurityHeaders(Response.json(
          { error: "Error interno al gestionar las reparaciones.", error_id: diagnosticId },
          { status: 500, headers: { "cache-control": "no-store" } }
        ));
      }
    }

    if (url.pathname.startsWith("/api/admin/")) {
      try {
        const imageResponse = await handleProductImages(request, env, url.pathname);
        if (imageResponse) return withSecurityHeaders(imageResponse);
        const response = await handleProducts(request, env, url.pathname);
        if (response) return withSecurityHeaders(response);
      } catch (error) {
        const diagnosticId = request.headers.get("cf-ray") || "unavailable";
        console.error("[GuasoVolt admin products diagnostic]", {
          diagnosticId,
          method: request.method,
          path: url.pathname,
          errorName: error instanceof Error ? error.name : "UnknownError"
        });
        return withSecurityHeaders(Response.json(
          { error: "Error interno al gestionar productos.", error_id: diagnosticId },
          { status: 500, headers: { "cache-control": "no-store" } }
        ));
      }
    }

    if (url.pathname.startsWith("/api/products/")) {
      try {
        const response = await handlePublicProductDetail(request, env, url.pathname);
        if (response) return withSecurityHeaders(response);
      } catch (error) {
        const diagnosticId = request.headers.get("cf-ray") || "unavailable";
        console.error("[GuasoVolt public product detail diagnostic]", {
          diagnosticId, method: request.method, path: url.pathname,
          errorName: error instanceof Error ? error.name : "UnknownError"
        });
        return withSecurityHeaders(Response.json(
          { error: "No fue posible cargar el producto.", error_id: diagnosticId },
          { status: 500, headers: { "cache-control": "no-store" } }
        ));
      }
    }

    if (url.pathname === "/api/products") {
      try {
        const response = await handlePublicProducts(request, env, url.pathname);
        if (response) return withSecurityHeaders(response);
      } catch (error) {
        const diagnosticId = request.headers.get("cf-ray") || "unavailable";
        console.error("[GuasoVolt public catalog diagnostic]", {
          diagnosticId,
          method: request.method,
          path: url.pathname,
          errorName: error instanceof Error ? error.name : "UnknownError"
        });
        return withSecurityHeaders(Response.json(
          { error: "No fue posible cargar el catálogo.", error_id: diagnosticId },
          { status: 500, headers: { "cache-control": "no-store" } }
        ));
      }
    }

    if (url.pathname.startsWith("/media/")) {
      try {
        const response = await handlePublicImage(request, env, url.pathname);
        if (response) return withSecurityHeaders(response);
        return withSecurityHeaders(new Response(null, { status: 404 }));
      } catch (error) {
        const diagnosticId = request.headers.get("cf-ray") || "unavailable";
        console.error("[GuasoVolt public image diagnostic]", {
          diagnosticId,
          method: request.method,
          path: url.pathname,
          errorName: error instanceof Error ? error.name : "UnknownError"
        });
        return withSecurityHeaders(new Response(null, {
          status: 500,
          headers: { "cache-control": "no-store" }
        }));
      }
    }

    if (url.pathname === "/api/health") {
      try {
        const result = await env.DB.prepare("SELECT 1 AS ok").first();
        if (!result || result.ok !== 1) throw new Error("D1 health check failed");
        return withSecurityHeaders(Response.json({
          ok: true,
          service: "guasovolt-api",
          stage: "admin-products",
          database: "connected"
        }));
      } catch {
        return withSecurityHeaders(Response.json(
          { ok: false, service: "guasovolt-api", stage: "d1-check", database: "unavailable" },
          { status: 500 }
        ));
      }
    }

    if (url.pathname.startsWith("/api/")) {
      return withSecurityHeaders(Response.json(
        { error: "Endpoint no implementado" },
        { status: 404 }
      ));
    }

    const productPageMatch = url.pathname.match(/^\/productos\/([a-z0-9-]{1,100})\/?$/i);
    if (productPageMatch && (request.method === "GET" || request.method === "HEAD")) {
      const product = await env.DB.prepare(
        `SELECT p.name, p.short_description, p.description,
                (SELECT i.id FROM product_images i WHERE i.product_id = p.id
                 ORDER BY i.sort_order, i.created_at, i.id LIMIT 1) AS image_id
         FROM products p
         INNER JOIN categories c ON c.id = p.category_id
         WHERE p.slug = ? AND p.status = 'published' AND c.is_active = 1
         LIMIT 1`
      ).bind(productPageMatch[1]).first();

      if (!product) {
        return withSecurityHeaders(new Response("Producto no encontrado.", {
          status: 404,
          headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store" }
        }));
      }

      const assetUrl = new URL(request.url);
      assetUrl.pathname = "/producto.html";
      const assetResponse = await env.ASSETS.fetch(new Request(assetUrl.toString()));
      if (!assetResponse.ok) return withSecurityHeaders(assetResponse);

      const title = escapeHtml(product.name) + " | GuasoVolt";
      const description = escapeHtml((product.short_description || product.description ||
        "Consulta información, precios y disponibilidad con GuasoVolt.").replace(/\\s+/g, " ").slice(0, 200));
      const canonical = escapeHtml(url.origin + "/productos/" + productPageMatch[1]);
      const imageUrl = product.image_id ? escapeHtml(url.origin + "/media/" + product.image_id) : "";
      let html = await assetResponse.text();
      html = html
        .replaceAll("{{PRODUCT_TITLE}}", title)
        .replaceAll("{{PRODUCT_DESCRIPTION}}", description)
        .replaceAll("{{PRODUCT_CANONICAL}}", canonical)
        .replaceAll("{{PRODUCT_IMAGE}}", imageUrl);

      const headers = new Headers(assetResponse.headers);
      headers.delete("content-length");
      headers.set("content-type", "text/html; charset=utf-8");
      headers.set("cache-control", "no-store");
      return withSecurityHeaders(new Response(request.method === "HEAD" ? null : html, {
        status: 200,
        headers
      }));
    }

    const assetResponse = await env.ASSETS.fetch(request);
    return withSecurityHeaders(assetResponse);
  }
};
