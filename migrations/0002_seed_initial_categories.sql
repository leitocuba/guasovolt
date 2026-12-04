-- GuasoVolt — migración 0002: control de migraciones y categorías iniciales
-- SQLite / Cloudflare D1
-- No crea productos, precios, inventario, clientes ni usuarios.

CREATE TABLE IF NOT EXISTS schema_migrations (
  version TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  applied_at TEXT NOT NULL
);

-- Registro de línea base: 0001 ya fue aplicada manualmente y verificada
-- antes de introducir el control formal de migraciones.
INSERT OR IGNORE INTO schema_migrations (version, name, applied_at)
VALUES (
  '0001',
  'initial_schema',
  strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
);

-- Categorías comerciales aprobadas para GuasoVolt.
-- IDs y slugs son estables; las descripciones se dejan vacías hasta que
-- se redacten y aprueben textos comerciales.
INSERT OR IGNORE INTO categories
  (id, slug, name, description, sort_order, is_active, created_at, updated_at)
VALUES
  ('cat-estaciones-ecoflow', 'estaciones-ecoflow', 'Estaciones EcoFlow', NULL, 1, 1, strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  ('cat-otras-estaciones', 'otras-estaciones-energia', 'Otras estaciones de energía', NULL, 2, 1, strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  ('cat-paneles-accesorios', 'paneles-solares-accesorios', 'Paneles solares y accesorios', NULL, 3, 1, strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  ('cat-componentes-electronicos', 'componentes-electronicos', 'Componentes electrónicos', NULL, 4, 1, strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  ('cat-electrodomesticos', 'electrodomesticos', 'Electrodomésticos', NULL, 5, 1, strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  ('cat-herramientas-reparacion', 'herramientas-equipos-reparacion', 'Herramientas y equipos de reparación', NULL, 6, 1, strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  ('cat-otros-productos', 'otros-productos', 'Otros productos', NULL, 7, 1, strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), strftime('%Y-%m-%dT%H:%M:%fZ', 'now'));

INSERT OR IGNORE INTO schema_migrations (version, name, applied_at)
VALUES (
  '0002',
  'seed_initial_categories',
  strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
);
