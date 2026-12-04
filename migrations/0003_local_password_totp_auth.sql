-- GuasoVolt — migración 0003: autenticación local con contraseña y TOTP
-- Cloudflare D1 / SQLite
-- No crea usuarios ni credenciales. La cuenta inicial se aprovisionará mediante un flujo
-- de configuración de un solo uso, sin registro público.

ALTER TABLE admin_users ADD COLUMN password_hash TEXT;
ALTER TABLE admin_users ADD COLUMN totp_secret_ciphertext TEXT;
ALTER TABLE admin_users ADD COLUMN totp_pending_secret_ciphertext TEXT;
ALTER TABLE admin_users ADD COLUMN totp_pending_expires_at TEXT;
ALTER TABLE admin_users ADD COLUMN totp_enabled_at TEXT;
ALTER TABLE admin_users ADD COLUMN totp_last_used_step INTEGER;
ALTER TABLE admin_users ADD COLUMN failed_login_attempts INTEGER NOT NULL DEFAULT 0
  CHECK (failed_login_attempts >= 0);
ALTER TABLE admin_users ADD COLUMN locked_until TEXT;

-- El token CSRF se valida contra el hash almacenado en la sesión.
ALTER TABLE admin_sessions ADD COLUMN csrf_token_hash TEXT;

-- Los códigos de recuperación se almacenan como hashes, nunca en texto plano.
-- Cada código puede utilizarse una sola vez.
CREATE TABLE admin_recovery_codes (
  id TEXT PRIMARY KEY,
  admin_user_id TEXT NOT NULL,
  code_hash TEXT NOT NULL UNIQUE,
  created_at TEXT NOT NULL,
  used_at TEXT,
  FOREIGN KEY (admin_user_id) REFERENCES admin_users(id) ON DELETE CASCADE
);

CREATE INDEX idx_admin_recovery_codes_user_unused
  ON admin_recovery_codes(admin_user_id, used_at);

-- Registro de migraciones. INSERT OR IGNORE permite volver a ejecutar el bloque
-- de registro sin duplicar la versión; las sentencias ALTER TABLE no son repetibles.
INSERT OR IGNORE INTO schema_migrations (version, name, applied_at)
VALUES ('0003', 'local_password_totp_auth', strftime('%Y-%m-%dT%H:%M:%fZ', 'now'));
