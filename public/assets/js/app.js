const menuButton = document.querySelector(".menu-toggle");
const navigation = document.querySelector("#main-nav");

if (menuButton && navigation) {
  menuButton.addEventListener("click", () => {
    const isOpen = menuButton.getAttribute("aria-expanded") === "true";
    menuButton.setAttribute("aria-expanded", String(!isOpen));
    navigation.classList.toggle("is-open", !isOpen);
    menuButton.setAttribute("aria-label", isOpen ? "Abrir menú" : "Cerrar menú");
  });

  navigation.querySelectorAll("a").forEach((link) => {
    link.addEventListener("click", () => {
      menuButton.setAttribute("aria-expanded", "false");
      menuButton.setAttribute("aria-label", "Abrir menú");
      navigation.classList.remove("is-open");
    });
  });
}

const year = document.querySelector("#year");
if (year) year.textContent = String(new Date().getFullYear());

const productList = document.querySelector("#product-list");
const catalogStatus = document.querySelector("#catalog-status");
const heroVisual = document.querySelector("#hero-visual");

function addProductText(parent, tagName, className, value) {
  const element = document.createElement(tagName);
  if (className) element.className = className;
  element.textContent = value;
  parent.append(element);
  return element;
}

function renderHeroProduct(products) {
  if (!heroVisual || !Array.isArray(products)) return;
  const featured = products.find(product =>
    product && (product.is_featured === 1 || product.is_featured === true) &&
    Array.isArray(product.images) && product.images.some(image =>
      image && typeof image.image_url === "string" && image.image_url.startsWith("/media/")
    )
  );
  const withImage = featured || products.find(product =>
    product && Array.isArray(product.images) && product.images.some(image =>
      image && typeof image.image_url === "string" && image.image_url.startsWith("/media/")
    )
  );
  if (!withImage) return;

  const primaryImage = withImage.images.find(image =>
    image && typeof image.image_url === "string" && image.image_url.startsWith("/media/")
  );
  if (!primaryImage) return;

  const image = document.createElement("img");
  image.className = "hero-product-image";
  image.src = primaryImage.image_url;
  image.alt = typeof primaryImage.alt_text === "string" && primaryImage.alt_text
    ? primaryImage.alt_text
    : withImage.name || "Producto destacado de GuasoVolt";
  image.loading = "eager";
  image.decoding = "async";
  image.addEventListener("error", () => image.remove(), { once: true });
  heroVisual.append(image);
  heroVisual.classList.add("has-product");
}

function renderPublicProducts(products) {
  productList.replaceChildren();

  if (products.length === 0) {
    addProductText(productList, "p", "product-empty",
      "En este momento no hay productos publicados. Puedes contactar con el taller para consultar disponibilidad.");
    catalogStatus.textContent = "Catálogo actualizado.";
    return;
  }

  for (const product of products) {
    if (!product || typeof product.name !== "string" || typeof product.category_name !== "string" ||
        typeof product.slug !== "string" || !/^[a-z0-9-]{1,100}$/i.test(product.slug)) continue;

    const card = document.createElement("article");
    card.className = "product-card";
    const detailLink = document.createElement("a");
    detailLink.className = "product-card-link";
    detailLink.href = "/productos/" + encodeURIComponent(product.slug);
    detailLink.setAttribute("aria-label", "Ver detalles de " + product.name);

    const primaryImage = Array.isArray(product.images) ? product.images[0] : null;
    if (primaryImage && typeof primaryImage.image_url === "string" &&
        primaryImage.image_url.startsWith("/media/")) {
      const image = document.createElement("img");
      image.className = "product-card-image";
      image.src = primaryImage.image_url;
      image.alt = typeof primaryImage.alt_text === "string" && primaryImage.alt_text
        ? primaryImage.alt_text : product.name;
      image.loading = "lazy";
      image.decoding = "async";
      detailLink.append(image);
    }

    const meta = document.createElement("div");
    meta.className = "product-card-meta";
    addProductText(meta, "span", "product-category", product.category_name);
    if (product.is_featured === 1 || product.is_featured === true) {
      addProductText(meta, "span", "product-featured", "Destacado");
    }
    detailLink.append(meta);
    addProductText(detailLink, "h4", "product-name", product.name);

    const description = typeof product.short_description === "string" && product.short_description.trim()
      ? product.short_description.trim()
      : typeof product.description === "string" ? product.description.trim() : "";
    if (description) addProductText(detailLink, "p", "product-description", description);

    const prices = Array.isArray(product.prices) ? product.prices : [];
    if (prices.length) {
      const priceList = document.createElement("div");
      priceList.className = "product-prices";
      for (const price of prices) {
        if (!price || !["CUP", "USD", "USDT"].includes(price.currency) ||
            typeof price.amount !== "string") continue;
        addProductText(priceList, "p", "product-price", price.amount + " " + price.currency);
      }
      if (priceList.children.length) detailLink.append(priceList);
    }

    const availabilityLabels = {
      available: "Disponible",
      out_of_stock: "Agotado",
      consult: "Consultar disponibilidad"
    };
    addProductText(detailLink, "span",
      "product-availability availability-" + (product.availability || "consult"),
      availabilityLabels[product.availability] || availabilityLabels.consult);

    const action = addProductText(detailLink, "span", "button button-primary product-inquiry", "Ver detalles del producto");
    action.setAttribute("aria-hidden", "true");
    card.append(detailLink);
    productList.append(card);
  }

  const visibleCount = productList.children.length;
  catalogStatus.textContent = visibleCount === 1 ? "1 producto publicado." : visibleCount + " productos publicados.";
  if (visibleCount === 0) {
    addProductText(productList, "p", "product-empty",
      "No se pudieron mostrar los productos. Contacta con el taller para recibir información.");
  }
}
async function loadPublicProducts() {
  if (!productList || !catalogStatus) return;

  try {
    const response = await fetch("/api/products", {
      method: "GET",
      headers: { "Accept": "application/json" },
      cache: "no-store"
    });

    if (!response.ok) throw new Error("Catalog request failed");

    const data = await response.json();
    if (!data || !Array.isArray(data.products)) {
      throw new Error("Invalid catalog response");
    }

    renderHeroProduct(data.products);
    renderPublicProducts(data.products);
  } catch {
    catalogStatus.textContent = "No fue posible cargar el catálogo en este momento.";
    productList.replaceChildren();
    addProductText(
      productList,
      "p",
      "product-empty",
      "Inténtalo de nuevo más tarde o contacta directamente con el taller."
    );
  }
}

loadPublicProducts();

// Solicitud pública de reparación: no registra la recepción física del equipo.
const repairForm = document.querySelector("#repair-request-form");
const repairStatus = document.querySelector("#repair-request-status");
if (repairForm && repairStatus) {
  repairForm.addEventListener("submit", async event => {
    event.preventDefault();
    repairStatus.textContent = "Enviando solicitud…";
    repairStatus.className = "repair-request-status";
    const submit = repairForm.querySelector('button[type="submit"]');
    submit.disabled = true;
    const values = Object.fromEntries(new FormData(repairForm).entries());
    values.consent = repairForm.querySelector('[name="consent"]').checked;
    try {
      const response = await fetch("/api/service-requests", {
        method: "POST",
        credentials: "same-origin",
        cache: "no-store",
        headers: { "content-type": "application/json", "Accept": "application/json" },
        body: JSON.stringify(values)
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(result.error || "No se pudo enviar la solicitud.");
      repairForm.reset();
      repairStatus.textContent = "Solicitud recibida. Tu número de expediente es " + result.case_number + ". Guarda este número y contacta con GuasoVolt para coordinar la entrega del equipo. " + result.message;
      repairStatus.classList.add("is-success");
    } catch (error) {
      repairStatus.textContent = error.message;
      repairStatus.classList.add("is-error");
    } finally {
      submit.disabled = false;
    }
  });
}
