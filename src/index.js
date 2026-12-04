/**
 * GuasoVolt — Worker inicial.
 * La API comercial se implementará por módulos en etapas posteriores.
 */
export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    if (url.pathname === "/api/health") {
      try {
        const result = await env.DB.prepare("SELECT 1 AS ok").first();
        if (!result || result.ok !== 1) {
          throw new Error("D1 health check returned an unexpected result");
        }

        return Response.json({
          ok: true,
          service: "guasovolt-api",
          stage: "d1-connected",
          database: "connected"
        });
      } catch {
        return Response.json(
          {
            ok: false,
            service: "guasovolt-api",
            stage: "d1-check",
            database: "unavailable"
          },
          { status: 500 }
        );
      }
    }

    if (url.pathname.startsWith("/api/")) {
      return Response.json(
        { error: "Endpoint no implementado" },
        { status: 404 }
      );
    }

    return env.ASSETS.fetch(request);
  }
};
