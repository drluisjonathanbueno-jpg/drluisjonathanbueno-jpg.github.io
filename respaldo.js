// Ventana "Respaldo": exporta e importa los datos de DocuMed en un archivo cifrado (AES-GCM, clave derivada de la
// contraseña con PBKDF2). La misma pagina funciona en la Mac y en DocuMed portatil (iPad): usa las rutas /api/ de
// cada uno, asi que no importa de donde venga el archivo.

const SIN_PACIENTES = ["doctors", "esquemas", "precios", "enfermeros"];
const CON_PACIENTES = ["patients", "indicaciones", "bitacoras", "consentimientos", "cotizaciones", "resumenes", "informes"];

// Archivos de los documentos (PDF de informes, consentimientos firmados, hojas llenas de bitacora): viajan dentro del
// respaldo completo para poder abrirlos desde la Biblioteca del otro equipo. [carpeta en /files/, campo del registro]
const ARCHIVOS_DE = {
  informes: [["generated", "file"]],
  consentimientos: [["consentimientos", "signed_pdf"]],
  bitacoras: [["bitacoras", "filled_pdf"], ["bitacoras", "filled_file"], ["generated", "xlsx_file"]],
};

async function archivoComoTexto(carpeta, nombre) {
  try {
    const respuesta = await fetch(`/files/${carpeta}/${encodeURIComponent(nombre)}`);
    return respuesta.ok ? b64(new Uint8Array(await respuesta.arrayBuffer())) : "";
  } catch (_) {
    return "";
  }
}
const ITERACIONES = 310000;

const b64 = (bytes) => {
  let texto = "";
  for (let i = 0; i < bytes.length; i += 0x8000) texto += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(texto);
};
const deB64 = (texto) => Uint8Array.from(atob(texto), (c) => c.charCodeAt(0));

async function claveDe(contrasena, sal) {
  const base = await crypto.subtle.importKey("raw", new TextEncoder().encode(contrasena), "PBKDF2", false, ["deriveKey"]);
  return crypto.subtle.deriveKey({ name: "PBKDF2", salt: sal, iterations: ITERACIONES, hash: "SHA-256" }, base,
    { name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
}

async function lista(tabla) {
  try {
    return (await api(`/api/${tabla}`)).items || [];
  } catch (_) {
    return [];  // una tabla que este equipo no maneja no detiene el respaldo
  }
}

async function firmaComoTexto(nombre) {
  const respuesta = await fetch(`/files/signatures/${encodeURIComponent(nombre)}`);
  if (!respuesta.ok) return "";
  return b64(new Uint8Array(await respuesta.arrayBuffer()));
}

async function exportar() {
  if (!window.crypto || !crypto.subtle) throw new Error("El cifrado solo funciona en la Mac (127.0.0.1) o en DocuMed portátil (https).");
  const clave = $("claveExportar").value;
  if (clave.length < 8) throw new Error("La contraseña debe tener al menos 8 caracteres.");
  if (clave !== $("claveExportar2").value) throw new Error("Las contraseñas no coinciden.");
  const todo = document.querySelector('input[name="alcance"]:checked').value === "todo";
  setStatus("Reuniendo datos…");
  const tablas = {};
  for (const tabla of [...SIN_PACIENTES, ...(todo ? CON_PACIENTES : [])]) tablas[tabla] = await lista(tabla);
  const firmas = {};
  for (const medico of tablas.doctors || []) {
    if (medico.signature_file && !firmas[medico.signature_file]) {
      const datos = await firmaComoTexto(medico.signature_file);
      if (datos) firmas[medico.signature_file] = datos;
    }
  }
  const archivos = {};
  if (todo) {
    for (const [tabla, campos] of Object.entries(ARCHIVOS_DE)) {
      for (const item of tablas[tabla] || []) {
        for (const [carpeta, campo] of campos) {
          const nombre = item[campo];
          const clave = `${carpeta}/${nombre}`;
          if (!nombre || archivos[clave]) continue;
          setStatus(`Copiando documentos… (${Object.keys(archivos).length + 1})`);
          const datos = await archivoComoTexto(carpeta, nombre);
          if (datos) archivos[clave] = datos;
        }
      }
    }
  }
  const contenido = { formato: "documed-datos", version: 1, creado: new Date().toISOString(), con_pacientes: todo, tablas, firmas, archivos };
  setStatus("Cifrando…");
  const sal = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const cifrado = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv }, await claveDe(clave, sal),
    new TextEncoder().encode(JSON.stringify(contenido))));
  const archivo = JSON.stringify({ formato: "documed-respaldo", version: 1, kdf: "PBKDF2-SHA256", iteraciones: ITERACIONES,
    sal: b64(sal), iv: b64(iv), datos: b64(cifrado) });
  const fecha = new Date().toISOString().slice(0, 10);
  const nombre = `DocuMed ${todo ? "completo" : "sin pacientes"} ${fecha}.documed`;
  const blob = new Blob([archivo], { type: "application/json" });
  const docs = Object.keys(archivos).length;
  const cuantos = `${Object.values(tablas).reduce((suma, items) => suma + items.length, 0)} registro(s)${docs ? ` y ${docs} documento(s) PDF` : ""}`;
  // En el iPad, la hoja de Compartir deja guardarlo directo en Google Drive o en Archivos.
  const file = new File([blob], nombre, { type: "application/json" });
  if (navigator.canShare && navigator.canShare({ files: [file] })) {
    try {
      await navigator.share({ files: [file], title: nombre });
      return setStatus(`Respaldo listo: ${cuantos}.`);
    } catch (error) {
      if (error.name === "AbortError") return setStatus("Exportación cancelada.");
    }
  }
  const liga = document.createElement("a");
  liga.href = URL.createObjectURL(blob);
  liga.download = nombre;
  document.body.appendChild(liga);
  liga.click();
  setTimeout(() => { URL.revokeObjectURL(liga.href); liga.remove(); }, 1000);
  setStatus(`Respaldo descargado: ${nombre} (${cuantos}).`);
}

async function subirFirma(base64) {
  const datos = new FormData();
  datos.append("signature", new Blob([deB64(base64)], { type: "image/png" }), "firma.png");
  const respuesta = await fetch("/api/signatures", { method: "POST", body: datos });
  const json = await respuesta.json();
  if (!respuesta.ok || json.error) throw new Error(json.error || "No se pudo guardar una firma.");
  return json.file;
}

async function importar() {
  if (!window.crypto || !crypto.subtle) throw new Error("El cifrado solo funciona en la Mac (127.0.0.1) o en DocuMed portátil (https).");
  const archivo = $("archivoImportar").files[0];
  if (!archivo) throw new Error("Elige el archivo .documed.");
  if (!$("claveImportar").value) { $("claveImportar").focus(); throw new Error("Escribe la contraseña del respaldo."); }
  let sobre;
  try {
    sobre = JSON.parse(await archivo.text());
  } catch (_) {
    throw new Error("Ese archivo no es un respaldo de DocuMed.");
  }
  if (sobre.formato !== "documed-respaldo") throw new Error("Ese archivo no es un respaldo de DocuMed.");
  setStatus("Descifrando…");
  avisoImportar("Descifrando el respaldo…");
  let contenido;
  try {
    const plano = await crypto.subtle.decrypt({ name: "AES-GCM", iv: deB64(sobre.iv) },
      await claveDe($("claveImportar").value, deB64(sobre.sal)), deB64(sobre.datos));
    contenido = JSON.parse(new TextDecoder().decode(plano));
  } catch (_) {
    throw new Error("Contraseña incorrecta o archivo dañado.");
  }
  const tablas = contenido.tablas || {};
  const conteo = {};
  const fallas = [];
  // Las firmas primero: cada medico apunta al nombre nuevo de su firma en este equipo.
  const nuevasFirmas = {};
  for (const [nombre, datos] of Object.entries(contenido.firmas || {})) {
    try { nuevasFirmas[nombre] = await subirFirma(datos); } catch (_) { /* el medico queda sin firma; se avisa abajo */ }
  }
  for (const tabla of [...SIN_PACIENTES, ...CON_PACIENTES]) {
    for (const item of tablas[tabla] || []) {
      const registro = { ...item };
      if (tabla === "doctors" && registro.signature_file) registro.signature_file = nuevasFirmas[registro.signature_file] || "";
      avisoImportar(`Importando ${tabla}…`);
      try {
        await postJson(`/api/${tabla}`, registro);
        conteo[tabla] = (conteo[tabla] || 0) + 1;
      } catch (error) {
        fallas.push(`${tabla}: ${error.message}`);
      }
    }
  }
  // Los PDF de los documentos, con el mismo nombre que tenian: los registros apuntan a ese nombre.
  let documentos = 0;
  const entradas = Object.entries(contenido.archivos || {});
  for (const [i, [clave, datos]] of entradas.entries()) {
    const corte = clave.indexOf("/");
    avisoImportar(`Copiando documentos… (${i + 1} de ${entradas.length})`);
    try {
      await postJson("/api/archivos/importar", { carpeta: clave.slice(0, corte), nombre: clave.slice(corte + 1), datos });
      documentos += 1;
    } catch (error) {
      fallas.push(`${clave.slice(corte + 1)}: ${error.message}`);
    }
  }
  if (documentos) conteo.documentos = documentos;
  const NOMBRES = { documentos: "documentos PDF", informes: "informes", doctors: "médicos", esquemas: "esquemas", precios: "precios", enfermeros: "enfermeros", patients: "pacientes",
    indicaciones: "indicaciones", bitacoras: "bitácoras", consentimientos: "consentimientos", cotizaciones: "cotizaciones", resumenes: "resúmenes" };
  const texto = Object.entries(conteo).map(([t, n]) => `${n} ${NOMBRES[t] || t}`).join(", ") || "nada";
  const sinFirma = Object.keys(contenido.firmas || {}).length - Object.keys(nuevasFirmas).length;
  avisoImportar(`✓ Importado: ${texto}. Respaldo creado el ${ddmmaaaa(String(contenido.creado).slice(0, 10))}.`
    + (sinFirma > 0 ? ` ${sinFirma} firma(s) no se pudieron copiar.` : "")
    + (fallas.length ? ` No se importaron ${fallas.length}: ${fallas.slice(0, 3).join("; ")}.` : ""), fallas.length ? "mal" : "bien");
  setStatus("Importación terminada.");
}

// En el iPad el aviso flotante se pierde facil: el avance y los errores de la importacion tambien se escriben
// en grande debajo del boton.
function avisoImportar(texto, clase = "") {
  const caja = $("resultado");
  caja.textContent = texto;
  caja.className = `respaldo-resultado ${clase}`.trim();
  caja.scrollIntoView({ block: "nearest", behavior: "smooth" });
}

async function correr(id, accion) {
  if ($(id).disabled) return;
  $(id).disabled = true;
  try {
    await accion();
  } catch (error) {
    setStatus(error.message);
    if (id === "importar") avisoImportar(error.message, "mal");
  } finally {
    $(id).disabled = false;
  }
}

$("exportar").addEventListener("click", () => correr("exportar", exportar));
$("importar").addEventListener("click", () => correr("importar", importar));
// Al elegir el archivo: si ya hay contrasena, importa de una vez; si no, pide la contrasena.
$("archivoImportar").addEventListener("change", () => {
  const archivo = $("archivoImportar").files[0];
  if (!archivo) return avisoImportar("");
  if ($("claveImportar").value) return correr("importar", importar);
  avisoImportar(`Archivo listo: ${archivo.name}. Escribe la contraseña y toca «Importar».`);
  $("claveImportar").focus();
});
$("claveImportar").addEventListener("keydown", (evento) => {
  if (evento.key === "Enter") { evento.preventDefault(); correr("importar", importar); }
});
