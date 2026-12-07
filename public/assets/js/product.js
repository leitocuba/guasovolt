const statusNode = document.querySelector("#product-detail-status");
const detailNode = document.querySelector("#product-detail");
const notFoundNode = document.querySelector("#product-not-found");
const slug = window.location.pathname.match(/^\/productos\/([a-z0-9-]{1,100})\/?$/i)?.[1];

function addText(parent, tag, className, value) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  node.textContent = value;
  parent.append(node);
  return node;
}

function setProductImage(image, product, index, mainImage, thumbnails) {
  mainImage.replaceChildren();
  const full = document.createElement("img");
  full.src = image.image_url;
  full.alt = image.alt_text || product.name;
  full.loading = index === 0 ? "eager" : "lazy";
  full.decoding = "async";
  mainImage.append(full);

  thumbnails.querySelectorAll("button").forEach((button, buttonIndex) => {
    button.setAttribute("aria-pressed", String(buttonIndex === index));
  });
}

function renderProduct(product) {
  document.title = product.name + " | GuasoVolt";
  const description = product.short_description || product.description || "Consulta directamente con GuasoVolt para recibir más información.";
  document.querySelector('meta[name="description"]').content = description.slice(0, 155);
  document.querySelector('meta[property="og:title"]').content = product.name + " | GuasoVolt";
  document.querySelector('meta[property="og:description"]').content = description.slice(0, 200);
  document.querySelector("#breadcrumb-product").textContent = product.name;
  document.querySelector("#product-category").textContent = product.category_name || "CATÁLOGO GUASOVOLT";
  document.querySelector("#product-name").textContent = product.name;
  document.querySelector("#product-short-description").textContent = product.short_description || "";
  document.querySelector("#product-description").textContent = product.description || product.short_description || "Para más detalles, consulta directamente con el taller.";
  document.querySelector("#product-availability").textContent = ({
    available: "Disponible",
    out_of_stock: "Agotado",
    consult: "Consultar disponibilidad"
  })[product.availability] || "Consultar disponibilidad";
  document.querySelector("#product-availability").classList.add("availability-" + (product.availability || "consult"));

  const pricesNode = document.querySelector("#product-prices");
  pricesNode.replaceChildren();
  if (Array.isArray(product.prices) && product.prices.length) {
    for (const price of product.prices) {
      if (price && ["CUP", "USD", "USDT"].includes(price.currency) && typeof price.amount === "string") {
        addText(pricesNode, "p", "product-detail-price", price.amount + " " + price.currency);
      }
    }
  } else {
    addText(pricesNode, "p", "product-price-consult", "Precio: consultar con el taller");
  }

  const whatsapp = document.querySelector("#product-whatsapp");
  whatsapp.href = "https://wa.me/5359795044?text=" + encodeURIComponent("Hola, quisiera consultar información sobre este producto: " + product.name);

  const mainImage = document.querySelector("#product-main-image");
  const thumbnails = document.querySelector("#product-thumbnails");
  mainImage.replaceChildren();
  thumbnails.replaceChildren();
  const images = Array.isArray(product.images)
    ? product.images.filter(image => image && typeof image.image_url === "string" && image.image_url.startsWith("/media/"))
    : [];

  if (images.length) {
    images.forEach((image, index) => {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "product-thumbnail";
      button.setAttribute("aria-label", "Ver imagen " + (index + 1));
      button.setAttribute("aria-pressed", String(index === 0));
      const thumbnail = document.createElement("img");
      thumbnail.src = image.image_url;
      thumbnail.alt = image.alt_text || product.name;
      thumbnail.loading = "lazy";
      button.append(thumbnail);
      button.addEventListener("click", () => setProductImage(image, product, index, mainImage, thumbnails));
      thumbnails.append(button);
      if (index === 0) setProductImage(image, product, index, mainImage, thumbnails);
    });
  } else {
    addText(mainImage, "div", "product-image-placeholder", "GUASOVOLT");
  }

  statusNode.hidden = true;
  detailNode.hidden = false;
}

async function loadProduct() {
  if (!slug) {
    statusNode.hidden = true;
    notFoundNode.hidden = false;
    return;
  }
  try {
    const response = await fetch("/api/products/" + encodeURIComponent(slug), {
      headers: { Accept: "application/json" },
      cache: "no-store"
    });
    if (response.status === 404) throw new Error("not-found");
    if (!response.ok) throw new Error("request-failed");
    const data = await response.json();
    if (!data || !data.product) throw new Error("not-found");
    renderProduct(data.product);
  } catch (error) {
    statusNode.hidden = true;
    notFoundNode.hidden = false;
    if (error.message !== "not-found") {
      notFoundNode.querySelector("p").textContent = "No fue posible cargar la información. Inténtalo de nuevo más tarde.";
    }
  }
}

const year = document.querySelector("#year");
if (year) year.textContent = String(new Date().getFullYear());
loadProduct();