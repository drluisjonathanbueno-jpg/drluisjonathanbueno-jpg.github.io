// Modulo "Indicaciones medicas y calendario de tratamiento".
// El formulario edita state.doc; cada cambio repinta la hoja de vista previa.
// Las utilidades compartidas con los otros modulos estan en comun.js.

const UNIDADES = ["mg", "mg/m²", "mg/kg", "mcg", "g", "UI", "UI/m²", "mEq", "AUC", "ml"];
const VIAS = ["IV", "VO", "SC", "IM", "IT", "Tópica"];
const GRUPOS_BASE = ["Premedicación", "Quimioterapia", "Terapia Biológica"];
// Campos de texto simples: id del control = clave en state.doc.
const CAMPOS = [
  "patient_full_name", "diagnosis", "stage", "patient_birth_date", "patient_sex", "allergies", "comorbidities", "ecog",
  "place", "doc_date", "doc_time",
  "summary", "sequence", "weight", "height", "scheme_name", "scheme_drugs", "cycle_number", "application_date",
];

const state = { doctors: [], patients: [], saved: [], schemes: [], doc: null };

const dosisCalculada = (med) => dosisCalculadaDe(med, state.doc);
const dosisTotal = (med) => dosisTotalDe(med, state.doc);
const textoMedicamento = (med) => textoMedicamentoDe(med, state.doc);

/* ---------- Documento ---------- */

function medNuevo() {
  return { drug: "", dose: "", unit: "mg", total: "", total_manual: false, dilution: "", minutes: "", route: "IV", schedule: "" };
}

function docNuevo() {
  const doctor = state.doctors[0] || {};
  return {
    id: "",
    doctor_id: doctor.id || "",
    patient_id: "",
    patient_full_name: "", diagnosis: "", stage: "", patient_birth_date: "", patient_sex: "",
    allergies: "", comorbidities: "", ecog: "",
    place: "León, Guanajuato", doc_date: isoHoy(), doc_time: new Date().toTimeString().slice(0, 5),
    summary: "", sequence: "",
    weight: "", height: "",
    scheme_name: "", scheme_drugs: "", cycle_number: "1", application_date: "",
    groups: GRUPOS_BASE.map((title) => ({ title, none: false, items: [] })),
    // weeks_on / weeks_off: en tratamientos semanales, semanas seguidas de tratamiento y semanas de descanso de cada ciclo.
    // cycle_days: cada cuantos dias empieza un ciclo. treatment_days: cuantos dias seguidos se aplica el tratamiento en cada ciclo.
    // app_days: dias del ciclo elegidos en el minicalendario cuando el esquema es discontinuo (1 a 5, 8 y 15); vacio = seguidos.
    calendar: { cycles: "4", frequency: "21", cycle_days: "21", treatment_days: "1", app_days: [], weeks_on: "1", weeks_off: "0", start: "", scheme: "", rows: [] },
    use_signature: true,
  };
}

function doctorActual() {
  return state.doctors.find((item) => item.id === state.doc.doctor_id) || null;
}

/* ---------- Esquemas de tratamiento guardados ---------- */

function refrescarEsquemas() {
  const elegido = $("schemeSelect").value;
  state.schemes.sort((a, b) => String(a.name).localeCompare(String(b.name), "es"));
  llenarSelect($("schemeSelect"), state.schemes, (item) => [item.name, item.drugs].filter(Boolean).join(" - "), state.schemes.length ? "Seleccionar esquema guardado" : "Aún no hay esquemas guardados");
  $("schemeSelect").value = state.schemes.some((item) => item.id === elegido) ? elegido : "";
}

// El esquema es la receta sin paciente: medicamentos con su dosis por mg, kg o m2 y la frecuencia. No lleva fechas ni dosis ya calculadas.
async function guardarEsquema() {
  const doc = state.doc;
  const nombre = doc.scheme_name.trim();
  if (!nombre) throw new Error("Escribe el nombre del esquema antes de guardarlo.");
  const grupos = doc.groups.map((grupo) => ({
    title: grupo.title, none: Boolean(grupo.none),
    items: grupo.items.filter((med) => med.drug.trim()).map((med) => (
      // La dosis total escrita a mano depende del paciente cuando la unidad es por m2, por kg o AUC; en dosis fijas es parte del esquema.
      med.unit.includes("/") || med.unit === "AUC" || !med.total_manual ? { ...med, total: "", total_manual: false } : { ...med }
    )),
  }));
  if (!grupos.some((grupo) => grupo.items.length)) throw new Error("Agrega al menos un medicamento antes de guardar el esquema.");
  const existente = state.schemes.find((item) => identidad(item.name) === identidad(nombre));
  if (existente && !window.confirm(`Ya hay un esquema "${existente.name}". ¿Reemplazarlo con los medicamentos actuales?`)) return;
  const { cycles, frequency, cycle_days, treatment_days, app_days, weeks_on, weeks_off, scheme } = doc.calendar;
  const saved = await postJson("/api/esquemas", {
    id: existente ? existente.id : "", name: nombre, drugs: doc.scheme_drugs.trim(), groups: grupos,
    calendar: { cycles, frequency, cycle_days, treatment_days, app_days: app_days || [], weeks_on, weeks_off, scheme },
  });
  state.schemes = [saved.item, ...state.schemes.filter((item) => item.id !== saved.item.id)];
  refrescarEsquemas();
  $("schemeSelect").value = saved.item.id;
  setStatus(`Esquema ${nombre} guardado con ${grupos.reduce((suma, grupo) => suma + grupo.items.length, 0)} medicamento(s).`);
}

function cargarEsquema() {
  const esquema = state.schemes.find((item) => item.id === $("schemeSelect").value);
  if (!esquema) return setStatus("Elige primero un esquema guardado.");
  const doc = state.doc;
  if (doc.groups.some((grupo) => grupo.items.some((med) => med.drug.trim()))
    && !window.confirm("Se reemplazarán los medicamentos actuales por los del esquema. ¿Continuar?")) return null;
  doc.scheme_name = esquema.name || "";
  doc.scheme_drugs = esquema.drugs || "";
  doc.groups = JSON.parse(JSON.stringify(esquema.groups || [])).map((grupo) => ({ ...grupo, items: (grupo.items || []).map((med) => ({ ...medNuevo(), ...med })) }));
  for (const titulo of GRUPOS_BASE) {
    if (!doc.groups.some((grupo) => grupo.title === titulo)) doc.groups.push({ title: titulo, none: false, items: [] });
  }
  // Del calendario se toma la frecuencia; la fecha de inicio y las fechas corregidas son de cada paciente.
  doc.calendar = { ...doc.calendar, app_days: [], ...(esquema.calendar || {}), rows: [] };
  docAFormulario();
  const sc = superficieCorporal(doc.weight, doc.height);
  const porSuperficie = doc.groups.some((grupo) => grupo.items.some((med) => /\/(m²|kg)$/.test(med.unit)));
  return setStatus(porSuperficie && !sc
    ? `Esquema ${esquema.name} cargado. Captura peso y talla para calcular las dosis.`
    : `Esquema ${esquema.name} cargado${sc ? ` con las dosis calculadas para SC ${sc.toFixed(2)} m2` : ""}. Puedes modificarlo.`);
}

const FRECUENCIAS_FIJAS = ["7", "14", "21", "28"];

// Ultimo dia de aplicacion de un ciclo que empieza en "inicio" (el dia de inicio es el dia 1).
function fechaFinal(inicio) {
  const fechas = fechasDeCiclo(inicio, state.doc.calendar);
  return fechas[fechas.length - 1] || "";
}

// "10/10/2026", "10/10/2026 al 14/10/2026" o, en esquemas discontinuos, cada tramo de dias.
function rangoDeFechas(inicio) {
  return rangoDeCiclo(inicio, state.doc.calendar);
}

// Largo del minicalendario: un ciclo (en tratamiento semanal, una semana).
function largoDelCiclo(cal = state.doc.calendar) {
  return esSemanal(cal) ? 7 : Math.min(56, Math.max(1, diasEntreCiclos(cal) || 21));
}

// Guarda los dias elegidos: si son seguidos desde el dia 1 basta con treatment_days.
function fijarDiasDeCiclo(dias) {
  const cal = state.doc.calendar;
  const orden = [...new Set(dias)].filter((dia) => dia >= 1).sort((a, b) => a - b);
  const seguidos = orden.every((dia, i) => dia === i + 1);
  cal.app_days = seguidos ? [] : orden;
  cal.treatment_days = String(orden.length);
  $("cal_treatment_days").value = cal.treatment_days;
}

const SEMANA = ["Lu", "Ma", "Mi", "Ju", "Vi", "Sá", "Do"];
const MESES_CORTOS = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"];

// Minicalendario del ciclo: se tocan los dias en que se aplica. Con fecha inicial muestra las fechas reales
// (semanas de lunes a domingo); sin ella, solo "Día 1, Día 2...".
function pintarMiniCalendario() {
  const cal = state.doc.calendar;
  const cont = $("cal_minical");
  const largo = largoDelCiclo(cal);
  const elegidos = new Set(diasDeCiclo(cal));
  const inicio = cal.start || state.doc.application_date;
  const d0 = fechaDe(inicio);
  cont.innerHTML = "";
  cont.classList.toggle("con-fechas", Boolean(d0));
  if (d0) for (const dia of SEMANA) cont.appendChild(control("span", { className: "mc-semana", text: dia }));
  // Huecos antes del dia 1 para que caiga bajo su dia de la semana.
  const hueco = d0 ? (d0.getDay() + 6) % 7 : 0;
  for (let i = 0; i < hueco; i += 1) cont.appendChild(control("span", { className: "mc-hueco" }));
  for (let dia = 1; dia <= largo; dia += 1) {
    const fecha = d0 ? fechaDe(sumarDias(inicio, dia - 1)) : null;
    const boton = control("button", { type: "button", className: "mc-dia" });
    boton.classList.toggle("elegido", elegidos.has(dia));
    if (fecha && (fecha.getDay() === 0 || fecha.getDay() === 6)) boton.classList.add("fin-semana");
    boton.setAttribute("aria-pressed", String(elegidos.has(dia)));
    if (fecha) {
      const mes = dia === 1 || fecha.getDate() === 1 ? ` ${MESES_CORTOS[fecha.getMonth()]}` : "";
      boton.append(control("b", { text: `${fecha.getDate()}${mes}` }), control("small", { text: `Día ${dia}` }));
      boton.title = `Día ${dia} del ciclo: ${ddmmaaaa(isoDe(fecha))}`;
    } else {
      boton.append(control("b", { text: String(dia) }), control("small", { text: "Día" }));
    }
    if (dia === 1) {
      boton.disabled = true;
      boton.title = "El día 1 es el inicio del ciclo y siempre lleva aplicación";
    }
    boton.addEventListener("click", () => {
      const nuevos = new Set(diasDeCiclo(cal).filter((n) => n <= largo));
      if (nuevos.has(dia)) nuevos.delete(dia); else nuevos.add(dia);
      nuevos.add(1);
      fijarDiasDeCiclo([...nuevos]);
      alCambiar(false, true);
    });
    cont.appendChild(boton);
  }
  const dias = diasDeCiclo(cal);
  const fuera = dias.filter((dia) => dia > largo);
  $("cal_minical_texto").textContent = `Días de aplicación: ${textoDiasDeCiclo(dias)}`
    + (dias.length > 1 ? ` (${dias.length} días)` : "")
    + (fuera.length ? ` · ojo: ${textoDiasDeCiclo(fuera)} pasa(n) del largo del ciclo` : "");
}

// Tratamiento semanal: semanas seguidas de tratamiento y semanas de descanso de cada ciclo.
function esSemanal(cal = state.doc.calendar) {
  return String(cal.cycle_days) === "7";
}

function semanasDe(cal = state.doc.calendar) {
  if (!esSemanal(cal)) return { tratamiento: 1, descanso: 0 };
  return {
    tratamiento: Math.min(12, Math.max(1, parseInt(cal.weeks_on, 10) || 1)),
    descanso: Math.min(12, Math.max(0, parseInt(cal.weeks_off, 10) || 0)),
  };
}

// Dias entre el inicio de un ciclo y el del siguiente.
function diasEntreCiclos(cal = state.doc.calendar) {
  const semanas = semanasDe(cal);
  return esSemanal(cal) ? (semanas.tratamiento + semanas.descanso) * 7 : parseInt(cal.cycle_days, 10) || 0;
}

// Fechas del calendario, salvo las corregidas a mano; cada aplicacion termina segun la duracion del ciclo.
// Semanal: un renglon por semana de tratamiento, y las semanas de descanso se saltan antes del ciclo siguiente.
function filasCalendario() {
  const cal = state.doc.calendar;
  const total = Math.min(60, Math.max(0, parseInt(cal.cycles, 10) || 0));
  const dias = diasEntreCiclos(cal);
  const semanas = semanasDe(cal).tratamiento;
  const inicio = cal.start || state.doc.application_date;
  const primero = parseInt(state.doc.cycle_number, 10) || 1;
  const filas = [];
  for (let ciclo = 0; ciclo < total; ciclo += 1) {
    for (let semana = 0; semana < semanas && filas.length < 60; semana += 1) {
      const extra = cal.rows[filas.length] || {};
      const automatica = inicio && dias ? sumarDias(inicio, dias * ciclo + 7 * semana) : "";
      filas.push({
        ciclo: semanas > 1 ? `${ordinal(primero + ciclo)} · semana ${semana + 1}` : ordinal(primero + ciclo),
        fecha: extra.date || automatica,
        fin: fechaFinal(extra.date || automatica),
        manual: Boolean(extra.date),
        notas: extra.notes || "",
      });
    }
  }
  return filas;
}

// Las preguntas de semanas solo aplican a la frecuencia semanal.
function mostrarSemanal() {
  document.querySelectorAll(".cal-semanal").forEach((el) => el.classList.toggle("hidden", !esSemanal()));
}

/* ---------- Formulario ---------- */

function refrescarGuardados() {
  llenarSelect($("savedSelect"), state.saved, tituloIndicaciones, "Seleccionar indicaciones guardadas");
  $("savedSelect").value = state.doc.id || "";
  $("deleteDoc").classList.toggle("hidden", !state.doc.id);
}

function campoMed(med, key, etiqueta, clase, crear) {
  const label = control("label", { className: clase || "" });
  label.append(etiqueta);
  const input = crear();
  input.addEventListener("input", () => {
    if (key === "total") {
      med.total = input.value;
      med.total_manual = input.value.trim() !== "";
    } else {
      med[key] = input.value;
    }
    alCambiar(key === "dose" || key === "unit");
  });
  label.appendChild(input);
  return label;
}

function tarjetaMed(grupo, med) {
  const card = control("div", { className: "med" });
  card.append(
    campoMed(med, "drug", "Medicamento", "c6", () => entrada(med.drug)),
    campoMed(med, "dose", "Dosis", "", () => entrada(med.dose, { inputmode: "decimal" })),
    campoMed(med, "unit", "Unidad", "", () => selector(med.unit, UNIDADES)),
  );
  const total = campoMed(med, "total", "Dosis total", "", () => entrada(dosisTotal(med), { inputmode: "decimal" }));
  total.querySelector("input").dataset.total = "1";
  card.append(
    total,
    campoMed(med, "dilution", "Dilución", "c6", () => entrada(med.dilution, { placeholder: "200 ml de Sol Salina 0.9%" })),
    campoMed(med, "minutes", "Tiempo (min)", "c3", () => entrada(med.minutes, { inputmode: "numeric" })),
    campoMed(med, "route", "Vía", "c3", () => selector(med.route, VIAS)),
    campoMed(med, "schedule", "Días / frecuencia", "c6", () => entrada(med.schedule, { placeholder: "día 1 cada 21 días" })),
  );
  const acciones = control("div", { className: "med-actions" });
  const texto = control("span", { className: "med-texto" });
  texto.dataset.texto = "1";
  texto.textContent = textoMedicamento(med);
  const quitar = control("button", { type: "button", className: "link-button", text: "Quitar" });
  quitar.addEventListener("click", () => {
    grupo.items.splice(grupo.items.indexOf(med), 1);
    pintarGrupos();
    alCambiar();
  });
  acciones.append(texto, quitar);
  card.appendChild(acciones);
  card._med = med;
  return card;
}

function pintarGrupos() {
  const cont = $("groups");
  cont.innerHTML = "";
  for (const grupo of state.doc.groups) {
    const box = control("div", { className: "grupo" });
    const head = control("div", { className: "grupo-head" });
    const titulo = entrada(grupo.title, { type: "text", "aria-label": "Nombre del apartado" });
    titulo.addEventListener("input", () => {
      grupo.title = titulo.value;
      alCambiar();
    });
    const check = control("label", { className: "check" });
    const ninguno = control("input", { type: "checkbox" });
    ninguno.checked = grupo.none;
    check.append(ninguno, "No necesaria");
    head.append(titulo, check);
    box.appendChild(head);
    const lista = control("div");
    for (const med of grupo.items) lista.appendChild(tarjetaMed(grupo, med));
    const agregar = control("button", { type: "button", text: "Agregar medicamento" });
    agregar.addEventListener("click", () => {
      grupo.none = false;
      grupo.items.push(medNuevo());
      pintarGrupos();
      alCambiar();
      // pintarGrupos rehizo las tarjetas: se busca la nueva para dejar el cursor en ella.
      const tarjetas = $("groups").querySelectorAll(".grupo")[state.doc.groups.indexOf(grupo)].querySelectorAll(".med");
      tarjetas[tarjetas.length - 1].querySelector("input").focus();
    });
    ninguno.addEventListener("change", () => {
      grupo.none = ninguno.checked;
      lista.classList.toggle("hidden", grupo.none);
      agregar.classList.toggle("hidden", grupo.none);
      alCambiar();
    });
    lista.classList.toggle("hidden", grupo.none);
    agregar.classList.toggle("hidden", grupo.none);
    box.append(lista, agregar);
    cont.appendChild(box);
  }
}

// Tras cambiar peso, talla o dosis: actualiza las dosis totales calculadas y el texto de cada medicamento.
function refrescarMedicamentos() {
  document.querySelectorAll("#groups .med").forEach((card) => {
    const med = card._med;
    const total = card.querySelector("[data-total]");
    if (!med.total_manual && document.activeElement !== total) total.value = dosisCalculada(med);
    card.querySelector("[data-texto]").textContent = textoMedicamento(med);
  });
}

function pintarCalendarioForm() {
  pintarMiniCalendario();
  const cont = $("calendarRows");
  const filas = filasCalendario();
  const cal = state.doc.calendar;
  cont.innerHTML = "";
  filas.forEach((fila, i) => {
    const row = control("div", { className: "cal-row" });
    row.appendChild(control("span", { className: "cal-ciclo", text: fila.ciclo }));
    const fecha = entrada(fila.fecha, { type: "date", "aria-label": `Fecha del ciclo ${fila.ciclo}` });
    fecha.addEventListener("change", () => {
      cal.rows[i] = { ...(cal.rows[i] || {}), date: fecha.value };
      alCambiar(false, true);
    });
    const notas = entrada(fila.notas, { type: "text", placeholder: "Observaciones", "aria-label": `Observaciones del ciclo ${fila.ciclo}` });
    notas.addEventListener("input", () => {
      cal.rows[i] = { ...(cal.rows[i] || {}), notes: notas.value };
      pintarHoja();
    });
    row.append(fecha, notas);
    const d = fechaDe(fila.fecha);
    const avisos = [];
    const fechas = fechasDeCiclo(fila.fecha, cal).map(fechaDe);
    const dias = fechas.length;
    if (d && dias > 1) avisos.push(`${dias} días: ${rangoDeFechas(fila.fecha)}`);
    if (d && dias === 1 && (d.getDay() === 0 || d.getDay() === 6)) avisos.push(d.getDay() === 0 ? "cae en domingo" : "cae en sábado");
    // Ciclo de varios dias: avisa si alguno de sus dias de aplicacion cae en fin de semana.
    if (d && dias > 1 && fechas.some((f) => f && (f.getDay() === 0 || f.getDay() === 6))) avisos.push("incluye fin de semana");
    if (fila.manual) avisos.push("fecha corregida a mano");
    if (avisos.length) row.appendChild(control("span", { className: "cal-aviso", text: avisos.join(" · ") }));
    cont.appendChild(row);
  });
}

function docAFormulario() {
  const doc = state.doc;
  for (const id of CAMPOS) $(id).value = doc[id] || "";
  $("doctorSelect").value = doc.doctor_id || "";
  $("patientSelect").value = doc.patient_id || "";
  $("cal_cycles").value = doc.calendar.cycles;
  $("cal_frequency").value = FRECUENCIAS_FIJAS.includes(String(doc.calendar.cycle_days)) ? String(doc.calendar.cycle_days) : "otra";
  $("cal_cycle_days").value = doc.calendar.cycle_days;
  $("cal_cycle_days_label").classList.toggle("hidden", $("cal_frequency").value !== "otra");
  $("cal_treatment_days").value = doc.calendar.treatment_days;
  $("cal_weeks_on").value = doc.calendar.weeks_on;
  $("cal_weeks_off").value = doc.calendar.weeks_off;
  mostrarSemanal();
  $("cal_start").value = doc.calendar.start;
  $("cal_scheme").value = doc.calendar.scheme;
  $("use_signature").checked = doc.use_signature !== false;
  const membrete = membreteDe(doctorActual());
  $("letter_header").value = membrete.header;
  $("letter_footer").value = membrete.footer;
  $("letter_signature").value = membrete.signature;
  pintarGrupos();
  pausarAutoguardado(() => alCambiar(true, true));
  refrescarGuardados();
}

// Punto unico de repintado. somatometria: recalcula SC y dosis; calendario: rehace las filas del formulario.
function alCambiar(somatometria = false, calendario = false) {
  if (somatometria) {
    const sc = superficieCorporal(state.doc.weight, state.doc.height);
    $("bsa").value = sc ? sc.toFixed(2) : "";
    refrescarMedicamentos();
  } else {
    document.querySelectorAll("#groups .med").forEach((card) => {
      card.querySelector("[data-texto]").textContent = textoMedicamento(card._med);
    });
  }
  if (calendario) pintarCalendarioForm();
  pintarHoja();
}

/* ---------- Hoja ---------- */

function pintarHoja() {
  const doc = state.doc;
  const doctor = doctorActual() || {};
  const encabezado = $("letter_header").value.split("\n").map((line) => line.trim()).filter(Boolean);
  const pie = $("letter_footer").value.split("\n").map((line) => line.trim()).filter(Boolean);
  const sc = superficieCorporal(doc.weight, doc.height);
  const edadDoc = edadEn(doc.patient_birth_date, doc.doc_date);
  $("patient_age").value = edadDoc == null ? "" : `${edadDoc} años`;
  const secuencia = doc.sequence.split("\n").map((line) => line.replace(/^\s*[-•*]\s*/, "").trim()).filter(Boolean);
  const grupos = doc.groups.filter((grupo) => grupo.none || grupo.items.some((med) => med.drug.trim()));
  const filas = filasCalendario();
  const esquemaCal = doc.calendar.scheme || doc.scheme_drugs || doc.scheme_name;
  const firma = doc.use_signature !== false && doctor.signature_file
    ? `<img src="/files/signatures/${encodeURIComponent(doctor.signature_file)}" alt="" />`
    : '<div class="sin-firma"></div>';

  $("paper").innerHTML = `
    <div class="membrete">
      <img src="/membrete/logo_izquierdo.jpeg" alt="" />
      <div class="membrete-texto">
        ${encabezado.map((line, i) => `<p class="${i === 0 ? "m-nombre" : i === 1 ? "m-titulo" : i === 2 ? "m-linea fuerte" : "m-linea"}">${esc(line)}</p>`).join("")}
      </div>
      <img src="/membrete/logo_derecho.png" alt="" />
    </div>
    <div class="datos">
      <b>Nombre:</b><span>${o(doc.patient_full_name, "Falta el nombre del paciente")}</span><span></span>
      <b>Diagnóstico:</b><span>${o(doc.diagnosis, "Falta el diagnóstico")}</span><span>${doc.patient_birth_date ? `F Nac ${esc(doc.patient_birth_date)}` : ""}</span>
      ${doc.stage.trim() ? `<b>Etapa (AJCC 9a Edición):</b><span>${esc(doc.stage)}</span><span>${edadDoc != null ? `Edad ${edadDoc} años` : ""}</span>` : ""}
      ${doc.allergies.trim() ? `<b>Alergias:</b><span>${esc(doc.allergies)}</span><span></span>` : ""}
      ${doc.comorbidities.trim() ? `<b>Comórbidos:</b><span>${esc(doc.comorbidities)}</span><span></span>` : ""}
    </div>
    <p class="lugar">${esc([doc.place, fechaLarga(doc.doc_date, doc.doc_time)].filter(Boolean).join(" a "))}</p>
    <h3 class="titulo">Indicaciones Médicas y Calendario de Tratamiento</h3>
    ${doc.summary.trim() ? `<p class="resumen">${esc(doc.summary.trim())}</p>` : ""}
    ${secuencia.length ? `<ul class="secuencia">${secuencia.map((line) => `<li>${esc(line)}</li>`).join("")}</ul>` : ""}
    <div class="soma">
      <b>Somatometría:</b>
      <span>Peso ${o(doc.weight, "falta")} kg</span>
      <span>Talla ${o(doc.height, "falta")} m</span>
      <span>SC ${sc ? sc.toFixed(2) : '<span class="vacio">falta</span>'} m2 (Dubois)</span>
      ${doc.ecog ? `<span>ECOG ${esc(doc.ecog)}</span>` : ""}
    </div>
    <h3>Esquema de tratamiento</h3>
    <div class="pares">
      <span>Nombre del Esquema:</span><span>${o(doc.scheme_name, "Falta el nombre del esquema")}</span>
      ${doc.scheme_drugs.trim() ? `<span>Medicamentos:</span><span>${esc(doc.scheme_drugs)}</span>` : ""}
      <span>No de ciclo:</span><span>${o(ordinal(doc.cycle_number), "Falta el número de ciclo")}</span>
      <span>Fecha de Aplicación:</span><span>${o(rangoDeFechas(doc.application_date), "Falta la fecha de administración")}</span>
    </div>
    <h3>Indicaciones Médicas</h3>
    ${grupos.length ? `<ol class="indicaciones">${grupos.map((grupo) => {
      const meds = grupo.items.filter((med) => med.drug.trim());
      if (grupo.none || !meds.length) return `<li>${esc(grupo.title)}: No Necesaria</li>`;
      return `<li>${esc(grupo.title)}:<ol>${meds.map((med) => `<li>${esc(textoMedicamento(med))}</li>`).join("")}</ol></li>`;
    }).join("")}</ol>` : '<p class="vacio">Agrega los medicamentos de cada apartado.</p>'}
    <h3>Calendario de Aplicación</h3>
    ${filas.length ? `<table class="calendario">
      <thead><tr><th>No de Ciclo</th><th>Fecha de tratamiento</th><th>Esquema de Terapia</th><th>Observaciones</th></tr></thead>
      <tbody>${filas.map((fila) => `<tr><td>${esc(fila.ciclo)}</td><td>${o(rangoDeFechas(fila.fecha), "falta la fecha inicial")}</td><td>${esc(esquemaCal)}</td><td>${esc(fila.notas)}</td></tr>`).join("")}</tbody>
    </table>` : '<p class="vacio">Indica cuántos ciclos lleva el calendario.</p>'}
    <div class="firma">
      ${firma}
      <p>Dr ${esc(nombreDoctor(doctor))}</p>
      <p>${esc($("letter_signature").value)}</p>
    </div>
    <div class="pie">
      <img src="/membrete/logo_pie.png" alt="" />
      <div class="pie-texto">${pie.map((line, i) => `<p class="${i === 0 ? "p-titulo" : ""}">${esc(line)}</p>`).join("")}</div>
    </div>`;
  ajustarHoja();
  programarAutoguardado(() => Boolean(state.doc.id), () => guardar(true));
}

/* ---------- Acciones ---------- */

function faltantes() {
  const doc = state.doc;
  const lista = [];
  if (!doc.patient_full_name.trim()) lista.push("nombre del paciente");
  if (!doc.diagnosis.trim()) lista.push("diagnóstico");
  if (!superficieCorporal(doc.weight, doc.height)) lista.push("peso y talla");
  if (!doc.scheme_name.trim()) lista.push("nombre del esquema");
  if (!doc.application_date) lista.push("fecha de administración");
  if (!doc.groups.some((grupo) => grupo.none || grupo.items.some((med) => med.drug.trim()))) lista.push("indicaciones médicas");
  if (!filasCalendario().some((fila) => fila.fecha)) lista.push("calendario");
  return lista;
}

async function guardar(automatico = false) {
  if (!state.doc.patient_full_name.trim()) throw new Error("Escribe el nombre del paciente antes de guardar.");
  clearTimeout(autoguardadoTimer);
  const saved = await postJson("/api/indicaciones", state.doc);
  state.doc.id = saved.item.id;
  state.saved = [saved.item, ...state.saved.filter((item) => item.id !== saved.item.id)];
  refrescarGuardados();
  if (!automatico) setStatus("Indicaciones guardadas. Desde ahora los cambios se guardan solos.");
}

function abrir(item) {
  const base = docNuevo();
  // Copia profunda: lo guardado no debe cambiar mientras se edita en pantalla.
  state.doc = { ...base, ...JSON.parse(JSON.stringify(item)) };
  state.doc.calendar = { ...base.calendar, ...(item.calendar || {}) };
  state.doc.groups = (state.doc.groups || []).map((grupo) => ({
    title: grupo.title || "", none: Boolean(grupo.none), items: (grupo.items || []).map((med) => ({ ...medNuevo(), ...med })),
  }));
  docAFormulario();
}

function copiarParaSiguienteCiclo() {
  const doc = JSON.parse(JSON.stringify(state.doc));
  const dias = diasEntreCiclos(doc.calendar);
  doc.id = "";
  doc.cycle_number = String((parseInt(doc.cycle_number, 10) || 1) + 1);
  doc.application_date = doc.application_date && dias ? sumarDias(doc.application_date, dias) : "";
  doc.doc_date = isoHoy();
  doc.doc_time = new Date().toTimeString().slice(0, 5);
  doc.calendar.start = "";
  doc.calendar.rows = [];
  doc.calendar.cycles = String(Math.max(1, (parseInt(doc.calendar.cycles, 10) || 1) - 1));
  abrir(doc);
  setStatus(`Copia lista para el ciclo ${doc.cycle_number}: revisa peso, dosis y fechas antes de guardar.`);
}

function elegirPaciente() {
  const paciente = state.patients.find((item) => item.id === $("patientSelect").value);
  state.doc.patient_id = paciente ? paciente.id : "";
  if (!paciente) return;
  // Todo lo que el registro del paciente ya sabe se recupera aqui.
  const mapa = {
    patient_full_name: "patient_full_name", diagnosis: "diagnosis", patient_birth_date: "patient_birth_date",
    weight: "patient_weight", height: "patient_height", stage: "stage", allergies: "allergies",
    comorbidities: "comorbidities", ecog: "ecog", patient_sex: "patient_sex",
  };
  for (const [campo, origen] of Object.entries(mapa)) {
    if (paciente[origen]) {
      state.doc[campo] = paciente[origen];
      $(campo).value = paciente[origen];
    }
  }
  // Resumen y secuencia tomados de su nota medica: solo si aun no se ha escrito nada aqui.
  for (const [campo, origen] of Object.entries({ summary: "clinical_summary", sequence: "treatment_sequence" })) {
    if (paciente[origen] && !state.doc[campo].trim()) {
      state.doc[campo] = paciente[origen];
      $(campo).value = paciente[origen];
    }
  }
  alCambiar(true);
}

async function guardarMembrete() {
  const doctor = doctorActual();
  if (!doctor) throw new Error("Elige primero un médico guardado.");
  const saved = await postJson("/api/doctors", {
    ...doctor,
    letter_header: $("letter_header").value,
    letter_footer: $("letter_footer").value,
    letter_signature: $("letter_signature").value,
  });
  state.doctors = state.doctors.map((item) => (item.id === saved.item.id ? saved.item : item));
  setStatus("Membrete guardado en el médico.");
}

function imprimir() {
  const lista = faltantes();
  if (lista.length && !window.confirm(`Falta: ${lista.join(", ")}.\n\n¿Imprimir de todos modos?`)) return;
  const titulo = document.title;
  // El nombre sugerido del PDF sale del titulo de la pagina.
  document.title = ["Indicaciones", state.doc.patient_full_name, ordinal(state.doc.cycle_number)].filter(Boolean).join(" - ");
  window.print();
  document.title = titulo;
}

function conectar() {
  $("loadScheme").addEventListener("click", cargarEsquema);
  $("saveScheme").addEventListener("click", () => guardarEsquema().catch((error) => setStatus(error.message)));
  $("deleteScheme").addEventListener("click", () => {
    const esquema = state.schemes.find((item) => item.id === $("schemeSelect").value);
    if (!esquema) return setStatus("Elige primero el esquema a eliminar.");
    if (!window.confirm(`¿Eliminar el esquema guardado "${esquema.name}"? Las indicaciones y cotizaciones ya hechas no cambian.`)) return null;
    return postJson("/api/esquemas/delete", { id: esquema.id }).then(() => {
      state.schemes = state.schemes.filter((item) => item.id !== esquema.id);
      refrescarEsquemas();
      setStatus("Esquema eliminado.");
    }).catch((error) => setStatus(error.message));
  });
  const informar = (error) => setStatus(error.message);
  for (const id of CAMPOS) {
    $(id).addEventListener("input", () => {
      state.doc[id] = $(id).value;
      const somatometria = id === "weight" || id === "height";
      const calendario = id === "cycle_number" || id === "application_date";
      alCambiar(somatometria, calendario);
    });
  }
  $("doctorSelect").addEventListener("change", () => {
    state.doc.doctor_id = $("doctorSelect").value;
    const membrete = membreteDe(doctorActual());
    $("letter_header").value = membrete.header;
    $("letter_footer").value = membrete.footer;
    $("letter_signature").value = membrete.signature;
    pintarHoja();
  });
  $("patientSelect").addEventListener("change", elegirPaciente);
  $("suggestSummary").addEventListener("click", () => {
    const doc = state.doc;
    const edad = edadEn(doc.patient_birth_date, doc.doc_date);
    const sexo = doc.patient_sex ? ` ${doc.patient_sex.toLowerCase()}` : "";
    doc.summary = `Paciente${sexo}${edad != null ? ` de ${edad} años de edad` : ""} con diagnóstico de ${doc.diagnosis || "..."}`;
    $("summary").value = doc.summary;
    pintarHoja();
  });
  const cal = () => state.doc.calendar;
  $("cal_cycles").addEventListener("input", () => { cal().cycles = $("cal_cycles").value; alCambiar(false, true); });
  $("cal_frequency").addEventListener("change", () => {
    const otra = $("cal_frequency").value === "otra";
    $("cal_cycle_days_label").classList.toggle("hidden", !otra);
    // Con "Otra" se conserva el intervalo que habia hasta que se escriba el nuevo.
    if (!otra) {
      cal().frequency = $("cal_frequency").value;
      cal().cycle_days = $("cal_frequency").value;
      $("cal_cycle_days").value = cal().cycle_days;
    }
    // Al cambiar la frecuencia cambia el numero de renglones: las correcciones a mano ya no corresponden.
    cal().rows = [];
    mostrarSemanal();
    alCambiar(false, true);
  });
  for (const [id, key] of [["cal_weeks_on", "weeks_on"], ["cal_weeks_off", "weeks_off"]]) {
    $(id).addEventListener("input", () => { cal()[key] = $(id).value; cal().rows = []; alCambiar(false, true); });
  }
  // Escribir cuantos dias vuelve a dias seguidos (1 a N); los discontinuos se eligen en el minicalendario.
  $("cal_treatment_days").addEventListener("input", () => { cal().treatment_days = $("cal_treatment_days").value; cal().app_days = []; alCambiar(false, true); });
  $("cal_cycle_days").addEventListener("input", () => { cal().cycle_days = $("cal_cycle_days").value; mostrarSemanal(); alCambiar(false, true); });
  $("cal_start").addEventListener("change", () => {
    cal().start = $("cal_start").value;
    // Con otra fecha inicial, las fechas corregidas a mano ya no aplican.
    cal().rows = cal().rows.map((row) => ({ ...(row || {}), date: "" }));
    alCambiar(false, true);
  });
  $("cal_scheme").addEventListener("input", () => { cal().scheme = $("cal_scheme").value; pintarHoja(); });
  $("use_signature").addEventListener("change", () => { state.doc.use_signature = $("use_signature").checked; pintarHoja(); });
  for (const id of ["letter_header", "letter_footer", "letter_signature"]) $(id).addEventListener("input", pintarHoja);
  $("saveLetterhead").addEventListener("click", () => guardarMembrete().catch(informar));
  $("saveDoc").addEventListener("click", () => guardar().catch(informar));
  $("printDoc").addEventListener("click", imprimir);
  $("newDoc").addEventListener("click", () => {
    state.doc = docNuevo();
    docAFormulario();
    setStatus("Indicaciones nuevas.");
  });
  $("duplicateDoc").addEventListener("click", copiarParaSiguienteCiclo);
  // Los otros modulos leen lo guardado: primero se guarda y luego se abre el modulo con estas indicaciones.
  const irA = (pagina) => guardar().then(() => { location.href = `/${pagina}?indicacion=${encodeURIComponent(state.doc.id)}`; }).catch(informar);
  $("goQuote").addEventListener("click", () => irA("cotizacion.html"));
  $("goLog").addEventListener("click", () => irA("bitacora.html"));
  $("loadSaved").addEventListener("click", () => {
    const item = state.saved.find((entry) => entry.id === $("savedSelect").value);
    if (!item) return;
    abrir(item);
    setStatus("Indicaciones abiertas.");
  });
  $("deleteDoc").addEventListener("click", () => {
    if (!state.doc.id || !window.confirm("¿Eliminar estas indicaciones guardadas? No se puede deshacer.")) return;
    const id = state.doc.id;
    postJson("/api/indicaciones/delete", { id }).then(() => {
      state.saved = state.saved.filter((item) => item.id !== id);
      state.doc = docNuevo();
      docAFormulario();
      setStatus("Indicaciones eliminadas.");
    }).catch(informar);
  });
  window.addEventListener("resize", ajustarHoja);
}

document.addEventListener("DOMContentLoaded", async () => {
  try {
    const [doctors, patients, saved, schemes] = await Promise.all([
      api("/api/doctors"), api("/api/patients"), api("/api/indicaciones"), api("/api/esquemas"),
    ]);
    state.schemes = schemes.items;
    state.doctors = doctors.items;
    state.patients = patients.items;
    state.saved = saved.items;
    llenarSelect($("doctorSelect"), state.doctors, (item) => nombreDoctor(item) || "Médico sin nombre", "Seleccionar médico");
    llenarSelect($("patientSelect"), state.patients, (item) => item.patient_full_name || "Paciente sin nombre", "Seleccionar paciente guardado");
    state.doc = docNuevo();
    refrescarEsquemas();
    conectar();
    // indicaciones.html?id=... abre directamente unas indicaciones guardadas.
    const params = new URLSearchParams(location.search);
    const pedido = state.saved.find((item) => item.id === params.get("id"));
    if (pedido) abrir(pedido);
    else docAFormulario();
    // indicaciones.html?paciente=Nombre (desde la Biblioteca) empieza unas indicaciones con ese paciente.
    const nombre = identidad(params.get("paciente"));
    const paciente = nombre && state.patients.find((item) => identidad(item.patient_full_name) === nombre);
    if (!pedido && paciente) {
      $("patientSelect").value = paciente.id;
      elegirPaciente();
    }
  } catch (error) {
    setStatus(error.message);
  }
});
