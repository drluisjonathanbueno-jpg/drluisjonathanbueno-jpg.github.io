const state = {
  sessionId: null,
  template: null,
  values: {},
  doctors: [],
  patients: [],
  // Informes ya generados, con todas sus respuestas, y los campos que en pantalla vienen de ellos.
  informes: [],
  recordados: [],
  // Expediente del paciente en DocuMed (indicaciones, bitacoras y resumenes clinicos) y lo que de ahi se propone para el informe.
  indicaciones: [],
  bitacoras: [],
  resumenes: [],
  expediente: {},
  delExpediente: [],
  cotizaciones: [],
  // Frase de la nota de la que salio cada dato leido en el ultimo analisis.
  fuentes: {},
  signatureFile: null,
  // Campos del formato que ni la nota ni los perfiles contestaron en el ultimo analisis.
  pending: [],
  currentId: { doctor: null, patient: null },
  locked: { doctor: false, patient: false },
};

const PROFILE = {
  doctor: {
    ids: [
      "doctor_first_names",
      "doctor_last_name_father",
      "doctor_last_name_mother",
      "doctor_license",
      "doctor_specialty_license",
      "doctor_specialty",
      "doctor_rfc",
      "doctor_phone",
      "doctor_mobile",
      "doctor_email",
      "doctor_address",
    ],
    list: "doctors",
    endpoint: "/api/doctors",
    select: "doctorSelect",
    fields: "doctorFields",
    note: "doctorSavedNote",
    save: "saveDoctor",
    edit: "editDoctor",
    fresh: "newDoctor",
    saveLabel: "Guardar médico",
    emptyLabel: "Seleccionar médico guardado",
    label: (item) => fullDoctorName(item) || "Médico sin nombre",
  },
  patient: {
    ids: ["patient_full_name", "patient_age", "patient_weight", "patient_height", "patient_birth_date", "diagnosis"],
    list: "patients",
    endpoint: "/api/patients",
    select: "patientSelect",
    fields: "patientFields",
    note: "patientSavedNote",
    save: "savePatient",
    edit: "editPatient",
    fresh: "newPatient",
    saveLabel: "Guardar paciente",
    emptyLabel: "Seleccionar paciente guardado",
    label: (item) => item.patient_full_name || "Paciente sin nombre",
  },
};

const KNOWN_IDS = [...PROFILE.doctor.ids, ...PROFILE.patient.ids];
const DERIVED_KEYS = ["doctor_full_name", "patient_first_names", "patient_last_name_father", "patient_last_name_mother"];
const SIGNATURE_INK = [22, 58, 170];

const HOSPITALS_KEY = "fillinfo.hospitals";

// Agrupa los campos de cualquier formato por tema; lo no listado se decide por prefijo.
const SECTIONS = [
  ["Tramite y poliza", ["procedure_type", "policy_number", "care_cause"]],
  ["Paciente", []],
  ["Antecedentes", ["pathological_history", "cardiac_history", "hypertension_history", "diabetes_history", "hiv_history",
    "liver_history", "seizure_history", "surgical_history", "non_pathological_history", "smoking", "alcohol_use", "drug_use", "weight_loss", "gyneco_obstetric_history", "perinatal_history", "allergies", "comorbidities"]],
  ["Padecimiento y diagnóstico", [
    "condition_start_date", "first_consultation_date", "origin_condition", "symptoms", "diagnosis_date", "diagnosis", "diagnosis_cie10", "stage",
    "clinical_summary", "treatment_sequence",
    "tnm_stage", "condition_type", "condition_duration", "related_condition", "related_condition_detail",
    "disability", "disability_from", "disability_to", "future_treatment", "future_treatment_detail",
  ]],
  ["Exploracion y estudios", [
    "pulse", "respiration", "temperature", "blood_pressure", "ecog", "physical_exam", "studies", "physical_exam_studies", "current_status",
    "patient_current_state", "complications", "complications_date", "complications_detail",
  ]],
  ["Tratamiento y hospital", [
    "treatment_start_date", "treatment_kind", "treatment_request", "treatment", "surgical_equipment", "hospital_name", "hospital_city", "hospital_state",
    "stay_type", "treatment_schedule_date", "discharge_date", "additional_info",
  ]],
  ["Médico tratante", ["interconsultation"]],
  ["Cierre", ["document_date"]],
  ["Otros datos", []],
];


// "1 a 5, 8 y 15": dias de aplicacion elegidos en el minicalendario de Indicaciones.
function diasDelCicloTexto(dias) {
  const orden = [...new Set((dias || []).map(Number).filter((n) => n >= 1))].sort((a, b) => a - b);
  const tramos = [];
  for (const n of orden) {
    const ultimo = tramos[tramos.length - 1];
    if (ultimo && ultimo[1] + 1 === n) ultimo[1] = n; else tramos.push([n, n]);
  }
  const partes = tramos.map(([a, b]) => (a === b ? String(a) : `${a} a ${b}`));
  return partes.length > 1 ? `${partes.slice(0, -1).join(", ")} y ${partes[partes.length - 1]}` : (partes[0] || "");
}

function sectionOf(key) {
  const listed = SECTIONS.find(([, keys]) => keys.includes(key));
  if (listed) return listed[0];
  if (key.startsWith("patient_")) return "Paciente";
  if (key.startsWith("doctor_")) return "Médico tratante";
  return "Otros datos";
}

const $ = (id) => document.getElementById(id);

function setStatus(message) {
  $("status").textContent = message;
}

const MIN_PROCESSING_MS = 700;

let processingCount = 0;

// Muestra el logotipo pulsando mientras dura la tarea (carga de datos o cualquier accion).
async function withProcessing(task) {
  const started = Date.now();
  processingCount += 1;
  $("processing").classList.remove("hidden");
  try {
    return await task();
  } finally {
    const remaining = MIN_PROCESSING_MS - (Date.now() - started);
    if (remaining > 0) await new Promise((resolve) => setTimeout(resolve, remaining));
    processingCount -= 1;
    if (!processingCount) $("processing").classList.add("hidden");
  }
}

async function api(path, options = {}) {
  const response = await fetch(path, options);
  const data = await response.json();
  if (!response.ok || data.error) {
    throw new Error(data.error || "Error inesperado");
  }
  return data;
}

function fullDoctorName(item) {
  return [item.doctor_first_names, item.doctor_last_name_father, item.doctor_last_name_mother]
    .filter(Boolean)
    .join(" ");
}

function identityText(value) {
  return String(value || "")
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

function fillSelect(select, items, labelFn, emptyLabel) {
  select.innerHTML = "";
  const empty = document.createElement("option");
  empty.value = "";
  empty.textContent = emptyLabel;
  select.appendChild(empty);
  for (const item of items) {
    const option = document.createElement("option");
    option.value = item.id;
    option.textContent = labelFn(item);
    select.appendChild(option);
  }
}

function refreshSelect(kind) {
  const config = PROFILE[kind];
  fillSelect($(config.select), state[config.list], config.label, config.emptyLabel);
  $(config.select).value = state.currentId[kind] || "";
}

// "Sin Informe de Seguro": la nota se analiza solo para tomar sus datos; no se llena ningun PDF.
function sinInforme() {
  const selected = $("templateSelect").selectedOptions[0];
  return Boolean(selected && selected.dataset.noPdf);
}

function updatePdfRequirement() {
  const selected = $("templateSelect").selectedOptions[0];
  const hasPdf = Boolean(selected && selected.dataset.hasPdf);
  const soloNota = sinInforme();
  $("pdfLabel").classList.toggle("hidden", soloNota);
  $("noPdfHint").classList.toggle("hidden", !soloNota);
  // Las secciones de PDF solo aplican cuando hay informe que llenar.
  $("exportPanel").classList.toggle("hidden", soloNota);
  $("previewPanel").classList.toggle("hidden", soloNota);
  $("noteDataPanel").classList.toggle("hidden", !soloNota);
  if (soloNota) $("pdfInput").value = "";
  $("pdfInput").required = !hasPdf && !soloNota;
  $("pdfHint").textContent = hasPdf
    ? "No hace falta cargarlo: se usa el formato en blanco de la aseguradora seleccionada."
    : "Esta plantilla no incluye el formato en blanco: carga el PDF del informe.";
}

async function loadInitialData() {
  api("/api/informes").then((data) => { state.informes = data.items || []; refreshReuseList(); }).catch(() => {});
  for (const tipo of ["indicaciones", "bitacoras", "resumenes", "cotizaciones"]) {
    api(`/api/${tipo}`).then((data) => { state[tipo] = data.items || []; }).catch(() => {});
  }
  const [templates, doctors, patients] = await Promise.all([
    api("/api/templates"),
    api("/api/doctors"),
    api("/api/patients"),
  ]);

  const templateSelect = $("templateSelect");
  templateSelect.innerHTML = "";
  for (const item of templates.templates) {
    const option = document.createElement("option");
    option.value = item.id;
    option.textContent = item.ready ? item.name : `${item.name} (pendiente)`;
    option.disabled = !item.ready;
    option.dataset.hasPdf = item.has_pdf ? "1" : "";
    option.dataset.noPdf = item.no_pdf ? "1" : "";
    templateSelect.appendChild(option);
  }
  templateSelect.value = "gnp";
  templateSelect.addEventListener("change", () => {
    updatePdfRequirement();
    // Con un informe ya en pantalla, cambiar de aseguradora lo pasa a su formato sin volver a subir la nota.
    if (state.sessionId) withProcessing(cambiarAseguradora).catch((error) => setStatus(error.message));
  });
  updatePdfRequirement();

  state.doctors = doctors.items;
  state.patients = patients.items;
  refreshSelect("doctor");
  refreshSelect("patient");
  refreshReuseList();
  // El medico guardado mas reciente queda cargado desde el inicio.
  if (state.doctors.length) applyProfile("doctor", state.doctors[0]);
  updateProfileActions("doctor");
  updateProfileActions("patient");
  // /?informe=Nombre (desde la Biblioteca) deja elegido al paciente para un informe nuevo con sus datos guardados.
  const paraInforme = findSavedPatient(new URLSearchParams(location.search).get("informe"));
  if (paraInforme) {
    $("reusePatient").value = paraInforme.id;
    $("reuseBox").scrollIntoView({ block: "center" });
    setStatus("Elige la aseguradora en \"Informe a llenar\" y pulsa \"Llenar con datos guardados\".");
  }
  // /?paciente=Nombre (desde la Biblioteca) abre a ese paciente listo para modificar sus datos.
  const pedido = findSavedPatient(new URLSearchParams(location.search).get("paciente"));
  if (pedido) {
    $(PROFILE.patient.select).value = pedido.id;
    modifyPatient();
    $("patientFields").scrollIntoView({ block: "center" });
  }
}

function syncDerivedValues() {
  state.values.doctor_full_name = [
    state.values.doctor_first_names,
    state.values.doctor_last_name_father,
    state.values.doctor_last_name_mother,
  ]
    .filter(Boolean)
    .join(" ");
  const fullName = String(state.values.patient_full_name || "").trim();
  if (!fullName) return;
  const joined = [
    state.values.patient_first_names,
    state.values.patient_last_name_father,
    state.values.patient_last_name_mother,
  ]
    .filter(Boolean)
    .join(" ");
  const parts = fullName.split(/\s+/);
  if (identityText(joined) !== identityText(fullName) && parts.length >= 3) {
    state.values.patient_first_names = parts.slice(0, -2).join(" ");
    state.values.patient_last_name_father = parts.at(-2);
    state.values.patient_last_name_mother = parts.at(-1);
  }
}

function syncKnownInputsToValues() {
  for (const id of KNOWN_IDS) {
    const el = $(id);
    if (el && el.value) state.values[id] = el.value;
  }
  syncDerivedValues();
}

function mirrorToCards(keys) {
  document.querySelectorAll("[data-key]").forEach((el) => {
    if (!keys.includes(el.dataset.key)) return;
    el.value = state.values[el.dataset.key] || "";
    autosize(el);
  });
  updateProgress();
}

function onProfileInput(id) {
  state.values[id] = $(id).value;
  syncDerivedValues();
  mirrorToCards([id, ...DERIVED_KEYS]);
}

function updateProfileActions(kind) {
  const config = PROFILE[kind];
  const locked = state.locked[kind];
  const saved = Boolean(state.currentId[kind]);
  for (const id of config.ids) $(id).readOnly = locked;
  $(config.fields).classList.toggle("locked", locked);
  $(config.note).classList.toggle("hidden", !locked);
  $(config.save).classList.toggle("hidden", locked);
  $(config.save).textContent = saved ? "Guardar cambios" : config.saveLabel;
  $(config.edit).classList.toggle("hidden", !locked);
  $(config.fresh).classList.toggle("hidden", !saved);
  if (kind === "doctor") updateSignatureView();
}

function updateSignatureView() {
  const locked = state.locked.doctor;
  const has = Boolean(state.signatureFile);
  $("signatureImage").classList.toggle("hidden", !has);
  $("signatureEmpty").classList.toggle("hidden", has);
  if (has) $("signatureImage").src = `/files/signatures/${encodeURIComponent(state.signatureFile)}`;
  $("signatureInput").disabled = locked;
  $("signatureButton").classList.toggle("hidden", locked);
  $("removeSignature").classList.toggle("hidden", locked || !has);
  $("signatureStatus").textContent = has
    ? "Firma del médico lista (tinta azul, sin fondo)."
    : 'Sin firma capturada: agrégala en "2. Médico tratante".';
}

function applyProfile(kind, item) {
  const config = PROFILE[kind];
  for (const id of config.ids) {
    if (!item[id]) continue;
    $(id).value = item[id];
    state.values[id] = item[id];
  }
  if (kind === "doctor") state.signatureFile = item.signature_file || null;
  state.currentId[kind] = item.id;
  state.locked[kind] = true;
  $(config.select).value = item.id;
  syncDerivedValues();
  mirrorToCards([...config.ids, ...DERIVED_KEYS]);
  updateProfileActions(kind);
}

function clearProfile(kind) {
  const config = PROFILE[kind];
  for (const id of config.ids) {
    $(id).value = "";
    state.values[id] = "";
  }
  if (kind === "doctor") state.signatureFile = null;
  state.currentId[kind] = null;
  state.locked[kind] = false;
  $(config.select).value = "";
  syncDerivedValues();
  updateProfileActions(kind);
}

function applySelected(kind) {
  const config = PROFILE[kind];
  const item = state[config.list].find((entry) => entry.id === $(config.select).value);
  if (!item) return;
  clearProfile(kind);
  applyProfile(kind, item);
}

function startNewProfile(kind) {
  clearProfile(kind);
  mirrorToCards([...PROFILE[kind].ids, ...DERIVED_KEYS]);
  $(PROFILE[kind].ids[0]).focus();
}

// "Modificar datos": carga al paciente elegido (o el que ya esta en pantalla) y deja sus campos listos para editar.
function modifyPatient() {
  const config = PROFILE.patient;
  const chosen = state.patients.find((entry) => entry.id === $(config.select).value);
  if (chosen && chosen.id !== state.currentId.patient) {
    clearProfile("patient");
    applyProfile("patient", chosen);
  }
  if (!state.currentId.patient) throw new Error("Elige primero un paciente guardado de la lista.");
  state.locked.patient = false;
  updateProfileActions("patient");
  $("patient_weight").focus();
  setStatus('Modifica peso, talla, diagnóstico o fecha de nacimiento y pulsa "Guardar cambios".');
}

function unlockProfile(kind) {
  state.locked[kind] = false;
  updateProfileActions(kind);
  $(PROFILE[kind].ids[0]).focus();
}

async function saveProfile(kind) {
  const config = PROFILE[kind];
  const item = {};
  for (const id of config.ids) item[id] = $(id).value.trim();
  const hasName = kind === "doctor" ? fullDoctorName(item) : item.patient_full_name;
  if (!hasName) throw new Error("Escribe el nombre antes de guardar.");
  if (kind === "doctor") item.signature_file = state.signatureFile || "";
  if (state.currentId[kind]) item.id = state.currentId[kind];
  const saved = await api(config.endpoint, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(item),
  });
  const existed = state[config.list].some((entry) => entry.id === saved.item.id);
  state[config.list] = [saved.item, ...state[config.list].filter((entry) => entry.id !== saved.item.id)];
  refreshSelect(kind);
  applyProfile(kind, saved.item);
  const who = kind === "doctor" ? "Médico" : "Paciente";
  setStatus(existed ? `${who} actualizado` : `${who} guardado`);
}

function hasValue(key) {
  return Boolean(String(state.values[key] || "").trim());
}

function setValue(key, value) {
  state.values[key] = value;
  const known = KNOWN_IDS.includes(key) ? $(key) : null;
  if (known && !known.readOnly) known.value = value;
  updateProgress();
}

function autosize(el) {
  if (el.tagName !== "TEXTAREA") return;
  el.style.height = "auto";
  el.style.height = `${el.scrollHeight + 2}px`;
}

// Mismas formas de fecha que entiende el servidor: dd/mm/aaaa, "12 de mayo de 2026", "mayo 2026", mm/aaaa.
function isDateLike(value) {
  const text = String(value || "").trim().toLowerCase();
  if (!text) return true;
  const months = "enero|febrero|marzo|abril|mayo|junio|julio|agosto|septiembre|setiembre|octubre|noviembre|diciembre";
  return /\d{1,2}\s*[/.\-]\s*\d{1,2}\s*[/.\-]\s*(\d{4}|\d{2})\b/.test(text)
    || new RegExp(`(${months})\\s*(de|del)?\\s*\\d{4}`).test(text)
    || /\b\d{1,2}\s*[/.\-]\s*\d{4}\b/.test(text);
}

function savedHospitals() {
  try {
    const items = JSON.parse(localStorage.getItem(HOSPITALS_KEY) || "[]");
    return Array.isArray(items) ? items : [];
  } catch (error) {
    return [];
  }
}

function refreshHospitalList() {
  const list = $("hospitalList");
  list.innerHTML = "";
  for (const name of savedHospitals()) {
    const option = document.createElement("option");
    option.value = name;
    list.appendChild(option);
  }
}

function rememberHospital(name) {
  const clean = String(name || "").trim();
  if (!clean) return;
  const items = [clean, ...savedHospitals().filter((item) => identityText(item) !== identityText(clean))];
  try {
    localStorage.setItem(HOSPITALS_KEY, JSON.stringify(items.slice(0, 12)));
  } catch (error) {
    // Sin almacenamiento local solo se pierden las sugerencias.
  }
  refreshHospitalList();
}

function choiceControl(field, value) {
  const wrap = document.createElement("div");
  wrap.className = "choice";
  wrap.setAttribute("role", "group");
  const hidden = document.createElement("input");
  hidden.type = "hidden";
  hidden.dataset.key = field.key;
  // "multiple": se pueden marcar varias opciones (p. ej. Adquirido y Crónico); se guardan como "Adquirido, Cronico".
  const valores = String(value || "").split(field.multiple ? /\s*,\s*/ : /$^/).filter((v) => field.options.some((option) => option.value === v));
  hidden.value = field.multiple ? valores.join(", ") : (field.options.some((option) => option.value === value) ? value : "");
  wrap.appendChild(hidden);
  const elegidos = () => (field.multiple ? hidden.value.split(/\s*,\s*/).filter(Boolean) : [hidden.value]);
  const paint = () => {
    wrap.querySelectorAll("button").forEach((button) => {
      button.setAttribute("aria-pressed", String(elegidos().includes(button.dataset.value)));
    });
  };
  for (const option of field.options) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "choice-option";
    button.dataset.value = option.value;
    button.textContent = option.value;
    button.addEventListener("click", () => {
      // Volver a pulsar la opcion elegida la deja sin seleccionar.
      if (field.multiple) {
        const actuales = elegidos();
        const nuevos = actuales.includes(option.value) ? actuales.filter((v) => v !== option.value) : [...actuales, option.value];
        // En el orden del formato, no en el que se pulsaron.
        hidden.value = field.options.map((item) => item.value).filter((v) => nuevos.includes(v)).join(", ");
      } else {
        hidden.value = hidden.value === option.value ? "" : option.value;
      }
      paint();
      setValue(field.key, hidden.value);
    });
    wrap.appendChild(button);
  }
  paint();
  return wrap;
}

function dateControl(field, value) {
  const wrap = document.createElement("div");
  wrap.className = "date-row";
  const text = document.createElement("input");
  text.dataset.key = field.key;
  text.value = value || "";
  text.placeholder = "dd/mm/aaaa";
  text.inputMode = "numeric";
  const picker = document.createElement("input");
  picker.type = "date";
  picker.className = "date-pick";
  picker.setAttribute("aria-label", `Elegir en calendario: ${field.label || field.key}`);
  const check = () => wrap.classList.toggle("invalid", !isDateLike(text.value));
  text.addEventListener("input", () => {
    setValue(field.key, text.value);
    check();
  });
  picker.addEventListener("change", () => {
    if (!picker.value) return;
    const [year, month, day] = picker.value.split("-");
    text.value = `${day}/${month}/${year}`;
    setValue(field.key, text.value);
    check();
  });
  check();
  wrap.append(text, picker);
  return wrap;
}

function isLongField(field) {
  return Boolean(field.multiline || field.pdf_lines || Number(field.h || 0) > 22)
    || String(state.values[field.key] || "").length > 70;
}

function fieldControl(field) {
  const value = state.values[field.key];
  if (field.type === "choice") return choiceControl(field, value);
  if (field.type === "date") return dateControl(field, value);
  const el = document.createElement(isLongField(field) ? "textarea" : "input");
  el.value = value || "";
  el.dataset.key = field.key;
  if (field.key === "hospital_name") el.setAttribute("list", "hospitalList");
  el.addEventListener("input", () => {
    setValue(field.key, el.value);
    autosize(el);
  });
  return el;
}

// Un campo por dato: si el formato lo pide en varios lugares, se captura una sola vez.
function templateFields() {
  const fields = [];
  for (const field of (state.template && state.template.fields) || []) {
    if (field.type === "signature") continue;
    const first = fields.find((item) => item.key === field.key);
    if (first) first.alsoFills.push(field.label || field.key);
    else fields.push({ ...field, alsoFills: [] });
  }
  return fields;
}

// Campos que el formato pide juntos ("from"): p. ej. exploracion fisica + estudios en un solo recuadro.
function completarCombinados() {
  for (const field of templateFields()) {
    if (!Array.isArray(field.from) || hasValue(field.key)) continue;
    const partes = field.from.map((key) => String(state.values[key] || "").trim()).filter(Boolean);
    if (partes.length) state.values[field.key] = partes.join(". ").replace(/\.\.\s/g, ". ");
  }
}

function missingKeys() {
  completarCombinados();
  return templateFields().filter((field) => !hasValue(field.key)).map((field) => field.key);
}

function fieldCard(field, pending) {
  const card = document.createElement("div");
  card.className = "field-card";
  card.dataset.card = field.key;
  if (pending) card.classList.add("question");
  if (isLongField(field)) card.classList.add("wide");
  const label = document.createElement("div");
  label.className = "field-label";
  const name = document.createElement("span");
  name.textContent = field.label || field.key;
  label.appendChild(name);
  if (pending) {
    const chip = document.createElement("span");
    chip.className = "field-chip";
    label.appendChild(chip);
  } else if (state.delExpediente.includes(field.key)) {
    // Dato redactado con lo que DocuMed tiene del paciente: sus indicaciones, bitacoras y resumen clinico.
    const chip = document.createElement("span");
    chip.className = "field-chip expediente";
    chip.textContent = "Del expediente";
    label.appendChild(chip);
    card.classList.add("recordado");
  } else if (state.recordados.includes(field.key)) {
    // Dato que no viene de la nota de hoy sino de un informe anterior del paciente: conviene revisarlo.
    const chip = document.createElement("span");
    chip.className = "field-chip recordado";
    chip.textContent = "De informe anterior";
    label.appendChild(chip);
    card.classList.add("recordado");
  }
  card.appendChild(label);
  card.appendChild(fieldControl(field));
  if (field.type === "date") {
    const hint = document.createElement("div");
    hint.className = "field-hint date-hint";
    hint.textContent = "No se reconoce la fecha. Usa dd/mm/aaaa.";
    card.appendChild(hint);
  }
  if (field.alsoFills.length) {
    const hint = document.createElement("div");
    hint.className = "field-hint";
    hint.textContent = `Tambien se escribe en: ${field.alsoFills.join(", ")}.`;
    card.appendChild(hint);
  }
  // De que frase de la nota salio el dato, mientras no se haya cambiado a mano.
  const fuente = state.fuentes[field.key];
  if (fuente && !pending && String(state.values[field.key] || "").trim() && !state.delExpediente.includes(field.key) && !state.recordados.includes(field.key)) {
    const origen = document.createElement("div");
    origen.className = "field-hint fuente-nota";
    // Un dato que la consulta leida no repite viene de una consulta anterior de la misma nota.
    const donde = fuente.consultation !== undefined
      ? `De la consulta ${fuente.consultation ? `del ${fuente.consultation}` : "anterior"}`
      : "En la nota";
    if (fuente.match) {
      const marca = document.createElement("mark");
      marca.textContent = fuente.match.length > 150 ? `${fuente.match.slice(0, 150).trim()}…` : fuente.match;
      origen.append(`${donde}: «…`, fuente.before.replace(/^\S*\s/, ""), marca, fuente.after.replace(/\s\S*$/, ""), "…»");
    } else {
      origen.append(`${donde}.`);
    }
    card.appendChild(origen);
  }
  if (field.key === "diagnosis_cie10") {
    const caja = document.createElement("div");
    caja.className = "cie-sugerencias";
    card.appendChild(caja);
    card.classList.add("wide");
    const control = card.querySelector("[data-key]");
    // Las sugerencias cambian al escribir en el propio campo (para buscar por nombre o por codigo).
    if (control) control.addEventListener("input", () => pintarSugerenciasCie(caja, control));
    pintarSugerenciasCie(caja, control);
  }
  // El expediente propone otra redaccion para este campo: se puede tomar con un toque.
  const propuesto = state.expediente[field.key];
  if (propuesto && String(state.values[field.key] || "").trim() !== propuesto) {
    const usar = document.createElement("button");
    usar.type = "button";
    usar.className = "link-expediente";
    usar.textContent = hasValue(field.key) ? "Usar el del expediente (indicaciones y bitacoras)" : "Llenar con el expediente";
    usar.title = propuesto;
    usar.addEventListener("click", () => {
      collectValues();
      state.values[field.key] = propuesto;
      state.delExpediente = [...new Set([...state.delExpediente, field.key])];
      state.recordados = state.recordados.filter((key) => key !== field.key);
      state.pending = state.pending.filter((key) => key !== field.key);
      renderFields();
      focusField(field.key);
    });
    card.appendChild(usar);
  }
  return card;
}

function fieldGroups(parent, fields, pending) {
  for (const [title] of SECTIONS) {
    const group = fields.filter((field) => sectionOf(field.key) === title);
    if (!group.length) continue;
    const box = document.createElement(pending ? "div" : "details");
    box.className = "field-group";
    if (!pending) box.open = true;
    const head = document.createElement(pending ? "h4" : "summary");
    head.textContent = `${title} (${group.length})`;
    box.appendChild(head);
    const grid = document.createElement("div");
    grid.className = "fields";
    for (const field of group) grid.appendChild(fieldCard(field, pending));
    box.appendChild(grid);
    parent.appendChild(box);
  }
}

function fieldBlock(title, text, className) {
  const block = document.createElement("div");
  block.className = `field-block ${className}`;
  const head = document.createElement("h3");
  head.textContent = title;
  const intro = document.createElement("p");
  intro.className = "hint";
  intro.textContent = text;
  block.append(head, intro);
  return block;
}

function renderFields() {
  const container = $("fieldsGrid");
  const fields = templateFields();
  if (!fields.length) {
    container.className = "fields-empty";
    container.textContent = "La plantilla seleccionada aún no tiene campos configurados.";
    return;
  }

  container.className = "fields-review";
  container.innerHTML = "";
  const asked = fields.filter((field) => state.pending.includes(field.key));
  const found = fields.filter((field) => !state.pending.includes(field.key));
  if (asked.length) {
    const block = fieldBlock(
      "Preguntas por contestar",
      "La nota de Word no trae estos datos que pide el formato. Contéstalos aquí; lo que dejes vacío saldrá en blanco en el PDF.",
      "questions",
    );
    block.id = "pendingBlock";
    fieldGroups(block, asked, true);
    container.appendChild(block);
  } else {
    const done = document.createElement("div");
    done.className = "saved-note";
    done.textContent = "La nota y los perfiles guardados contestaron todos los campos de este formato.";
    container.appendChild(done);
  }
  if (found.length) {
    const block = fieldBlock(
      "Datos tomados de la nota y de los perfiles",
      "Revisa que estén correctos; puedes corregirlos aquí mismo.",
      "detected",
    );
    fieldGroups(block, found, false);
    container.appendChild(block);
  }
  container.querySelectorAll("textarea").forEach(autosize);
  updateProgress();
}

// Actualiza el avance y marca cada pregunta como contestada o pendiente.
function updateProgress() {
  const fields = templateFields();
  if (!fields.length) return;
  const answered = fields.filter((field) => hasValue(field.key)).length;
  const left = fields.length - answered;
  $("fieldCount").textContent = left
    ? `${answered} de ${fields.length} contestados - faltan ${left}`
    : `${fields.length} de ${fields.length} contestados`;
  $("fieldCount").classList.toggle("warn", left > 0);
  $("fieldProgress").classList.remove("hidden");
  $("fieldProgressBar").style.width = `${Math.round((answered / fields.length) * 100)}%`;
  document.querySelectorAll(".field-card.question").forEach((card) => {
    const done = hasValue(card.dataset.card);
    card.classList.toggle("answered", done);
    card.querySelector(".field-chip").textContent = done ? "Contestado" : "Por contestar";
  });
}

function findSavedPatient(name) {
  const wanted = identityText(name);
  return wanted ? state.patients.find((patient) => identityText(patient.patient_full_name) === wanted) : null;
}

function loadPatientFromNote(values) {
  // Los datos del paciente vienen de cada nota: no se arrastran los del analisis anterior.
  if (!values.patient_full_name) return null;
  const note = { ...values };
  clearProfile("patient");
  for (const id of PROFILE.patient.ids) {
    if (note[id]) $(id).value = note[id];
  }
  const saved = findSavedPatient(note.patient_full_name);
  if (!saved) return null;
  for (const id of PROFILE.patient.ids) {
    // El diagnostico guardado manda; del resto, la nota es lo mas reciente.
    if (saved[id] && (id === "diagnosis" || !$(id).value)) $(id).value = saved[id];
  }
  state.currentId.patient = saved.id;
  state.locked.patient = true;
  $(PROFILE.patient.select).value = saved.id;
  updateProfileActions("patient");
  return saved;
}

/* ---------- Sugerencia de codigo CIE-10 ---------- */

// Botones con los codigos que corresponden al diagnostico; el elegido se escribe en el campo con un toque.
function pintarSugerenciasCie(caja, control) {
  const escrito = control ? control.value.trim() : String(state.values.diagnosis_cie10 || "").trim();
  const elegido = descripcionCie10(escrito) ? escrito.toUpperCase() : "";
  // Lo escrito en el campo, si no es ya un codigo del catalogo, sirve para buscar; si no, se usa el diagnostico.
  const diagnostico = String(($("diagnosis") && $("diagnosis").value) || state.values.diagnosis || "");
  let sugeridos = escrito && !elegido ? sugerirCie10(escrito) : [];
  const porDiagnostico = sugerirCie10(diagnostico);
  if (!sugeridos.length) sugeridos = porDiagnostico;
  if (elegido && !sugeridos.some((item) => item.codigo === elegido)) sugeridos = [{ codigo: elegido, nombre: descripcionCie10(elegido) }, ...sugeridos];
  caja.innerHTML = "";
  const nota = document.createElement("div");
  nota.className = "field-hint";
  nota.textContent = sugeridos.length
    ? "Sugeridos por el diagnostico: toca uno para usarlo. Tambien puedes escribir un sitio (\"pulmon\") o el inicio de un codigo (\"C18\")."
    : "Sin sugerencia para este diagnostico: escribe el codigo, o un sitio (\"pulmon\") para buscarlo.";
  caja.appendChild(nota);
  for (const item of sugeridos) {
    const boton = document.createElement("button");
    boton.type = "button";
    boton.className = "cie-opcion";
    boton.setAttribute("aria-pressed", String(item.codigo === elegido));
    const codigo = document.createElement("b");
    codigo.textContent = item.codigo;
    boton.append(codigo, ` ${item.nombre}`);
    boton.addEventListener("click", () => {
      if (control) control.value = item.codigo;
      setValue("diagnosis_cie10", item.codigo);
      state.pending = state.pending.filter((key) => key !== "diagnosis_cie10");
      pintarSugerenciasCie(caja, control);
      setStatus(`CIE-10 ${item.codigo}: ${item.nombre}.`);
    });
    caja.appendChild(boton);
  }
}

// Al corregir el diagnostico, las sugerencias del CIE-10 se actualizan.
document.addEventListener("input", (event) => {
  const origen = event.target;
  if (!origen || !(origen.id === "diagnosis" || (origen.dataset && origen.dataset.key === "diagnosis"))) return;
  const caja = document.querySelector(".cie-sugerencias");
  if (caja) pintarSugerenciasCie(caja, caja.parentElement.querySelector("[data-key]"));
});

/* ---------- Respuestas guardadas de informes anteriores ---------- */

// Lo que no se arrastra de un informe a otro: la fecha del documento y los datos del medico (salen de su perfil).
function seRecuerda(key) {
  return key !== "document_date" && !key.startsWith("doctor_");
}

// Todo lo que DocuMed ya sabe de un paciente: su registro y las respuestas de sus informes (manda el mas reciente).
function memoriaDe(nombre) {
  const buscado = identityText(nombre);
  const valores = {};
  if (!buscado) return valores;
  const paciente = findSavedPatient(nombre) || {};
  for (const [key, value] of Object.entries(paciente)) {
    if (key !== "id" && typeof value === "string" && value.trim()) valores[key] = value;
  }
  const suyos = state.informes
    .filter((item) => identityText(item.patient_full_name) === buscado && item.values)
    .sort((a, b) => String(a.doc_date).localeCompare(String(b.doc_date)));
  for (const informe of suyos) {
    for (const [key, value] of Object.entries(informe.values)) {
      if (seRecuerda(key) && String(value).trim()) valores[key] = String(value);
    }
  }
  return valores;
}

/* ---------- Expediente: tratamiento redactado desde indicaciones, bitacoras y resumen clinico ---------- */

function fechaMx(iso) {
  const partes = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(iso || ""));
  return partes ? `${partes[3]}/${partes[2]}/${partes[1]}` : "";
}

function hoyIso() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

function sumarDiasIso(iso, dias) {
  const partes = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(iso || ""));
  if (!partes) return "";
  const d = new Date(Number(partes[1]), Number(partes[2]) - 1, Number(partes[3]) + dias);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

// Dosis total de un medicamento dosificado por m2 (superficie de DuBois) o por kg; "" si es dosis fija o faltan datos.
function dosisTotalInforme(med, indicacion) {
  if (med.total_manual && String(med.total || "").trim()) return String(med.total).trim();
  const dosis = parseFloat(String(med.dose || "").replace(",", "."));
  const kg = parseFloat(String(indicacion.weight || "").replace(",", "."));
  let cm = parseFloat(String(indicacion.height || "").replace(",", "."));
  if (!Number.isFinite(dosis) || !Number.isFinite(kg)) return "";
  const unidad = String(med.unit || "");
  if (unidad.endsWith("/kg")) return String(Math.round(dosis * kg));
  if (!unidad.endsWith("/m²") || !Number.isFinite(cm)) return "";
  if (cm < 3) cm *= 100;
  const sc = Math.round(0.007184 * (kg ** 0.425) * (cm ** 0.725) * 100) / 100;
  const total = dosis * sc;
  return total >= 10 ? String(Math.round(total)) : String(Math.round(total * 10) / 10);
}

function medicamentoInforme(med, indicacion) {
  const unidad = String(med.unit || "");
  const dosis = String(med.dose || "").trim();
  const total = dosisTotalInforme(med, indicacion);
  const partes = [String(med.drug || "").trim()];
  if (dosis) partes.push(unidad === "AUC" ? `AUC ${dosis}` : `${dosis} ${unidad}`.trim());
  if (total && total !== dosis) partes.push(`(${total} ${unidad === "AUC" ? "mg" : unidad.split("/")[0]})`);
  if (med.route) partes.push(med.route);
  if (String(med.schedule || "").trim()) partes.push(String(med.schedule).trim());
  return partes.filter(Boolean).join(" ");
}

// Lo que el expediente del paciente permite proponer para el informe. Solo trae las claves que pudo redactar.
function expedienteDe(nombre) {
  const buscado = identityText(nombre);
  const propuesta = {};
  if (!buscado) return propuesta;
  const suyo = (lista) => lista.filter((item) => identityText(item.patient_full_name) === buscado);
  const fechaDe = (item) => String(item.application_date || (item.calendar || {}).start || item.first_date || item.doc_date || "");
  const indicaciones = suyo(state.indicaciones).sort((a, b) => fechaDe(b).localeCompare(fechaDe(a)));
  const bitacoras = suyo(state.bitacoras);
  const resumen = suyo(state.resumenes).sort((a, b) => String(b.doc_date || "").localeCompare(String(a.doc_date || "")))[0];
  const ultima = indicaciones[0];
  const hoy = hoyIso();

  if (ultima) {
    const cal = ultima.calendar || {};
    const grupos = (ultima.groups || []).filter((grupo) => !grupo.none && (grupo.items || []).some((med) => String(med.drug || "").trim()));
    const esquema = [ultima.scheme_name, ultima.scheme_drugs && identityText(ultima.scheme_drugs) !== identityText(ultima.scheme_name) ? `(${ultima.scheme_drugs})` : ""].filter(Boolean).join(" ");
    const frases = [];
    const plan = [
      esquema ? `Tratamiento sistémico ambulatorio con esquema ${esquema}` : "Tratamiento sistémico ambulatorio",
      ultima.cycle_number ? `ciclo ${ultima.cycle_number}${parseInt(cal.cycles, 10) > 1 ? ` de ${cal.cycles} programados` : ""}` : "",
      cal.cycle_days ? `cada ${cal.cycle_days} días` : "",
      (cal.app_days || []).length > 1
        ? `con aplicación los días ${diasDelCicloTexto(cal.app_days)} de cada ciclo`
        : parseInt(cal.treatment_days, 10) > 1 ? `con ${cal.treatment_days} días de aplicación por ciclo` : "",
    ].filter(Boolean).join(", ");
    frases.push(`${plan}.`);
    grupos.forEach((grupo, i) => {
      const meds = grupo.items.filter((med) => String(med.drug || "").trim());
      // De la premedicacion basta el nombre; de la quimioterapia y la terapia biologica, dosis, via y dias.
      const esPremed = i === 0 && /premed/i.test(grupo.title || "");
      frases.push(`${grupo.title}: ${meds.map((med) => (esPremed ? String(med.drug).trim() : medicamentoInforme(med, ultima))).join("; ")}.`);
    });
    propuesta.treatment = frases.join(" ");
    if (ultima.stage) propuesta.tnm_stage = ultima.stage;

    // Proxima aplicacion: la fecha de las indicaciones si aun no pasa, o el siguiente ciclo del calendario.
    const inicio = String(ultima.application_date || cal.start || "");
    const cada = parseInt(cal.cycle_days, 10) || 0;
    const ciclos = parseInt(cal.cycles, 10) || 1;
    let proxima = "";
    if (inicio) {
      for (let ciclo = 0; ciclo < Math.max(1, ciclos) && !proxima; ciclo += 1) {
        const fecha = cada ? sumarDiasIso(inicio, cada * ciclo) : inicio;
        if (fecha >= hoy) proxima = fecha;
        if (!cada) break;
      }
    }
    if (proxima) propuesta.treatment_schedule_date = fechaMx(proxima);
  }

  // Ciclos del expediente, con su primera fecha: de la bitacora si existe, o de las indicaciones.
  const ciclos = [];
  for (const indicacion of indicaciones) {
    const bitacora = bitacoras.find((item) => item.indicacion_id === indicacion.id || (String(item.cycle_number || "") === String(indicacion.cycle_number || "") && item.first_date === indicacion.application_date));
    const fecha = (bitacora && (bitacora.first_date || (bitacora.dates || [])[0])) || indicacion.application_date || "";
    if (fecha) ciclos.push({ ciclo: indicacion.cycle_number || "", esquema: indicacion.scheme_name || "", fecha });
  }
  ciclos.sort((a, b) => a.fecha.localeCompare(b.fecha));
  if (ciclos.length) {
    propuesta.treatment_start_date = fechaMx(ciclos[0].fecha);
    const aplicados = ciclos.filter((ciclo) => ciclo.fecha <= hoy);
    const programados = ciclos.filter((ciclo) => ciclo.fecha > hoy);
    const lista = (grupo) => grupo.map((ciclo) => `${ciclo.esquema ? `${ciclo.esquema} ` : ""}ciclo ${ciclo.ciclo || "s/n"} el ${fechaMx(ciclo.fecha)}`).join("; ");
    propuesta.additional_info = [
      aplicados.length ? `Ciclos aplicados: ${lista(aplicados)}.` : "",
      programados.length ? `Ciclos programados: ${lista(programados)}.` : "",
    ].filter(Boolean).join(" ");
  }

  // Presupuesto de honorarios: de la cotizacion mas reciente del paciente.
  const cotizacion = suyo(state.cotizaciones).sort((a, b) => String(b.doc_date || "").localeCompare(String(a.doc_date || "")))[0];
  const medicos = cotizacion && (cotizacion.sections || []).find((seccion) => seccion.key === "medicos");
  if (medicos) {
    const numero = (valor) => parseFloat(String(valor == null ? "" : valor).replace(/[$,\s]/g, "")) || 0;
    const pesos = (valor) => `$${valor.toLocaleString("es-MX", { maximumFractionDigits: 2 })}`;
    const porCiclo = (medicos.items || []).reduce((suma, item) => suma + numero(item.qty) * numero(item.price), 0);
    const ciclos = parseInt(cotizacion.cycles, 10) || 1;
    if (porCiclo > 0) {
      // El recuadro del formato es corto: solo el importe por ciclo y, si aplica, el numero de ciclos.
      propuesta.doctor_fee_budget = `${pesos(porCiclo)} por ciclo${ciclos > 1 ? ` x ${ciclos} ciclos` : ""}`;
    }
  }

  if (resumen && String(resumen.current_condition || "").trim()) {
    propuesta.patient_current_state = [
      String(resumen.current_condition).trim().replace(/\.$/, ""),
      resumen.functional_prognosis ? `Pronóstico funcional: ${String(resumen.functional_prognosis).trim()}` : "",
      resumen.oncologic_prognosis ? `Pronóstico oncológico: ${String(resumen.oncologic_prognosis).trim()}` : "",
    ].filter(Boolean).join(". ") + ".";
  }
  return propuesta;
}

// Completa lo que falte en pantalla: primero con el expediente (lo mas actual) y despues con los informes
// anteriores del paciente. Devuelve cuantos datos se recuperaron en total.
function completarConMemoria(nombre) {
  state.expediente = expedienteDe(nombre);
  const memoria = memoriaDe(nombre);
  const delExpediente = [];
  const recordados = [];
  for (const field of templateFields()) {
    if (hasValue(field.key)) continue;
    if (state.expediente[field.key]) {
      state.values[field.key] = state.expediente[field.key];
      delExpediente.push(field.key);
    } else if (memoria[field.key]) {
      state.values[field.key] = memoria[field.key];
      recordados.push(field.key);
    }
  }
  state.delExpediente = delExpediente;
  state.recordados = recordados;
  return delExpediente.length + recordados.length;
}

function refreshReuseList() {
  const select = $("reusePatient");
  const elegido = select.value;
  select.innerHTML = "";
  const vacio = document.createElement("option");
  vacio.value = "";
  vacio.textContent = state.patients.length ? "Seleccionar paciente guardado" : "Aún no hay pacientes guardados";
  select.appendChild(vacio);
  for (const paciente of [...state.patients].sort((a, b) => String(a.patient_full_name).localeCompare(String(b.patient_full_name), "es"))) {
    const hechos = state.informes.filter((item) => identityText(item.patient_full_name) === identityText(paciente.patient_full_name)).length;
    const option = document.createElement("option");
    option.value = paciente.id;
    option.textContent = `${paciente.patient_full_name || "Paciente sin nombre"}${hechos ? ` - ${hechos} informe(s)` : ""}`;
    select.appendChild(option);
  }
  select.value = [...select.options].some((option) => option.value === elegido) ? elegido : "";
}

// Abre una sesion sobre el formato en blanco de la aseguradora elegida, sin nota.
async function sesionSinNota() {
  const data = await api("/api/sessions/nueva", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ template_id: $("templateSelect").value }),
  });
  const anterior = state.sessionId;
  state.sessionId = data.session_id;
  state.template = data.template;
  if (anterior) {
    api("/api/sessions/clear", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ session_id: anterior }) }).catch(() => {});
  }
  const info = data.pdf_info;
  $("pdfInfo").textContent = info
    ? `Informe: ${data.pdf_name} (formato en blanco de la plantilla), ${info.pages} página(s). Campos editables detectados: ${info.form_fields ? "sí" : "no"}.`
    : "Sin informe de seguro: revisa los datos y guardalos en el paciente.";
  return data;
}

function mostrarRevision() {
  state.pending = missingKeys();
  renderFields();
  showWarnings([]);
  $("generatePdf").disabled = false;
  $("consentFromReport").disabled = false;
  $("noteLinks").classList.add("hidden");
  $("downloadLink").classList.add("hidden");
  $("libraryLink").classList.add("hidden");
  $("fieldsPanel").scrollIntoView({ behavior: "smooth", block: "start" });
}

// Informe nuevo de un paciente guardado, sin subir nota: se llena con su registro y sus informes anteriores.
async function retomarInforme() {
  const paciente = state.patients.find((item) => item.id === $("reusePatient").value);
  if (!paciente) throw new Error("Elige primero al paciente guardado.");
  setStatus("Preparando el informe con los datos guardados...");
  await sesionSinNota();
  state.values = {};
  state.fuentes = {};
  mostrarConsultaLeida(null);
  clearProfile("patient");
  applyProfile("patient", paciente);
  syncKnownInputsToValues();
  const recuperados = completarConMemoria(paciente.patient_full_name);
  mostrarRevision();
  const faltan = state.pending.length;
  setStatus(`${state.template.name || "Informe"}: ${recuperados} dato(s) recuperados del expediente y de informes anteriores${faltan ? `; faltan ${faltan} por contestar` : "; no falta ninguno"}. Revisa lo que haya cambiado desde entonces.`);
}

// Pasa lo que esta en pantalla al formato de otra aseguradora, sin volver a subir la nota.
async function cambiarAseguradora() {
  collectValues();
  const previos = state.recordados;
  const previosExpediente = state.delExpediente;
  await sesionSinNota();
  const nuevos = completarConMemoria(state.values.patient_full_name);
  state.recordados = [...new Set([...previos, ...state.recordados])];
  state.delExpediente = [...new Set([...previosExpediente, ...state.delExpediente])];
  mostrarRevision();
  const faltan = state.pending.length;
  setStatus(`Informe pasado a ${state.template.name || "la nueva aseguradora"}${nuevos ? `, con ${nuevos} dato(s) mas de informes anteriores` : ""}${faltan ? `; faltan ${faltan} por contestar` : "; no falta ninguno"}.`);
}

// Con varias consultas en la nota, avisa cual se leyo (la mas reciente) y cuantos datos vienen de anteriores.
// Devuelve el texto corto para el estado ("" si la nota trae una sola consulta).
function mostrarConsultaLeida(consulta) {
  const aviso = $("consultaInfo");
  aviso.classList.toggle("hidden", !consulta);
  if (!consulta) {
    aviso.textContent = "";
    return "";
  }
  const cual = consulta.date ? `del ${consulta.date}` : "más reciente";
  const lugar = consulta.position === consulta.total ? "la última" : `la ${ordinalFemenino(consulta.position)}`;
  const heredados = consulta.inherited.length
    ? ` ${consulta.inherited.length} dato(s) que esa consulta no repite (antecedentes, patología, estudios…) se tomaron de las anteriores; cada uno dice de qué consulta salió.`
    : "";
  aviso.textContent = `Se leyó la consulta ${cual}: ${lugar} de ${consulta.total} en la nota. Peso, talla, ECOG y signos son solo de esa consulta.${heredados}`;
  return ` Se leyó la consulta ${cual} (${consulta.total} en la nota).`;
}

function ordinalFemenino(n) {
  return ["primera", "segunda", "tercera", "cuarta", "quinta", "sexta", "séptima", "octava", "novena", "décima"][n - 1] || `${n}ª`;
}

async function analyzeDocuments(event) {
  event.preventDefault();
  setStatus("Analizando...");
  const form = new FormData(event.target);
  const data = await api("/api/analyze", { method: "POST", body: form });
  state.sessionId = data.session_id;
  state.template = data.template;
  state.values = data.values || {};
  state.fuentes = data.sources || {};
  const savedPatient = loadPatientFromNote(state.values);
  // Un medico ya cargado se respeta; si no hay, se toma lo que diga la nota.
  for (const id of PROFILE.doctor.ids) {
    if (!$(id).value && state.values[id]) $(id).value = state.values[id];
  }
  syncKnownInputsToValues();
  // Lo que la nota de hoy no contesta se toma de los informes anteriores del paciente.
  const recuperados = completarConMemoria(state.values.patient_full_name);
  state.pending = missingKeys();
  renderFields();
  showWarnings([]);
  $("generatePdf").disabled = false;
  $("consentFromReport").disabled = false;
  $("noteLinks").classList.add("hidden");
  const info = data.pdf_info;
  const source = data.pdf_source === "plantilla" ? "formato en blanco de la plantilla" : "PDF cargado";
  $("pdfInfo").textContent = info
    ? `Informe: ${data.pdf_name} (${source}), ${info.pages} página(s). Campos editables detectados: ${info.form_fields ? "sí" : "no"}.`
    : "Sin informe de seguro: revisa los datos tomados de la nota y guardalos en el paciente.";
  const asks = state.pending.length
    ? `Revision lista: ${state.pending.length} dato(s) por contestar.`
    : "Revision lista: la nota contesto todo el formato.";
  const memoria = recuperados ? ` ${recuperados} dato(s) vienen del expediente o de informes anteriores: revisalos.` : "";
  const consulta = mostrarConsultaLeida(data.consultation);
  setStatus((savedPatient ? `${asks} Paciente ya guardado: se cargó su diagnóstico.` : asks) + memoria + consulta);
  $("fieldsPanel").scrollIntoView({ behavior: "smooth", block: "start" });
}

function loadImage(file) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const image = new Image();
    image.onload = () => {
      URL.revokeObjectURL(url);
      resolve(image);
    };
    image.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error("No se pudo leer la imagen de la firma."));
    };
    image.src = url;
  });
}

// Convierte una foto o imagen de firma en trazo azul sobre fondo transparente.
async function processSignature(file) {
  const image = await loadImage(file);
  const scale = Math.min(1, 1400 / Math.max(image.naturalWidth, image.naturalHeight));
  const width = Math.max(1, Math.round(image.naturalWidth * scale));
  const height = Math.max(1, Math.round(image.naturalHeight * scale));
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext("2d", { willReadFrequently: true });
  context.fillStyle = "#fff";
  context.fillRect(0, 0, width, height);
  context.drawImage(image, 0, 0, width, height);
  const pixels = context.getImageData(0, 0, width, height);
  const data = pixels.data;

  const luminance = new Float32Array(width * height);
  for (let i = 0; i < luminance.length; i += 1) {
    luminance[i] = 0.299 * data[i * 4] + 0.587 * data[i * 4 + 1] + 0.114 * data[i * 4 + 2];
  }

  // Brillo del papel por zonas, para tolerar sombras y luz dispareja en fotos.
  const cell = Math.max(12, Math.round(Math.max(width, height) / 28));
  const columns = Math.ceil(width / cell);
  const rows = Math.ceil(height / cell);
  const paper = new Float32Array(columns * rows);
  for (let row = 0; row < rows; row += 1) {
    for (let column = 0; column < columns; column += 1) {
      const histogram = new Uint32Array(256);
      let count = 0;
      for (let y = row * cell; y < Math.min(height, (row + 1) * cell); y += 1) {
        for (let x = column * cell; x < Math.min(width, (column + 1) * cell); x += 1) {
          histogram[Math.round(luminance[y * width + x])] += 1;
          count += 1;
        }
      }
      let level = 255;
      for (let seen = 0; level > 0; level -= 1) {
        seen += histogram[level];
        if (seen >= count * 0.15) break;
      }
      paper[row * columns + column] = level;
    }
  }
  const typical = Float32Array.from(paper).sort()[Math.floor(paper.length / 2)];
  for (let i = 0; i < paper.length; i += 1) paper[i] = Math.max(paper[i], typical * 0.7);
  const paperAt = (x, y) => {
    const gx = Math.min(columns - 1, Math.max(0, (x + 0.5) / cell - 0.5));
    const gy = Math.min(rows - 1, Math.max(0, (y + 0.5) / cell - 0.5));
    const x0 = Math.floor(gx);
    const y0 = Math.floor(gy);
    const x1 = Math.min(columns - 1, x0 + 1);
    const y1 = Math.min(rows - 1, y0 + 1);
    const fx = gx - x0;
    const fy = gy - y0;
    const top = paper[y0 * columns + x0] * (1 - fx) + paper[y0 * columns + x1] * fx;
    const bottom = paper[y1 * columns + x0] * (1 - fx) + paper[y1 * columns + x1] * fx;
    return top * (1 - fy) + bottom * fy;
  };

  let left = width;
  let top = height;
  let right = -1;
  let bottom = -1;
  let inked = 0;
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const i = y * width + x;
      const background = Math.max(1, paperAt(x, y));
      const darkness = (background - luminance[i]) / background;
      const t = Math.min(1, Math.max(0, (darkness - 0.12) / 0.22));
      const alpha = t * t * (3 - 2 * t);
      data[i * 4] = SIGNATURE_INK[0];
      data[i * 4 + 1] = SIGNATURE_INK[1];
      data[i * 4 + 2] = SIGNATURE_INK[2];
      data[i * 4 + 3] = Math.round(alpha * 255);
      if (alpha > 0.5) {
        inked += 1;
        if (x < left) left = x;
        if (x > right) right = x;
        if (y < top) top = y;
        if (y > bottom) bottom = y;
      }
    }
  }
  if (right < 0 || inked < 30) throw new Error("No se detecto una firma en la imagen. Usa tinta oscura sobre papel blanco.");
  if (inked > width * height * 0.5) throw new Error("La imagen es demasiado oscura para separar la firma del fondo.");

  context.putImageData(pixels, 0, 0);
  const margin = 8;
  left = Math.max(0, left - margin);
  top = Math.max(0, top - margin);
  right = Math.min(width - 1, right + margin);
  bottom = Math.min(height - 1, bottom + margin);
  const output = document.createElement("canvas");
  output.width = right - left + 1;
  output.height = bottom - top + 1;
  output.getContext("2d").drawImage(canvas, left, top, output.width, output.height, 0, 0, output.width, output.height);
  return new Promise((resolve) => output.toBlob(resolve, "image/png"));
}

async function handleSignatureFile(file) {
  if (state.locked.doctor) throw new Error('Pulsa "Cambiar datos" en el médico para cambiar la firma.');
  const blob = await processSignature(file);
  const form = new FormData();
  form.append("signature", blob, "firma.png");
  const data = await api("/api/signatures", { method: "POST", body: form });
  state.signatureFile = data.file;
  updateSignatureView();
  setStatus("Firma lista en azul y sin fondo. Guarda el médico para recordarla.");
}

// Datos de la nota que pasan al registro del paciente y, desde ahi, a los demas modulos.
const DATOS_PACIENTE = [
  "patient_full_name", "diagnosis", "patient_birth_date", "patient_age", "patient_sex", "patient_weight", "patient_height",
  "stage", "ecog", "allergies", "comorbidities", "clinical_summary", "treatment_sequence",
];

// Lleva al modulo de Consentimiento los datos revisados aqui, aunque el paciente no este guardado.
function irAConsentimiento() {
  if (!state.template) return setStatus("Primero analiza la nota medica.");
  collectValues();
  const datos = {
    patient_full_name: String(state.values.patient_full_name || "").trim(),
    diagnosis: String(state.values.diagnosis || "").trim(),
    doctor_id: state.currentId.doctor || "",
  };
  try {
    sessionStorage.setItem("documed.consentimiento", JSON.stringify(datos));
  } catch (error) {
    // Sin almacenamiento de sesion, el nombre viaja en la direccion y el resto se toma del paciente guardado.
  }
  location.href = `/consentimiento.html?paciente=${encodeURIComponent(datos.patient_full_name)}`;
  return null;
}

async function saveNoteData() {
  collectValues();
  const paciente = {};
  for (const key of DATOS_PACIENTE) {
    const value = String(state.values[key] || "").trim();
    if (value) paciente[key] = value;
  }
  if (!paciente.patient_full_name) throw new Error("Escribe el nombre del paciente antes de guardar.");
  if (state.currentId.patient) paciente.id = state.currentId.patient;
  const saved = await api("/api/patients", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(paciente),
  });
  state.patients = [saved.item, ...state.patients.filter((entry) => entry.id !== saved.item.id)];
  refreshSelect("patient");
  applyProfile("patient", saved.item);
  const nombre = encodeURIComponent(saved.item.patient_full_name);
  $("noteToIndications").href = `/indicaciones.html?paciente=${nombre}`;
  $("noteToLibrary").href = `/biblioteca.html?paciente=${nombre}`;
  $("noteLinks").classList.remove("hidden");
  setStatus("Datos del paciente guardados: ya están disponibles en los demás módulos.");
}

function collectValues() {
  syncKnownInputsToValues();
  document.querySelectorAll("[data-key]").forEach((el) => {
    state.values[el.dataset.key] = el.value;
  });
}

function showWarnings(warnings) {
  const list = $("warnings");
  list.innerHTML = "";
  for (const warning of warnings) {
    const item = document.createElement("li");
    item.textContent = warning;
    list.appendChild(item);
  }
  $("warningsBox").classList.toggle("hidden", !warnings.length);
}

function focusField(key) {
  const card = document.querySelector(`[data-card="${key}"]`);
  if (!card) return;
  const group = card.closest("details");
  if (group) group.open = true;
  card.scrollIntoView({ behavior: "smooth", block: "center" });
  const control = card.querySelector("input:not([type=hidden]), textarea, button");
  if (control) control.focus({ preventScroll: true });
}

// Resumen automatico de un texto que no cabe en su recuadro: abreviaturas medicas usuales (sin punto, para no
// confundirlas con el fin de una oracion), frases de relleno
// fuera y, si aun sobra, solo las primeras oraciones completas. Es una sugerencia: el medico decide si la usa.
const ABREVIATURAS = [
  [/\btomograf[ií]a por emisi[oó]n de positrones\b/gi, "PET"],
  [/\btomograf[ií]a (?:axial )?(?:computada|computarizada)\b/gi, "TAC"],
  [/\btomograf[ií]a\b/gi, "TAC"],
  [/\bresonancia magn[eé]tica\b/gi, "RM"],
  [/\bquimioterapia\b/gi, "QT"],
  [/\bradioterapia\b/gi, "RT"],
  [/\binmunoterapia\b/gi, "IT"],
  [/\bdiagn[oó]stico\b/gi, "Dx"],
  [/\btratamiento\b/gi, "Tx"],
  [/\bantecedentes?\b/gi, "Ant"],
  [/\bpaciente (?:quien|que)\b/gi, "Pte"],
  [/\bpaciente\b/gi, "Pte"],
  [/\bmasculino\b/gi, "masc"],
  [/\bfemenino\b/gi, "fem"],
  [/\bizquierd[oa]s?\b/gi, "izq"],
  [/\bderech[oa]s?\b/gi, "der"],
  [/\baproximadamente\b/gi, "aprox"],
  [/\blaboratorios?\b/gi, "labs"],
  [/\bbiopsia\b/gi, "Bx"],
  [/\bmet[aá]stasis\b/gi, "mets"],
  [/\bintravenos[oa]\b/gi, "IV"],
  [/\bv[ií]a oral\b/gi, "VO"],
  [/\bfrecuencia card[ií]aca\b/gi, "FC"],
  [/\bfrecuencia respiratoria\b/gi, "FR"],
  [/\btensi[oó]n arterial\b/gi, "TA"],
  [/\bsin alteraciones\b/gi, "s/a"],
  [/\bcon la presencia de\b/gi, "con"],
  [/\ba nivel de(?:l)?\b/gi, "en"],
  [/\bse (?:realiza|realiz[oó]|reporta|observa|evidencia)\b\s*/gi, ""],
  [/\bcada\b/gi, "c/"],
  [/\bsemanas\b/gi, "sem"],
  [/\bkilogramos\b/gi, "kg"],
  [/\bcent[ií]metros\b/gi, "cm"],
  [/\bmiligramos\b/gi, "mg"],
];

function resumirTexto(texto, limite) {
  let resumen = String(texto || "").replace(/\s+/g, " ").trim();
  if (!limite || resumen.length <= limite) return resumen;
  for (const [patron, corto] of ABREVIATURAS) resumen = resumen.replace(patron, corto);
  resumen = resumen.replace(/\s+([.,;:])/g, "$1").replace(/\.{2,}/g, ".").replace(/\s+/g, " ").trim()
    .replace(/(^|[.?]\s+)([a-záéíóúñ])/g, (_, antes, letra) => antes + letra.toUpperCase());
  if (resumen.length <= limite) return resumen;
  // Oraciones completas desde el principio mientras quepan.
  const oraciones = resumen.match(/[^.;]+[.;]?/g) || [resumen];
  let armado = "";
  for (const oracion of oraciones) {
    const siguiente = (armado + oracion).trim();
    if (siguiente.length > limite) break;
    armado = `${armado}${oracion}`;
  }
  if (armado.trim().length >= limite * 0.5) return armado.trim();
  // Una sola oracion muy larga: se corta en la ultima palabra que cabe.
  let corte = resumen.slice(0, Math.max(0, limite - 3));
  corte = corte.slice(0, Math.max(corte.lastIndexOf(" "), 1));
  // Sin dejar un parentesis abierto a medias: "EC IA (pT1a pN0..." -> "EC IA..."
  const abierto = corte.lastIndexOf("(");
  if (abierto > corte.lastIndexOf(")") && abierto > limite * 0.4) corte = corte.slice(0, abierto);
  return `${corte.replace(/[\s,;:(]+$/, "")}...`;
}

// "Tratamiento: el texto no cabe completo, resumelo (caben ~420 de 610 caracteres)" -> 420
function cupoDelAviso(aviso) {
  const m = /no cabe completo.*caben ~(\d+) de (\d+)/.exec(aviso);
  return m ? Number(m[1]) : null;
}

// Revision antes de generar: fechas mal escritas, preguntas sin contestar y, ensayando la generacion,
// los textos que no caben en su recuadro o las opciones que el formato no reconoce.
async function requestGenerate() {
  if (!state.sessionId) return;
  collectValues();
  const unanswered = templateFields().filter((field) => !hasValue(field.key));
  const badDates = templateFields().filter((field) => field.type === "date" && !isDateLike(state.values[field.key]));
  if (badDates.length) {
    setStatus(`Corrige la fecha: ${badDates[0].label || badDates[0].key} (usa dd/mm/aaaa).`);
    focusField(badDates[0].key);
    return;
  }
  setStatus("Revisando el informe antes de generarlo...");
  let avisos = [];
  try {
    const ensayo = await api("/api/revisar", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ session_id: state.sessionId, template_id: state.template.id, values: state.values, editable: $("editablePdf").checked }),
    });
    avisos = ensayo.warnings || [];
  } catch (error) {
    // Si el ensayo falla, la generacion real dara el aviso; no se detiene por esto.
    avisos = [];
  }
  if (!unanswered.length && !avisos.length) {
    withProcessing(generatePdf).catch((error) => setStatus(error.message));
    return;
  }
  const partes = [];
  if (unanswered.length) partes.push(unanswered.length === 1 ? "1 pregunta sin contestar" : `${unanswered.length} preguntas sin contestar`);
  if (avisos.length) partes.push(avisos.length === 1 ? "1 dato por corregir" : `${avisos.length} datos por corregir`);
  $("pendingTitle").textContent = "Revision antes de generar";
  $("pendingCount").textContent = `${partes.join(" y ")}:`;
  const list = $("pendingList");
  list.innerHTML = "";
  // Cada renglon lleva al campo: los avisos empiezan con el rotulo del campo ("Tratamiento: el texto no cabe...").
  const campoDe = (texto) => templateFields().find((field) => texto.startsWith(`${field.label || field.key}:`));
  const renglon = (texto, clave, clase) => {
    const item = document.createElement("li");
    item.className = clase;
    if (clave) {
      const ir = document.createElement("button");
      ir.type = "button";
      ir.className = "link-expediente";
      ir.textContent = texto;
      ir.addEventListener("click", () => { $("pendingDialog").classList.add("hidden"); focusField(clave); });
      item.appendChild(ir);
    } else {
      item.textContent = texto;
    }
    list.appendChild(item);
  };
  const resumenes = [];
  for (const aviso of avisos) {
    const campo = campoDe(aviso);
    renglon(aviso, (campo || {}).key, "aviso-corregir");
    const cupo = cupoDelAviso(aviso);
    if (!campo || cupo === null) continue;
    // Margen del 5 %: las abreviaturas cambian el ancho de las letras.
    const resumen = resumirTexto(state.values[campo.key], Math.floor(cupo * 0.95));
    if (!resumen || resumen === String(state.values[campo.key] || "").trim()) continue;
    resumenes.push([campo.key, resumen]);
    const caja = document.createElement("li");
    caja.className = "resumen-auto";
    const titulo = document.createElement("strong");
    titulo.textContent = `Resumen automático (${resumen.length} de ${cupo} caracteres)`;
    const texto = document.createElement("p");
    texto.textContent = resumen;
    const usar = document.createElement("button");
    usar.type = "button";
    usar.textContent = "Usar este resumen";
    usar.addEventListener("click", () => {
      usarResumen(campo.key, resumen);
      $("pendingDialog").classList.add("hidden");
      requestGenerate();
    });
    caja.append(titulo, texto, usar);
    list.appendChild(caja);
  }
  for (const field of unanswered) renglon(`Sin contestar: ${field.label || field.key}`, field.key, "");
  const primero = (avisos.map((aviso) => campoDe(aviso)).find(Boolean) || unanswered[0] || {}).key;
  $("answerPending").textContent = avisos.length ? "Corregir ahora" : "Contestar ahora";
  $("answerPending").onclick = () => {
    $("pendingDialog").classList.add("hidden");
    if (primero) focusField(primero);
  };
  // Con varios resumenes, un boton los aplica todos y vuelve a revisar.
  let todos = $("useAllSummaries");
  if (!todos) {
    todos = document.createElement("button");
    todos.type = "button";
    todos.id = "useAllSummaries";
    $("answerPending").before(todos);
  }
  todos.textContent = resumenes.length > 1 ? `Usar los ${resumenes.length} resúmenes automáticos` : "Usar el resumen automático";
  todos.classList.toggle("hidden", !resumenes.length);
  todos.onclick = () => {
    for (const [clave, resumen] of resumenes) usarResumen(clave, resumen);
    $("pendingDialog").classList.add("hidden");
    requestGenerate();
  };
  $("pendingDialog").classList.remove("hidden");
  $("answerPending").focus();
  setStatus(`Revision: ${partes.join(" y ")}.`);
}

// Acciones del PDF generado. En el iPad (y en la app instalada) abrir el PDF aparte dejaba la pantalla sin forma de
// volver: ahi se usa la hoja de Compartir de Apple, que trae Imprimir, Guardar en Archivos, Mail y WhatsApp.
const ES_IPAD = /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);

function nombrePdf(url) {
  return decodeURIComponent(String(url || "").split("?")[0].split("/").pop() || "informe.pdf");
}

function puedeCompartirArchivos() {
  try {
    return Boolean(navigator.canShare && navigator.canShare({ files: [new File([""], "prueba.pdf", { type: "application/pdf" })] }));
  } catch (_) {
    return false;
  }
}

function mostrarAccionesPdf(url) {
  $("savePdf").href = url;
  $("savePdf").setAttribute("download", nombrePdf(url));
  const compartir = puedeCompartirArchivos();
  $("sharePdf").classList.toggle("hidden", !compartir);
  // En el iPad Imprimir esta dentro de Compartir; abrir el PDF en otra ventana no tiene boton para regresar.
  $("printPdf").classList.toggle("hidden", ES_IPAD && compartir);
  if (ES_IPAD) $("downloadLink").classList.add("hidden");
  $("pdfActions").classList.remove("hidden");
  $("pdfPreview").classList.remove("hidden");
}

function cerrarVistaPrevia() {
  $("pdfPreview").removeAttribute("src");
  $("pdfActions").classList.add("hidden");
}

async function compartirPdf() {
  const url = $("savePdf").getAttribute("href");
  if (!url) return;
  try {
    const blob = await (await fetch(url)).blob();
    const archivo = new File([blob], nombrePdf(url), { type: "application/pdf" });
    await navigator.share({ files: [archivo], title: nombrePdf(url) });
  } catch (error) {
    if (error && error.name === "AbortError") return; // el usuario cerro la hoja de Compartir
    setStatus(`No se pudo compartir el PDF: ${error.message}`);
  }
}

function imprimirPdf() {
  if (ES_IPAD && puedeCompartirArchivos()) return compartirPdf();
  const marco = $("pdfPreview");
  try {
    marco.contentWindow.focus();
    marco.contentWindow.print();
  } catch (_) {
    window.open($("savePdf").getAttribute("href"), "_blank", "noopener");
  }
}

function usarResumen(clave, resumen) {
  state.values[clave] = resumen;
  mirrorToCards([clave]);
  setStatus("Resumen automático aplicado: revísalo en su campo antes de enviar el informe.");
}

async function generatePdf() {
  if (!state.sessionId) return;
  setStatus("Generando PDF...");
  collectValues();
  rememberHospital(state.values.hospital_name);
  const wantsSignature = $("useSignature").checked;
  const data = await api("/api/generate", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      session_id: state.sessionId,
      template_id: state.template.id,
      values: state.values,
      signature_file: wantsSignature ? state.signatureFile : null,
      editable: $("editablePdf").checked,
    }),
  });
  // Las respuestas quedan guardadas: el siguiente informe de este paciente arranca con ellas.
  if (data.item) state.informes = [data.item, ...state.informes.filter((item) => item.id !== data.item.id)];
  refreshReuseList();
  $("downloadLink").href = data.url;
  $("downloadLink").classList.remove("hidden");
  // El informe queda registrado en el libro del paciente.
  const paciente = String(state.values.patient_full_name || "").trim();
  $("libraryLink").href = `/biblioteca.html?paciente=${encodeURIComponent(paciente)}`;
  $("libraryLink").classList.toggle("hidden", !paciente);
  $("pdfPreview").src = data.url;
  mostrarAccionesPdf(data.url);
  const warnings = [...(data.warnings || [])];
  if (wantsSignature && !state.signatureFile) warnings.push("sin firma: no hay firma capturada para el medico");
  showWarnings(warnings);
  setStatus(warnings.length ? `PDF generado con ${warnings.length} aviso(s): revisalos abajo.` : "PDF generado");
  $("previewPanel").scrollIntoView({ behavior: "smooth", block: "start" });
}

function setInputFile(input, file) {
  const transfer = new DataTransfer();
  transfer.items.add(file);
  input.files = transfer.files;
}

function assignDroppedFiles(files) {
  const loaded = [];
  const rejected = [];
  for (const file of files) {
    const name = file.name.toLowerCase();
    if (name.endsWith(".pdf") && sinInforme()) {
      // Sin informe que llenar, un PDF solo puede ser la nota medica.
      setInputFile($("noteInput"), file);
      loaded.push(`Nota: ${file.name}`);
    } else if (name.endsWith(".pdf")) {
      setInputFile($("pdfInput"), file);
      loaded.push(`PDF: ${file.name}`);
    } else if (name.endsWith(".docx")) {
      setInputFile($("noteInput"), file);
      loaded.push(`Nota: ${file.name}`);
    } else if (file.type.startsWith("image/")) {
      withProcessing(() => handleSignatureFile(file)).catch((error) => setStatus(error.message));
    } else {
      rejected.push(file.name);
    }
  }
  const messages = [];
  if (loaded.length) messages.push(`Cargado - ${loaded.join(" | ")}`);
  if (rejected.length) messages.push(`No admitido (solo .pdf, .docx o imagen de firma): ${rejected.join(", ")}`);
  if (messages.length) setStatus(messages.join(". "));
}

function setupDragAndDrop() {
  const hasFiles = (event) => event.dataTransfer && [...event.dataTransfer.types].includes("Files");
  let depth = 0;
  window.addEventListener("dragenter", (event) => {
    if (!hasFiles(event)) return;
    event.preventDefault();
    depth += 1;
    document.body.classList.add("dragging");
  });
  window.addEventListener("dragover", (event) => {
    if (hasFiles(event)) event.preventDefault();
  });
  window.addEventListener("dragleave", (event) => {
    if (!hasFiles(event)) return;
    depth = Math.max(0, depth - 1);
    if (!depth) document.body.classList.remove("dragging");
  });
  window.addEventListener("drop", (event) => {
    if (!hasFiles(event)) return;
    event.preventDefault();
    depth = 0;
    document.body.classList.remove("dragging");
    assignDroppedFiles(event.dataTransfer.files);
  });
}

// Deja la pantalla lista para un informe nuevo; lo guardado no se toca.
async function clearData() {
  const sessionId = state.sessionId;
  state.sessionId = null;
  state.template = null;
  state.values = {};
  state.pending = [];
  state.recordados = [];
  state.delExpediente = [];
  state.expediente = {};
  state.fuentes = {};
  mostrarConsultaLeida(null);
  $("reusePatient").value = "";
  $("pdfInput").value = "";
  $("noteInput").value = "";
  clearProfile("patient");
  // Sin medico guardado, sus datos venian de la nota anterior.
  if (!state.currentId.doctor) clearProfile("doctor");
  syncKnownInputsToValues();
  $("fieldsGrid").className = "fields-empty";
  $("fieldsGrid").textContent = "Selecciona el informe a llenar y una nota de consulta para iniciar.";
  $("fieldCount").textContent = "Sin analizar";
  $("fieldCount").classList.remove("warn");
  $("fieldProgress").classList.add("hidden");
  showWarnings([]);
  $("pdfInfo").textContent = "";
  $("generatePdf").disabled = true;
  $("consentFromReport").disabled = true;
  $("noteLinks").classList.add("hidden");
  $("downloadLink").classList.add("hidden");
  $("downloadLink").removeAttribute("href");
  $("libraryLink").classList.add("hidden");
  cerrarVistaPrevia();
  window.scrollTo({ top: 0 });
  if (sessionId) {
    await api("/api/sessions/clear", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ session_id: sessionId }),
    });
  }
  setStatus("Datos limpiados. Listo para un informe nuevo.");
}

function setupClear() {
  $("clearData").addEventListener("click", () => {
    $("clearDialog").classList.remove("hidden");
    $("confirmClear").focus();
  });
  $("cancelClear").addEventListener("click", () => $("clearDialog").classList.add("hidden"));
  $("confirmClear").addEventListener("click", () => {
    $("clearDialog").classList.add("hidden");
    withProcessing(clearData).catch((error) => setStatus(error.message));
  });
}

async function exitApp() {
  $("exitDialog").classList.add("hidden");
  try {
    await withProcessing(() => api("/api/shutdown", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: "{}",
    }));
  } catch (error) {
    throw new Error(`No se pudo cerrar la aplicacion: ${error.message}`);
  }
  $("exitDone").classList.remove("hidden");
  // Solo cierra la pestaña si el navegador lo permite; si no, queda el aviso.
  window.close();
}

function setupExit() {
  $("exitApp").addEventListener("click", () => {
    $("exitDialog").classList.remove("hidden");
    $("cancelExit").focus();
  });
  $("cancelExit").addEventListener("click", () => $("exitDialog").classList.add("hidden"));
  $("confirmExit").addEventListener("click", () => exitApp().catch((error) => setStatus(error.message)));
  document.addEventListener("keydown", (event) => {
    if (event.key !== "Escape") return;
    $("exitDialog").classList.add("hidden");
    $("clearDialog").classList.add("hidden");
    $("pendingDialog").classList.add("hidden");
  });
}

function setupProfile(kind) {
  const config = PROFILE[kind];
  const report = (error) => setStatus(error.message);
  $(config.save).addEventListener("click", () => withProcessing(() => saveProfile(kind)).catch(report));
  $(config.edit).addEventListener("click", () => unlockProfile(kind));
  $(config.fresh).addEventListener("click", () => startNewProfile(kind));
  for (const id of config.ids) $(id).addEventListener("input", () => onProfileInput(id));
}

document.addEventListener("DOMContentLoaded", () => {
  const report = (error) => setStatus(error.message);
  setupDragAndDrop();
  setupExit();
  setupClear();
  setupProfile("doctor");
  setupProfile("patient");
  withProcessing(loadInitialData).catch(report);
  $("analyzeForm").addEventListener("submit", (event) => {
    withProcessing(() => analyzeDocuments(event)).catch(report);
  });
  $("applyDoctor").addEventListener("click", () => applySelected("doctor"));
  $("applyPatient").addEventListener("click", () => applySelected("patient"));
  $("reuseReport").addEventListener("click", () => withProcessing(retomarInforme).catch(report));
  prepararImportacion();
  $("modifyPatient").addEventListener("click", () => { try { modifyPatient(); } catch (error) { report(error); } });
  $("generatePdf").addEventListener("click", () => requestGenerate().catch(report));
  $("sharePdf").addEventListener("click", () => compartirPdf());
  $("printPdf").addEventListener("click", () => imprimirPdf());
  $("closePreview").addEventListener("click", () => {
    cerrarVistaPrevia();
    $("exportPanel").scrollIntoView({ behavior: "smooth", block: "start" });
  });
  $("saveNoteData").addEventListener("click", () => withProcessing(saveNoteData).catch(report));
  document.querySelectorAll(".ir-consentimiento").forEach((boton) => boton.addEventListener("click", irAConsentimiento));
  $("generateAnyway").addEventListener("click", () => {
    $("pendingDialog").classList.add("hidden");
    withProcessing(generatePdf).catch(report);
  });
  refreshHospitalList();
  $("signatureInput").addEventListener("change", () => {
    const file = $("signatureInput").files[0];
    $("signatureInput").value = "";
    if (file) withProcessing(() => handleSignatureFile(file)).catch(report);
  });
  $("removeSignature").addEventListener("click", () => {
    state.signatureFile = null;
    updateSignatureView();
    setStatus("Firma quitada. Guarda el médico para conservar el cambio.");
  });
});

/* ---------- Importar paciente desde la carpeta de consulta ---------- */

const importacion = { items: [], marcados: new Set() };

function pintarImportables() {
  const lista = $("importItems");
  const filtro = identityText($("importFilter").value);
  const visibles = importacion.items.filter((item) => !filtro || identityText(item.nombre).includes(filtro));
  lista.innerHTML = "";
  for (const item of visibles) {
    const fila = document.createElement("label");
    fila.className = "import-fila";
    const marca = document.createElement("input");
    marca.type = "checkbox";
    marca.checked = importacion.marcados.has(item.clave);
    marca.addEventListener("change", () => {
      if (marca.checked) importacion.marcados.add(item.clave);
      else importacion.marcados.delete(item.clave);
      contarImportables();
    });
    const nombre = document.createElement("span");
    nombre.className = "import-nombre";
    nombre.textContent = item.nombre;
    const detalle = document.createElement("span");
    detalle.className = "import-detalle";
    const [año, mes, dia] = item.modificado.split("-");
    detalle.textContent = `${item.existe ? "Ya en DocuMed · " : ""}${item.tipo === "nota" ? "nota suelta · " : ""}${dia}/${mes}/${año}`;
    fila.append(marca, nombre, detalle);
    lista.appendChild(fila);
  }
  if (importacion.items.length) {
    $("importInfo").textContent = `${importacion.items.length} caso(s) en la carpeta${filtro ? `, ${visibles.length} con ese nombre` : ""}. Marca los que quieras traer.`;
  }
  contarImportables();
}

function contarImportables() {
  const cuantos = importacion.marcados.size;
  $("importRun").disabled = !cuantos;
  $("importRun").textContent = cuantos ? `Importar ${cuantos} seleccionado(s)` : "Importar seleccionados";
}

async function buscarImportables() {
  $("importInfo").textContent = "Buscando casos en la carpeta…";
  const datos = await api("/api/importar/listar", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ ruta: $("importPath").value.trim(), meses: Number($("importMonths").value) }),
  });
  $("importPath").value = datos.ruta;
  importacion.items = datos.items;
  importacion.marcados.clear();
  if (!datos.items.length) $("importInfo").textContent = "No hay casos con cambios en ese periodo.";
  pintarImportables();
}

async function importarMarcados() {
  const datos = await api("/api/importar/pacientes", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ claves: [...importacion.marcados] }),
  });
  const hechos = datos.resultados.filter((resultado) => resultado.item);
  const fallidos = datos.resultados.filter((resultado) => resultado.error);
  for (const { item } of hechos) state.patients = [item, ...state.patients.filter((entry) => entry.id !== item.id)];
  refreshSelect("patient");
  refreshReuseList();
  for (const resultado of hechos) {
    const caso = importacion.items.find((item) => item.clave === resultado.clave);
    if (caso) caso.existe = true;
  }
  importacion.marcados.clear();
  pintarImportables();
  const avisos = hechos.filter((resultado) => resultado.aviso).map((resultado) => `${resultado.item.patient_full_name}: ${resultado.aviso}`);
  $("importInfo").textContent = [
    `${hechos.length} paciente(s) importado(s).`,
    fallidos.length ? `${fallidos.length} no se pudieron importar.` : "",
    avisos.length ? `Revisar: ${avisos.join("; ")}.` : "",
  ].filter(Boolean).join(" ");
  // Con uno solo, queda elegido para llenar su informe de una vez.
  if (hechos.length === 1) $("reusePatient").value = hechos[0].item.id;
  setStatus(`${hechos.length} paciente(s) importado(s).`);
}

function prepararImportacion() {
  const cerrar = () => $("importDialog").classList.add("hidden");
  $("openImport").addEventListener("click", async () => {
    $("importDialog").classList.remove("hidden");
    try {
      const config = await api("/api/importar/config");
      if (!$("importPath").value) $("importPath").value = config.ruta;
      // Desde la tablet o el celular se usa la carpeta ya elegida en la Mac.
      $("importChoose").classList.toggle("hidden", !config.local);
      $("importPath").readOnly = !config.local;
      if (config.ruta && !importacion.items.length) await buscarImportables();
    } catch (error) {
      $("importInfo").textContent = error.message;
    }
  });
  $("importCancel").addEventListener("click", cerrar);
  $("importDialog").addEventListener("click", (event) => { if (event.target === $("importDialog")) cerrar(); });
  $("importChoose").addEventListener("click", async () => {
    try {
      $("importInfo").textContent = "Elige la carpeta en la ventana que se abrió en la Mac…";
      const datos = await api("/api/importar/elegir", { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" });
      if (!datos.ruta) { $("importInfo").textContent = "No se eligió carpeta."; return; }
      $("importPath").value = datos.ruta;
      await buscarImportables();
    } catch (error) {
      $("importInfo").textContent = error.message;
    }
  });
  const conAviso = (tarea) => () => tarea().catch((error) => { $("importInfo").textContent = error.message; });
  $("importList").addEventListener("click", conAviso(buscarImportables));
  $("importMonths").addEventListener("change", conAviso(buscarImportables));
  $("importPath").addEventListener("keydown", (event) => { if (event.key === "Enter") conAviso(buscarImportables)(); });
  $("importFilter").addEventListener("input", pintarImportables);
  $("importRun").addEventListener("click", () => withProcessing(importarMarcados).catch((error) => { $("importInfo").textContent = error.message; }));
}
