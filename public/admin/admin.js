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
async function api(path, body, method = "POST") {
  const options = {
    method,
    credentials: "same-origin",
    cache: "no-store",
    headers: {}
  };
  if (body !== undefined) {
    options.headers["content-type"] = "application/json";
    options.body = JSON.stringify(body);
  }
  const response = await fetch(path, options);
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
  document.querySelector("#recovery-list").textContent = codes.join("\n");
  document.querySelector("#copy-recovery").addEventListener("click", async () => {
    await navigator.clipboard.writeText(codes.join("\n"));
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
      <input id="username" value="Leovidc98" autocomplete="username" readonly>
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
async function uploadApi(path, formData) {
  const response = await fetch(path, {
    method: "POST",
    credentials: "same-origin",
    cache: "no-store",
    headers: { "X-CSRF-Token": csrfToken },
    body: formData
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || "No se pudo subir la imagen.");
  return data;
}
function addField(form, labelText, name, type = "text", value = "") {
  const label = document.createElement("label");
  label.htmlFor = `product-${name}`;
  label.textContent = labelText;
  const field = document.createElement(type === "textarea" ? "textarea" : "input");
  field.id = `product-${name}`;
  field.name = name;
  if (type !== "textarea") field.type = type;
  field.value = value ?? "";
  form.append(label, field);
  return field;
}
function addSelect(form, labelText, name, options, selected) {
  const label = document.createElement("label");
  label.htmlFor = `product-${name}`;
  label.textContent = labelText;
  const select = document.createElement("select");
  select.id = `product-${name}`;
  select.name = name;
  for (const item of options) {
    const option = document.createElement("option");
    option.value = item.value;
    option.textContent = item.label;
    option.selected = item.value === selected;
    select.append(option);
  }
  form.append(label, select);
  return select;
}
async function loadProductData() {
  const [categoryData, productData] = await Promise.all([
    api("/api/admin/categories", undefined, "GET"),
    api("/api/admin/products", undefined, "GET")
  ]);
  return { categories: categoryData.categories || [], products: productData.products || [] };
}
function renderProductList(products, categories) {
  content.replaceChildren();
  const toolbar = document.createElement("div");
  toolbar.className = "admin-toolbar";
  const count = document.createElement("p");
  count.className = "hint";
  count.textContent = `${products.length} producto(s) registrados`;
  const create = document.createElement("button");
  create.type = "button";
  create.textContent = "Añadir producto";
  create.disabled = categories.length === 0;
  create.addEventListener("click", () => renderProductForm(null, categories, products));
  const repairs = document.createElement("button");
  repairs.type = "button";
  repairs.className = "secondary";
  repairs.textContent = "Gestión de reparaciones";
  repairs.addEventListener("click", () => {
    if (window.GuasoVoltServiceCases) {
      window.GuasoVoltServiceCases.render(content, csrfToken, notify, clearMessage, refreshProductPanel);
    } else {
      notify("No se pudo cargar el módulo de reparaciones.");
    }
  });
  toolbar.append(count, create, repairs);
  content.append(toolbar);

  if (!products.length) {
    const empty = document.createElement("div");
    empty.className = "empty-state";
    empty.textContent = categories.length
      ? "Todavía no hay productos registrados. Puedes añadir el primero."
      : "No hay categorías activas disponibles. Antes de crear productos, debe habilitarse al menos una categoría.";
    content.append(empty);
  } else {
    const list = document.createElement("div");
    list.className = "product-list";
    for (const product of products) {
      const item = document.createElement("article");
      item.className = "product-item";
      const details = document.createElement("div");
      details.className = "product-details";
      const name = document.createElement("h3");
      name.textContent = product.name;
      const meta = document.createElement("p");
      meta.textContent = `${product.category_name || "Sin categoría"} · SKU: ${product.sku || "No asignado"}`;
      const status = document.createElement("span");
      status.className = `status status-${product.status}`;
      status.textContent = ({ draft: "Borrador", published: "Publicado", hidden: "Oculto" })[product.status] || product.status;
      const featured = document.createElement("span");
      featured.className = "featured-label";
      featured.textContent = product.is_featured ? " · Destacado" : "";
      details.append(name);

      if (product.short_description) {
        const shortDescription = document.createElement("p");
        shortDescription.className = "hint";
        shortDescription.textContent = product.short_description;
        details.append(shortDescription);
      }

      const commercial = document.createElement("p");
      commercial.className = "hint";
      const priceEntries = Object.entries(product.prices || {});
      const priceText = priceEntries.length
        ? priceEntries.map(([currency, amount]) => `${amount} ${currency}`).join(" · ")
        : "Precio: consultar";
      const availabilityText = ({
        available: "Disponible",
        out_of_stock: "Agotado",
        consult: "Consultar disponibilidad"
      })[product.availability] || "Consultar disponibilidad";
      commercial.textContent = `${priceText} · ${availabilityText}`;
      details.append(commercial);

      details.append(meta, status, featured);
      const edit = document.createElement("button");
      edit.type = "button";
      edit.className = "secondary edit-button";
      edit.textContent = "Editar";
      edit.addEventListener("click", () => renderProductForm(product, categories, products));
      item.append(details, edit);
      list.append(item);
    }
    content.append(list);
  }
  const logout = document.createElement("button");
  logout.type = "button";
  logout.className = "secondary logout-button";
  logout.textContent = "Cerrar sesión";
  logout.addEventListener("click", logoutAdmin);
  content.append(logout);
}
async function refreshProductPanel() {
  clearMessage();
  try {
    const data = await loadProductData();
    renderProductList(data.products, data.categories);
    return true;
  } catch (error) {
    if (/Sesión no válida/i.test(error.message)) {
      csrfToken = "";
      renderLogin();
    }
    notify(error.message);
    return false;
  }
}
function renderProductForm(product, categories, products) {
  clearMessage();
  content.replaceChildren();
  const form = document.createElement("form");
  form.id = "product-form";
  form.className = "product-form";
  const title = document.createElement("h2");
  title.textContent = product ? "Editar producto" : "Nuevo producto";
  form.append(title);
  const nameField = addField(form, "Nombre del producto", "name", "text", product?.name || "");
  nameField.maxLength = 180;
  nameField.required = true;
  const categoryOptions = categories.map(category => ({ value: category.id, label: category.name }));
  if (product && !categories.some(category => category.id === product.category_id)) {
    categoryOptions.unshift({
      value: product.category_id,
      label: `${product.category_name || "Categoría actual"} (inactiva)`
    });
  }
  const categoryField = addSelect(form, "Categoría", "category_id", categoryOptions, product?.category_id || categories[0]?.id || "");
  categoryField.required = true;
  addField(form, "SKU (opcional)", "sku", "text", product?.sku || "").maxLength = 80;
  addField(form, "Descripción breve", "short_description", "textarea", product?.short_description || "").maxLength = 300;
  addField(form, "Descripción", "description", "textarea", product?.description || "").maxLength = 10000;

  const commercialHeading = document.createElement("h3");
  commercialHeading.textContent = "Precio y disponibilidad";
  form.append(commercialHeading);
  const commercialHint = document.createElement("p");
  commercialHint.className = "hint";
  commercialHint.textContent = "Puedes indicar precios en una o varias monedas. Deja vacío lo que no quieras publicar.";
  form.append(commercialHint);
  const cupPrice = addField(form, "Precio en CUP (opcional)", "price_cup", "number", product?.prices?.CUP || "");
  const usdPrice = addField(form, "Precio en USD (opcional)", "price_usd", "number", product?.prices?.USD || "");
  const usdtPrice = addField(form, "Precio en USDT (opcional)", "price_usdt", "number", product?.prices?.USDT || "");
  for (const field of [cupPrice, usdPrice, usdtPrice]) {
    field.min = "0.01";
    field.step = "0.01";
    field.inputMode = "decimal";
  }
  addSelect(form, "Disponibilidad comercial", "availability", [
    { value: "available", label: "Disponible" },
    { value: "out_of_stock", label: "Agotado" },
    { value: "consult", label: "Consultar disponibilidad" }
  ], product?.availability || "consult");

  addSelect(form, "Estado de publicación", "status", [
    { value: "draft", label: "Borrador" },
    { value: "published", label: "Publicado" },
    { value: "hidden", label: "Oculto" }
  ], product?.status || "draft");
  const featuredLabel = document.createElement("label");
  featuredLabel.className = "checkbox-label";
  const featured = document.createElement("input");
  featured.type = "checkbox";
  featured.name = "is_featured";
  featured.checked = Boolean(product?.is_featured);
  featuredLabel.append(featured, document.createTextNode(" Marcar como destacado"));
  form.append(featuredLabel);

  if (product) {
    const imageSection = document.createElement("section");
    imageSection.className = "image-manager";
    const imageTitle = document.createElement("h3");
    imageTitle.textContent = "Fotografías del producto";
    const imageHint = document.createElement("p");
    imageHint.className = "hint";
    imageHint.textContent = "JPG, PNG o WebP · máximo 5 MB por imagen. La primera fotografía se muestra como principal.";
    const altTextLabel = document.createElement("label");
    altTextLabel.textContent = "Texto alternativo (opcional; se aplicará a las imágenes seleccionadas)";
    const altTextInput = document.createElement("input");
    altTextInput.type = "text";
    altTextInput.maxLength = 180;
    altTextInput.placeholder = "Describe brevemente la fotografía";
    const imageInput = document.createElement("input");
    imageInput.type = "file";
    imageInput.accept = "image/jpeg,image/png,image/webp";
    imageInput.multiple = true;
    imageInput.setAttribute("aria-label", "Seleccionar fotografías del producto");
    const uploadButton = document.createElement("button");
    uploadButton.type = "button";
    uploadButton.textContent = "Subir fotografías";
    const gallery = document.createElement("div");
    gallery.className = "image-gallery";
    imageSection.append(imageTitle, imageHint, altTextLabel, altTextInput, imageInput, uploadButton, gallery);
    form.append(imageSection);

    const refreshImages = async () => {
      const data = await api(`/api/admin/products/${product.id}/images`, undefined, "GET");
      gallery.replaceChildren();
      for (const image of data.images || []) {
        const item = document.createElement("div");
        item.className = "admin-image-item";
        const preview = document.createElement("img");
        preview.src = image.image_url;
        preview.alt = image.alt_text || "Fotografía del producto";
        preview.loading = "lazy";
        const primaryLabel = document.createElement("span");
        primaryLabel.className = "hint";
        primaryLabel.textContent = Number(image.sort_order) === 0 ? "Imagen principal" : "";
        const primary = document.createElement("button");
        primary.type = "button";
        primary.className = "secondary";
        primary.textContent = "Establecer como principal";
        primary.hidden = Number(image.sort_order) === 0;
        primary.addEventListener("click", async () => {
          primary.disabled = true;
          try {
            await api(`/api/admin/images/${image.id}`, { csrf_token: csrfToken }, "PATCH");
            await refreshImages();
            notify("Imagen principal actualizada.", "success");
          } catch (error) {
            notify(error.message);
            primary.disabled = false;
          }
        });
        const remove = document.createElement("button");
        remove.type = "button";
        remove.className = "secondary";
        remove.textContent = "Eliminar";
        remove.addEventListener("click", async () => {
          if (!window.confirm("¿Eliminar esta fotografía?")) return;
          remove.disabled = true;
          try {
            await api(`/api/admin/images/${image.id}`, { csrf_token: csrfToken }, "DELETE");
            await refreshImages();
            notify("Fotografía eliminada.", "success");
          } catch (error) {
            notify(error.message);
            remove.disabled = false;
          }
        });
        item.append(preview, primaryLabel, primary, remove);
        gallery.append(item);
      }
      if (!gallery.children.length) {
        const empty = document.createElement("p");
        empty.className = "hint";
        empty.textContent = "Este producto todavía no tiene fotografías.";
        gallery.append(empty);
      }
    };

    uploadButton.addEventListener("click", async () => {
      const selected = Array.from(imageInput.files || []);
      if (!selected.length) return notify("Selecciona al menos una fotografía.");
      uploadButton.disabled = true;
      uploadButton.textContent = "Subiendo…";
      let uploaded = 0;
      try {
        for (const file of selected) {
          const data = new FormData();
          data.append("image", file);
          data.append("csrf_token", csrfToken);
          data.append("alt_text", altTextInput.value.trim());
          await uploadApi(`/api/admin/products/${product.id}/images`, data);
          uploaded += 1;
        }
        imageInput.value = "";
        altTextInput.value = "";
        await refreshImages();
        notify("Fotografías subidas correctamente.", "success");
      } catch (error) {
        if (uploaded > 0) {
          imageInput.value = "";
          altTextInput.value = "";
          try {
            await refreshImages();
            notify(`Se subieron ${uploaded} fotografía(s), pero otra(s) no pudieron subirse: ${error.message}`);
          } catch {
            notify(`Se subieron ${uploaded} fotografía(s). No se pudo actualizar la galería; vuelve a abrir el producto para verlas.`);
          }
        } else {
          notify(error.message);
        }
      } finally {
        uploadButton.disabled = false;
        uploadButton.textContent = "Subir fotografías";
      }
    });
    refreshImages().catch(error => notify(error.message));
  }

  const actions = document.createElement("div");
  actions.className = "form-actions";
  const save = document.createElement("button");
  save.type = "submit";
  save.textContent = product ? "Guardar cambios" : "Crear producto";
  const cancel = document.createElement("button");
  cancel.type = "button";
  cancel.className = "secondary";
  cancel.textContent = "Cancelar";
  cancel.addEventListener("click", () => renderProductList(products, categories));
  actions.append(save, cancel);
  form.append(actions);
  content.append(form);

  form.addEventListener("submit", async event => {
    event.preventDefault();
    clearMessage();
    save.disabled = true;
    save.textContent = "Guardando…";
    const payload = {
      name: form.querySelector('[name="name"]').value,
      category_id: form.querySelector('[name="category_id"]').value,
      sku: form.querySelector('[name="sku"]').value,
      short_description: form.querySelector('[name="short_description"]').value,
      description: form.querySelector('[name="description"]').value,
      status: form.querySelector('[name="status"]').value,
      availability: form.querySelector('[name="availability"]').value,
      prices: {
        CUP: form.querySelector('[name="price_cup"]').value.trim(),
        USD: form.querySelector('[name="price_usd"]').value.trim(),
        USDT: form.querySelector('[name="price_usdt"]').value.trim()
      },
      is_featured: form.querySelector('[name="is_featured"]').checked,
      csrf_token: csrfToken
    };
    try {
      const path = product ? `/api/admin/products/${product.id}` : "/api/admin/products";
      await api(path, payload, product ? "PATCH" : "POST");
      const refreshed = await refreshProductPanel();
      if (refreshed) {
        notify(product ? "Producto actualizado correctamente." : "Producto creado correctamente.", "success");
      } else if (content.contains(form)) {
        save.disabled = true;
        save.textContent = "Guardado";
        notify("El producto se guardó, pero no se pudo actualizar la lista. Recarga esta página antes de continuar.", "success");
      }
    } catch (error) {
      notify(error.message);
      save.disabled = false;
      save.textContent = product ? "Guardar cambios" : "Crear producto";
    }
  });
}
async function logoutAdmin() {
  try {
    await api("/api/auth/logout", { csrf_token: csrfToken });
    csrfToken = "";
    renderLogin();
    notify("Sesión cerrada.", "success");
  } catch (error) { notify(error.message); }
}
function renderAuthenticated(user) {
  heading.textContent = "Gestión de productos";
  intro.textContent = `Sesión iniciada como ${user.display_name} (${user.role}). Administra el catálogo de GuasoVolt desde este panel.`;
  refreshProductPanel();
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
