-- GuasoVolt — migración 0004: precio y disponibilidad de productos
-- Los precios se almacenan en product_prices (tabla creada en 0001).
-- La disponibilidad comercial se mantiene separada del estado de publicación.

ALTER TABLE products
ADD COLUMN availability TEXT NOT NULL DEFAULT 'consult'
CHECK (availability IN ('available', 'out_of_stock', 'consult'));

INSERT OR IGNORE INTO schema_migrations (version, name, applied_at)
VALUES (
  '0004',
  'product_pricing_availability',
  strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
);
