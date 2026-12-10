// Modulo "Resumen clinico": nota del paciente con datos generales, diagnostico, antecedentes y los
// esquemas de tratamiento recibidos. Los ciclos se arman con las indicaciones y bitacoras guardadas
// (fechas de aplicacion, observaciones del medico, reacciones adversas) y todo queda editable.

const CAMPOS = [
  "patient_full_name", "patient_birth_date", "patient_sex", "weight", "height", "ecog", "doc_date", "allergies", "comorbidities",
  "place", "diagnosis", "stage", "background", "current_condition", "functional_prognosis", "oncologic_prognosis",
];
// Lo que se pide al final del resumen; sin estos datos no se imprime.
const OBLIGATORIOS = [
  ["current_condition", "Condición actual"], ["functional_prognosis", "Pronóstico funcional"], ["oncologic_prognosis", "Pronóstico oncológico"],
];

const state = { doctors: [], patients: [], indicaciones: [], bitacoras: [], saved: [], doc: null };

function cicloNuevo(extra = {}) {
  // obs_auto y reaction_auto: lo que se armo solo la ultima vez, para no pisar lo que el medico haya corregido.
  return { key: "", scheme: "", cycle: "", dates: "", observations: "", reaction: "", obs_auto: "", reaction_auto: "", ...extra };
}

function resumenNuevo() {
  const doctor = state.doctors[0] || {};
  return {
    id: "", doctor_id: doctor.id || "", patient_full_name: "", patient_birth_date: "", patient_sex: "", weight: "", height: "",
    ecog: "", doc_date: isoHoy(), allergies: "", comorbidities: "", place: "León, Guanajuato", diagnosis: "", stage: "",
    background: "", cycles: [], current_condition: "", functional_prognosis: "", oncologic_prognosis: "", use_signature: true,
  };
}

function doctorActual() {
  return state.doctors.find((item) => item.id === state.doc.doctor_id) || null;
}

/* ---------- Armado desde indicaciones y bitacoras ---------- */

function delPaciente(lista, nombre) {
  const buscado = identidad(nombre);
  return buscado ? lista.filter((item) => identidad(item.patient_full_name) === buscado) : [];
}

// Fechas seguidas como "12/10/2026 al 16/10/2026"; salteadas, separadas por coma.
function textoDeFechas(fechas) {
  const orden = [...new Set(fechas.filter(Boolean))].sort();
  const tramos = [];
  for (const fecha of orden) {
    const ultimo = tramos[tramos.length - 1];
    if (ultimo && sumarDias(ultimo[1], 1) === fecha) ultimo[1] = fecha;
    else tramos.push([fecha, fecha]);
  }
  return tramos.map(([inicio, fin]) => (inicio === fin ? ddmmaaaa(inicio) : `${ddmmaaaa(inicio)} al ${ddmmaaaa(fin)}`)).join(", ");
}

function fechasDeIndicacion(indicacion) {
  const inicio = indicacion.application_date || (indicacion.calendar || {}).start || "";
  if (!inicio) return [];
  // Dias de aplicacion del ciclo, seguidos o elegidos en el minicalendario (1 a 5, 8 y 15).
  return fechasDeCiclo(inicio, indicacion.calendar || {});
}

function fechasDeBitacora(bitacora) {
  const fechas = (bitacora.dates || []).filter(Boolean);
  return fechas.length ? fechas : [bitacora.first_date].filter(Boolean);
}

function huboReaccion(valor) {
  const texto = identidad(valor);
  return Boolean(texto) && !/^(n|no|na|ninguna|sin|negado|negada)\b/.test(texto);
}

// Observaciones del medico de un dia de la bitacora llena (notas S, O, A, P y anotaciones).
function observacionesDelDia(dia) {
  const notas = Object.entries(dia.notes || {}).filter(([, valor]) => String(valor || "").trim());
  return notas.map(([nombre, valor]) => (nombre.length === 1 ? `${nombre}: ${String(valor).trim()}` : String(valor).trim())).join("; ");
}

// Resumen conciso de la reaccion adversa de un dia y del manejo anotado.
function reaccionDelDia(dia) {
  const meds = (dia.meds || []).filter((med) => huboReaccion(med.reaction));
  const reporte = Object.entries(dia.reports || {}).some(([nombre, valor]) => /ram/i.test(nombre) && /^s/i.test(String(valor).trim()));
  if (!meds.length && !reporte) return "";
  const partes = [];
  if (meds.length) {
    partes.push(`Reacción adversa con ${meds.map((med) => med.drug).join(", ")}${meds.some((med) => !/^s[ií]?$/i.test(String(med.reaction).trim())) ? ` (${meds.map((med) => String(med.reaction).trim()).filter((texto) => !/^s[ií]?$/i.test(texto)).join("; ")})` : ""}.`);
    const detalle = meds.map((med) => String(med.notes || "").trim()).filter(Boolean).join("; ");
    if (detalle) partes.push(`${detalle}.`);
  } else {
    partes.push("Se reportó reacción adversa a medicamento (RAM).");
  }
  const durante = String((dia.assessment || {})["Condición durante QT"] || "").trim();
  const posterior = String((dia.assessment || {})["Condición posterior a QT"] || "").trim();
  const plan = String((dia.notes || {}).P || "").trim();
  if (durante) partes.push(`Durante la infusión: ${durante}.`);
  if (plan) partes.push(`Manejo: ${plan}.`);
  if (posterior) partes.push(`Evolución posterior: ${posterior}.`);
  return partes.join(" ").replace(/\.\./g, ".");
}

function porFecha(bitacora, texto) {
  const dias = (bitacora.filled && bitacora.filled.days) || [];
  const fechas = fechasDeBitacora(bitacora);
  return dias.map((dia, i) => {
    const contenido = texto(dia);
    return contenido ? `${dia.date || ddmmaaaa(fechas[i] || "") || dia.title}: ${contenido}` : "";
  }).filter(Boolean).join("\n");
}

// Un ciclo por cada indicacion o bitacora guardada del paciente (una bitacora y sus indicaciones son el mismo ciclo).
function ciclosDelPaciente(nombre) {
  const indicaciones = delPaciente(state.indicaciones, nombre);
  const bitacoras = delPaciente(state.bitacoras, nombre);
  const usadas = new Set();
  const esquemaDe = (item) => {
    const nombreEsquema = String(item.scheme_name || "").trim();
    const drogas = String(item.scheme_drugs || "").trim();
    return nombreEsquema && drogas && !identidad(nombreEsquema).includes(identidad(drogas)) ? `${nombreEsquema} (${drogas})` : (nombreEsquema || drogas);
  };
  const ciclos = [];
  for (const indicacion of indicaciones) {
    const suyas = bitacoras.filter((bitacora) => !usadas.has(bitacora.id) && (bitacora.indicacion_id === indicacion.id
      || (String(bitacora.cycle_number || "") === String(indicacion.cycle_number || "") && (!bitacora.first_date || !indicacion.application_date || bitacora.first_date === indicacion.application_date))));
    suyas.forEach((bitacora) => usadas.add(bitacora.id));
    const fechas = suyas.flatMap(fechasDeBitacora);
    const notaCalendario = String((((indicacion.calendar || {}).rows || [])[0] || {}).notes || "").trim();
    ciclos.push({
      key: `i:${indicacion.id}`, scheme: esquemaDe(indicacion), cycle: String(indicacion.cycle_number || ""),
      fechas: fechas.length ? fechas : fechasDeIndicacion(indicacion),
      observations: [notaCalendario, ...suyas.map((bitacora) => porFecha(bitacora, observacionesDelDia))].filter(Boolean).join("\n"),
      reaction: suyas.map((bitacora) => porFecha(bitacora, reaccionDelDia)).filter(Boolean).join("\n"),
    });
  }
  for (const bitacora of bitacoras.filter((item) => !usadas.has(item.id))) {
    ciclos.push({
      key: `b:${bitacora.id}`, scheme: String(bitacora.scheme_name || "").trim(), cycle: String(bitacora.cycle_number || ""),
      fechas: fechasDeBitacora(bitacora), observations: porFecha(bitacora, observacionesDelDia), reaction: porFecha(bitacora, reaccionDelDia),
    });
  }
  ciclos.sort((a, b) => String(a.fechas[0] || "9999").localeCompare(String(b.fechas[0] || "9999")) || (parseInt(a.cycle, 10) || 0) - (parseInt(b.cycle, 10) || 0));
  return ciclos.map(({ fechas, ...ciclo }) => cicloNuevo({ ...ciclo, dates: textoDeFechas(fechas), obs_auto: ciclo.observations, reaction_auto: ciclo.reaction }));
}

// Actualiza los ciclos con lo guardado, sin perder lo que el medico corrigio a mano ni los ciclos que agrego.
function actualizarCiclos() {
  const doc = state.doc;
  const nuevos = ciclosDelPaciente(doc.patient_full_name);
  const previos = new Map(doc.cycles.filter((ciclo) => ciclo.key).map((ciclo) => [ciclo.key, ciclo]));
  for (const ciclo of nuevos) {
    const previo = previos.get(ciclo.key);
    if (!previo) continue;
    if (previo.observations !== previo.obs_auto) ciclo.observations = previo.observations;
    if (previo.reaction !== previo.reaction_auto) ciclo.reaction = previo.reaction;
  }
  doc.cycles = [...nuevos, ...doc.cycles.filter((ciclo) => !ciclo.key)];
  return nuevos.length;
}

function resumenDePaciente(paciente) {
  const doc = { ...resumenNuevo(), doctor_id: state.doc ? state.doc.doctor_id : (state.doctors[0] || {}).id || "" };
  const ultima = delPaciente(state.indicaciones, paciente.patient_full_name)
    .sort((a, b) => String(b.application_date || b.doc_date || "").localeCompare(String(a.application_date || a.doc_date || "")))[0] || {};
  const secuencia = lineasDe(ultima.sequence).map((linea) => `- ${linea.replace(/^[-•*]\s*/, "")}`);
  Object.assign(doc, {
    doctor_id: ultima.doctor_id || doc.doctor_id,
    patient_full_name: paciente.patient_full_name || "",
    patient_birth_date: paciente.patient_birth_date || ultima.patient_birth_date || "",
    patient_sex: paciente.patient_sex || ultima.patient_sex || "",
    weight: paciente.patient_weight || ultima.weight || "",
    height: paciente.patient_height || ultima.height || "",
    ecog: paciente.ecog || ultima.ecog || "",
    allergies: paciente.allergies || ultima.allergies || "",
    comorbidities: paciente.comorbidities || ultima.comorbidities || "",
    diagnosis: paciente.diagnosis || ultima.diagnosis || "",
    stage: paciente.stage || ultima.stage || "",
    place: ultima.place || doc.place,
    background: [String(ultima.summary || "").trim(), ...secuencia].filter(Boolean).join("\n"),
  });
  return doc;
}

/* ---------- Formulario ---------- */

function refrescarListas() {
  llenarSelect($("savedSelect"), state.saved, (item) => [item.patient_full_name || "Sin paciente", ddmmaaaa(item.doc_date)].filter(Boolean).join(" - "), "Seleccionar resumen guardado");
  $("savedSelect").value = state.doc.id || "";
  $("deleteDoc").classList.toggle("hidden", !state.doc.id);
}

function pintarCiclos() {
  const cont = $("cycles");
  cont.innerHTML = "";
  if (!state.doc.cycles.length) {
    cont.appendChild(control("p", { className: "hint", text: "Sin ciclos: este paciente no tiene indicaciones ni bitácoras guardadas. Puedes agregarlos a mano." }));
  }
  for (const ciclo of state.doc.cycles) {
    const card = control("div", { className: "med ciclo" });
    const campos = [
      ["scheme", "Esquema", "c6", "input"], ["cycle", "No. de ciclo", "", "input"], ["dates", "Fechas de aplicación", "c4", "input"],
      ["observations", "Observaciones del médico (por fecha)", "c6", "textarea"],
      ["reaction", "Reacción adversa y manejo (vacío si no hubo)", "c6", "textarea"],
    ];
    for (const [key, etiqueta, clase, tipo] of campos) {
      const label = control("label", { className: clase });
      label.append(etiqueta);
      const input = control(tipo, tipo === "textarea" ? { rows: "3" } : {});
      input.value = ciclo[key] || "";
      input.addEventListener("input", () => { ciclo[key] = input.value; pintarHoja(); });
      label.appendChild(input);
      card.appendChild(label);
    }
    const acciones = control("div", { className: "med-actions" });
    const quitar = control("button", { type: "button", className: "link-button", text: "Quitar ciclo" });
    quitar.addEventListener("click", () => {
      state.doc.cycles.splice(state.doc.cycles.indexOf(ciclo), 1);
      pintarCiclos();
      pintarHoja();
    });
    acciones.append(control("span", { text: ciclo.key ? "Tomado de indicaciones y bitácoras" : "Agregado a mano" }), quitar);
    card.appendChild(acciones);
    cont.appendChild(card);
  }
}

function aFormulario() {
  for (const id of CAMPOS) $(id).value = state.doc[id] || "";
  $("doctorSelect").value = state.doc.doctor_id || "";
  const paciente = state.patients.find((item) => identidad(item.patient_full_name) === identidad(state.doc.patient_full_name));
  $("patientSelect").value = paciente ? paciente.id : "";
  $("use_signature").checked = state.doc.use_signature !== false;
  refrescarListas();
  pintarCiclos();
  pausarAutoguardado(pintarHoja);
}

/* ---------- Hoja ---------- */

function parrafos(texto) {
  return lineasDe(texto).map((linea) => (/^[-•*]\s*/.test(linea) ? `<li>${esc(linea.replace(/^[-•*]\s*/, ""))}</li>` : `<p class="resumen">${esc(linea)}</p>`))
    .join("").replace(/(<li>.*?<\/li>)+/g, (lista) => `<ul class="secuencia">${lista}</ul>`);
}

function multilinea(texto) {
  return lineasDe(texto).map((linea) => esc(linea)).join("<br />");
}

function faltantes() {
  return OBLIGATORIOS.filter(([id]) => !String(state.doc[id] || "").trim());
}

function pintarHoja() {
  const doc = state.doc;
  const doctor = doctorActual() || {};
  const membrete = membreteDe(doctor);
  const sc = superficieCorporal(doc.weight, doc.height);
  const edad = edadEn(doc.patient_birth_date, doc.doc_date);
  const generales = [
    ["Nombre:", o(doc.patient_full_name, "Falta el nombre del paciente"), doc.patient_birth_date ? `F Nac ${esc(doc.patient_birth_date)}` : ""],
    ["Edad:", edad == null ? "" : `${edad} años`, doc.patient_sex ? `Sexo ${esc(doc.patient_sex)}` : ""],
    ["Somatometría:", [doc.weight ? `Peso ${esc(doc.weight)} kg` : "", doc.height ? `Talla ${esc(doc.height)} m` : "", sc ? `SC ${sc.toFixed(2)} m2` : ""].filter(Boolean).join(" · "), doc.ecog ? `ECOG ${esc(doc.ecog)}` : ""],
    ["Alergias:", esc(doc.allergies), ""],
    ["Comórbidos:", esc(doc.comorbidities), ""],
  ].filter(([, valor], i) => i === 0 || valor);
  // Los ciclos seguidos del mismo esquema comparten un encabezado.
  const esquemas = [];
  for (const ciclo of doc.cycles) {
    const ultimo = esquemas[esquemas.length - 1];
    if (ultimo && identidad(ultimo.scheme) === identidad(ciclo.scheme)) ultimo.ciclos.push(ciclo);
    else esquemas.push({ scheme: ciclo.scheme, ciclos: [ciclo] });
  }
  const hayReaccion = doc.cycles.some((ciclo) => String(ciclo.reaction || "").trim());

  $("paper").innerHTML = `
    ${membreteHTML(membrete.header)}
    <p class="lugar">${esc([doc.place, fechaLarga(doc.doc_date)].filter(Boolean).join(" a "))}</p>
    <h3 class="titulo">Resumen Clínico</h3>
    <h3>Datos generales</h3>
    <div class="datos">${generales.map(([nombre, valor, extra]) => `<b>${nombre}</b><span>${valor}</span><span>${extra}</span>`).join("")}</div>
    <h3>Diagnóstico</h3>
    <p class="rc-diagnostico">${o(doc.diagnosis, "Falta el diagnóstico")}${doc.stage.trim() ? ` · Etapa (AJCC 9a Edición): ${esc(doc.stage)}` : ""}</p>
    ${doc.background.trim() ? `<h3>Antecedentes</h3>${parrafos(doc.background)}` : ""}
    <h3>Tratamiento recibido</h3>
    ${esquemas.length ? esquemas.map((esquema) => `
      <p class="rc-esquema"><b>Esquema:</b> ${o(esquema.scheme, "Falta el nombre del esquema")} · ${esquema.ciclos.length} ciclo(s)</p>
      <table class="calendario rc-ciclos">
        <thead><tr><th>Ciclo</th><th>Fechas de aplicación</th><th>Observaciones del médico</th>${hayReaccion ? "<th>Reacción adversa y manejo</th>" : ""}</tr></thead>
        <tbody>${esquema.ciclos.map((ciclo) => `<tr>
          <td>${esc(ordinal(ciclo.cycle) || ciclo.cycle)}</td>
          <td>${o(ciclo.dates, "Falta la fecha")}</td>
          <td>${multilinea(ciclo.observations) || "Sin observaciones"}</td>
          ${hayReaccion ? `<td>${multilinea(ciclo.reaction) || "Sin reacciones adversas"}</td>` : ""}
        </tr>`).join("")}</tbody>
      </table>`).join("") : '<p class="vacio">Sin ciclos registrados: elige al paciente o agrega los ciclos.</p>'}
    ${esquemas.length && !hayReaccion ? '<p class="resumen">Sin reacciones adversas registradas durante los ciclos aplicados.</p>' : ""}
    <h3>Condición actual</h3>
    <p class="resumen">${o(doc.current_condition, "Falta la condición actual")}</p>
    <div class="pares rc-pronostico">
      <span>Pronóstico funcional:</span><span>${o(doc.functional_prognosis, "Falta el pronóstico funcional")}</span>
      <span>Pronóstico oncológico:</span><span>${o(doc.oncologic_prognosis, "Falta el pronóstico oncológico")}</span>
    </div>
    ${firmaHTML(doctor, doc.use_signature !== false, membrete.signature)}
    ${pieHTML(membrete.footer)}`;
  ajustarHoja();
  programarAutoguardado(() => Boolean(state.doc.id), () => guardar(true));
}

/* ---------- Acciones ---------- */

async function guardar(automatico = false) {
  if (!state.doc.patient_full_name.trim()) throw new Error("Elige o escribe el paciente antes de guardar.");
  clearTimeout(autoguardadoTimer);
  const saved = await postJson("/api/resumenes", state.doc);
  state.doc.id = saved.item.id;
  state.saved = [saved.item, ...state.saved.filter((item) => item.id !== saved.item.id)];
  refrescarListas();
  if (automatico) return;
  const faltan = faltantes();
  setStatus(faltan.length ? `Resumen guardado. Falta capturar: ${faltan.map(([, nombre]) => nombre).join(", ")}.` : "Resumen guardado. Desde ahora los cambios se guardan solos.");
}

function imprimir() {
  const faltan = faltantes();
  if (faltan.length) {
    $(faltan[0][0]).focus();
    $(faltan[0][0]).scrollIntoView({ block: "center" });
    return setStatus(`Antes de imprimir captura: ${faltan.map(([, nombre]) => nombre).join(", ")}.`);
  }
  return imprimirCon(["Resumen clínico", state.doc.patient_full_name].filter(Boolean).join(" - "));
}

function abrirPaciente(paciente) {
  state.doc = resumenDePaciente(paciente);
  const ciclos = actualizarCiclos();
  aFormulario();
  setStatus(`${ciclos} ciclo(s) tomados de indicaciones y bitácoras. Captura condición actual y pronósticos.`);
}

function conectar() {
  const informar = (error) => setStatus(error.message);
  for (const id of CAMPOS) $(id).addEventListener("input", () => { state.doc[id] = $(id).value; pintarHoja(); });
  $("doctorSelect").addEventListener("change", () => { state.doc.doctor_id = $("doctorSelect").value; pintarHoja(); });
  $("use_signature").addEventListener("change", () => { state.doc.use_signature = $("use_signature").checked; pintarHoja(); });
  $("patientSelect").addEventListener("change", () => {
    const paciente = state.patients.find((item) => item.id === $("patientSelect").value);
    if (!paciente) return;
    if (state.doc.id && !window.confirm("Se empezará un resumen nuevo para ese paciente. El resumen abierto ya está guardado. ¿Continuar?")) {
      aFormulario();
      return;
    }
    abrirPaciente(paciente);
  });
  $("refreshCycles").addEventListener("click", () => {
    if (!state.doc.patient_full_name.trim()) return setStatus("Elige primero al paciente.");
    const ciclos = actualizarCiclos();
    pintarCiclos();
    pintarHoja();
    return setStatus(ciclos ? `${ciclos} ciclo(s) actualizados; se conservó lo que corregiste a mano.` : "Este paciente no tiene indicaciones ni bitácoras guardadas.");
  });
  $("addCycle").addEventListener("click", () => {
    state.doc.cycles.push(cicloNuevo());
    pintarCiclos();
    pintarHoja();
    const tarjetas = $("cycles").querySelectorAll(".ciclo");
    tarjetas[tarjetas.length - 1].querySelector("input").focus();
  });
  $("saveDoc").addEventListener("click", () => guardar().catch(informar));
  $("printDoc").addEventListener("click", imprimir);
  $("newDoc").addEventListener("click", () => { state.doc = resumenNuevo(); aFormulario(); setStatus("Resumen nuevo: elige al paciente."); });
  $("loadSaved").addEventListener("click", () => {
    const item = state.saved.find((entry) => entry.id === $("savedSelect").value);
    if (!item) return;
    state.doc = { ...resumenNuevo(), ...JSON.parse(JSON.stringify(item)) };
    state.doc.cycles = (state.doc.cycles || []).map((ciclo) => cicloNuevo(ciclo));
    aFormulario();
    setStatus("Resumen abierto.");
  });
  $("deleteDoc").addEventListener("click", () => {
    if (!state.doc.id || !window.confirm("¿Eliminar este resumen guardado? No se puede deshacer.")) return;
    const id = state.doc.id;
    postJson("/api/resumenes/delete", { id }).then(() => {
      state.saved = state.saved.filter((item) => item.id !== id);
      state.doc = resumenNuevo();
      aFormulario();
      setStatus("Resumen eliminado.");
    }).catch(informar);
  });
  window.addEventListener("resize", ajustarHoja);
}

document.addEventListener("DOMContentLoaded", async () => {
  try {
    const [doctors, patients, indicaciones, bitacoras, saved] = await Promise.all([
      api("/api/doctors"), api("/api/patients"), api("/api/indicaciones"), api("/api/bitacoras"), api("/api/resumenes"),
    ]);
    state.doctors = doctors.items;
    state.patients = patients.items.sort((a, b) => String(a.patient_full_name).localeCompare(String(b.patient_full_name), "es"));
    state.indicaciones = indicaciones.items;
    state.bitacoras = bitacoras.items;
    state.saved = saved.items;
    llenarSelect($("doctorSelect"), state.doctors, (item) => nombreDoctor(item) || "Médico sin nombre", "Seleccionar médico");
    llenarSelect($("patientSelect"), state.patients, (item) => item.patient_full_name || "Paciente sin nombre", "Seleccionar paciente guardado");
    conectar();
    state.doc = resumenNuevo();
    // resumen.html?id=... abre un resumen guardado; ?paciente=Nombre arma uno nuevo (desde la Biblioteca).
    const params = new URLSearchParams(location.search);
    const guardado = state.saved.find((item) => item.id === params.get("id"));
    const paciente = state.patients.find((item) => identidad(item.patient_full_name) === identidad(params.get("paciente")));
    if (guardado) {
      state.doc = { ...resumenNuevo(), ...JSON.parse(JSON.stringify(guardado)) };
      state.doc.cycles = (state.doc.cycles || []).map((ciclo) => cicloNuevo(ciclo));
      aFormulario();
    } else if (paciente) {
      abrirPaciente(paciente);
    } else {
      aFormulario();
    }
  } catch (error) {
    setStatus(error.message);
  }
});
