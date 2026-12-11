// DocuMed portatil: "servidor de bolsillo" que corre dentro del iPad (service worker). Responde las mismas rutas
// /api/... que el servidor de la Mac, pero guarda todo en el almacenamiento del navegador (IndexedDB) del iPad.
// Asi las pantallas de DocuMed funcionan igual, sin internet y sin otro equipo encendido.
// herramientas/portatil.py llena VERSION, PRECACHE y PAGINAS al armar la version portatil.

const VERSION = "9647f3db28fe";
const PRECACHE = ["/", "/app.js", "/biblioteca.css", "/biblioteca.html", "/biblioteca.js", "/bitacora.html", "/bitacora.js", "/bosque/bosque-verde.jpg", "/bosque/escarcha-amanecer.jpg", "/bosque/escarcha-sendero.jpg", "/bosque/pinar-panorama.jpg", "/bosque/pinos-contraluz.jpg", "/cie10.js", "/comun.js", "/consentimiento.html", "/consentimiento.js", "/cotizacion.js", "/dictado.js", "/estudio/base.webp", "/estudio/cuarto.webp", "/estudio/frente.webp", "/estudio/lomo-1.webp", "/estudio/lomo-2.webp", "/estudio/lomo-3.webp", "/estudio/lomo-4.webp", "/estudio/lomo-5.webp", "/estudio.js", "/fuentes/CARLITO-LICENCIA.txt", "/fuentes/INTER-LICENCIA.txt", "/fuentes/carlito-cursiva.ttf", "/fuentes/carlito-negrita-cursiva.ttf", "/fuentes/carlito-negrita.ttf", "/fuentes/carlito.ttf", "/fuentes/inter-variable-ext.woff2", "/fuentes/inter-variable.woff2", "/icono-180.png", "/icono-512.png", "/indicaciones.html", "/indicaciones.js", "/informes-motor.js", "/inventario.js", "/logo.png", "/manifest.json", "/marca.svg", "/membrete/consent_pie_angeles.png", "/membrete/consent_pie_umo.png", "/membrete/logo_derecho.png", "/membrete/logo_izquierdo.jpeg", "/membrete/logo_pie.png", "/membrete/umo_figura_abajo.png", "/membrete/umo_figura_arriba.png", "/membrete/umo_logo.jpg", "/modulos.css", "/nav.js", "/plantillas/atlas.json", "/plantillas/axa.json", "/plantillas/bx_plus.json", "/plantillas/gnp.json", "/plantillas/indice.json", "/plantillas/mapfre.json", "/plantillas/metlife.json", "/plantillas/pdf/ATLAS%20INF%20MEDICO%20FF284%2001-2022.pdf", "/plantillas/pdf/Axa%20Informe%20Medico.pdf", "/plantillas/pdf/BX%2B%20informe%20medico.pdf", "/plantillas/pdf/GNP%20Informe-Medico.pdf", "/plantillas/pdf/MAPFRE%20Informe%20Medico.pdf", "/plantillas/pdf/MetLife%20Informe%20Medico.pdf", "/plantillas/pdf/Plan%20Seguro%20Informe%20Medico.pdf", "/plantillas/pdf/Seguros%20Monterrey%20NYL%20Informe%20Medico.pdf", "/plantillas/plan_seguro.json", "/plantillas/seguros_monterrey.json", "/plantillas/sin_informe.json", "/registrar-sw.js", "/respaldo.html", "/respaldo.js", "/resumen.js", "/styles.css", "/tema.css", "/tema.js", "/vendor/pdf-lib.min.js"];
const PAGINAS = ["/", "/indicaciones.html", "/bitacora.html", "/consentimiento.html", "/biblioteca.html", "/respaldo.html"];
const CACHE = `documed-${VERSION}`;
// Informes de aseguradoras: lectura de la nota y llenado del PDF dentro del iPad.
importScripts("/vendor/pdf-lib.min.js", "/informes-motor.js");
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
  if (url.pathname.startsWith("/files/signatures/") || url.pathname.startsWith("/files/generated/")) {
    return evento.respondWith(archivo(decodeURIComponent(url.pathname.split("/").pop())));
  }
  // Consentimientos firmados y hojas llenas de bitacora que llegaron en un respaldo de la Mac.
  const carpeta = (url.pathname.match(/^\/files\/(consentimientos|bitacoras)\//) || [])[1];
  if (carpeta) return evento.respondWith(archivo(`${carpeta}/${decodeURIComponent(url.pathname.split("/").pop())}`));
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
const nuevoId = () => [...crypto.getRandomValues(new Uint8Array(16))].map((b) => b.toString(16).padStart(2, "0")).join("");

// Formularios con archivos (multipart) leidos aqui mismo: en el iPad, Safari falla a veces con request.formData()
// dentro del service worker. Devuelve un objeto con .get(nombre) como FormData (archivos como File).
async function leerFormulario(pedido) {
  const tipo = pedido.headers.get("Content-Type") || "";
  const limite = (tipo.match(/boundary=(?:"([^"]+)"|([^;]+))/i) || []).slice(1).find(Boolean);
  if (!limite) return pedido.formData();
  const bytes = new Uint8Array(await pedido.arrayBuffer());
  const separador = new TextEncoder().encode(`--${limite}`);
  const buscar = (desde) => {
    for (let i = desde; i <= bytes.length - separador.length; i += 1) {
      let igual = true;
      for (let j = 0; j < separador.length; j += 1) if (bytes[i + j] !== separador[j]) { igual = false; break; }
      if (igual) return i;
    }
    return -1;
  };
  const campos = new Map();
  const texto = new TextDecoder();
  let inicio = buscar(0);
  while (inicio >= 0) {
    const desde = inicio + separador.length;
    if (bytes[desde] === 45 && bytes[desde + 1] === 45) break; // "--" final
    const siguiente = buscar(desde);
    if (siguiente < 0) break;
    const parte = bytes.subarray(desde + 2, siguiente - 2); // sin CRLF inicial y final
    let fin = -1;
    for (let i = 0; i < parte.length - 3; i += 1) {
      if (parte[i] === 13 && parte[i + 1] === 10 && parte[i + 2] === 13 && parte[i + 3] === 10) { fin = i; break; }
    }
    if (fin >= 0) {
      const cabeza = texto.decode(parte.subarray(0, fin));
      const cuerpo = parte.slice(fin + 4);
      const nombre = (cabeza.match(/name="([^"]*)"/i) || [])[1];
      const archivo = cabeza.match(/filename="([^"]*)"/i);
      const tipoParte = (cabeza.match(/Content-Type:\s*([^\r\n]+)/i) || [])[1] || "application/octet-stream";
      if (nombre && !campos.has(nombre)) {
        campos.set(nombre, archivo ? new File([cuerpo], archivo[1], { type: tipoParte }) : texto.decode(cuerpo));
      }
    }
    inicio = siguiente;
  }
  return { get: (nombre) => (campos.has(nombre) ? campos.get(nombre) : null) };
}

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

// Lo capturado en un documento pasa al registro del paciente para que los demas modulos lo compartan (sync_patient).
async function sincronizarPaciente(data) {
  const nombre = espacios(data.patient_full_name);
  if (!nombre) return null;
  const previo = await duplicado("patients", { patient_full_name: nombre, patient_birth_date: data.patient_birth_date, doctor_id: data.doctor_id }) || {};
  const paciente = previo.id ? { id: previo.id } : { patient_full_name: nombre };
  if (data.doctor_id && !previo.doctor_id) paciente.doctor_id = data.doctor_id;
  // Peso, talla, ECOG, etapa y antecedentes: manda lo mas reciente. Diagnostico y nacimiento: solo si faltaban.
  const recientes = [["patient_weight", "weight"], ["patient_height", "height"], ["ecog", "ecog"], ["stage", "stage"],
    ["allergies", "allergies"], ["comorbidities", "comorbidities"], ["patient_sex", "patient_sex"],
    ["patient_address", "patient_address"], ["patient_identification", "patient_identification"],
    ["patient_phone", "patient_phone"], ["patient_email", "patient_email"]];
  for (const [destino, origen] of recientes) if (espacios(data[origen])) paciente[destino] = espacios(data[origen]);
  for (const campo of ["diagnosis", "patient_birth_date", "clinical_summary", "treatment_sequence"]) {
    if (espacios(data[campo]) && !previo[campo]) paciente[campo] = String(data[campo]).trim();
  }
  if (Object.keys(paciente).length > 1 || !previo.id) return guardar("patients", paciente);
  return previo;
}

// Al generar un informe, el paciente queda en el registro (sync_patient_from_report).
function sincronizarDesdeInforme(valores, doctorId) {
  return sincronizarPaciente({ ...valores, doctor_id: doctorId, weight: valores.patient_weight, height: valores.patient_height,
    stage: valores.stage || valores.tnm_stage });
}

/* ---------- Informes de aseguradoras ---------- */

async function deLaApp(ruta) {
  const guardado = await caches.match(ruta);
  const respuesta = guardado || await fetch(ruta);
  if (!respuesta.ok) throw new Error(`Falta ${ruta} en DocuMed portátil.`);
  return respuesta;
}

async function plantilla(id) {
  if (!/^[a-z0-9_]+$/i.test(String(id || ""))) throw new Error(`Plantilla no encontrada: ${id}`);
  return (await deLaApp(`/plantillas/${id}.json`)).json();
}

// Formato en blanco de la aseguradora (viene con la app) o el PDF que se cargo para esta sesion.
async function pdfDeSesion(sesion) {
  if (sesion.pdf) return new Uint8Array(await sesion.pdf.arrayBuffer());
  if (!sesion.plantilla_pdf) return null;
  return new Uint8Array(await (await deLaApp(`/plantillas/pdf/${encodeURIComponent(sesion.plantilla_pdf)}`)).arrayBuffer());
}

const guardarArchivo = (nombre, tipo, datos) => operacion("archivos", "readwrite", (s) => s.put({ nombre, tipo, datos }));
const leerArchivo = (nombre) => operacion("archivos", "readonly", (s) => s.get(nombre));
const borrarArchivo = (nombre) => operacion("archivos", "readwrite", (s) => s.delete(nombre));

async function abrirSesion(tpl, pdf, nota) {
  const id = nuevoId();
  const sinPdf = Boolean(tpl.no_pdf);
  const sesion = { id, template_id: tpl.id, pdf: sinPdf ? null : pdf || null, plantilla_pdf: sinPdf || pdf ? "" : (tpl.pdf_file || ""), nota: nota || "" };
  await guardarArchivo(`sesion_${id}`, "application/json", sesion);
  const bytes = await pdfDeSesion(sesion);
  return {
    sesion,
    pdf_info: bytes ? await InformesMotor.infoPdf(bytes) : null,
    pdf_name: bytes ? (pdf ? pdf.name : tpl.pdf_file) : "",
    pdf_source: sinPdf ? "ninguno" : pdf ? "cargado" : "plantilla",
  };
}

async function sesionGuardada(id) {
  const fila = await leerArchivo(`sesion_${String(id || "")}`);
  if (!fila) throw new Error("La sesión del informe ya no existe: vuelve a analizar la nota.");
  return fila.datos;
}

async function analizar(pedido) {
  const formulario = await leerFormulario(pedido);
  const tpl = await plantilla(formulario.get("template_id") || "gnp");
  const nota = formulario.get("note");
  const pdf = formulario.get("pdf");
  if (!nota || !nota.name) return json({ error: "Falta la nota medica (Word o PDF)" }, 400);
  const extension = (nota.name.match(/\.[^.]+$/) || [""])[0].toLowerCase();
  if (extension === ".pdf") return json({ error: "En el iPad la nota debe ser el archivo de Word (.docx). Las notas en PDF se leen en la Mac." }, 400);
  if (extension !== ".docx") return json({ error: "La nota debe ser un archivo de Word (.docx) o PDF" }, 400);
  const pdfCargado = !tpl.no_pdf && pdf && pdf.name && pdf.size ? pdf : null;
  if (!tpl.no_pdf && !pdfCargado && !tpl.pdf_file) {
    return json({ error: "Esta plantilla no tiene un PDF en blanco incluido; carga el PDF del informe" }, 400);
  }
  let texto;
  try {
    texto = await InformesMotor.leerDocx(new Uint8Array(await nota.arrayBuffer()));
  } catch (error) {
    return json({ error: `No se pudo abrir el Word de la nota: ${error.name === "Error" ? "" : error.name + ": "}${error.message}` }, 400);
  }
  let lectura;
  try {
    lectura = InformesMotor.leerNota(texto);
  } catch (error) {
    throw new Error(`al leer los datos de la nota (${error.name}: ${error.message})`);
  }
  const faltan = [];
  for (const campo of tpl.fields || []) {
    if (campo.type !== "signature" && !lectura.values[campo.key] && !faltan.includes(campo.key)) faltan.push(campo.key);
  }
  let abierta;
  try {
    abierta = await abrirSesion(tpl, pdfCargado, nota.name);
  } catch (error) {
    throw new Error(`al preparar el formato de ${tpl.name || tpl.id} (${error.name}: ${error.message})`);
  }
  return json({
    session_id: abierta.sesion.id, template: tpl, values: lectura.values, missing: faltan, note_text_preview: texto.slice(0, 4000),
    sources: lectura.sources, consultation: lectura.consultation,
    pdf_info: abierta.pdf_info, pdf_name: abierta.pdf_name, pdf_source: abierta.pdf_source,
  });
}

async function llenar(datos, guardarPdf) {
  const sesion = await sesionGuardada(datos.session_id);
  const tpl = await plantilla(datos.template_id || sesion.template_id);
  const bytes = await pdfDeSesion(tpl.no_pdf ? {} : (datos.template_id && datos.template_id !== sesion.template_id
    ? { plantilla_pdf: tpl.pdf_file } : sesion));
  if (!bytes) throw new Error("Este informe no lleva PDF de aseguradora.");
  let firma = null;
  if (guardarPdf && datos.signature_file) {
    const fila = await leerArchivo(String(datos.signature_file).split("/").pop());
    if (fila) firma = new Uint8Array(await new Response(fila.datos).arrayBuffer());
  }
  const resultado = await InformesMotor.llenarInforme({
    pdfBytes: bytes, plantilla: tpl, valores: datos.values || {}, firma, editable: datos.editable !== false,
  });
  return { ...resultado, tpl };
}

function marcaDeTiempo() {
  const d = new Date();
  const p = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}_${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`;
}

async function generar(datos) {
  const { bytes, avisos, tpl } = await llenar(datos, true);
  const nombre = `informe_lleno_${tpl.id}_${marcaDeTiempo()}.pdf`;
  await guardarArchivo(nombre, "application/pdf", new Blob([bytes], { type: "application/pdf" }));
  const valores = datos.values || {};
  const doctorId = String(datos.doctor_id || valores.doctor_id || "");
  const registro = await guardar("informes", {
    doctor_id: doctorId,
    patient_full_name: espacios(valores.patient_full_name),
    diagnosis: espacios(valores.diagnosis),
    template_id: tpl.id,
    template_name: tpl.name || tpl.id,
    file: nombre,
    doc_date: ahora(),
    values: Object.fromEntries(Object.entries(valores)
      .filter(([, v]) => ["string", "number"].includes(typeof v) && String(v).trim())
      .map(([k, v]) => [k, String(v).trim()])),
  });
  await sincronizarDesdeInforme(valores, doctorId);
  return json({ ok: true, item: registro, file: nombre, url: `/files/generated/${nombre}`, warnings: avisos });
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
      if (ruta === "/api/templates") return (await deLaApp("/plantillas/indice.json")).clone();
      if (TABLAS.includes(tabla)) return json({ items: await listar(tabla) });
      return noDisponible();
    }
    if (ruta === "/api/cerrar-sesion") return json({ ok: true });
    if (ruta === "/api/signatures") {
      const formulario = await leerFormulario(pedido);
      const imagen = formulario.get("signature");
      if (!imagen) return json({ error: "Falta imagen de firma" }, 400);
      const nombre = `firma_${nuevoId()}.png`;
      // La imagen se guarda tal cual (Blob) en el iPad.
      await operacion("archivos", "readwrite", (s) => s.put({ nombre, tipo: imagen.type || "image/png", datos: imagen }));
      return json({ ok: true, file: nombre, url: `/files/signatures/${nombre}` });
    }
    if (ruta === "/api/analyze") return await analizar(pedido);
    if (ruta === "/api/plaud/texto") {
      const formulario = await leerFormulario(pedido);
      const archivoPlaud = formulario.get("file");
      if (!archivoPlaud) return json({ error: "Elige el archivo que exportaste de Plaud." }, 400);
      if (!/\.(txt|md|srt|vtt)$/i.test(archivoPlaud.name || "")) {
        return json({ error: "En el iPad usa la transcripción de Plaud exportada como TXT o SRT." }, 400);
      }
      const texto = limpiarPlaud(await archivoPlaud.text());
      return texto ? json({ texto }) : json({ error: "El archivo de Plaud no trae texto." }, 400);
    }
    const datos = await pedido.json().catch(() => ({}));
    if (ruta === "/api/sessions/nueva") {
      const tpl = await plantilla(datos.template_id);
      if (!tpl.no_pdf && !tpl.pdf_file) {
        return json({ error: "Esta plantilla no incluye el formato en blanco: analiza la nota cargando tambien el PDF del informe" }, 400);
      }
      const abierta = await abrirSesion(tpl, null, "");
      return json({ session_id: abierta.sesion.id, template: tpl, pdf_info: abierta.pdf_info, pdf_name: abierta.pdf_name, pdf_source: abierta.pdf_source });
    }
    if (ruta === "/api/sessions/clear") {
      if (!/^[0-9a-f]{32}$/.test(String(datos.session_id || ""))) return json({ error: "Sesion no valida" }, 400);
      await borrarArchivo(`sesion_${datos.session_id}`);
      return json({ ok: true });
    }
    if (ruta === "/api/revisar") return json({ warnings: (await llenar(datos, false)).avisos });
    if (ruta === "/api/generate") return await generar(datos);
    if (ruta === "/api/archivos/importar") {
      // PDF de un documento que viene en el respaldo de la Mac: queda con su nombre para que la Biblioteca lo abra.
      const nombre = String(datos.nombre || "");
      const carpetas = ["generated", "consentimientos", "bitacoras"];
      if (!carpetas.includes(datos.carpeta) || !nombre || /[\\/]/.test(nombre)) return json({ error: "Documento no válido en el respaldo." }, 400);
      const bytes = Uint8Array.from(atob(String(datos.datos || "")), (c) => c.charCodeAt(0));
      const tipo = /\.xlsx$/i.test(nombre) ? "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
        : /\.docx$/i.test(nombre) ? "application/vnd.openxmlformats-officedocument.wordprocessingml.document" : "application/pdf";
      // Los informes del iPad se guardan solo con su nombre; los demas, con su carpeta delante.
      await guardarArchivo(datos.carpeta === "generated" ? nombre : `${datos.carpeta}/${nombre}`, tipo, new Blob([bytes], { type: tipo }));
      return json({ ok: true });
    }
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
    return json({ error: `Error en DocuMed portátil ${error.message.startsWith("al ") ? error.message : `(${error.name}: ${error.message})`}` }, 500);
  }
}

async function archivo(nombre) {
  const fila = await operacion("archivos", "readonly", (s) => s.get(nombre));
  if (!fila) return new Response("", { status: 404 });
  return new Response(fila.datos, { headers: { "Content-Type": fila.tipo || "application/octet-stream" } });
}
