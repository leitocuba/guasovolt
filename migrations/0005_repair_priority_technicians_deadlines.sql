-- GuasoVolt — migración 0005: organización operativa de reparaciones
-- Prioridad, responsable técnico, fecha compromiso y directorio de técnicos.
-- Los expedientes existentes conservan sus datos y reciben prioridad normal.

CREATE TABLE technicians (
  id TEXT PRIMARY KEY,
  full_name TEXT NOT NULL,
  specialty TEXT,
  phone TEXT,
  notes TEXT,
  is_active INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0, 1)),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

ALTER TABLE service_cases
  ADD COLUMN priority TEXT NOT NULL DEFAULT 'normal'
  CHECK (priority IN ('low', 'normal', 'high', 'urgent'));

ALTER TABLE service_cases
  ADD COLUMN technician_id TEXT
  REFERENCES technicians(id) ON DELETE SET NULL;

ALTER TABLE service_cases
  ADD COLUMN due_date TEXT;

CREATE INDEX idx_service_cases_priority ON service_cases(priority);
CREATE INDEX idx_service_cases_technician ON service_cases(technician_id);
CREATE INDEX idx_service_cases_due_date ON service_cases(due_date);

INSERT OR IGNORE INTO schema_migrations (version, name, applied_at)
VALUES ('0005', 'repair_priority_technicians_deadlines',
        strftime('%Y-%m-%dT%H:%M:%fZ', 'now'));
