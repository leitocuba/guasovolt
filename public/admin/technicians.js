(() => {
  const el = (tag, className, value) => {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (value !== undefined) node.textContent = value;
    return node;
  };
  async function api(path, csrfToken, body, method = "GET") {
    const options = { method, credentials: "same-origin", cache: "no-store", headers: {} };
    if (body !== undefined) {
      options.headers["content-type"] = "application/json";
      options.body = JSON.stringify({ ...body, csrf_token: csrfToken });
    }
    const response = await fetch(path, options);
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(data.error || "No se pudo completar la operación.");
    return data;
  }
  function field(form, labelText, name, value = "", type = "text", max = 160) {
    const label = el("label", "", labelText);
    const input = document.createElement(type === "textarea" ? "textarea" : "input");
    if (type !== "textarea") input.type = type;
    input.name = name;
    if (max) input.maxLength = max;
    input.value = value || "";
    label.append(input);
    form.append(label);
    return input;
  }
  function render(root, csrfToken, notify, clearMessage, backToCases) {
    root.replaceChildren();
    const header = el("div", "service-admin-header");
    const heading = el("div");
    heading.append(el("h2", "", "Directorio de técnicos"),
      el("p", "hint", "Gestiona el personal disponible para asignar reparaciones. Desactivar conserva el historial y las asignaciones anteriores."));
    const back = el("button", "secondary", "Volver a reparaciones");
    back.type = "button";
    back.addEventListener("click", backToCases);
    header.append(heading, back);
    root.append(header);

    const workspace = el("div", "technician-workspace");
    const form = el("form", "service-case-form technician-form");
    let editingId = null;
    let records = [];
    const list = el("section", "technician-list");
    root.append(workspace);
    workspace.append(form, list);

    function drawForm(item = null) {
      editingId = item?.id || null;
      form.replaceChildren(el("h3", "", item ? "Editar técnico" : "Añadir técnico"));
      field(form, "Nombre completo", "full_name", item?.full_name || "").required = true;
      field(form, "Especialidad (opcional)", "specialty", item?.specialty || "", "text", 120);
      field(form, "Teléfono (opcional)", "phone", item?.phone || "", "tel", 30);
      field(form, "Notas internas (opcional)", "notes", item?.notes || "", "textarea", 1000);
      const actions = el("div", "form-actions");
      const save = el("button", "", item ? "Guardar técnico" : "Añadir al directorio");
      save.type = "submit";
      actions.append(save);
      if (item) {
        const cancel = el("button", "secondary", "Cancelar edición");
        cancel.type = "button";
        cancel.addEventListener("click", () => drawForm());
        actions.append(cancel);
      }
      form.append(actions);
    }

    async function load() {
      clearMessage();
      list.replaceChildren(el("p", "hint", "Cargando directorio…"));
      try {
        const data = await api("/api/admin/technicians", csrfToken);
        records = data.technicians || [];
        list.replaceChildren(el("h3", "", "Personal registrado"));
        if (!records.length) list.append(el("p", "hint", "Todavía no hay técnicos registrados."));
        for (const item of records) {
          const card = el("article", "technician-item" + (item.is_active ? "" : " is-inactive"));
          const details = el("div", "technician-item-info");
          details.append(el("strong", "", item.full_name),
            el("p", "", item.specialty || "Especialidad no indicada"),
            el("p", "hint", item.phone || "Sin teléfono"),
            el("span", "technician-state", item.is_active ? "Activo" : "Inactivo"));
          const actions = el("div", "technician-item-actions");
          const edit = el("button", "secondary", "Editar");
          edit.type = "button";
          edit.addEventListener("click", () => drawForm(item));
          const toggle = el("button", item.is_active ? "secondary" : "", item.is_active ? "Desactivar" : "Activar");
          toggle.type = "button";
          toggle.addEventListener("click", async () => {
            const action = item.is_active ? "desactivar" : "activar";
            if (!window.confirm("¿Confirmas " + action + " a " + item.full_name + "?")) return;
            toggle.disabled = true;
            try {
              await api("/api/admin/technicians/" + item.id, csrfToken, {
                full_name: item.full_name, specialty: item.specialty || "",
                phone: item.phone || "", notes: item.notes || "", is_active: item.is_active ? 0 : 1
              }, "PATCH");
              notify("Estado del técnico actualizado.", "success");
              await load();
            } catch (error) { notify(error.message); toggle.disabled = false; }
          });
          actions.append(edit, toggle);
          card.append(details, actions);
          list.append(card);
        }
      } catch (error) { notify(error.message); }
    }

    form.addEventListener("submit", async event => {
      event.preventDefault();
      const save = form.querySelector('button[type="submit"]');
      save.disabled = true;
      const payload = Object.fromEntries(new FormData(form).entries());
      try {
        if (editingId) await api("/api/admin/technicians/" + editingId, csrfToken, payload, "PATCH");
        else await api("/api/admin/technicians", csrfToken, payload, "POST");
        notify(editingId ? "Técnico actualizado." : "Técnico añadido al directorio.", "success");
        drawForm();
        await load();
      } catch (error) { notify(error.message); save.disabled = false; }
    });

    drawForm();
    load();
  }
  window.GuasoVoltTechnicians = { render };
})();
