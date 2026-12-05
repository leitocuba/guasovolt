import { handleAuth } from "./auth.js";

/**
 * GuasoVolt — Worker.
 * API de salud y autenticación administrativa; el resto de módulos se incorporará
 * por etapas. Los endpoints administrativos nunca se sirven como archivos públicos.
 */
export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    if (url.pathname.startsWith("/api/auth/")) {
      try {
        const response = await handleAuth(request, env, url.pathname);
        if (response) return response;
      } catch (error) {
        // Diagnóstico temporal: nunca registrar cuerpo, cookies ni variables secretas.
        const diagnosticId = request.headers.get("cf-ray") || "unavailable";
        console.error("[GuasoVolt auth diagnostic]", {
          diagnosticId,
          method: request.method,
          path: url.pathname,
          errorName: error instanceof Error ? error.name : "UnknownError",
          errorMessage: error instanceof Error ? error.message : "Non-Error value thrown",
          stack: error instanceof Error ? error.stack : undefined
        });
        // No exponer detalles internos al cliente; el ID permite localizar el log.
        return Response.json(
          {
            error: "Error interno del servicio de autenticación",
            error_id: diagnosticId
          },
          { status: 500, headers: { "cache-control": "no-store" } }
        );
      }
    }

    if (url.pathname === "/api/health") {
      try {
        const result = await env.DB.prepare("SELECT 1 AS ok").first();
        if (!result || result.ok !== 1) throw new Error("D1 health check failed");
        return Response.json({
          ok: true,
          service: "guasovolt-api",
          stage: "admin-auth-foundation",
          database: "connected"
        });
      } catch {
        return Response.json(
          { ok: false, service: "guasovolt-api", stage: "d1-check", database: "unavailable" },
          { status: 500 }
        );
      }
    }

    if (url.pathname.startsWith("/api/")) {
      return Response.json({ error: "Endpoint no implementado" }, { status: 404 });
    }

    return env.ASSETS.fetch(request);
  }
};
