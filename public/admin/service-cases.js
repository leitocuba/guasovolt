(() => {
  const labels = {
    requested: "Solicitud recibida",
    received: "Equipo recibido",
    diagnosing: "En diagnóstico",
    quote_pending: "Presupuesto pendiente",
    approved: "Presupuesto aprobado",
    in_progress: "En reparación",
    ready: "Listo para entregar",
    delivered: "Entregado",
    cancelled: "Cancelado"
  };
  const transitions = {
    requested: ["received", "cancelled"],
    received: ["diagnosing", "cancelled"],
    diagnosing: ["quote_pending", "approved", "in_progress", "cancelled"],
    quote_pending: ["approved", "cancelled"],
    approved: ["in_progress", "cancelled"],
    in_progress: ["ready", "cancelled"],
    ready: ["in_progress", "delivered", "cancelled"],
    delivered: [],
    cancelled: []
  };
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
  function field(form, labelText, name, type = "text", value = "", required = false, max = null) {
    const label = el("label", "", labelText);
    const input = document.createElement(type === "textarea" ? "textarea" : "input");
    input.name = name;
    if (type !== "textarea") input.type = type;
    if (max) input.maxLength = max;
    if (required) input.required = true;
    input.value = value || "";
    label.append(input);
    form.append(label);
    return input;
  }
  function selectField(form, labelText, name, options, selected) {
    const label = el("label", "", labelText);
    const select = document.createElement("select");
    select.name = name;
    for (const item of options) {
      const option = document.createElement("option");
      option.value = item.value;
      option.textContent = item.label;
      option.selected = item.value === selected;
      select.append(option);
    }
    label.append(select);
    form.append(label);
    return select;
  }
  function render(root, csrfToken, notify, clearMessage, backToProducts) {
    root.replaceChildren();
    const header = el("div", "service-admin-header");
    const heading = el("div");
    heading.append(el("h2", "", "Gestión de reparaciones"),
      el("p", "hint", "Solicitudes web y recepciones registradas en el taller."));
    const actions = el("div", "service-admin-actions");
    const newButton = el("button", "", "Registrar recepción");
    newButton.type = "button";
    const productsButton = el("button", "secondary", "Volver a productos");
    productsButton.type = "button";
    productsButton.addEventListener("click", backToProducts);
    actions.append(newButton, productsButton);
    header.append(heading, actions);
    root.append(header);

    const toolbar = el("div", "service-case-toolbar");
    const search = document.createElement("input");
    search.type = "search";
    search.placeholder = "Buscar expediente, cliente, teléfono o equipo";
    search.setAttribute("aria-label", search.placeholder);
    const status = document.createElement("select");
    status.setAttribute("aria-label", "Filtrar por estado");
    [["", "Todos los estados"], ...Object.entries(labels)].forEach(([value, label]) => {
      const option = document.createElement("option");
      option.value = value;
      option.textContent = label;
      status.append(option);
    });
    const refresh = el("button", "secondary", "Actualizar");
    refresh.type = "button";
    toolbar.append(search, status, refresh);
    root.append(toolbar);

    const list = el("div", "service-case-list");
    root.append(list);

    async function load() {
      clearMessage();
      list.replaceChildren(el("p", "hint", "Cargando expedientes…"));
      try {
        const params = new URLSearchParams();
        if (status.value) params.set("status", status.value);
        if (search.value.trim()) params.set("q", search.value.trim());
        const data = await api("/api/admin/service-cases?" + params.toString(), csrfToken);
        list.replaceChildren();
        if (!data.cases.length) {
          list.append(el("div", "empty-state", "No hay reparaciones que coincidan con la búsqueda."));
          return;
        }
        for (const item of data.cases) {
          const card = el("article", "service-case-item");
          const info = el("div", "service-case-info");
          info.append(el("strong", "", item.case_number),
            el("h3", "", item.customer_name),
            el("p", "", [item.equipment_type, item.brand, item.model].filter(Boolean).join(" · ")),
            el("p", "hint", item.phone));
          const badge = el("span", "service-status status-" + item.status, labels[item.status] || item.status);
          const open = el("button", "secondary", "Abrir expediente");
          open.type = "button";
          open.addEventListener("click", () => detail(item.id));
          const side = el("div", "service-case-side");
          side.append(badge, open);
          card.append(info, side);
          list.append(card);
        }
      } catch (error) { notify(error.message); }
    }

    function renderNewCase() {
      root.replaceChildren(header);
      const form = el("form", "service-case-form");
      form.append(el("h3", "", "Registrar recepción de equipo"));
      const grid = el("div", "service-form-grid");
      form.append(grid);
      field(grid, "Nombre completo", "customer_name", "text", "", true, 160);
      field(grid, "Teléfono", "phone", "tel", "", true, 30);
      field(grid, "Tipo de equipo", "equipment_type", "text", "", true, 120);
      field(grid, "Marca", "brand", "text", "", false, 100);
      field(grid, "Modelo", "model", "text", "", false, 120);
      field(grid, "Número de serie", "serial_number", "text", "", false, 120);
      field(form, "Avería reportada por el cliente", "reported_issue", "textarea", "", true, 3000);
      const buttons = el("div", "form-actions");
      const save = el("button", "", "Crear expediente");
      save.type = "submit";
      const cancel = el("button", "secondary", "Cancelar");
      cancel.type = "button";
      cancel.addEventListener("click", load);
      buttons.append(save, cancel);
      form.append(buttons);
      form.addEventListener("submit", async event => {
        event.preventDefault();
        save.disabled = true;
        const payload = Object.fromEntries(new FormData(form).entries());
        try {
          const result = await api("/api/admin/service-cases", csrfToken, payload, "POST");
          notify("Expediente " + result.case_number + " registrado.", "success");
          detail(result.id);
        } catch (error) {
          notify(error.message);
          save.disabled = false;
        }
      });
      root.append(form);
    }

    async function detail(id) {
      root.replaceChildren(header);
      try {
        const data = await api("/api/admin/service-cases/" + id, csrfToken);
        const item = data.service_case;
        const panel = el("section", "service-case-detail");
        const top = el("div", "service-detail-heading");
        top.append(el("div", "", ""),
          el("h3", "", item.case_number),
          el("p", "hint", item.customer_name + " · " + item.phone),
          el("p", "hint", [item.equipment_type, item.brand, item.model, item.serial_number].filter(Boolean).join(" · ")));
        const back = el("button", "secondary", "Volver a la lista");
        back.type = "button";
        back.addEventListener("click", load);
        top.append(back);
        panel.append(top);
        const issue = el("div", "service-issue");
        issue.append(el("strong", "", "Avería reportada"), el("p", "", item.reported_issue));
        panel.append(issue);
        const form = el("form", "service-case-form");
        form.append(el("h3", "", "Diagnóstico y seguimiento"));
        field(form, "Diagnóstico técnico", "diagnosis", "textarea", item.diagnosis, false, 5000);
        field(form, "Trabajo propuesto / realizado", "proposed_work", "textarea", item.proposed_work, false, 5000);
        field(form, "Nota del presupuesto", "estimate_note", "textarea", item.estimate_note, false, 2000);
        const allowed = [item.status, ...(transitions[item.status] || [])];
        const statusSelect = selectField(form, "Estado del expediente", "status",
          allowed.map(value => ({ value, label: labels[value] || value })), item.status);
        let approvalLabel = null;
        if (allowed.includes("approved") && item.status !== "approved") {
          approvalLabel = el("label", "service-approval");
          const checkbox = document.createElement("input");
          checkbox.type = "checkbox";
          checkbox.name = "customer_approved";
          approvalLabel.append(checkbox, document.createTextNode(" Confirmo que el cliente aprobó el presupuesto"));
          form.append(approvalLabel);
        }
        field(form, "Nota para el historial (opcional)", "note", "textarea", "", false, 1000);
        const buttons = el("div", "form-actions");
        const save = el("button", "", "Guardar seguimiento");
        save.type = "submit";
        buttons.append(save);
        form.append(buttons);
        form.addEventListener("submit", async event => {
          event.preventDefault();
          save.disabled = true;
          const payload = Object.fromEntries(new FormData(form).entries());
          payload.customer_approved = Boolean(form.querySelector('[name="customer_approved"]')?.checked);
          try {
            await api("/api/admin/service-cases/" + id, csrfToken, payload, "PATCH");
            notify("Expediente actualizado.", "success");
            detail(id);
          } catch (error) {
            notify(error.message);
            save.disabled = false;
          }
        });
        panel.append(form);
        const history = el("section", "service-history");
        history.append(el("h3", "", "Historial del expediente"));
        for (const event of data.history) {
          const row = el("article", "service-history-item");
          const transition = event.previous_status
            ? (labels[event.previous_status] || event.previous_status) + " → " + (labels[event.new_status] || event.new_status)
            : (labels[event.new_status] || event.new_status);
          row.append(el("strong", "", transition),
            el("p", "", event.note || "Cambio de estado"),
            el("small", "", new Date(event.created_at).toLocaleString("es")));
          if (event.changed_by_name) row.append(el("small", "hint", "Registrado por " + event.changed_by_name));
          history.append(row);
        }
        panel.append(history);
        root.append(panel);
      } catch (error) { notify(error.message); }
    }

    newButton.addEventListener("click", renderNewCase);
    refresh.addEventListener("click", load);
    status.addEventListener("change", load);
    let searchDelay;
    search.addEventListener("input", () => {
      clearTimeout(searchDelay);
      searchDelay = setTimeout(load, 250);
    });
    load();
  }
  window.GuasoVoltServiceCases = { render };
})();
