// DocuMed portatil: "servidor de bolsillo" que corre dentro del iPad (service worker). Responde las mismas rutas
// /api/... que el servidor de la Mac, pero guarda todo en el almacenamiento del navegador (IndexedDB) del iPad.
// Asi las pantallas de DocuMed funcionan igual, sin internet y sin otro equipo encendido.
// herramientas/portatil.py llena VERSION, PRECACHE y PAGINAS al armar la version portatil.

const VERSION = "ce046dee86f5";
const PRECACHE = ["/", "/biblioteca.css", "/biblioteca.js", "/bitacora.html", "/bitacora.js", "/bosque/bosque-verde.jpg", "/bosque/escarcha-amanecer.jpg", "/bosque/escarcha-sendero.jpg", "/bosque/pinar-panorama.jpg", "/bosque/pinos-contraluz.jpg", "/cie10.js", "/comun.js", "/consentimiento.html", "/consentimiento.js", "/cotizacion.js", "/dictado.js", "/estudio/base.webp", "/estudio/cuarto.webp", "/estudio/frente.webp", "/estudio/lomo-1.webp", "/estudio/lomo-2.webp", "/estudio/lomo-3.webp", "/estudio/lomo-4.webp", "/estudio/lomo-5.webp", "/estudio.js", "/fuentes/CARLITO-LICENCIA.txt", "/fuentes/INTER-LICENCIA.txt", "/fuentes/carlito-cursiva.ttf", "/fuentes/carlito-negrita-cursiva.ttf", "/fuentes/carlito-negrita.ttf", "/fuentes/carlito.ttf", "/fuentes/inter-variable-ext.woff2", "/fuentes/inter-variable.woff2", "/icono-180.png", "/icono-512.png", "/index.html", "/indicaciones.html", "/indicaciones.js", "/inventario.js", "/logo.png", "/manifest.json", "/marca.svg", "/membrete/consent_pie_angeles.png", "/membrete/consent_pie_umo.png", "/membrete/logo_derecho.png", "/membrete/logo_izquierdo.jpeg", "/membrete/logo_pie.png", "/membrete/umo_figura_abajo.png", "/membrete/umo_figura_arriba.png", "/membrete/umo_logo.jpg", "/modulos.css", "/nav.js", "/registrar-sw.js", "/respaldo.html", "/respaldo.js", "/resumen.js", "/styles.css", "/tema.css", "/tema.js"];
const PAGINAS = ["/indicaciones.html", "/bitacora.html", "/consentimiento.html", "/respaldo.html"];
const CACHE = `documed-${VERSION}`;
const TABLAS = ["doctors", "patients", "indicaciones", "esquemas", "enfermeros", "bitacoras", "consentimientos",
  "informes", "cotizaciones", "precios", "resumenes"];
// Documentos de un paciente: al guardar estos, el paciente se actualiza en el registro (como sync_patient en la Mac).
const SINCRONIZAN_PACIENTE = ["indicaciones", "bitacoras", "consentimientos"];

/* ---------- Instalacion y archivos de la app (funcionan sin internet) ---------- */

self.addEventListener("install", (evento) => {
  evento.waitUntil(caches.open(CACHE).then((cache) => cache.addAll(PRECACHE)).then(() => self.skipWaiting()));
});

self.addEventListener("activate", (evento) => {
  evento.waitUntil((async () => {
    for (const nombre of await caches.keys()) if (nombre.startsWith("documed-") && nombre !== CACHE) await caches.delete(nombre);
    await self.clients.claim();
  })());
});

self.addEventListener("fetch", (evento) => {
  const url = new URL(evento.request.url);
  if (url.origin !== location.origin) return;
  if (url.pathname.startsWith("/api/")) return evento.respondWith(api(evento.request, url));
  if (url.pathname.startsWith("/files/signatures/")) return evento.respondWith(archivo(decodeURIComponent(url.pathname.split("/").pop())));
  evento.respondWith((async () => {
    const guardado = await caches.match(evento.request, { ignoreSearch: true });
    if (guardado) return guardado;
    try {
      return await fetch(evento.request);
    } catch (_) {
      return new Response("Sin conexión y este archivo no está guardado en el iPad.", { status: 504 });
    }
  })());
});

/* ---------- Base de datos del iPad ---------- */

let baseAbierta = null;
function base() {
  if (baseAbierta) return baseAbierta;
  baseAbierta = new Promise((resolver, rechazar) => {
    const pedido = indexedDB.open("documed", 1);
    pedido.onupgradeneeded = () => {
      const db = pedido.result;
      for (const tabla of TABLAS) if (!db.objectStoreNames.contains(tabla)) db.createObjectStore(tabla, { keyPath: "id" });
      if (!db.objectStoreNames.contains("archivos")) db.createObjectStore("archivos", { keyPath: "nombre" });
    };
    pedido.onsuccess = () => resolver(pedido.result);
    pedido.onerror = () => rechazar(pedido.error);
  });
  return baseAbierta;
}

async function operacion(tabla, modo, hacer) {
  const db = await base();
  return new Promise((resolver, rechazar) => {
    const tx = db.transaction(tabla, modo);
    const resultado = hacer(tx.objectStore(tabla));
    tx.oncomplete = () => resolver(resultado && "result" in resultado ? resultado.result : resultado);
    tx.onerror = () => rechazar(tx.error);
  });
}

const leerTodo = (tabla) => operacion(tabla, "readonly", (s) => s.getAll());
const leer = (tabla, id) => operacion(tabla, "readonly", (s) => s.get(id));
const escribirFila = (tabla, fila) => operacion(tabla, "readwrite", (s) => s.put(fila));
const borrarFila = (tabla, id) => operacion(tabla, "readwrite", (s) => s.delete(id));

async function listar(tabla) {
  const filas = await leerTodo(tabla);
  return filas.sort((a, b) => String(b.updated_at).localeCompare(String(a.updated_at))).map((fila) => fila.data);
}

/* ---------- Igual que en la Mac (server.py) ---------- */

function identidad(texto) {
  return String(texto || "").normalize("NFKD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
}

function espacios(texto) {
  return String(texto == null ? "" : texto).replace(/\s+/g, " ").trim();
}

const ahora = () => new Date().toISOString().slice(0, 19);
const nuevoId = () => crypto.randomUUID().replace(/-/g, "");

function nombreMedico(d) {
  return identidad([d.doctor_first_names, d.doctor_last_name_father, d.doctor_last_name_mother].filter(Boolean).join(" "));
}

async function duplicado(tabla, data) {
  const filas = await listar(tabla);
  if (tabla === "doctors") {
    const nombre = nombreMedico(data);
    return nombre ? filas.find((d) => nombreMedico(d) === nombre) : null;
  }
  const nombre = identidad(data.patient_full_name);
  const nacimiento = identidad(data.patient_birth_date);
  if (!nombre) return null;
  return filas.find((p) => {
    if (data.doctor_id && p.doctor_id && p.doctor_id !== data.doctor_id) return false;
    const otro = identidad(p.patient_full_name);
    const otroNac = identidad(p.patient_birth_date);
    return otro === nombre && !(nacimiento && otroNac && nacimiento !== otroNac);
  }) || null;
}

async function guardar(tabla, data) {
  data = { ...data };
  if (!data.id && (tabla === "doctors" || tabla === "patients")) {
    // Alta nueva de alguien que ya existe: se actualiza ese registro en vez de duplicarlo.
    const previo = await duplicado(tabla, data);
    if (previo) data = { ...previo, ...Object.fromEntries(Object.entries(data).filter(([k, v]) => v && k !== "id")) };
  }
  data.id = data.id || nuevoId();
  const anterior = await leer(tabla, data.id);
  if (anterior && (tabla === "doctors" || tabla === "patients")) data = { ...anterior.data, ...data };
  const momento = ahora();
  await escribirFila(tabla, { id: data.id, created_at: anterior ? anterior.created_at : momento, updated_at: momento, data });
  return data;
}

// Lo capturado en un documento pasa al registro del paciente para que los demas modulos lo compartan.
async function sincronizarPaciente(data) {
  const nombre = espacios(data.patient_full_name);
  if (!nombre) return;
  const previo = await duplicado("patients", { patient_full_name: nombre, patient_birth_date: data.patient_birth_date, doctor_id: data.doctor_id }) || {};
  const paciente = previo.id ? { id: previo.id } : { patient_full_name: nombre };
  if (data.doctor_id && !previo.doctor_id) paciente.doctor_id = data.doctor_id;
  const recientes = [["patient_weight", "weight"], ["patient_height", "height"], ["ecog", "ecog"], ["stage", "stage"],
    ["allergies", "allergies"], ["comorbidities", "comorbidities"], ["patient_sex", "patient_sex"]];
  for (const [destino, origen] of recientes) if (espacios(data[origen])) paciente[destino] = espacios(data[origen]);
  for (const campo of ["diagnosis", "patient_birth_date"]) if (espacios(data[campo]) && !previo[campo]) paciente[campo] = espacios(data[campo]);
  if (Object.keys(paciente).length > 1 || !previo.id) await guardar("patients", paciente);
}

// Transcripcion de Plaud en texto (TXT, SRT, VTT, MD): sin numeros de bloque, horas ni rotulos de hablante.
function limpiarPlaud(crudo) {
  const tiempo = "\\[?\\(?\\d{1,2}:\\d{2}(?::\\d{2})?(?:[.,]\\d{1,3})?\\)?\\]?";
  const hablante = "(?:Speaker|Hablante|Orador|Interlocutor|Participante)\\s*\\d*";
  const parrafos = [];
  let actual = [];
  const cerrar = () => { if (actual.length) parrafos.push(actual.join(" ")); actual = []; };
  for (let linea of String(crudo).normalize("NFC").replace(/\r/g, "").split("\n")) {
    linea = linea.trim();
    if (linea.toUpperCase() === "WEBVTT" || /^\d+$/.test(linea)) continue;
    if (new RegExp(`^${tiempo}\\s*-->\\s*${tiempo}.*$`).test(linea)) continue;
    if (new RegExp(`^(?:(?:${hablante}|[A-ZÁÉÍÓÚÑ][\\wáéíóúñ.]*(?:\\s[A-ZÁÉÍÓÚÑ][\\wáéíóúñ.]*){0,2})\\s*:?\\s*)?${tiempo}\\s*:?$`).test(linea)
      || new RegExp(`^${hablante}\\s*:?$`, "i").test(linea)) { cerrar(); continue; }
    if (!linea) { cerrar(); continue; }
    linea = linea.replace(new RegExp(`^${tiempo}\\s*`), "").replace(new RegExp(`^${hablante}\\s*(?:${tiempo})?\\s*:\\s*`, "i"), "");
    if (linea) actual.push(linea);
  }
  cerrar();
  const unidos = [];
  for (const p of parrafos.map(espacios).filter(Boolean)) {
    if (unidos.length && !/[.?!:;)]$/.test(unidos[unidos.length - 1])) unidos[unidos.length - 1] += " " + p;
    else unidos.push(p);
  }
  return unidos.join("\n");
}

/* ---------- Rutas ---------- */

const json = (datos, estado = 200) => new Response(JSON.stringify(datos), { status: estado, headers: { "Content-Type": "application/json" } });
const noDisponible = () => json({ error: "Esta función todavía no está en DocuMed portátil (iPad). Úsala en la Mac." }, 501);

async function api(pedido, url) {
  try {
    const ruta = url.pathname;
    const tabla = ruta.slice(5);
    if (pedido.method === "GET") {
      if (ruta === "/api/sesion") {
        return json({ local: true, red: false, usuarios: false, portatil: true, version: VERSION, usuario: null, paginas: PAGINAS });
      }
      if (ruta === "/api/modo") return json({ usuarios: false });
      // La hoja de Google y la firma electronica usan la clave secreta del script de Google: solo desde la Mac.
      if (ruta === "/api/google/estado") return json({ configurado: false, editor: "", portatil: true });
      if (ruta === "/api/informes") return json({ items: await listar("informes"), sueltos: [] });
      if (TABLAS.includes(tabla)) return json({ items: await listar(tabla) });
      return noDisponible();
    }
    if (ruta === "/api/cerrar-sesion") return json({ ok: true });
    if (ruta === "/api/signatures") {
      const formulario = await pedido.formData();
      const imagen = formulario.get("signature");
      if (!imagen) return json({ error: "Falta imagen de firma" }, 400);
      const nombre = `firma_${nuevoId()}.png`;
      // La imagen se guarda tal cual (Blob) en el iPad.
      await operacion("archivos", "readwrite", (s) => s.put({ nombre, tipo: imagen.type || "image/png", datos: imagen }));
      return json({ ok: true, file: nombre, url: `/files/signatures/${nombre}` });
    }
    if (ruta === "/api/plaud/texto") {
      const formulario = await pedido.formData();
      const archivoPlaud = formulario.get("file");
      if (!archivoPlaud) return json({ error: "Elige el archivo que exportaste de Plaud." }, 400);
      if (!/\.(txt|md|srt|vtt)$/i.test(archivoPlaud.name || "")) {
        return json({ error: "En el iPad usa la transcripción de Plaud exportada como TXT o SRT." }, 400);
      }
      const texto = limpiarPlaud(await archivoPlaud.text());
      return texto ? json({ texto }) : json({ error: "El archivo de Plaud no trae texto." }, 400);
    }
    const datos = await pedido.json().catch(() => ({}));
    if (ruta === "/api/patients/delete") {
      const nombre = identidad(datos.name);
      if (!nombre) return json({ error: "Falta el nombre del paciente." }, 400);
      let borrados = 0;
      for (const t of ["patients", ...TABLAS.filter((x) => !["doctors", "patients", "esquemas", "precios", "enfermeros"].includes(x))]) {
        for (const fila of await leerTodo(t)) {
          if (identidad(fila.data.patient_full_name) === nombre) { await borrarFila(t, fila.id); borrados += 1; }
        }
      }
      return json({ ok: true, borrados });
    }
    if (ruta.endsWith("/delete") && TABLAS.includes(ruta.slice(5, -7))) {
      await borrarFila(ruta.slice(5, -7), String(datos.id || ""));
      return json({ ok: true });
    }
    if (TABLAS.includes(tabla)) {
      const item = await guardar(tabla, datos);
      if (SINCRONIZAN_PACIENTE.includes(tabla)) await sincronizarPaciente(item);
      return json({ item });
    }
    return noDisponible();
  } catch (error) {
    return json({ error: `Error en DocuMed portátil: ${error.message}` }, 500);
  }
}

async function archivo(nombre) {
  const fila = await operacion("archivos", "readonly", (s) => s.get(nombre));
  if (!fila) return new Response("", { status: 404 });
  return new Response(fila.datos, { headers: { "Content-Type": fila.tipo || "application/octet-stream" } });
}
