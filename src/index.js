/**
 * GuasoVolt — Worker inicial.
 * La API comercial se implementará por módulos en etapas posteriores.
 */
export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    if (url.pathname === "/api/health") {
      return Response.json({
        ok: true,
        service: "guasovolt-api",
        stage: "foundation"
      });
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
