const content = document.querySelector("#content");
const heading = document.querySelector("#heading");
const intro = document.querySelector("#intro");
const message = document.querySelector("#message");
let pendingPassword = "";
let csrfToken = "";

function notify(text, type = "error") {
  message.hidden = false;
  message.textContent = text;
  message.className = `message ${type}`;
}
function clearMessage() {
  message.hidden = true;
  message.textContent = "";
}
async function api(path, body) {
  const response = await fetch(path, {
    method: "POST",
    credentials: "same-origin",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body)
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || "No se pudo completar la solicitud.");
  return data;
}
function renderBootstrap() {
  heading.textContent = "Configurar administrador";
  intro.textContent = "Crea la cuenta inicial y vincula tu aplicación autenticadora. Este proceso solo estará disponible mientras no exista un administrador.";
  content.innerHTML = `
    <form id="bootstrap-form">
      <label>Nombre de usuario</label>
      <input value="Leovidc98" readonly autocomplete="username">
      <label for="bootstrap-token">Token temporal de configuración</label>
      <input id="bootstrap-token" type="password" required autocomplete="off">
      <label for="new-password">Contraseña (mínimo 14 caracteres)</label>
      <input id="new-password" type="password" minlength="14" maxlength="256" required autocomplete="new-password">
      <label for="confirm-password">Confirmar contraseña</label>
      <input id="confirm-password" type="password" minlength="14" maxlength="256" required autocomplete="new-password">
      <button type="submit">Crear cuenta y preparar 2FA</button>
    </form>`;
  document.querySelector("#bootstrap-form").addEventListener("submit", async (event) => {
    event.preventDefault();
    clearMessage();
    const token = document.querySelector("#bootstrap-token").value;
    const password = document.querySelector("#new-password").value;
    const confirm = document.querySelector("#confirm-password").value;
    if (password !== confirm) return notify("Las contraseñas no coinciden.");
    try {
      const result = await api("/api/auth/bootstrap", { token, password });
      pendingPassword = "";
      renderTotpSetup(result);
    } catch (error) { notify(error.message); }
  });
}
function renderResumeSetup() {
  heading.textContent = "Completar configuración 2FA";
  intro.textContent = "La cuenta inicial ya existe, pero todavía falta activar el autenticador. Introduce el token temporal de configuración para generar una nueva clave TOTP.";
  content.innerHTML = `
    <form id="resume-form">
      <label for="resume-token">Token temporal de configuración</label>
      <input id="resume-token" type="password" required autocomplete="off">
      <button type="submit">Generar nueva clave TOTP</button>
    </form>`;
  document.querySelector("#resume-form").addEventListener("submit", async (event) => {
    event.preventDefault();
    clearMessage();
    try {
      const result = await api("/api/auth/resume-totp-setup", {
        token: document.querySelector("#resume-token").value
      });
      renderTotpSetup(result);
    } catch (error) { notify(error.message); }
  });
}
function renderTotpSetup(result) {
  heading.textContent = "Vincular aplicación autenticadora";
  intro.textContent = "En Google Authenticator, Microsoft Authenticator o 2FAS, añade una cuenta introduciendo manualmente estos datos. La clave solo se muestra durante esta configuración.";
  content.innerHTML = `
    <div class="secret-panel">
      <span class="field-caption">CLAVE TOTP PRIVADA</span>
      <code id="totp-secret"></code>
      <button class="secondary" id="copy-secret" type="button">Copiar clave</button>
    </div>
    <p class="hint">Cuenta: GuasoVolt · Leovidc98<br>Tipo: basada en tiempo (TOTP) · 6 dígitos · 30 segundos</p>
    <form id="totp-form">
      <label for="totp-code">Código de seis dígitos de tu aplicación</label>
      <input id="totp-code" inputmode="numeric" pattern="[0-9]{6}" maxlength="6" autocomplete="one-time-code" required>
      <button type="submit">Verificar y activar 2FA</button>
    </form>`;
  document.querySelector("#totp-secret").textContent = result.secret;
  document.querySelector("#copy-secret").addEventListener("click", async () => {
    await navigator.clipboard.writeText(result.secret);
    notify("Clave copiada. Evita compartirla.", "success");
  });
  document.querySelector("#totp-form").addEventListener("submit", async (event) => {
    event.preventDefault();
    clearMessage();
    try {
      const activated = await api("/api/auth/confirm-totp", {
        code: document.querySelector("#totp-code").value.trim()
      });
      renderRecoveryCodes(activated.recovery_codes);
    } catch (error) { notify(error.message); }
  });
}
function renderRecoveryCodes(codes) {
  heading.textContent = "Guarda tus códigos de recuperación";
  intro.textContent = "Cada código sirve una sola vez si pierdes acceso a tu aplicación. Se muestran ahora y no volverán a consultarse.";
  content.innerHTML = `
    <div class="recovery-list" id="recovery-list"></div>
    <button id="copy-recovery" type="button">Copiar todos los códigos</button>
    <button id="continue-login" class="secondary" type="button">Ir al inicio de sesión</button>`;
  document.querySelector("#recovery-list").textContent = codes.join("\\n");
  document.querySelector("#copy-recovery").addEventListener("click", async () => {
    await navigator.clipboard.writeText(codes.join("\\n"));
    notify("Códigos copiados. Guárdalos en un lugar privado.", "success");
  });
  document.querySelector("#continue-login").addEventListener("click", renderLogin);
}
function renderLogin() {
  heading.textContent = "Iniciar sesión";
  intro.textContent = "Acceso exclusivo para administradores de GuasoVolt.";
  pendingPassword = "";
  content.innerHTML = `
    <form id="password-form">
      <label for="username">Usuario</label>
      <input id="username" value="Leovidc98" autocomplete="username" required>
      <label for="password">Contraseña</label>
      <input id="password" type="password" autocomplete="current-password" required>
      <button type="submit">Continuar</button>
    </form>`;
  document.querySelector("#password-form").addEventListener("submit", (event) => {
    event.preventDefault();
    pendingPassword = document.querySelector("#password").value;
    renderCodeStep();
  });
}
function renderCodeStep() {
  heading.textContent = "Verificación en dos pasos";
  intro.textContent = "Introduce el código actual de seis dígitos de tu aplicación o uno de tus códigos de recuperación.";
  content.innerHTML = `
    <form id="code-form">
      <label for="login-code">Código de autenticación</label>
      <input id="login-code" inputmode="text" maxlength="24" autocomplete="one-time-code" placeholder="123456 o XXXX-XXXX-XXXX-XXXX" required autofocus>
      <button type="submit">Verificar e ingresar</button>
      <button id="back-password" class="secondary" type="button">Volver</button>
    </form>`;
  document.querySelector("#back-password").addEventListener("click", renderLogin);
  document.querySelector("#code-form").addEventListener("submit", async (event) => {
    event.preventDefault();
    clearMessage();
    try {
      const result = await api("/api/auth/login", {
        username: "Leovidc98",
        password: pendingPassword,
        code: document.querySelector("#login-code").value.trim()
      });
      pendingPassword = "";
      csrfToken = result.csrf_token;
      renderAuthenticated(result.user);
    } catch (error) { notify(error.message); }
  });
}
function renderAuthenticated(user) {
  heading.textContent = "Identidad verificada";
  intro.textContent = `Sesión iniciada como ${user.display_name} (${user.role}).`;
  content.innerHTML = `
    <div class="success-panel">La contraseña y el código autenticador fueron validados correctamente. La sesión está protegida.</div>
    <p class="hint">El panel de gestión se habilitará en la siguiente etapa, después de completar las pruebas de seguridad.</p>
    <button id="logout" class="secondary" type="button">Cerrar sesión</button>`;
  document.querySelector("#logout").addEventListener("click", async () => {
    try {
      await api("/api/auth/logout", { csrf_token: csrfToken });
      csrfToken = "";
      renderLogin();
      notify("Sesión cerrada.", "success");
    } catch (error) { notify(error.message); }
  });
}
async function start() {
  try {
    const response = await fetch("/api/auth/status", { cache: "no-store" });
    if (!response.ok) throw new Error("No se pudo consultar la configuración.");
    const state = await response.json();
    if (state.setup_pending) {
      renderResumeSetup();
    } else if (state.configured) {
      const me = await fetch("/api/auth/me", { cache: "no-store", credentials: "same-origin" });
      if (me.ok) {
        const user = await me.json();
        const csrf = await api("/api/auth/csrf", {});
        csrfToken = csrf.csrf_token;
        renderAuthenticated(user.user);
      } else {
        renderLogin();
      }
    } else {
      renderBootstrap();
    }
  } catch (error) {
    heading.textContent = "Servicio no disponible";
    intro.textContent = "No se pudo comprobar el estado del sistema de autenticación.";
    notify(error.message);
  }
}
start();
