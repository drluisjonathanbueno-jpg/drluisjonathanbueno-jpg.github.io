// Utilidades compartidas por los modulos de documentos (indicaciones, cotizaciones, bitacora).

const ORDINALES = [
  "Primero", "Segundo", "Tercero", "Cuarto", "Quinto", "Sexto", "Séptimo", "Octavo", "Noveno", "Décimo",
  "Undécimo", "Duodécimo",
];
const MESES = [
  "Enero", "Febrero", "Marzo", "Abril", "Mayo", "Junio", "Julio", "Agosto", "Septiembre", "Octubre",
  "Noviembre", "Diciembre",
];
const MEMBRETE_BASE = {
  header: [
    "Oncólogo Médico CMN Siglo XXI",
    "Certificado por el Consejo Mexicano de Oncología",
    "Facultad de Medicina de León/ UNAM",
    "Ced Prof Esp 9670404/ CMO 1420 2025-2030",
    "Miembro de ASCO (American Society Medical Oncology)",
    "Miembro de ESMO (European Society Medical Oncology)",
  ],
  footer: [
    "GOAL (Grupo Oncológico Hospital Angeles León)",
    "Av Cerro Gordo No 311 Torre 2, 7o Piso; Cons. 735",
    "477-788-56-00 Ext 8735 | 477-461-4079",
  ],
};


const $ = (id) => document.getElementById(id);

function setStatus(message) {
  $("status").textContent = message;
}

async function api(path, options = {}) {
  const response = await fetch(path, options);
  const data = await response.json();
  if (!response.ok || data.error) throw new Error(data.error || "Error inesperado");
  return data;
}

function postJson(path, body) {
  return api(path, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
}

// Texto sin acentos ni mayusculas, para comparar nombres.
function identidad(texto) {
  return String(texto || "").normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
}

// Dias del ciclo escritos en "Dias / frecuencia": de "dias 1-5 cada 21 dias", "dias 1 a 5" o "D1-D5" queda "1-5";
// de "dias 1, 8 y 15", "D1, D8 y D15" o solo "1, 8, 15", "1,8,15". Devuelve "" si el texto no dice que dias.
function diasEscritos(schedule) {
  const texto = String(schedule || "").normalize("NFKD").replace(/[̀-ͯ]/g, "").toLowerCase();
  // Lo que sigue a "cada", "c/" o "por" es la frecuencia o la duracion, no los dias de aplicacion.
  const antes = texto.split(/\bcada\b|\bc\/|\bq\d|\bpor\b|\(/)[0].trim();
  const dia = "d(?:ias?)?\\.?\\s*";
  const rango = new RegExp(`\\b${dia}(\\d+)\\s*(?:-|–|—|a|al)\\s*(?:${dia})?(\\d+)`).exec(antes)
    || /^(\d+)\s*(?:-|–|—|a|al)\s*(\d+)$/.exec(antes);
  // Un rango escrito al reves ("dias 5-1") se entiende como el mismo rango al derecho.
  if (rango) {
    const [desde, hasta] = [Number(rango[1]), Number(rango[2])].sort((a, b) => a - b);
    if (desde >= 1 && hasta > desde && hasta <= 31) return `${desde}-${hasta}`;
  }
  const lista = new RegExp(`\\b${dia}(\\d+(?:\\s*(?:,|y|e)?\\s*(?:${dia})?\\d+)*)`).exec(antes)
    || /^(\d+(?:\s*(?:,|y|e)\s*\d+)*)$/.exec(antes);
  if (!lista) return "";
  const dias = [...new Set(lista[1].replace(new RegExp(dia, "g"), " ").split(/\D+/).filter(Boolean).map(Number))].filter((n) => n >= 1 && n <= 31);
  return dias.sort((a, b) => a - b).join(",");
}

// Igual que diasEscritos, pero sin dias indicados supone el dia 1.
function diasDelEsquema(schedule) {
  return diasEscritos(schedule) || "1";
}

function esc(value) {
  return String(value == null ? "" : value)
    .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

/* ---------- Fechas ---------- */

function isoHoy() {
  const d = new Date();
  return isoDe(d);
}

function isoDe(d) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

// Las fechas "aaaa-mm-dd" se arman a mano: new Date("aaaa-mm-dd") las toma como UTC y puede correr un dia.
// Un dia que no existe ("2026-02-30") da null: Date lo pasaria al mes siguiente sin avisar.
function fechaDe(iso) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(iso || ""));
  if (!match) return null;
  const [anio, mes, dia] = [Number(match[1]), Number(match[2]) - 1, Number(match[3])];
  const d = new Date(anio, mes, dia);
  return d.getFullYear() === anio && d.getMonth() === mes && d.getDate() === dia ? d : null;
}

function ddmmaaaa(iso) {
  const d = fechaDe(iso);
  return d ? `${String(d.getDate()).padStart(2, "0")}/${String(d.getMonth() + 1).padStart(2, "0")}/${d.getFullYear()}` : "";
}

function fechaLarga(iso, hora) {
  const d = fechaDe(iso);
  if (!d) return "";
  const texto = `${String(d.getDate()).padStart(2, "0")} de ${MESES[d.getMonth()]} del ${d.getFullYear()}`;
  return hora ? `${texto} ${hora} hrs` : texto;
}

function sumarDias(iso, dias) {
  const d = fechaDe(iso);
  if (!d) return "";
  return isoDe(new Date(d.getFullYear(), d.getMonth(), d.getDate() + dias));
}

// Dias del ciclo en que se aplica el tratamiento (el dia 1 es el inicio del ciclo). app_days: los elegidos en el
// minicalendario, para esquemas discontinuos (1 a 5, 8 y 15); sin ellos, treatment_days dias seguidos.
function diasDeCiclo(cal = {}) {
  const propios = [...new Set((cal.app_days || []).map(Number).filter((dia) => dia >= 1))].sort((a, b) => a - b);
  if (propios.length) return propios;
  const seguidos = Math.min(60, Math.max(1, parseInt(cal.treatment_days, 10) || 1));
  return Array.from({ length: seguidos }, (_, i) => i + 1);
}

// Tramos de numeros seguidos: [1,2,3,8] -> [[1,3],[8,8]].
function tramosDe(numeros) {
  const tramos = [];
  for (const n of numeros) {
    const ultimo = tramos[tramos.length - 1];
    if (ultimo && ultimo[1] + 1 === n) ultimo[1] = n;
    else tramos.push([n, n]);
  }
  return tramos;
}

// "1 a 5, 8 y 15".
function textoDiasDeCiclo(dias) {
  const partes = tramosDe(dias).map(([a, b]) => (a === b ? String(a) : `${a} a ${b}`));
  return partes.length > 1 ? `${partes.slice(0, -1).join(", ")} y ${partes[partes.length - 1]}` : (partes[0] || "");
}

// Fechas de aplicacion de un ciclo que empieza en "inicio".
function fechasDeCiclo(inicio, cal) {
  return inicio ? diasDeCiclo(cal).map((dia) => sumarDias(inicio, dia - 1)) : [];
}

// "10/10/2026", "10/10/2026 al 14/10/2026" o, discontinuo, "16/12 al 20/12, 23/12 y 30/12/2026".
function rangoDeCiclo(inicio, cal) {
  const dias = diasDeCiclo(cal);
  if (!inicio) return "";
  const tramos = tramosDe(dias).map(([a, b]) => [sumarDias(inicio, a - 1), sumarDias(inicio, b - 1)]);
  if (tramos.length === 1) {
    const [a, b] = tramos[0];
    return a === b ? ddmmaaaa(a) : `${ddmmaaaa(a)} al ${ddmmaaaa(b)}`;
  }
  const corta = (iso) => ddmmaaaa(iso).slice(0, 5);
  const fin = tramos[tramos.length - 1][1];
  const mismoAnio = tramos.every(([a]) => a.slice(0, 4) === fin.slice(0, 4));
  const fecha = (iso) => (iso === fin || !mismoAnio ? ddmmaaaa(iso) : corta(iso));
  const partes = tramos.map(([a, b]) => (a === b ? fecha(a) : `${fecha(a)} al ${fecha(b)}`));
  return `${partes.slice(0, -1).join(", ")} y ${partes[partes.length - 1]}`;
}

function edadEn(nacimiento, iso) {
  const match = /(\d{1,2})\s*[/.\-]\s*(\d{1,2})\s*[/.\-]\s*(\d{4})/.exec(String(nacimiento || ""));
  const hoy = fechaDe(iso) || new Date();
  if (!match) return null;
  let edad = hoy.getFullYear() - Number(match[3]);
  const cumple = new Date(hoy.getFullYear(), Number(match[2]) - 1, Number(match[1]));
  if (hoy < cumple) edad -= 1;
  return edad >= 0 && edad < 130 ? edad : null;
}

function ordinal(n) {
  const numero = Number(n);
  if (!numero || numero < 1) return "";
  return ORDINALES[numero - 1] || `Ciclo ${numero}`;
}

/* ---------- Calculos ---------- */

function numero(value) {
  const n = parseFloat(String(value == null ? "" : value).replace(",", "."));
  return Number.isFinite(n) ? n : null;
}

// Superficie corporal de DuBois: 0.007184 x peso(kg)^0.425 x talla(cm)^0.725. La talla se captura en metros.
function superficieCorporal(peso, talla) {
  const kg = numero(peso);
  let cm = numero(talla);
  if (!kg || !cm) return null;
  if (cm < 3) cm *= 100;
  if (kg < 2 || kg > 400 || cm < 40 || cm > 250) return null;
  return 0.007184 * Math.pow(kg, 0.425) * Math.pow(cm, 0.725);
}

function redondearDosis(value) {
  if (value >= 10) return String(Math.round(value));
  return String(Math.round(value * 10) / 10);
}

// Dosis total para unidades por m2 o por kg; "" si la unidad ya es una dosis fija o faltan datos.
function dosisCalculadaDe(med, doc) {
  const dosis = numero(med.dose);
  if (dosis == null) return "";
  if (med.unit.endsWith("/m²")) {
    const sc = superficieCorporal(doc.weight, doc.height);
    return sc ? redondearDosis(dosis * (Math.round(sc * 100) / 100)) : "";
  }
  if (med.unit.endsWith("/kg")) {
    const kg = numero(doc.weight);
    return kg ? redondearDosis(dosis * kg) : "";
  }
  return "";
}

function dosisTotalDe(med, doc) {
  return med.total_manual ? med.total : dosisCalculadaDe(med, doc);
}

function textoMedicamentoDe(med, doc) {
  const partes = [med.drug.trim()];
  if (String(med.dose).trim()) {
    // "AUC 5" se escribe con la unidad por delante; su dosis total en mg solo existe si se captura a mano.
    let dosis = med.unit === "AUC" ? `AUC ${String(med.dose).trim()}` : `${String(med.dose).trim()} ${med.unit}`;
    const total = dosisTotalDe(med, doc);
    if (total) dosis += ` (${total} ${med.unit === "AUC" ? "mg" : med.unit.split("/")[0]})`;
    partes.push(dosis);
  }
  // "Bolo" o "Directo" no son una dilucion: van sin el "en".
  if (med.dilution.trim()) partes.push(/^(bolo|directo|sin diluir)/i.test(med.dilution.trim()) ? `en ${med.dilution.trim().toLowerCase()}`.replace("en sin diluir", "sin diluir") : `en ${med.dilution.trim()}`);
  if (String(med.minutes).trim()) partes.push(`para ${String(med.minutes).trim()} min`);
  if (med.route) partes.push(med.route);
  if (med.schedule.trim()) partes.push(med.schedule.trim());
  return partes.filter(Boolean).join(" ");
}

/* ---------- Medicos y formularios ---------- */

function nombreDoctor(doctor) {
  return [doctor.doctor_first_names, doctor.doctor_last_name_father, doctor.doctor_last_name_mother].filter(Boolean).join(" ");
}

function membreteDe(doctor) {
  const d = doctor || {};
  const especialidad = /oncolog/i.test(d.doctor_specialty || "") ? "Oncólogo Médico" : (d.doctor_specialty || "");
  // Bajo la firma va la cedula de especialidad; si no esta capturada, la profesional.
  const cedula = d.doctor_specialty_license || d.doctor_license || "";
  return {
    header: d.letter_header || [`Dr. ${nombreDoctor(d)}`.trim(), ...MEMBRETE_BASE.header].join("\n"),
    footer: d.letter_footer || MEMBRETE_BASE.footer.join("\n"),
    signature: d.letter_signature || [especialidad, cedula ? `CP ${cedula}` : ""].filter(Boolean).join(" "),
  };
}

function llenarSelect(select, items, etiqueta, vacio) {
  select.innerHTML = "";
  const primera = document.createElement("option");
  primera.value = "";
  primera.textContent = vacio;
  select.appendChild(primera);
  for (const item of items) {
    const option = document.createElement("option");
    option.value = item.id;
    option.textContent = etiqueta(item);
    select.appendChild(option);
  }
}

function control(tag, attrs = {}) {
  const el = document.createElement(tag);
  for (const [key, value] of Object.entries(attrs)) {
    if (key === "text") el.textContent = value;
    else if (key === "className") el.className = value;
    else el.setAttribute(key, value);
  }
  return el;
}

function entrada(value, attrs = {}) {
  const input = control("input", attrs);
  input.value = value == null ? "" : value;
  return input;
}

function selector(value, opciones) {
  const select = control("select");
  for (const opcion of opciones) select.appendChild(control("option", { text: opcion }));
  select.value = value;
  return select;
}

// La hoja mide 8.5 pulgadas; en pantallas angostas se reduce para verla completa.
function ajustarHoja() {
  const disponible = $("paperFrame").clientWidth - 34;
  $("paper").style.zoom = String(Math.min(1, Math.max(0.35, disponible / 816)));
}

/* ---------- Hoja con membrete ---------- */

function lineasDe(texto) {
  return String(texto || "").split("\n").map((line) => line.trim()).filter(Boolean);
}

function membreteHTML(texto) {
  const clases = ["m-nombre", "m-titulo", "m-linea fuerte"];
  return `<div class="membrete">
      <img src="/membrete/logo_izquierdo.jpeg" alt="" />
      <div class="membrete-texto">${lineasDe(texto).map((line, i) => `<p class="${clases[i] || "m-linea"}">${esc(line)}</p>`).join("")}</div>
      <img src="/membrete/logo_derecho.png" alt="" />
    </div>`;
}

function pieHTML(texto) {
  return `<div class="pie">
      <img src="/membrete/logo_pie.png" alt="" />
      <div class="pie-texto">${lineasDe(texto).map((line, i) => `<p class="${i === 0 ? "p-titulo" : ""}">${esc(line)}</p>`).join("")}</div>
    </div>`;
}

function firmaHTML(doctor, usarFirma, textoBajoFirma) {
  const imagen = usarFirma && doctor && doctor.signature_file
    ? `<img src="/files/signatures/${encodeURIComponent(doctor.signature_file)}" alt="" />`
    : '<div class="sin-firma"></div>';
  return `<div class="firma">${imagen}<p>Dr ${esc(nombreDoctor(doctor || {}))}</p><p>${esc(textoBajoFirma)}</p></div>`;
}

// Texto o, si falta, un aviso rojo que solo se ve en pantalla (no se imprime).
function o(value, falta) {
  return String(value || "").trim() ? esc(value) : `<span class="vacio">${esc(falta)}</span>`;
}

function dinero(value) {
  const n = Number(value) || 0;
  return `$ ${n.toLocaleString("es-MX", { minimumFractionDigits: n % 1 ? 2 : 0, maximumFractionDigits: 2 })}`;
}

function tituloIndicaciones(item) {
  const ciclo = item.cycle_number ? `ciclo ${item.cycle_number}` : "";
  return [item.patient_full_name || "Sin paciente", item.scheme_name, ciclo, ddmmaaaa(item.application_date)].filter(Boolean).join(" - ");
}

// Guardado automatico: una vez guardado el documento por primera vez, los cambios
// se guardan solos al dejar de escribir. pausarAutoguardado evita que cargar un
// documento en el formulario cuente como un cambio.
let autoguardadoTimer = null;
let autoguardadoPausado = false;

function pausarAutoguardado(tarea) {
  autoguardadoPausado = true;
  try {
    return tarea();
  } finally {
    autoguardadoPausado = false;
  }
}

function programarAutoguardado(tieneId, guardar) {
  clearTimeout(autoguardadoTimer);
  if (autoguardadoPausado || !tieneId()) return;
  autoguardadoTimer = setTimeout(() => {
    guardar().then(() => {
      const ahora = new Date();
      setStatus(`Guardado automático ${String(ahora.getHours()).padStart(2, "0")}:${String(ahora.getMinutes()).padStart(2, "0")}`);
    }).catch((error) => setStatus(`No se pudo guardar: ${error.message}`));
  }, 2000);
}

// El nombre sugerido del PDF sale del titulo de la pagina.
function imprimirCon(titulo) {
  const anterior = document.title;
  document.title = titulo;
  window.print();
  document.title = anterior;
}

/* ---------- Grafica de signos vitales ---------- */

// Mismos rotulos que la hoja de calculo (bitacora_xlsx.py): con ellos se guardan los valores.
const SIGNOS = [
  "FC (lpm)", "FR (rpm)", "TA sistólica (mm Hg)", "TA diastólica (mm Hg)", "Temperatura (°C)", "SatO2 (%)", "Dolor (ENA 0-10)",
];
const SIGNOS_TIEMPOS = ["Basal", "30", "45", "60", "90", "120", "150", "180"];
const SIGNOS_MINUTOS = [0, 30, 45, 60, 90, 120, 150, 180];
// Codigo de colores de la bitacora: FC verde, TA rojo, FR azul, dolor negro; tonos que se distinguen bien
// entre si, en pantalla y al imprimir. La TA se dibuja como canal: area sombreada entre sistolica y diastolica.
const COLOR_TA = "#c62828";
const SERIES_SIGNOS = [
  { clave: "TA sistólica (mm Hg)", nombre: "TA sistólica", color: COLOR_TA, panel: 0, canal: "arriba" },
  { clave: "TA diastólica (mm Hg)", nombre: "TA diastólica", color: COLOR_TA, panel: 0, canal: "abajo", fina: true },
  { clave: "FC (lpm)", nombre: "Frecuencia cardiaca", color: "#0a8f5a", panel: 0 },
  { clave: "FR (rpm)", nombre: "Frecuencia respiratoria", color: "#1e63d6", panel: 1 },
  { clave: "Dolor (ENA 0-10)", nombre: "Dolor (ENA)", color: "#1f2937", panel: 1, punteada: true },
];
const PANELES_SIGNOS = [
  { titulo: "Frecuencia cardiaca y tensión arterial", minimo: 50, maximo: 160, paso: 10 },
  { titulo: "Frecuencia respiratoria y dolor", minimo: 0, maximo: 30, paso: 5 },
];

// Dos paneles con el mismo eje de tiempo: FC y TA comparten escala; FR y dolor, otra.
// alto: la hoja impresa usa paneles mas bajos para que todo quepa en tamaño carta.
function graficaSignosHTML(vitals, { alto = 190 } = {}) {
  const ANCHO = 640, ALTO = alto, IZQ = 36, DER = 14, ARRIBA = 12, ABAJO = 24;
  const x = (minuto) => IZQ + (minuto / 180) * (ANCHO - IZQ - DER);
  return PANELES_SIGNOS.map((panel, indice) => {
    const series = SERIES_SIGNOS.filter((serie) => serie.panel === indice).map((serie) => ({
      ...serie,
      puntos: ((vitals || {})[serie.clave] || []).map((valor, i) => ({ minuto: SIGNOS_MINUTOS[i], valor: numero(valor) })).filter((punto) => punto.valor !== null && punto.minuto !== undefined),
    }));
    const valores = series.flatMap((serie) => serie.puntos.map((punto) => punto.valor));
    // La escala se abre lo necesario para que ningun valor quede fuera.
    const minimo = Math.min(panel.minimo, ...valores.map((valor) => Math.max(0, Math.floor(valor / panel.paso) * panel.paso - panel.paso)));
    const maximo = Math.max(panel.maximo, ...valores.map((valor) => Math.ceil(valor / panel.paso) * panel.paso + panel.paso));
    const y = (valor) => ARRIBA + (1 - (valor - minimo) / (maximo - minimo)) * (ALTO - ARRIBA - ABAJO);
    const marcas = [];
    // En paneles bajos (hoja impresa) caben menos marcas sin encimarse.
    const tope = ALTO < 120 ? 4 : 8;
    let salto = panel.paso;
    while ((maximo - minimo) / salto > tope) salto += panel.paso;
    for (let valor = minimo; valor <= maximo; valor += salto) marcas.push(valor);
    // Canal de TA: area entre sistolica y diastolica en los tiempos que traen ambas, como un canal endemico.
    const arriba = series.find((serie) => serie.canal === "arriba");
    const abajo = series.find((serie) => serie.canal === "abajo");
    const pares = arriba && abajo
      ? arriba.puntos.map((punto) => [punto, abajo.puntos.find((otro) => otro.minuto === punto.minuto)]).filter(([, otro]) => otro)
      : [];
    const canal = pares.length > 1
      ? `<path class="canal-ta" fill="${COLOR_TA}" fill-opacity=".16" stroke="none" d="${[
        ...pares.map(([punto], i) => `${i ? "L" : "M"}${x(punto.minuto).toFixed(1)} ${y(punto.valor).toFixed(1)}`),
        ...pares.slice().reverse().map(([, otro]) => `L${x(otro.minuto).toFixed(1)} ${y(otro.valor).toFixed(1)}`),
      ].join(" ")} Z"><title>TA: canal entre sistólica y diastólica</title></path>`
      : "";
    const leyenda = [
      ...(arriba ? [`<span><i class="muestra-canal" style="background:${COLOR_TA}29;border-color:${COLOR_TA}"></i>TA sistólica–diastólica</span>`] : []),
      ...series.filter((serie) => !serie.canal).map((serie) => `<span><i style="background:${serie.punteada ? `repeating-linear-gradient(90deg, ${serie.color} 0 4px, transparent 4px 7px)` : serie.color}"></i>${esc(serie.nombre)}</span>`),
    ];
    return `<figure class="grafica-signos">
      <figcaption>${esc(panel.titulo)}
        <span class="leyenda-signos">${leyenda.join("")}</span>
      </figcaption>
      <svg viewBox="0 0 ${ANCHO} ${ALTO}" role="img" aria-label="${esc(panel.titulo)}">
        ${marcas.map((valor) => `<line class="rejilla" x1="${IZQ}" x2="${ANCHO - DER}" y1="${y(valor)}" y2="${y(valor)}" /><text class="eje" x="${IZQ - 6}" y="${y(valor) + 3.5}" text-anchor="end">${valor}</text>`).join("")}
        ${SIGNOS_MINUTOS.map((minuto, i) => `<line class="rejilla vertical" x1="${x(minuto)}" x2="${x(minuto)}" y1="${ARRIBA}" y2="${ALTO - ABAJO}" /><text class="eje" x="${x(minuto)}" y="${ALTO - 8}" text-anchor="middle">${SIGNOS_TIEMPOS[i]}</text>`).join("")}
        ${canal}
        ${series.map((serie) => (serie.puntos.length > 1
          ? `<path data-serie="${esc(serie.clave)}" fill="none" stroke="${serie.color}" stroke-width="${serie.canal ? 1.8 : 2.4}"${serie.punteada ? ' stroke-dasharray="6 4"' : ""} stroke-linecap="round" stroke-linejoin="round" d="${serie.puntos.map((punto, i) => `${i ? "L" : "M"}${x(punto.minuto).toFixed(1)} ${y(punto.valor).toFixed(1)}`).join(" ")}" />`
          : "")).join("")}
        ${series.map((serie) => serie.puntos.map((punto, i) => `<circle data-punto="${esc(serie.clave)}:${i}" cx="${x(punto.minuto).toFixed(1)}" cy="${y(punto.valor).toFixed(1)}" r="${serie.canal ? 2.8 : 3.4}" fill="${serie.fina ? "#fff" : serie.color}" stroke="${serie.color}" stroke-width="1.6"><title>${esc(serie.nombre)} ${punto.valor} (${SIGNOS_TIEMPOS[SIGNOS_MINUTOS.indexOf(punto.minuto)]}${punto.minuto ? " min" : ""})</title></circle>`).join("")).join("")}
        ${valores.length ? "" : `<text class="eje" x="${ANCHO / 2}" y="${ALTO / 2}" text-anchor="middle">Captura valores para trazar la gráfica</text>`}
      </svg>
    </figure>`;
  }).join("");
}

// Efecto de trazo: cada linea se dibuja desde donde iba hasta el punto nuevo.
// memoria recuerda el largo anterior de cada serie; vacia, traza todo desde el inicio.
function trazarGrafica(contenedor, memoria) {
  const quieto = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const vistos = {};
  contenedor.querySelectorAll("path[data-serie]").forEach((linea) => {
    const largo = linea.getTotalLength();
    const previo = memoria[linea.dataset.serie] || 0;
    vistos[linea.dataset.serie] = largo;
    // La linea punteada (dolor) conserva su punteado: el trazo animado lo reemplazaria.
    if (quieto || largo <= previo + 0.5 || linea.hasAttribute("stroke-dasharray")) return;
    linea.style.strokeDasharray = String(largo);
    linea.style.strokeDashoffset = String(largo - previo);
    linea.getBoundingClientRect(); // fuerza el estado inicial antes de animar
    linea.style.transition = "stroke-dashoffset .75s ease-out";
    linea.style.strokeDashoffset = "0";
  });
  contenedor.querySelectorAll("circle[data-punto]").forEach((punto) => {
    const clave = `punto:${punto.dataset.punto}`;
    vistos[clave] = 1;
    if (!quieto && !memoria[clave]) punto.classList.add("nuevo");
  });
  for (const clave of Object.keys(memoria)) delete memoria[clave];
  Object.assign(memoria, vistos);
}

