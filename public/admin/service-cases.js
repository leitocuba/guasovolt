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
  const priorities = {
    low: "Baja", normal: "Normal", high: "Alta", urgent: "Urgente"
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
    const techniciansButton = el("button", "secondary", "Gestionar técnicos");
    techniciansButton.type = "button";
    techniciansButton.addEventListener("click", () => {
      if (window.GuasoVoltTechnicians) {
        window.GuasoVoltTechnicians.render(root, csrfToken, notify, clearMessage, restoreListShell);
      } else notify("No se pudo cargar el directorio de técnicos.");
    });
    newButton.type = "button";
    const productsButton = el("button", "secondary", "Volver a productos");
    productsButton.type = "button";
    productsButton.addEventListener("click", backToProducts);
    actions.append(newButton, techniciansButton, productsButton);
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
    const priorityFilter = document.createElement("select");
    priorityFilter.setAttribute("aria-label", "Filtrar por prioridad");
    [["", "Todas las prioridades"], ...Object.entries(priorities)].forEach(([value, label]) => {
      const option = document.createElement("option");
      option.value = value; option.textContent = label; priorityFilter.append(option);
    });
    const technicianFilter = document.createElement("select");
    technicianFilter.setAttribute("aria-label", "Filtrar por técnico");
    const deadlineFilter = document.createElement("select");
    deadlineFilter.setAttribute("aria-label", "Filtrar por vencimiento");
    [
      ["", "Todas las fechas"], ["overdue", "Vencidos"], ["today", "Vencen hoy"],
      ["soon", "Próximos 3 días"], ["none", "Sin fecha"]
    ].forEach(([value, label]) => {
      const option = document.createElement("option");
      option.value = value; option.textContent = label; deadlineFilter.append(option);
    });
    const refresh = el("button", "secondary", "Actualizar");
    refresh.type = "button";
    toolbar.append(search, status, priorityFilter, technicianFilter, deadlineFilter, refresh);
    root.append(toolbar);

    const list = el("div", "service-case-list");
    root.append(list);
    function restoreListShell() {
      root.replaceChildren(header, toolbar, list);
      load();
    }

    let technicians = [];
    function localDateKey(date = new Date()) {
      return [date.getFullYear(), String(date.getMonth() + 1).padStart(2, "0"),
        String(date.getDate()).padStart(2, "0")].join("-");
    }
    function dueState(value, statusValue) {
      if (!value) return "none";
      if (["delivered", "cancelled"].includes(statusValue)) return "closed";
      const today = localDateKey();
      if (value < today) return "overdue";
      if (value === today) return "today";
      const limit = new Date();
      limit.setDate(limit.getDate() + 3);
      return value <= localDateKey(limit) ? "soon" : "future";
    }
    function formatDate(value) {
      if (!value) return "Sin fecha";
      if (/^\d{4}-\d{2}-\d{2}$/.test(value)) {
        return new Date(value + "T00:00:00").toLocaleDateString("es", { dateStyle: "medium" });
      }
      return new Date(value).toLocaleString("es", { dateStyle: "medium", timeStyle: "short" });
    }
    function dueLabel(value, statusValue) {
      const state = dueState(value, statusValue);
      if (state === "overdue") return "Vencido · " + formatDate(value);
      if (state === "today") return "Vence hoy";
      if (state === "soon") return "Próximo · " + formatDate(value);
      return value ? "Compromiso · " + formatDate(value) : "Sin fecha compromiso";
    }
    function populateTechnicianFilter() {
      technicianFilter.replaceChildren();
      const all = document.createElement("option");
      all.value = ""; all.textContent = "Todos los técnicos"; technicianFilter.append(all);
      technicians.filter(item => item.is_active).forEach(item => {
        const option = document.createElement("option");
        option.value = item.id; option.textContent = item.full_name; technicianFilter.append(option);
      });
      const unassigned = document.createElement("option");
      unassigned.value = "unassigned"; unassigned.textContent = "Sin asignar";
      technicianFilter.append(unassigned);
    }
    function ageLabel(value) {
      const days = Math.max(0, Math.floor((Date.now() - new Date(value).getTime()) / 86400000));
      return days === 0 ? "Hoy" : days === 1 ? "1 día abierto" : days + " días abierto";
    }
    function renderOverview(cases) {
      const openCases = cases.filter(item => !["delivered", "cancelled"].includes(item.status));
      const count = status => cases.filter(item => item.status === status).length;
      const overview = el("section", "service-overview");
      overview.setAttribute("aria-label", "Resumen de expedientes");
      [
        ["Activos", openCases.length, "total"],
        ["Solicitudes", count("requested"), "requested"],
        ["En diagnóstico", count("diagnosing"), "diagnosing"],
        ["Presupuesto", count("quote_pending"), "quote_pending"],
        ["Listos", count("ready"), "ready"]
      ].forEach(([label, value, key]) => {
        const tile = el("article", "service-metric metric-" + key);
        tile.append(el("span", "service-metric-label", label), el("strong", "service-metric-value", String(value)));
        overview.append(tile);
      });
      list.append(overview);
      const caption = el("div", "service-list-caption");
      caption.append(el("strong", "", "Expedientes"),
        el("span", "hint", cases.length + " expedientes cargados · máximo 200"));
      list.append(caption);
    }
    const quickTransitions = {
      requested: { status: "received", label: "Registrar recepción", note: "Equipo recibido físicamente en el taller.", confirm: "¿Confirmas que el equipo ya fue recibido físicamente en el taller?" },
      received: { status: "diagnosing", label: "Iniciar diagnóstico", note: "Se inicia la revisión técnica del equipo.", confirm: "¿Iniciar el diagnóstico técnico de este equipo?" },
      approved: { status: "in_progress", label: "Iniciar reparación", note: "Se inicia el trabajo de reparación autorizado.", confirm: "¿Confirmas que el cliente aprobó el presupuesto y que comienza la reparación?" },
      in_progress: { status: "ready", label: "Marcar listo", note: "Trabajo finalizado; equipo listo para entregar.", confirm: "¿Confirmas que el trabajo terminó y el equipo está listo para entregar?" },
      ready: { status: "delivered", label: "Registrar entrega", note: "Equipo entregado al cliente.", confirm: "¿Confirmas que el equipo fue entregado al cliente? Esta acción cierra el expediente." }
    };
    async function quickAdvance(item, button) {
      const action = quickTransitions[item.status];
      if (!action || !window.confirm(action.confirm)) return;
      button.disabled = true;
      try {
        const data = await api("/api/admin/service-cases/" + item.id, csrfToken);
        const current = data.service_case;
        await api("/api/admin/service-cases/" + item.id, csrfToken, {
          diagnosis: current.diagnosis || "",
          proposed_work: current.proposed_work || "",
          estimate_note: current.estimate_note || "",
          status: action.status,
          customer_approved: false,
          note: action.note
        }, "PATCH");
        notify("Expediente " + item.case_number + ": " + (labels[action.status] || action.status) + ".", "success");
        await load();
      } catch (error) {
        notify(error.message);
        button.disabled = false;
      }
    }
    async function load() {
      clearMessage();
      list.replaceChildren(el("p", "hint", "Cargando expedientes…"));
      try {
        const [data, technicianData] = await Promise.all([
          api("/api/admin/service-cases", csrfToken),
          api("/api/admin/technicians", csrfToken)
        ]);
        const allCases = data.cases || [];
        technicians = technicianData.technicians || [];
        const selectedTechnician = technicianFilter.value;
        populateTechnicianFilter();
        if ([...technicianFilter.options].some(option => option.value === selectedTechnician)) {
          technicianFilter.value = selectedTechnician;
        }
        list.replaceChildren();
        renderOverview(allCases);
        const term = search.value.trim().toLocaleLowerCase("es");
        const visibleCases = allCases.filter(item => {
          const matchesStatus = !status.value || item.status === status.value;
          const matchesPriority = !priorityFilter.value || (item.priority || "normal") === priorityFilter.value;
          const matchesTechnician = !technicianFilter.value ||
            (technicianFilter.value === "unassigned" ? !item.technician_id : item.technician_id === technicianFilter.value);
          const state = dueState(item.due_date, item.status);
          const matchesDeadline = !deadlineFilter.value ||
            (deadlineFilter.value === "none" ? state === "none" : deadlineFilter.value === "soon"
              ? state === "soon" : state === deadlineFilter.value);
          const haystack = [item.case_number, item.customer_name, item.phone, item.equipment_type,
            item.brand, item.model, item.technician_name, priorities[item.priority || "normal"]]
            .filter(Boolean).join(" ").toLocaleLowerCase("es");
          return matchesStatus && matchesPriority && matchesTechnician && matchesDeadline &&
            (!term || haystack.includes(term));
        });
        const caption = list.querySelector(".service-list-caption span");
        if (caption) caption.textContent = allCases.length + " expedientes cargados · " + visibleCases.length + " visibles";
        if (!visibleCases.length) {
          list.append(el("div", "empty-state", "No hay reparaciones que coincidan con la búsqueda."));
          return;
        }
        for (const item of visibleCases) {
          const card = el("article", "service-case-item");
          const info = el("div", "service-case-info");
          const identity = el("div", "service-case-identity");
          identity.append(el("strong", "", item.case_number),
            el("span", "service-status status-" + item.status, labels[item.status] || item.status));
          info.append(identity, el("h3", "", item.customer_name),
            el("p", "service-equipment", [item.equipment_type, item.brand, item.model].filter(Boolean).join(" · ")),
            el("p", "service-contact", item.phone));
          const meta = el("div", "service-case-meta");
          meta.append(el("span", "service-priority priority-" + (item.priority || "normal"),
              "Prioridad: " + (priorities[item.priority || "normal"] || "Normal")),
            el("span", "", "Técnico: " + (item.technician_name || "Sin asignar")),
            el("span", "service-deadline deadline-" + dueState(item.due_date, item.status), dueLabel(item.due_date, item.status)),
            el("span", "", "Abierto: " + formatDate(item.created_at)),
            el("span", "", "Actualizado: " + formatDate(item.updated_at)),
            el("span", "service-age", ageLabel(item.created_at)));
          info.append(meta);
          const open = el("button", "", "Gestionar expediente");
          open.type = "button";
          open.addEventListener("click", () => detail(item.id));
          const side = el("div", "service-case-side");
          side.append(open);
          const quick = quickTransitions[item.status];
          if (quick) {
            const advance = el("button", "secondary service-quick-action", quick.label);
            advance.type = "button";
            advance.addEventListener("click", () => quickAdvance(item, advance));
            side.append(advance);
          }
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
      cancel.addEventListener("click", restoreListShell);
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
        const technicianData = await api("/api/admin/technicians", csrfToken);
        technicians = technicianData.technicians || [];
        const panel = el("section", "service-case-detail");
        const top = el("div", "service-detail-heading");
        const caseTitle = el("div", "service-detail-identity");
        caseTitle.append(el("span", "service-status status-" + item.status, labels[item.status] || item.status),
          el("h3", "", item.case_number),
          el("p", "service-customer", item.customer_name),
          el("p", "hint", item.phone),
          el("p", "hint", [item.equipment_type, item.brand, item.model, item.serial_number].filter(Boolean).join(" · ")));
        top.append(caseTitle);
        const back = el("button", "secondary", "Volver a la lista");
        back.type = "button";
        back.addEventListener("click", restoreListShell);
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
        form.append(el("h3", "", "Organización del trabajo"));
        selectField(form, "Prioridad de atención", "priority",
          Object.entries(priorities).map(([value, label]) => ({ value, label })),
          item.priority || "normal");
        const technicianOptions = [{ value: "", label: "Sin asignar" },
          ...technicians.filter(person => person.is_active).map(person => ({
            value: person.id, label: person.full_name + (person.specialty ? " · " + person.specialty : "")
          }))];
        if (item.technician_id && !technicianOptions.some(option => option.value === item.technician_id)) {
          technicianOptions.push({ value: item.technician_id,
            label: (item.technician_name || "Técnico inactivo") + " (asignación actual)" });
        }
        selectField(form, "Técnico responsable", "technician_id", technicianOptions, item.technician_id || "");
        field(form, "Fecha compromiso de finalización", "due_date", "date", item.due_date || "");
        form.append(el("p", "service-field-help",
          "La fecha compromiso es una referencia operativa interna. Los avisos de vencimiento se calculan según la fecha local del navegador."));
        const allowed = [item.status, ...(transitions[item.status] || [])];
        const statusSelect = selectField(form, "Siguiente estado permitido", "status",
          allowed.map(value => ({ value, label: value === item.status ? "Mantener: " + labels[value] : "Avanzar a: " + labels[value] })), item.status);
        const statusHelp = el("p", "service-field-help",
          item.status === "requested"
            ? "Solicitud web pendiente de recepción física. Al recibir el equipo, registra su entrada para continuar."
            : "Solo se muestran los siguientes pasos válidos para este expediente. La aprobación del presupuesto requiere confirmación del cliente.");
        form.insertBefore(statusHelp, statusSelect.parentElement.nextSibling);
        let approvalLabel = null;
        if (allowed.includes("approved") && item.status !== "approved") {
          approvalLabel = el("label", "service-approval");
          const checkbox = document.createElement("input");
          checkbox.type = "checkbox";
          checkbox.name = "customer_approved";
          approvalLabel.append(checkbox, document.createTextNode(" Confirmo que el cliente aprobó el presupuesto"));
          checkbox.addEventListener("change", () => {
            if (checkbox.checked) {
              statusSelect.value = "approved";
            } else if (statusSelect.value === "approved") {
              statusSelect.value = item.status;
            }
          });
          form.append(approvalLabel);
        }
        field(form, "Nota para el historial (opcional)", "note", "textarea", "", false, 1000);
        const buttons = el("div", "form-actions");
        const save = el("button", "", "Guardar cambios del expediente");
        save.type = "submit";
        buttons.append(save);
        form.append(buttons);
        form.addEventListener("submit", async event => {
          event.preventDefault();
          save.disabled = true;
          const payload = Object.fromEntries(new FormData(form).entries());
          payload.customer_approved = Boolean(form.querySelector('[name="customer_approved"]')?.checked);
          if (payload.customer_approved) payload.status = "approved";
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
        history.append(el("h3", "", "Registro de actividad"),
          el("p", "hint", "Los cambios de estado y las notas quedan registrados cronológicamente."));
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
    priorityFilter.addEventListener("change", load);
    technicianFilter.addEventListener("change", load);
    deadlineFilter.addEventListener("change", load);
    let searchDelay;
    search.addEventListener("input", () => {
      clearTimeout(searchDelay);
      searchDelay = setTimeout(load, 250);
    });
    load();
  }
  window.GuasoVoltServiceCases = { render };
})();
