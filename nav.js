// Navegacion comun a todas las ventanas de DocuMed: marca, pestañas de modulos, menu de cuenta,
// barra inferior en telefono, cambio Datos / Vista previa y avisos flotantes.

// DocuMed portatil (iPad): Safari pierde los archivos de un FormData cuando el pedido pasa por el service worker
// ("TypeError"). Con service worker, el formulario se arma aqui como bytes (multipart) y asi llega completo.
(() => {
  if (!("serviceWorker" in navigator) || typeof window.fetch !== "function") return;
  const fetchOriginal = window.fetch.bind(window);
  const comillas = (t) => String(t).replace(/"/g, "%22").replace(/[\r\n]/g, " ");
  window.fetch = async (recurso, opciones) => {
    if (!navigator.serviceWorker.controller || !opciones || !(opciones.body instanceof FormData)) {
      return fetchOriginal(recurso, opciones);
    }
    const limite = `----DocuMed${Math.random().toString(16).slice(2)}${Date.now().toString(16)}`;
    const codificar = new TextEncoder();
    const partes = [];
    for (const [nombre, valor] of opciones.body.entries()) {
      if (typeof valor === "string") {
        partes.push(codificar.encode(`--${limite}\r\nContent-Disposition: form-data; name="${comillas(nombre)}"\r\n\r\n${valor}\r\n`));
      } else {
        partes.push(codificar.encode(`--${limite}\r\nContent-Disposition: form-data; name="${comillas(nombre)}"; filename="${comillas(valor.name || "archivo")}"\r\nContent-Type: ${valor.type || "application/octet-stream"}\r\n\r\n`));
        partes.push(new Uint8Array(await valor.arrayBuffer()));
        partes.push(codificar.encode("\r\n"));
      }
    }
    partes.push(codificar.encode(`--${limite}--\r\n`));
    const cuerpo = new Uint8Array(partes.reduce((suma, p) => suma + p.length, 0));
    let desde = 0;
    for (const p of partes) { cuerpo.set(p, desde); desde += p.length; }
    const encabezados = new Headers(opciones.headers || {});
    encabezados.set("Content-Type", `multipart/form-data; boundary=${limite}`);
    return fetchOriginal(recurso, { ...opciones, body: cuerpo, headers: encabezados });
  };
})();

const MODULOS = [
  { href: "/", corto: "Informes", titulo: "Informes de aseguradoras", icono: '<path d="M7 3h7l5 5v13H7z"/><path d="M14 3v5h5M10 13h6M10 17h6"/>' },
  { href: "/indicaciones.html", corto: "Indicaciones", titulo: "Indicaciones médicas", icono: '<rect x="5" y="4" width="14" height="17" rx="2"/><path d="M9 4V3h6v1M9 10h6M9 14h6M9 18h3"/>' },
  { href: "/consentimiento.html", corto: "Consentimiento", titulo: "Consentimiento informado", icono: '<path d="M4 20h16"/><path d="M6 16.500l9.500-9.500 2.500 2.500-9.500 9.500-3.500 1z"/>' },
  { href: "/cotizacion.html", corto: "Cotización", titulo: "Cotizaciones", icono: '<circle cx="12" cy="12" r="9"/><path d="M15 9.500C14.400 8.600 13.300 8 12 8c-1.700 0-3 .9-3 2.100 0 3 6 1.500 6 4.300 0 1.200-1.300 2.100-3 2.100-1.400 0-2.600-.6-3.100-1.500M12 6v2M12 16.500V18"/>' },
  { href: "/bitacora.html", corto: "Bitácora", titulo: "Bitácora de tratamiento", icono: '<path d="M3 12h4l2-5 4 10 2-5h6"/>' },
  { href: "/inventario.html", corto: "Inventario", titulo: "Inventario y costos", icono: '<path d="M4 8l8-4 8 4v8l-8 4-8-4z"/><path d="M4 8l8 4 8-4M12 12v8"/>' },
  { href: "/resumen.html", corto: "Resumen", titulo: "Resumen clínico", icono: '<rect x="5" y="3" width="14" height="18" rx="2"/><path d="M9 8h6M9 12h6M9 16h4"/>' },
  { href: "/biblioteca.html", corto: "Biblioteca", titulo: "Biblioteca de pacientes", icono: '<path d="M5 4h4v16H5zM10 4h4v16h-4z"/><path d="M15.500 6l3.400-.9 3.100 14-3.400.9z"/>' },
  { href: "/respaldo.html", corto: "Respaldo", titulo: "Respaldo cifrado (Mac ↔ iPad)", icono: '<path d="M12 3v12M7 10l5 5 5-5"/><path d="M4 17v3h16v-3"/>' },
  { href: "/mantenimiento.html", corto: "Mantenimiento", titulo: "Mantenimiento y actualizaciones", icono: '<path d="M14.700 6.300a4 4 0 0 0-5.400 5.400L4 17l3 3 5.300-5.300a4 4 0 0 0 5.400-5.400l-2.400 2.400-2.300-.7-.7-2.300z"/>' },
  { href: "/usuarios.html", corto: "Usuarios", titulo: "Usuarios", icono: '<circle cx="9" cy="8" r="3.500"/><path d="M3 20c0-3.300 2.700-6 6-6s6 2.700 6 6"/><path d="M16 4.500a3.500 3.500 0 0 1 0 7M18 14c2 .8 3 3 3 6"/>' },
];

// Simbolo de DocuMed (el mismo de static/marca.svg), en linea para que el modo oscuro pueda aclararlo.
const MARCA_SVG = '<svg class="marca" viewBox="0 0 64 64" aria-hidden="true"><path class="marca-hoja" d="M15 5h22.5L54 21.5V51a8 8 0 0 1-8 8H15a8 8 0 0 1-8-8V13a8 8 0 0 1 8-8z"/><path class="marca-doblez" d="M37.5 5v11.5a5 5 0 0 0 5 5H54z"/><path class="marca-pulso" d="M14 39h8.5l4.2-9.5 6.3 17 5.2-12.5 2.8 5h8.5"/><circle class="marca-punto" cx="49.5" cy="39" r="2.6"/></svg>';

const ICONOS_MENU = {
  tema: '<path d="M20 14.500A8 8 0 0 1 9.500 4 8 8 0 1 0 20 14.500z"/>',
  sol: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.900 4.900l1.400 1.400M17.700 17.700l1.400 1.400M2 12h2M20 12h2M4.900 19.100l1.400-1.400M17.700 6.300l1.400-1.400"/>',
  limpiar: '<path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13"/>',
  sesion: '<path d="M15 4h4v16h-4M10 8l-4 4 4 4M6 12h10"/>',
  salir: '<path d="M12 3v9"/><path d="M6.300 6.300a8 8 0 1 0 11.400 0"/>',
};
const icono = (trazo) => `<svg viewBox="0 0 24 24" aria-hidden="true">${trazo}</svg>`;

(function navegacion() {
  const actual = location.pathname === "/index.html" ? "/" : location.pathname;
  const enlace = (modulo, contenido) => `<a href="${modulo.href}" title="${modulo.titulo}"${modulo.href === actual ? ' aria-current="page"' : ""}>${contenido}</a>`;

  // Marca: simbolo y nombre, con liga al inicio.
  document.querySelectorAll(".topbar .brand").forEach((marca) => {
    marca.innerHTML = `<a class="marca-liga" href="/" aria-label="DocuMed, inicio">${MARCA_SVG}<span class="marca-nombre">DocuMed</span></a>`;
  });

  // Pestañas: icono y nombre completo; el modulo actual lleva un indicador abajo. Si no caben, se deslizan
  // y sus orillas se desvanecen para indicar que hay mas.
  document.querySelectorAll(".modulos-nav").forEach((nav) => {
    nav.innerHTML = MODULOS.map((modulo) => enlace(modulo, `${icono(modulo.icono)}<span>${modulo.corto}</span>`)).join("");
    const orillas = () => {
      // Si los nombres no caben, solo iconos (el nombre aparece al pasar el cursor); el modulo actual conserva el suyo.
      nav.classList.remove("compacta");
      if (nav.scrollWidth > nav.clientWidth + 2) nav.classList.add("compacta");
      nav.classList.toggle("mas-izq", nav.scrollLeft > 2);
      nav.classList.toggle("mas-der", nav.scrollLeft + nav.clientWidth < nav.scrollWidth - 2);
    };
    nav.addEventListener("scroll", orillas, { passive: true });
    window.addEventListener("resize", orillas);
    const activo = nav.querySelector('[aria-current="page"]');
    if (activo) activo.scrollIntoView({ block: "nearest", inline: "center" });
    orillas();
    nav._orillas = orillas;
  });

  // Menu de cuenta: agrupa lo que no es del trabajo de la pagina (modo oscuro, limpiar datos, sesion, apagar).
  const acciones = document.querySelector(".topbar-actions");
  let menu = null;
  if (acciones) {
    const cuenta = document.createElement("div");
    cuenta.className = "cuenta";
    cuenta.innerHTML = `<button type="button" class="cuenta-boton" aria-haspopup="menu" aria-expanded="false" aria-label="Menú de cuenta"><span class="cuenta-iniciales">DM</span></button>
      <div class="cuenta-menu" role="menu" hidden>
        <div class="cuenta-quien"><b>DocuMed</b><span>Este equipo</span></div>
      </div>`;
    acciones.appendChild(cuenta);
    const boton = cuenta.querySelector(".cuenta-boton");
    menu = cuenta.querySelector(".cuenta-menu");
    const abrir = (si, conTeclado = false) => {
      boton.setAttribute("aria-expanded", String(si));
      if (si) {
        menu.hidden = false;
        requestAnimationFrame(() => menu.classList.add("abierto"));
        // Con teclado el foco pasa a la primera opcion; con el raton no (no debe aparecer el anillo de foco).
        const primero = menu.querySelector("button:not(.hidden)");
        if (primero && conTeclado) primero.focus({ preventScroll: true });
      } else {
        menu.classList.remove("abierto");
        menu.hidden = true;
      }
    };
    // event.detail es 0 cuando el boton se activa con Enter o Espacio.
    boton.addEventListener("click", (event) => abrir(menu.hidden, event.detail === 0));
    document.addEventListener("click", (event) => { if (!cuenta.contains(event.target) && !menu.hidden) abrir(false); });
    document.addEventListener("keydown", (event) => {
      if (event.key === "Escape" && !menu.hidden) { abrir(false); boton.focus(); }
    });
    // Al elegir una opcion el menu se cierra.
    menu.addEventListener("click", (event) => { if (event.target.closest(".cuenta-opcion")) abrir(false); });

    const opcion = (trazo, texto, extra = "") => {
      const item = document.createElement("button");
      item.type = "button";
      item.className = `cuenta-opcion ${extra}`.trim();
      item.setAttribute("role", "menuitem");
      item.innerHTML = `${icono(trazo)}<span>${texto}</span>`;
      menu.appendChild(item);
      return item;
    };

    if (typeof aplicarTema === "function") {
      const tema = opcion(ICONOS_MENU.tema, "Modo oscuro", "tema-boton");
      const rotular = () => {
        const oscuro = temaActual() === "oscuro";
        tema.innerHTML = `${icono(oscuro ? ICONOS_MENU.sol : ICONOS_MENU.tema)}<span>${oscuro ? "Modo claro" : "Modo oscuro"}</span>`;
        tema.setAttribute("aria-pressed", String(oscuro));
      };
      tema.addEventListener("click", () => { aplicarTema(temaActual() === "oscuro" ? "claro" : "oscuro", true); rotular(); });
      rotular();
    }
    // Botones propios de la pagina que van mejor en el menu: se mueven (conservan sus funciones).
    const limpiar = document.getElementById("clearData");
    if (limpiar) {
      limpiar.className = "cuenta-opcion";
      limpiar.setAttribute("role", "menuitem");
      limpiar.innerHTML = `${icono(ICONOS_MENU.limpiar)}<span>Limpiar datos de la pantalla</span>`;
      menu.appendChild(limpiar);
    }
    const salir = document.getElementById("exitApp");
    if (salir) {
      salir.classList.remove("exit-button");
      salir.classList.add("cuenta-opcion", "peligro");
      salir.setAttribute("role", "menuitem");
      salir.innerHTML = `${icono(ICONOS_MENU.salir)}<span>Apagar DocuMed</span>`;
      menu.appendChild(salir);
    }
  }

  // Con usuarios: cada quien ve solo las ventanas de su rol, su nombre y "Cerrar sesión"; apagar DocuMed solo lo
  // hace el administrador desde la Mac. Sin usuarios: "Cerrar sesión" en la tablet o el celular, como antes.
  fetch("/api/sesion").then((respuesta) => respuesta.json()).then((sesion) => {
    const usuario = sesion.usuario;
    // Sin usuarios, el mantenimiento solo se ve en la propia Mac.
    // DocuMed portatil (iPad) dice que ventanas trae; las demas no se muestran.
    const paginas = usuario ? usuario.paginas : sesion.paginas || MODULOS.map((modulo) => modulo.href)
      .filter((href) => href !== "/usuarios.html" && (href !== "/mantenimiento.html" || sesion.local));
    document.querySelectorAll(".modulos-nav a, .tabbar a").forEach((a) => {
      if (!paginas.includes(a.getAttribute("href"))) a.remove();
    });
    document.querySelectorAll(".modulos-nav").forEach((nav) => nav._orillas && nav._orillas());
    if (usuario) document.body.dataset.rol = usuario.rol;
    // En el iPad no hay servidor que apagar ni sesion que cerrar; los botones y ligas a ventanas que aun no estan en
    // DocuMed portatil se ocultan (data-pagina="/bitacora.html" o una liga a esa pagina).
    if (sesion.portatil) {
      // La clase "portatil" los mantiene ocultos aunque la pantalla los vuelva a mostrar despues.
      document.body.classList.add("portatil");
      document.querySelectorAll("[data-requiere-mac]").forEach((el) => el.classList.add("hidden"));
      document.querySelectorAll("[data-pagina], main a[href$='.html'], main a[href*='.html?']").forEach((el) => {
        const destino = el.dataset.pagina || new URL(el.getAttribute("href"), location.href).pathname;
        if (!paginas.includes(destino)) el.classList.add("hidden");
      });
      document.querySelectorAll("#exitApp").forEach((boton) => boton.classList.add("hidden"));
      return;
    }
    // "Salir" apaga DocuMed: sin usuarios, desde la Mac; con usuarios, solo el administrador en la Mac.
    const apaga = sesion.local && (!usuario || usuario.rol === "admin");
    if (!apaga) document.querySelectorAll("#exitApp").forEach((boton) => boton.classList.add("hidden"));
    if (!menu) return;
    if (usuario) {
      const iniciales = String(usuario.nombre || "").split(/\s+/).filter(Boolean).slice(0, 2).map((p) => p[0]).join("").toUpperCase() || "DM";
      document.querySelector(".cuenta-iniciales").textContent = iniciales;
      const quien = menu.querySelector(".cuenta-quien");
      quien.querySelector("b").textContent = usuario.nombre;
      quien.querySelector("span").textContent = usuario.rol_nombre;
    }
    if (sesion.local && !usuario) return;
    const cerrar = document.createElement("button");
    cerrar.type = "button";
    cerrar.className = "cuenta-opcion";
    cerrar.setAttribute("role", "menuitem");
    cerrar.innerHTML = `${icono(ICONOS_MENU.sesion)}<span>Cerrar sesión</span>`;
    cerrar.addEventListener("click", async () => {
      await fetch("/api/cerrar-sesion", { method: "POST" });
      location.replace("/entrar.html");
    });
    const apagar = menu.querySelector("#exitApp");
    menu.insertBefore(cerrar, apagar || null);
  }).catch(() => {});

  const barra = document.createElement("nav");
  barra.className = "tabbar";
  barra.setAttribute("aria-label", "Módulos");
  barra.innerHTML = MODULOS.map((modulo) => enlace(modulo, `${icono(modulo.icono)}<span>${modulo.corto}</span>`)).join("");
  document.body.appendChild(barra);

  // En tablet y telefono el formulario y la hoja no caben lado a lado: se elige cual ver.
  const modulo = document.querySelector(".modulo-layout");
  if (modulo) {
    const selector = document.createElement("div");
    selector.className = "vista-switch";
    selector.setAttribute("role", "tablist");
    selector.innerHTML = '<button type="button" role="tab" data-vista="datos">Datos</button><button type="button" role="tab" data-vista="hoja">Vista previa</button>';
    modulo.before(selector);
    const elegir = (vista) => {
      document.body.dataset.vista = vista;
      selector.querySelectorAll("button").forEach((boton) => boton.setAttribute("aria-selected", String(boton.dataset.vista === vista)));
      // La hoja calcula su escala con el ancho disponible, que cambia al mostrarse.
      window.dispatchEvent(new Event("resize"));
      window.scrollTo({ top: 0 });
    };
    selector.addEventListener("click", (event) => {
      const boton = event.target.closest("[data-vista]");
      if (boton) elegir(boton.dataset.vista);
    });
    elegir("datos");
  }

  // En tablet y telefono la hoja carta de la vista previa se encoge hasta caber a lo ancho (solo en pantalla:
  // al imprimir sale a su tamaño). Para ver un detalle se puede ampliar con los dedos.
  const marcoHoja = document.querySelector(".hoja-marco");
  if (marcoHoja && window.ResizeObserver) {
    const ajustar = () => {
      const hoja = marcoHoja.querySelector(".hoja");
      const libre = marcoHoja.clientWidth - 18;
      if (!hoja || libre <= 0) return;
      const ancho = parseFloat(getComputedStyle(hoja).width) || 816;
      marcoHoja.style.setProperty("--zoom-hoja", Math.min(1, libre / ancho).toFixed(4));
    };
    new ResizeObserver(ajustar).observe(marcoHoja);
    new MutationObserver(ajustar).observe(marcoHoja, { childList: true });
  }

  // La barra inferior se desliza: el modulo actual queda a la vista.
  const actualAbajo = document.querySelector('.tabbar [aria-current="page"]');
  if (actualAbajo) actualAbajo.scrollIntoView({ block: "nearest", inline: "center" });
})();

// Avisos flotantes. Cada modulo escribe su estado en #status (setStatus); aqui ese texto se vuelve un aviso que
// aparece abajo a la derecha y se retira solo: verde si algo salio bien, rojo si fallo, neutro si informa.
// El guardado automatico no interrumpe: queda como una nota discreta en el encabezado.
(function avisos() {
  const estado = document.getElementById("status");
  if (!estado) return;
  const pila = document.createElement("div");
  pila.className = "avisos";
  pila.setAttribute("role", "status");
  pila.setAttribute("aria-live", "polite");
  document.body.appendChild(pila);
  estado.setAttribute("aria-hidden", "true");
  estado.classList.add("estado-guardado");

  const TECNICO = /(is not|undefined|null\b|TypeError|ReferenceError|SyntaxError|NetworkError|Failed to fetch|Unexpected token|iterable|\[object|Traceback|Errno|status code)/i;
  const ERROR = /^(no se pud|no hay conexi|error|falló|fallo|falta|faltan|elige|escribe|selecciona|no se encontr|no corresponde|no es v|la hoja no|google rechaz|google respond|ese correo|esa hoja|no se imprimi)|no se pudo|inv[aá]lid/i;
  const EXITO = /(guardad|registrad|actualizad|generad|cread|copiad|enviad|compartid|tra[ií]d|importad|listo para|eliminad|borrad|quitad|abiert|recuperad|asignad|cargad)/i;

  function tipoDe(texto) {
    if (TECNICO.test(texto) || ERROR.test(texto)) return "error";
    if (EXITO.test(texto)) return "exito";
    return "info";
  }

  function avisar(texto) {
    const tecnico = TECNICO.test(texto);
    const tipo = tipoDe(texto);
    const aviso = document.createElement("div");
    aviso.className = `aviso aviso-${tipo}`;
    const mensaje = tecnico ? "Ocurrió un problema inesperado. Intenta de nuevo; si se repite, avisa a soporte." : texto;
    aviso.innerHTML = `<span class="aviso-punto" aria-hidden="true"></span><div class="aviso-cuerpo"><p></p>${tecnico ? '<details><summary>Detalle técnico</summary><code></code></details>' : ""}</div><button type="button" class="aviso-cerrar" aria-label="Cerrar aviso">×</button>`;
    aviso.querySelector("p").textContent = mensaje;
    if (tecnico) aviso.querySelector("code").textContent = texto;
    pila.appendChild(aviso);
    // Nunca mas de tres a la vez: el mas viejo se va.
    while (pila.children.length > 3) pila.firstElementChild.remove();
    let restante = tipo === "error" ? 9000 : 4500;
    let inicio = Date.now();
    let reloj = null;
    const quitar = () => {
      clearTimeout(reloj);
      aviso.classList.add("saliendo");
      setTimeout(() => aviso.remove(), 160);
    };
    const correr = () => { inicio = Date.now(); reloj = setTimeout(quitar, restante); };
    // Al pasar el cursor el aviso espera, para que se alcance a leer.
    aviso.addEventListener("mouseenter", () => { clearTimeout(reloj); restante -= Date.now() - inicio; });
    aviso.addEventListener("mouseleave", correr);
    aviso.querySelector(".aviso-cerrar").addEventListener("click", quitar);
    correr();
  }

  let ultimo = estado.textContent.trim();
  new MutationObserver(() => {
    const texto = estado.textContent.trim();
    if (!texto || texto === ultimo) return;
    ultimo = texto;
    estado.title = texto;
    const silencioso = /^(listo|guardado autom[aá]tico)/i.test(texto);
    estado.classList.toggle("visible", /^guardado autom/i.test(texto));
    if (!silencioso) avisar(texto);
  }).observe(estado, { childList: true, characterData: true, subtree: true });
})();

// Campos de archivo: en lugar del control del navegador ("Seleccionar archivo / Sin archivos seleccionados"),
// una zona para tocar o soltar el archivo que muestra su nombre y permite quitarlo. El <input> sigue siendo el
// mismo (los modulos leen sus archivos y escuchan su "change" igual que antes).
(function camposDeArchivo() {
  document.querySelectorAll('input[type="file"]').forEach((input) => {
    // Los botones-etiqueta que ya existen (p. ej. "Subir hoja llena") se quedan como estan.
    if (input.closest(".file-button") || input.closest(".dropzone") || input.dataset.sinZona !== undefined) return;
    const zona = document.createElement("label");
    zona.className = "zona-archivo";
    const tipos = (input.accept || "").includes("pdf") && (input.accept || "").includes("docx") ? "Word o PDF"
      : (input.accept || "").includes("pdf") ? "PDF" : (input.accept || "").includes("image") ? "Imagen" : "Archivo";
    zona.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 16V4M7 9l5-5 5 5"/><path d="M4 16v3a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-3"/></svg>
      <span class="zona-texto"><b>Elegir archivo</b><span>o suéltalo aquí · ${tipos}</span></span>
      <button type="button" class="zona-quitar hidden" aria-label="Quitar archivo">Quitar</button>`;
    input.before(zona);
    zona.prepend(input);
    input.classList.add("archivo-oculto");
    const texto = zona.querySelector(".zona-texto");
    const quitar = zona.querySelector(".zona-quitar");
    const pintar = () => {
      const archivos = [...(input.files || [])];
      zona.classList.toggle("con-archivo", archivos.length > 0);
      quitar.classList.toggle("hidden", archivos.length === 0);
      texto.innerHTML = archivos.length
        ? `<b></b><span>${archivos.length > 1 ? `${archivos.length} archivos` : "Listo para usar"}</span>`
        : `<b>Elegir archivo</b><span>o suéltalo aquí · ${tipos}</span>`;
      if (archivos.length) texto.querySelector("b").textContent = archivos.map((a) => a.name).join(", ");
    };
    input.addEventListener("change", pintar);
    // Si un modulo vacia el campo por codigo (sin avisar con "change"), la zona tambien se vacia.
    let mostrados = -1;
    setInterval(() => { const n = (input.files || []).length; if (n !== mostrados) { mostrados = n; pintar(); } }, 800);
    quitar.addEventListener("click", (event) => {
      event.preventDefault();
      input.value = "";
      input.dispatchEvent(new Event("change", { bubbles: true }));
    });
    zona.addEventListener("dragover", (event) => { event.preventDefault(); zona.classList.add("encima"); });
    zona.addEventListener("dragleave", () => zona.classList.remove("encima"));
    zona.addEventListener("drop", (event) => {
      event.preventDefault();
      zona.classList.remove("encima");
      if (!event.dataTransfer || !event.dataTransfer.files.length) return;
      const datos = new DataTransfer();
      [...event.dataTransfer.files].slice(0, input.multiple ? undefined : 1).forEach((archivo) => datos.items.add(archivo));
      input.files = datos.files;
      input.dispatchEvent(new Event("change", { bubbles: true }));
    });
    pintar();
  });
})();

// Ayudas largas: se muestran en dos renglones con "Ver más" para leerlas completas. Solo las fijas (sin id):
// las que cambian con el trabajo (avisos de firma, estados) se quedan completas.
(function ayudasBreves() {
  document.querySelectorAll(".panel p.hint:not([id])").forEach((ayuda) => {
    if (ayuda.textContent.trim().length < 150 || ayuda.closest(".hidden")) return;
    ayuda.classList.add("ayuda-breve");
    const mas = document.createElement("button");
    mas.type = "button";
    mas.className = "ayuda-mas";
    mas.textContent = "Ver más";
    mas.setAttribute("aria-expanded", "false");
    mas.addEventListener("click", () => {
      const abierta = ayuda.classList.toggle("ayuda-abierta");
      mas.textContent = abierta ? "Ver menos" : "Ver más";
      mas.setAttribute("aria-expanded", String(abierta));
    });
    ayuda.after(mas);
  });
})();


// Indicador de carga: una pastilla discreta con un aro que gira mientras la pagina espera datos o resultados
// del servidor. No bloquea nada ni agrega espera: solo aparece si la peticion tarda mas de RETRASO (las rapidas
// no parpadean) y, ya visible, dura un minimo breve para no destellar.
(function indicadorDeCarga() {
  const RETRASO = 280;
  const MINIMO = 380;
  const pastilla = document.createElement("div");
  pastilla.className = "cargando";
  pastilla.setAttribute("role", "status");
  pastilla.setAttribute("aria-live", "polite");
  pastilla.innerHTML = '<span class="cargando-aro" aria-hidden="true"></span><span class="cargando-texto"></span>';
  const texto = pastilla.querySelector(".cargando-texto");
  document.body.appendChild(pastilla);

  let pendientes = 0;
  let escritura = false;
  let mostrarEn = null;
  let visibleDesde = 0;
  let ocultarEn = null;

  // La pagina de Informes ya cubre sus tareas largas con su propia pantalla de "Procesando".
  const procesoPropio = () => {
    const capa = document.getElementById("processing");
    return Boolean(capa && !capa.classList.contains("hidden"));
  };

  function mostrar() {
    mostrarEn = null;
    if (!pendientes || procesoPropio()) return;
    texto.textContent = escritura ? "Procesando…" : "Cargando datos…";
    pastilla.classList.add("visible");
    visibleDesde = performance.now();
  }

  function ocultar() {
    ocultarEn = null;
    if (pendientes) return;
    pastilla.classList.remove("visible");
  }

  function empieza(metodo) {
    pendientes += 1;
    escritura = escritura || metodo !== "GET";
    clearTimeout(ocultarEn);
    ocultarEn = null;
    if (!pastilla.classList.contains("visible") && !mostrarEn) mostrarEn = setTimeout(mostrar, RETRASO);
  }

  function termina() {
    pendientes = Math.max(0, pendientes - 1);
    if (pendientes) return;
    escritura = false;
    clearTimeout(mostrarEn);
    mostrarEn = null;
    if (!pastilla.classList.contains("visible")) return;
    ocultarEn = setTimeout(ocultar, Math.max(0, MINIMO - (performance.now() - visibleDesde)));
  }

  const fetchOriginal = window.fetch;
  window.fetch = function (recurso, opciones = {}) {
    const url = new URL(recurso instanceof Request ? recurso.url : String(recurso), location.href);
    // Solo las peticiones de datos de DocuMed; cerrar sesion o apagar no necesitan indicador.
    if (url.origin !== location.origin || !url.pathname.startsWith("/api/") || /\/api\/(sesion|cerrar-sesion|shutdown)$/.test(url.pathname)) {
      return fetchOriginal.call(this, recurso, opciones);
    }
    empieza(String(opciones.method || (recurso instanceof Request ? recurso.method : "GET")).toUpperCase());
    return fetchOriginal.call(this, recurso, opciones).finally(termina);
  };
})();

// Bienvenida al entrar a DocuMed: solo en la primera pagina despues de iniciar sesion (entrar.html
// deja la marca). No hay porcentaje inventado: la cortina sube en cuanto la pagina termina de cargar
// y de traer sus datos, con un minimo breve para que no parpadee y un tope para no estorbar nunca.
(function bienvenida() {
  try {
    if (!sessionStorage.getItem("documed_bienvenida")) return;
    sessionStorage.removeItem("documed_bienvenida");
  } catch (error) {
    return;
  }
  const raiz = document.documentElement;
  const MINIMO = 650;
  const TOPE = 4000;
  const cortina = document.createElement("div");
  cortina.className = "bienvenida";
  cortina.setAttribute("role", "status");
  cortina.setAttribute("aria-live", "polite");
  cortina.innerHTML = `
    <div class="bienvenida-centro">
      <span class="bienvenida-logo">${MARCA_SVG}</span>
      <p class="bienvenida-marca">DocuMed</p>
      <p class="bienvenida-sub">Unidad Médica Oncológica</p>
    </div>
    <div class="bienvenida-pie">
      <span class="bienvenida-estado">Preparando tu espacio de trabajo…</span>
      <div class="bienvenida-pista" aria-hidden="true"><div></div></div>
    </div>`;
  document.body.appendChild(cortina);
  raiz.classList.remove("entrando");

  // Peticiones de datos de la pagina en curso: se espera a que terminen antes de abrir.
  let pendientes = 0;
  let cargada = document.readyState === "complete";
  let cerrada = false;
  const fetchOriginal = window.fetch;
  window.fetch = function (...args) {
    pendientes += 1;
    const quitar = () => { pendientes -= 1; revisar(); };
    return fetchOriginal.apply(this, args).finally(quitar);
  };

  function cerrar() {
    if (cerrada) return;
    cerrada = true;
    window.fetch = fetchOriginal;
    cortina.querySelector(".bienvenida-estado").textContent = "Listo";
    cortina.classList.add("abierta");
    const quitar = () => cortina.remove();
    cortina.addEventListener("transitionend", quitar, { once: true });
    setTimeout(quitar, 1200); // por si la transicion no ocurre
  }

  function revisar() {
    if (cerrada || !cargada || pendientes > 0) return;
    setTimeout(() => { if (pendientes === 0) cerrar(); }, Math.max(0, MINIMO - performance.now()));
  }

  window.addEventListener("load", () => { cargada = true; revisar(); }, { once: true });
  setTimeout(cerrar, TOPE);
  revisar();
})();

// Dictado por voz y transcripciones de Plaud en todos los campos de texto (static/dictado.js).
(function cargarDictado() {
  const script = document.createElement("script");
  script.src = "/dictado.js";
  script.defer = true;
  document.head.appendChild(script);
})();
