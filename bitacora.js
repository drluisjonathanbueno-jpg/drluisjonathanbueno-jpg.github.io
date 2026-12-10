// Modulo "Bitacora de tratamiento": hoja de indicaciones y signos de quimioterapia
// ambulatoria para enfermeria, prellenada con unas indicaciones medicas guardadas.

const CAMPOS = [
  "patient_full_name", "patient_birth_date", "patient_age", "diagnosis", "stage", "line_number", "scheme_name",
  "cycle_number", "goal", "comorbidities", "allergies", "weight", "height", "ecog", "fall_risk", "doc_date",
  "first_date", "day_count", "clinic",
];
// Dias de aplicacion (hojas) que caben en un ciclo, y columnas de fecha que siempre trae la tabla de medicamentos.
const MAX_DIAS = 8;
const COLUMNAS_MIN = 5;
// Fechas de aplicacion por renglon de la tabla de medicamentos: con mas dias, la tabla sigue en otro bloque.
const DIAS_POR_FILA = 7;
const TIEMPOS = ["Basal", "30 min", "45 min", "60 min", "90 min", "120 min", "150 min", "180 min"];
const ESCALA_FC = [110, 105, 100, 95, 90, 85, 80, 75, 70, 65, 60, 55];
const ESCALA_FR = [26, 24, 22, 20, 18, 16, 14, 12, 10, 8];

// Datos de contacto de la hoja membretada de UMO.
const CONTACTO_UMO = "UMO | Unidad Médica Oncológica · Orfebres 127 Col Valle del Campestre, CP 37150 · 477 249 4121 · 477 155 2022 · drbueno.consultorio@gmail.com";

const state = { doctors: [], patients: [], indicaciones: [], saved: [], nurses: [], b: null, google: false, diaSignos: 0 };
// Largo ya trazado de cada linea de la grafica, para animar solo el tramo nuevo.
const trazoSignos = {};

/* ---------- Documento ---------- */

function medNuevo(extra = {}) {
  return { drug: "", dose: "", dilution: "", time: "", days: "1", ...extra };
}

function bitacoraNueva() {
  const doctor = state.doctors[0] || {};
  return {
    id: "", indicacion_id: "", doctor_id: doctor.id || "",
    patient_full_name: "", patient_birth_date: "", patient_age: "", diagnosis: "", stage: "", line_number: "",
    scheme_name: "", cycle_number: "", goal: "", comorbidities: "", allergies: "",
    weight: "", height: "", ecog: "", fall_risk: "",
    doc_date: isoHoy(), first_date: "", day_count: "1",
    // manual_dates: fechas corregidas a mano, por dia del ciclo. app_days y dates se recalculan solos (los lee la hoja de calculo).
    manual_dates: {}, app_days: [], dates: [],
    clinic: CONTACTO_UMO,
    use_signature: false,
    meds: [],
  };
}

function doctorActual() {
  return state.doctors.find((item) => item.id === state.b.doctor_id) || null;
}

// Dias del ciclo en que se aplica: "1-5" o "1 a 5" son un rango; "1,3,5" una lista; "1-5, 8 y 15" ambos.
function diasDe(texto) {
  const dias = new Set();
  const resto = String(texto || "").toLowerCase().replace(/(\d+)\s*(?:-|a|al)\s*(\d+)/g, (_, desde, hasta) => {
    for (let d = Number(desde); d <= Number(hasta) && d <= 31; d += 1) dias.add(d);
    return " ";
  });
  for (const n of resto.match(/\d+/g) || []) dias.add(Number(n));
  return dias.size ? dias : new Set([1]);
}

function hayMedicamentos() {
  return state.b.meds.some((med) => med.drug.trim());
}

// Dias del ciclo en que hay aplicacion: los que piden los medicamentos, seguidos (1 a 5) o salteados (1, 8 y 15).
// Sin medicamentos capturados, los primeros "dias de aplicacion" del ciclo.
function diasAplicacion() {
  const b = state.b;
  const dias = new Set();
  for (const med of b.meds) {
    if (med.drug.trim()) diasDe(med.days).forEach((dia) => dias.add(dia));
  }
  if (!dias.size) {
    const total = Math.min(MAX_DIAS, Math.max(1, parseInt(b.day_count, 10) || 1));
    for (let dia = 1; dia <= total; dia += 1) dias.add(dia);
  }
  return [...dias].filter((dia) => dia >= 1).sort((a, c) => a - c).slice(0, MAX_DIAS);
}

// Fecha de cada dia de aplicacion: el dia 1 es el primer dia de aplicacion y el dia 8 cae siete dias despues.
function fechasAplicacion() {
  const b = state.b;
  return diasAplicacion().map((dia) => b.manual_dates[dia] || (b.first_date ? sumarDias(b.first_date, dia - 1) : ""));
}

// Deja en la bitacora los dias y fechas ya calculados y refleja en el formulario cuantos dias de aplicacion hay.
function sincronizarDias() {
  const b = state.b;
  b.app_days = diasAplicacion();
  b.dates = fechasAplicacion();
  const conMeds = hayMedicamentos();
  if (conMeds) b.day_count = String(b.app_days.length);
  $("day_count").disabled = conMeds;
  if (conMeds) $("day_count").value = b.day_count;
}

function pacienteGuardado(nombre) {
  const buscado = identidad(nombre);
  return (buscado && state.patients.find((item) => identidad(item.patient_full_name) === buscado)) || {};
}

// Lleva a la bitacora lo que el registro del paciente ya sabe; no borra lo que ya este escrito si el registro no lo tiene.
function recuperarPaciente(paciente) {
  const b = state.b;
  const mapa = {
    patient_full_name: "patient_full_name", patient_birth_date: "patient_birth_date", diagnosis: "diagnosis",
    stage: "stage", allergies: "allergies", comorbidities: "comorbidities", weight: "patient_weight",
    height: "patient_height", ecog: "ecog",
  };
  for (const [campo, origen] of Object.entries(mapa)) {
    if (paciente[origen]) b[campo] = paciente[origen];
  }
  const edad = edadEn(b.patient_birth_date, b.doc_date);
  if (edad != null) b.patient_age = String(edad);
  // Esquema y ciclo: los de sus indicaciones mas recientes.
  const ultima = state.indicaciones.find((item) => identidad(item.patient_full_name) === identidad(b.patient_full_name));
  if (ultima && !b.scheme_name) b.scheme_name = esquemaDe(ultima);
  if (ultima && !b.cycle_number) b.cycle_number = ultima.cycle_number || "";
}

function esquemaDe(indicacion) {
  const nombre = String(indicacion.scheme_name || "").trim();
  const medicamentos = String(indicacion.scheme_drugs || "").trim();
  return nombre && medicamentos && identidad(nombre) !== identidad(medicamentos) ? `${nombre} (${medicamentos})` : (nombre || medicamentos);
}

function cargarIndicacion(indicacion) {
  const b = bitacoraNueva();
  const paciente = pacienteGuardado(indicacion.patient_full_name);
  const grupos = indicacion.groups || [];
  const meds = grupos.flatMap((grupo) => (grupo.none ? [] : grupo.items.filter((med) => med.drug.trim())));
  const edad = edadEn(indicacion.patient_birth_date, isoHoy());
  Object.assign(b, {
    indicacion_id: indicacion.id,
    doctor_id: indicacion.doctor_id || b.doctor_id,
    patient_full_name: indicacion.patient_full_name || "",
    patient_birth_date: indicacion.patient_birth_date || "",
    patient_age: edad == null ? "" : String(edad),
    diagnosis: indicacion.diagnosis || "",
    scheme_name: esquemaDe(indicacion),
    stage: indicacion.stage || paciente.stage || "",
    allergies: indicacion.allergies || paciente.allergies || "",
    comorbidities: indicacion.comorbidities || paciente.comorbidities || "",
    ecog: indicacion.ecog || paciente.ecog || "",
    cycle_number: indicacion.cycle_number || "",
    weight: indicacion.weight || paciente.patient_weight || "",
    height: indicacion.height || "",
    first_date: indicacion.application_date || "",
    meds: meds.map((med) => medDeIndicacion(med, indicacion)),
  });
  return b;
}

// Un medicamento de las indicaciones, pasado al renglon de la bitacora. Tolera campos vacios o escritos de otra forma.
function medDeIndicacion(med, indicacion) {
  const texto = (valor) => String(valor == null ? "" : valor).trim();
  const unidad = texto(med.unit);
  const dosis = texto(med.dose);
  const via = texto(med.route);
  const total = texto(dosisTotalDe({ ...med, unit: unidad }, indicacion));
  // "20 meq/" + "ml" se lee "20 meq/ml"; "AUC" va por delante de su numero.
  const indicada = unidad === "AUC" ? `AUC ${dosis}` : `${dosis}${dosis.endsWith("/") ? "" : " "}${unidad}`.trim();
  let dose = dosis ? indicada : "";
  if (total && (unidad === "AUC" || unidad.includes("/"))) dose = `${total} ${unidad === "AUC" ? "mg" : unidad.split("/")[0]}`;
  else if (total && total !== dosis) dose = `${indicada} (${total} ${unidad})`.trim();
  // El tiempo puede venir como "120" o ya con su unidad ("5 min", "2 h").
  const minutos = texto(med.minutes);
  const time = /^\d+(?:[.,]\d+)?$/.test(minutos) ? `${minutos} min` : minutos;
  const semanas = parseInt((indicacion.calendar || {}).weeks_on, 10) || 1;
  const semanal = /semanal|cada semana|cada 7 d/i.test(texto(med.schedule)) && semanas > 1;
  const dias = diasEscritos(med.schedule) || (semanal ? Array.from({ length: semanas }, (_, i) => 1 + 7 * i).join(",") : "");
  // Sin dias escritos en el medicamento, los elegidos en el minicalendario de las indicaciones (quedan por confirmar).
  const delCalendario = ((indicacion.calendar || {}).app_days || []).length ? diasDeCiclo(indicacion.calendar).join(",") : "";
  return medNuevo({
    drug: texto(med.drug),
    dose,
    dilution: texto(med.dilution) || (via && via !== "IV" ? via : ""),
    time,
    days: dias || delCalendario || "1",
    // Solo los medicamentos IV llevan dilucion y tiempo de infusion; "days_guess": las indicaciones no decian que dias.
    iv: !via || via === "IV",
    days_guess: !dias,
  });
}

// Datos de un medicamento que no se encontraron y hay que escribir o confirmar.
function faltantesDe(med) {
  const faltan = [];
  if (!med.dose.trim()) faltan.push("dose");
  if (med.iv !== false && !med.dilution.trim()) faltan.push("dilution");
  if (med.iv !== false && !med.time.trim()) faltan.push("time");
  if (!med.days.trim() || med.days_guess) faltan.push("days");
  return faltan;
}

const NOMBRE_CAMPO = { dose: "dosis", dilution: "dilución", time: "tiempo", days: "días del ciclo" };

function pintarAvisoMeds() {
  const pendientes = state.b.meds.filter((med) => med.drug.trim() && faltantesDe(med).length);
  $("medsAviso").classList.toggle("hidden", !pendientes.length);
  $("medsAviso").textContent = pendientes.length
    ? `Datos no encontrados, escríbelos o confírmalos en los cuadros marcados: ${pendientes.map((med) => `${med.drug.trim()} (${faltantesDe(med).map((campo) => NOMBRE_CAMPO[campo]).join(", ")})`).join("; ")}.`
    : "";
}

// Indicaciones mas recientes guardadas de un paciente.
function indicacionesDe(nombre) {
  const buscado = identidad(nombre);
  return (buscado && state.indicaciones.find((item) => identidad(item.patient_full_name) === buscado)) || null;
}

function cargarDesdeIndicacion(indicacion) {
  state.b = cargarIndicacion(indicacion);
  aFormulario();
  const meds = state.b.meds;
  const pendientes = meds.filter((med) => faltantesDe(med).length).length;
  setStatus(!meds.length
    ? "Las indicaciones no tienen medicamentos: agrégalos en \"5. Medicamentos\"."
    : `${meds.length} medicamento(s) cargados de las indicaciones${pendientes ? `; ${pendientes} con datos por completar (marcados en ámbar)` : ""}. Puedes modificarlos o agregar más.`);
}

/* ---------- Formulario ---------- */

function refrescarListas() {
  llenarSelect($("indicacionSelect"), state.indicaciones, tituloIndicaciones, "Seleccionar indicaciones guardadas");
  $("indicacionSelect").value = state.b.indicacion_id || "";
  llenarSelect($("savedSelect"), state.saved, (item) => [item.patient_full_name || "Sin paciente", item.scheme_name, item.cycle_number ? `ciclo ${item.cycle_number}` : "", ddmmaaaa(item.first_date)].filter(Boolean).join(" - "), "Seleccionar bitácora guardada");
  $("savedSelect").value = state.b.id || "";
  $("deleteDoc").classList.toggle("hidden", !state.b.id);
  $("duplicateDoc").classList.toggle("hidden", !state.b.id);
}

function pintarFechas() {
  const cont = $("dateRows");
  cont.innerHTML = "";
  const dias = diasAplicacion();
  fechasAplicacion().forEach((fecha, i) => {
    const row = control("div", { className: "cal-row" });
    row.appendChild(control("span", { className: "cal-ciclo", text: `Día ${dias[i]}` }));
    const input = entrada(fecha, { type: "date", "aria-label": `Fecha del día ${dias[i]}` });
    input.addEventListener("change", () => {
      state.b.manual_dates[dias[i]] = input.value;
      pintarSignos();
      pintarHoja();
    });
    row.appendChild(input);
    cont.appendChild(row);
  });
}

function pintarMeds() {
  const cont = $("meds");
  cont.innerHTML = "";
  pintarAvisoMeds();
  for (const med of state.b.meds) {
    const faltan = med.drug.trim() ? faltantesDe(med) : [];
    const card = control("div", { className: "med" });
    const campos = [
      ["drug", "Medicamento", "c6"], ["dose", "Dosis", ""], ["dilution", "Dilución", ""], ["time", "Tiempo", ""],
      ["days", "Días del ciclo", "c3"],
    ];
    for (const [key, etiqueta, clase] of campos) {
      const label = control("label", { className: clase });
      label.append(etiqueta);
      const input = entrada(med[key]);
      const marcar = () => {
        const falta = Boolean(med.drug.trim()) && faltantesDe(med).includes(key);
        input.classList.toggle("falta", falta);
        input.placeholder = falta ? (key === "days" ? "Confirmar días" : "No encontrado") : "";
      };
      if (faltan.includes(key)) marcar();
      input.addEventListener("input", () => {
        med[key] = input.value;
        // Al escribir los dias a mano dejan de ser una suposicion.
        if (key === "days") med.days_guess = false;
        marcar();
        pintarAvisoMeds();
        // Los dias del ciclo de cada medicamento deciden cuantas hojas y fechas hay.
        if (key === "days" || key === "drug") {
          pintarFechas();
          pintarSignos();
        }
        pintarHoja();
      });
      label.appendChild(input);
      card.appendChild(label);
    }
    const acciones = control("div", { className: "med-actions" });
    const quitar = control("button", { type: "button", className: "link-button", text: "Quitar" });
    quitar.addEventListener("click", () => {
      state.b.meds.splice(state.b.meds.indexOf(med), 1);
      pintarMeds();
      pintarFechas();
      pintarSignos();
      pintarHoja();
    });
    acciones.append(control("span"), quitar);
    card.appendChild(acciones);
    cont.appendChild(card);
  }
}

/* ---------- Signos vitales: captura y grafica ---------- */

function diaVacio(indice) {
  return {
    title: `Día ${diasAplicacion()[indice] || indice + 1}`, date: ddmmaaaa(fechasAplicacion()[indice] || ""), meds: [], verifiers: {}, vitals: {},
    balance: {}, assessment: {}, notes: {}, reports: {},
  };
}

// Cuenta lo capturado igual que al leer la hoja de calculo (bitacora_xlsx.py).
function contarCapturado(filled) {
  const llenos = (objeto, omitir) => Object.entries(objeto || {}).filter(([clave, valor]) => clave !== omitir && String(valor || "").trim()).length;
  return filled.days.reduce((suma, dia) => suma
    + (dia.meds || []).reduce((s, med) => s + ["start", "end", "applied", "reaction", "notes"].filter((clave) => med[clave]).length, 0)
    + Object.values(dia.vitals || {}).reduce((s, valores) => s + valores.filter((valor) => String(valor || "").trim()).length, 0)
    + llenos(dia.verifiers) + llenos(dia.balance, "Balance") + llenos(dia.assessment) + llenos(dia.notes) + llenos(dia.reports), 0);
}

function signosDelDia() {
  const filled = state.b.filled;
  return (filled && filled.days[state.diaSignos] && filled.days[state.diaSignos].vitals) || {};
}

// El dia elegido dentro de la captura; se crea si aun no existe.
// La estructura es la misma que deja la hoja de Google: asi la Biblioteca muestra ambas igual.
function diaCaptura() {
  const b = state.b;
  if (!b.filled) b.filled = { days: [], captured: 0 };
  while (b.filled.days.length <= state.diaSignos) b.filled.days.push(diaVacio(b.filled.days.length));
  return b.filled.days[state.diaSignos];
}

function capturaCambio() {
  const b = state.b;
  b.filled.captured = contarCapturado(b.filled);
  b.filled_at = b.filled_at || new Date().toISOString().slice(0, 19);
  // La hoja imprimible lleva lo capturado: se repinta y se guarda sola.
  pintarHoja();
}

// Mismos rotulos que la hoja de calculo (bitacora_xlsx.py), para que al traer la hoja se combinen.
const CAPTURA_ENFERMERIA = [
  { seccion: "verifiers", titulo: "Enfermero(a) que atendió", campos: [["Enfermero responsable", "Nombre completo"], ["Cédula profesional", "Cédula profesional"]] },
  { seccion: "verifiers", titulo: "Verificadores", campos: [["Primer Verificador", "Primer verificador"], ["Segundo Verificador", "Segundo verificador"]] },
  { seccion: "balance", titulo: "Balance de líquidos (ml)", numeros: true, campos: [["Ingreso oral", "Ingreso oral"], ["Ingreso IV", "Ingreso IV"], ["Ingreso otro", "Ingreso otro"], ["Uresis", "Uresis"], ["Evacuación", "Evacuación"], ["Egreso otros", "Egreso otros"]] },
  { seccion: "assessment", titulo: "Valoración de enfermería", largo: true, campos: [["Condición previa a QT", "Condición previa a QT"], ["Condición durante QT", "Condición durante QT"], ["Condición posterior a QT", "Condición posterior a QT"]] },
];
const BALANCE_INGRESOS = ["Ingreso oral", "Ingreso IV", "Ingreso otro"];
const BALANCE_EGRESOS = ["Uresis", "Evacuación", "Egreso otros"];

function calcularBalance(balance) {
  const valores = [...BALANCE_INGRESOS, ...BALANCE_EGRESOS].map((clave) => String(balance[clave] || "").trim());
  if (!valores.some(Boolean)) return "";
  const n = valores.map((valor) => (valor ? numero(valor) : 0));
  if (n.some((valor) => valor === null)) return "";
  const total = n.slice(0, 3).reduce((a, v) => a + v, 0) - n.slice(3).reduce((a, v) => a + v, 0);
  return String(Math.round(total * 100) / 100);
}

function anotarDato(seccion, clave, valor) {
  const dia = diaCaptura();
  if (!dia[seccion]) dia[seccion] = {};
  dia[seccion][clave] = valor.trim();
  if (seccion === "balance") {
    dia.balance.Balance = calcularBalance(dia.balance);
    const total = $("capturaEnfermeria").querySelector("[data-balance-total]");
    if (total) total.textContent = dia.balance.Balance ? `Balance: ${dia.balance.Balance} ml` : "Balance: —";
  }
  capturaCambio();
}

function pintarCapturaEnfermeria() {
  const cont = $("capturaEnfermeria");
  const filled = state.b.filled;
  const dia = (filled && filled.days[state.diaSignos]) || {};
  cont.innerHTML = "";
  for (const grupo of CAPTURA_ENFERMERIA) {
    const caja = control("fieldset", { className: `captura-grupo${grupo.largo ? " largo" : ""}` });
    caja.appendChild(control("legend", { text: grupo.titulo }));
    for (const [clave, etiqueta] of grupo.campos) {
      const label = control("label");
      label.append(etiqueta);
      const valor = ((dia[grupo.seccion] || {})[clave]) || "";
      const input = grupo.largo
        ? control("textarea", { rows: 2 })
        : entrada(valor, grupo.numeros ? { inputmode: "decimal" } : {});
      if (grupo.largo) input.value = valor;
      input.addEventListener("input", () => anotarDato(grupo.seccion, clave, input.value));
      label.appendChild(input);
      caja.appendChild(label);
    }
    if (grupo.seccion === "balance") {
      const total = (dia.balance || {}).Balance;
      caja.appendChild(control("p", { className: "captura-balance", text: total ? `Balance: ${total} ml` : "Balance: —" }));
      caja.lastChild.dataset.balanceTotal = "";
    }
    cont.appendChild(caja);
  }
}

function anotarSigno(signo, columna, valor) {
  const vitals = diaCaptura().vitals;
  if (!vitals[signo]) vitals[signo] = SIGNOS_TIEMPOS.map(() => "");
  vitals[signo][columna] = valor.trim();
  pintarGraficaSignos();
  capturaCambio();
}

function pintarGraficaSignos() {
  $("signosGrafica").innerHTML = graficaSignosHTML(signosDelDia());
  trazarGrafica($("signosGrafica"), trazoSignos);
}

function pintarSignos() {
  const total = fechasAplicacion().length;
  if (state.diaSignos >= total) state.diaSignos = 0;
  const dias = $("signosDias");
  const delCiclo = diasAplicacion();
  dias.innerHTML = "";
  fechasAplicacion().forEach((fecha, i) => {
    const boton = control("button", { type: "button", "aria-pressed": String(i === state.diaSignos), text: `Día ${delCiclo[i]}${fecha ? ` · ${ddmmaaaa(fecha).slice(0, 5)}` : ""}` });
    boton.addEventListener("click", () => {
      state.diaSignos = i;
      for (const clave of Object.keys(trazoSignos)) delete trazoSignos[clave];
      pintarSignos();
    });
    dias.appendChild(boton);
  });
  dias.classList.toggle("hidden", total < 2);

  const vitals = signosDelDia();
  const tabla = $("signosTabla");
  tabla.innerHTML = `<thead><tr><th>Signo</th>${SIGNOS_TIEMPOS.map((tiempo) => `<th>${tiempo}</th>`).join("")}</tr></thead>`;
  const cuerpo = control("tbody");
  for (const signo of SIGNOS) {
    const serie = SERIES_SIGNOS.find((item) => item.clave === signo);
    const fila = control("tr");
    const rotulo = control("th");
    rotulo.innerHTML = `${serie ? `<i style="background:${serie.color}"></i>` : ""}${esc(signo)}`;
    fila.appendChild(rotulo);
    SIGNOS_TIEMPOS.forEach((tiempo, columna) => {
      const celda = control("td");
      const input = entrada((vitals[signo] || [])[columna] || "", { inputmode: "decimal", "aria-label": `${signo}, ${tiempo}` });
      input.addEventListener("input", () => anotarSigno(signo, columna, input.value));
      celda.appendChild(input);
      fila.appendChild(celda);
    });
    cuerpo.appendChild(fila);
  }
  tabla.appendChild(cuerpo);
  pintarGraficaSignos();
  pintarCapturaEnfermeria();
}

function estadoHojaLlena() {
  const b = state.b;
  $("sheetLink").classList.add("hidden");
  $("googleBox").classList.toggle("hidden", !state.google);
  $("googleOff").classList.toggle("hidden", state.google);
  $("googleLink").classList.toggle("hidden", !b.sheet_url);
  if (b.sheet_url) $("googleLink").href = b.sheet_url;
  $("collectGoogle").classList.toggle("hidden", !b.sheet_id);
  $("collectGoogle").textContent = b.filled_pdf ? "Actualizar hoja llena desde Google" : "Traer hoja llena y guardarla en la Biblioteca (PDF)";
  $("createGoogle").textContent = b.sheet_id ? "Crear otra hoja" : "Crear hoja sin asignar";
  pintarEnfermeros();
  const partes = [];
  const quien = [b.nurse_name, b.shared_with ? `(${b.shared_with})` : ""].filter(Boolean).join(" ");
  if (b.sheet_id) partes.push(`Hoja creada en Google Sheets${b.shared_with ? ` y compartida con ${quien}` : " (sin enfermero asignado)"}.`);
  partes.push(b.filled
    ? `${b.filled_pdf || b.filled_file ? "Hoja llena guardada" : "Signos capturados"} el ${String(b.filled_at || "").replace("T", " ").slice(0, 16)}${b.filled_pdf ? " en PDF" : ""}: ${b.filled.days.length} día(s), ${b.filled.captured} dato(s) capturados. Ya aparece en la Biblioteca.`
    : "Aún no hay hoja llena.");
  $("filledStatus").textContent = partes.join(" ");
}

function recibirBitacora(item, mensaje) {
  state.saved = [item, ...state.saved.filter((entry) => entry.id !== item.id)];
  abrir(item);
  setStatus(mensaje);
}

function pintarEnfermeros() {
  const elegido = $("nurseSelect").value || state.b.nurse_id || "";
  llenarSelect($("nurseSelect"), state.nurses, (item) => `${item.name} - ${item.email}`, state.nurses.length ? "Seleccionar enfermero" : "Aún no hay enfermeros registrados");
  $("nurseSelect").value = state.nurses.some((item) => item.id === elegido) ? elegido : "";
  const lista = $("nurseList");
  lista.innerHTML = "";
  for (const nurse of state.nurses) {
    const fila = control("div", { className: "enfermero-fila" });
    const modificar = control("button", { type: "button", className: "link-button", text: "Modificar datos" });
    modificar.addEventListener("click", () => editarEnfermero(nurse));
    const quitar = control("button", { type: "button", className: "link-button", text: "Quitar" });
    quitar.addEventListener("click", async () => {
      await postJson("/api/enfermeros/delete", { id: nurse.id });
      state.nurses = state.nurses.filter((item) => item.id !== nurse.id);
      pintarEnfermeros();
      setStatus("Enfermero quitado de la lista. Las hojas que ya tenía compartidas no cambian.");
    });
    const acciones = control("span", { className: "enfermero-acciones" });
    acciones.append(modificar, quitar);
    fila.append(control("span", { text: `${nurse.name} - ${nurse.email}${nurse.license ? ` · Céd. Prof. ${nurse.license}` : ""}` }), acciones);
    lista.appendChild(fila);
  }
}

// El mismo formulario sirve para agregar y para modificar: editandoEnfermero guarda a quien se modifica.
let editandoEnfermero = null;

function editarEnfermero(nurse) {
  editandoEnfermero = nurse;
  $("nurseName").value = nurse.name || "";
  $("nurseEmail").value = nurse.email || "";
  $("nurseLicense").value = nurse.license || "";
  $("addNurse").textContent = "Guardar cambios";
  $("cancelNurse").classList.remove("hidden");
  $("nursesBox").open = true;
  $("nurseName").focus();
  setStatus(`Modificando los datos de ${nurse.name}.`);
}

function limpiarFormularioEnfermero() {
  editandoEnfermero = null;
  for (const id of ["nurseName", "nurseEmail", "nurseLicense"]) $(id).value = "";
  $("addNurse").textContent = "Agregar enfermero";
  $("cancelNurse").classList.add("hidden");
}

async function agregarEnfermero() {
  const anterior = editandoEnfermero;
  const data = await postJson("/api/enfermeros", {
    ...(anterior || {}), name: $("nurseName").value, email: $("nurseEmail").value, license: $("nurseLicense").value,
  });
  state.nurses = [...state.nurses.filter((item) => item.id !== data.item.id), data.item].sort((a, b) => a.name.localeCompare(b.name, "es"));
  limpiarFormularioEnfermero();
  // La bitacora abierta muestra el nombre nuevo de su enfermero.
  if (state.b.nurse_id === data.item.id) state.b.nurse_name = data.item.name;
  pintarEnfermeros();
  $("nurseSelect").value = data.item.id;
  pintarHoja();
  if (!anterior) return setStatus(`Enfermero registrado: ${data.item.name}.`);
  const cambioCorreo = anterior.email !== data.item.email;
  return setStatus(cambioCorreo
    ? `Datos de ${data.item.name} actualizados. Cambió el correo: para que pueda llenar una hoja ya compartida, vuelve a asignarle la bitácora.`
    : `Datos de ${data.item.name} actualizados.`);
}

async function asignarEnfermero() {
  const nurse = state.nurses.find((item) => item.id === $("nurseSelect").value);
  if (!nurse) {
    $("nursesBox").open = true;
    throw new Error("Elige un enfermero; si no está en la lista, regístralo con su nombre y correo de Gmail.");
  }
  if (!state.b.patient_full_name.trim()) throw new Error("Escribe el nombre del paciente antes de asignar al enfermero.");
  setStatus(`Compartiendo la hoja con ${nurse.name}...`);
  const data = await postJson("/api/bitacoras/google/asignar", { bitacora: state.b, enfermero: nurse.id });
  recibirBitacora(data.item, `Hoja compartida con ${nurse.name} (${nurse.email}). Google le envió el aviso con el enlace.`);
}

async function crearEnGoogle() {
  if (!state.b.patient_full_name.trim()) throw new Error("Escribe el nombre del paciente antes de crear la hoja.");
  if (state.b.sheet_id && !window.confirm("Esta bitácora ya tiene una hoja en Google Sheets. ¿Crear otra? La anterior se queda en tu Drive, pero DocuMed traerá la nueva.")) return;
  setStatus("Creando la hoja en Google Sheets...");
  const { sheet_id, sheet_url, shared_with, nurse_id, nurse_name, ...bitacora } = state.b;
  const data = await postJson("/api/bitacoras/google/crear", { bitacora, correo: "" });
  recibirBitacora(data.item, "Hoja creada en tu Google Drive.");
}

async function traerDeGoogle() {
  // Lo que se haya cambiado en pantalla se guarda antes, para que no lo reemplace la version del servidor.
  clearTimeout(autoguardadoTimer);
  if (state.b.id && state.b.patient_full_name.trim()) await guardar(true);
  setStatus("Trayendo la hoja llena de Google Sheets...");
  const data = await postJson("/api/bitacoras/google/recoger", { id: state.b.id });
  recibirBitacora(data.item, data.item.filled.captured
    ? "Hoja llena guardada en PDF en la Biblioteca del paciente."
    : "Se guardó el PDF, pero la hoja viene sin datos capturados: ¿ya terminó enfermería?");
}

// Al imprimir una bitacora cuya hoja de Google aun no se ha traido, primero se trae: asi sale con sus
// signos y su grafica. Si Google no responde se avisa, en lugar de imprimir en blanco sin decir nada.
async function imprimirBitacora() {
  const b = state.b;
  const sinTraer = b.id && b.sheet_id && !(b.filled && b.filled.captured);
  if (sinTraer && state.google) {
    const boton = $("printDoc");
    boton.disabled = true;
    try {
      await traerDeGoogle();
    } catch (error) {
      if (!window.confirm(`No se pudo traer la hoja llena de Google Sheets (${error.message}).\n\n¿Imprimir de todos modos? Saldrá sin los signos que capturó enfermería.`)) {
        setStatus(`No se imprimió: ${error.message}`);
        return;
      }
    } finally {
      boton.disabled = false;
    }
    if (!(state.b.filled && state.b.filled.captured)
      && !window.confirm("La hoja de Google todavía no tiene signos capturados: ¿ya terminó enfermería?\n\n¿Imprimir de todos modos, con la cuadrícula en blanco?")) return;
  }
  imprimirCon(["Bitácora", state.b.patient_full_name, state.b.cycle_number ? `ciclo ${state.b.cycle_number}` : ""].filter(Boolean).join(" - "));
}

async function generarHoja() {
  if (!state.b.patient_full_name.trim()) throw new Error("Escribe el nombre del paciente antes de generar la hoja.");
  const data = await postJson("/api/bitacoras/xlsx", state.b);
  state.b.id = data.item.id;
  state.saved = [data.item, ...state.saved.filter((item) => item.id !== data.item.id)];
  refrescarListas();
  $("sheetLink").href = data.url;
  $("sheetLink").setAttribute("download", data.file);
  $("sheetLink").classList.remove("hidden");
  setStatus("Hoja generada: descárgala y súbela a Google Drive para compartirla.");
}

async function subirHojaLlena(file) {
  const form = new FormData();
  form.append("file", file);
  form.append("id", state.b.id || "");
  const data = await api("/api/bitacoras/importar", { method: "POST", body: form });
  state.saved = [data.item, ...state.saved.filter((item) => item.id !== data.item.id)];
  abrir(data.item);
  setStatus(data.item.filled.captured
    ? "Hoja llena guardada en la bitácora y en la Biblioteca."
    : "La hoja se guardó, pero viene sin datos capturados: revisa que sea la versión llena.");
}

function aFormulario() {
  estadoHojaLlena();
  for (const id of CAMPOS) $(id).value = state.b[id] || "";
  $("doctorSelect").value = state.b.doctor_id || "";
  $("patientSelect").value = pacienteGuardado(state.b.patient_full_name).id || "";
  $("use_signature").checked = Boolean(state.b.use_signature);
  pintarFechas();
  pintarMeds();
  refrescarListas();
  // Otro documento: la grafica se traza completa desde el inicio.
  for (const clave of Object.keys(trazoSignos)) delete trazoSignos[clave];
  pintarSignos();
  pausarAutoguardado(pintarHoja);
}

/* ---------- Hoja ---------- */

function celdas(n, contenido = "") {
  return Array.from({ length: n }, () => `<td>${contenido}</td>`).join("");
}

function renglones(n) {
  return Array.from({ length: n }, () => '<div class="renglon"></div>').join("");
}

function pintarHoja() {
  const b = state.b;
  const doctor = doctorActual() || {};
  const sc = superficieCorporal(b.weight, b.height);
  $("bsa").value = sc ? sc.toFixed(2) : "";
  sincronizarDias();
  const fechas = fechasAplicacion();
  const delCiclo = diasAplicacion();
  // Una columna por dia de aplicacion, a lo mas DIAS_POR_FILA por renglon; con mas de cinco, las columnas se angostan.
  const columnas = Array.from({ length: Math.max(COLUMNAS_MIN, fechas.length) }, (_, i) => fechas[i] || "");
  const bloques = [];
  for (let i = 0; i < columnas.length; i += DIAS_POR_FILA) bloques.push({ desde: i, fechas: columnas.slice(i, i + DIAS_POR_FILA) });
  const muchas = columnas.length > COLUMNAS_MIN;
  const porFila = Math.min(columnas.length, DIAS_POR_FILA);
  const anchoDia = muchas ? ` style="width:${(42 / porFila).toFixed(2)}%"` : "";
  // Al menos 7 renglones de medicamentos, para agregar a mano lo que haga falta.
  const meds = [...b.meds.filter((med) => med.drug.trim()), ...Array.from({ length: Math.max(0, 7 - b.meds.length) }, () => medNuevo({ days: "" }))];
  const cedula = doctor.doctor_specialty_license || doctor.doctor_license || "";
  const firma = b.use_signature && doctor.signature_file
    ? `<img src="/files/signatures/${encodeURIComponent(doctor.signature_file)}" alt="Firma del médico" />`
    : "";
  $("signatureHint").textContent = doctor.signature_file
    ? "Se usa la firma guardada en el perfil del médico (ventana de Informes)."
    : "Este médico no tiene firma guardada: súbela en la ventana de Informes, en \"2. Médico tratante\".";
  const corta = (iso) => (iso ? ddmmaaaa(iso).replace(/\/(\d\d)(\d\d)$/, "/$2") : "");

  // El enfermero al que se compartio la hoja; si aun no se comparte, el elegido en la lista.
  // Con sus datos actuales (si se modificaron) y su cedula profesional.
  const registrado = state.nurses.find((item) => item.id === (b.nurse_id || $("nurseSelect").value)) || {};
  const enfermero = [registrado.name || b.nurse_name || "", registrado.license ? `Céd. Prof. ${registrado.license}` : ""].filter(Boolean).join(" · ");
  // Lo capturado por enfermeria (en la app o en la hoja de Google) para un dia de aplicacion.
  const capturaDelDia = (hoy) => {
    const dia = (b.filled && b.filled.days && b.filled.days[hoy]) || {};
    const vitals = dia.vitals || {};
    const valor = (signo, i) => String((vitals[signo] || [])[i] || "").trim();
    const buscar = (objeto, inicio) => String((Object.entries(objeto || {}).find(([k]) => k.toLowerCase().startsWith(inicio.toLowerCase())) || [])[1] || "").trim();
    // Quien atendio ese dia (se anota a mano; necesario con la cuenta comun de enfermeria) o, si no, el asignado.
    const responsable = buscar(dia.verifiers, "Enfermero responsable");
    const cedulaResponsable = buscar(dia.verifiers, "Cédula profesional");
    return {
      enfermero: responsable
        ? [responsable, cedulaResponsable ? `Céd. Prof. ${cedulaResponsable}` : ""].filter(Boolean).join(" · ")
        : enfermero,
      rotuloEnfermero: responsable ? "Enfermero(a) responsable" : "Enfermero(a) asignado(a)",
      vitals, valor, conSignos: SIGNOS.some((signo) => SIGNOS_TIEMPOS.some((_, i) => valor(signo, i))),
      // Con valoracion escrita tambien se usa la segunda hoja: sus textos no caben en la primera.
      conValoracion: Object.values(dia.assessment || {}).some((texto) => String(texto || "").trim()),
      verificador: (n) => esc(buscar(dia.verifiers, n)),
      balance: (k) => esc(buscar(dia.balance, k)),
      valoracion: (k) => esc(buscar(dia.assessment, k)),
    };
  };
  // Con signos capturados la cuadricula para trazar a mano se cambia por la grafica y los valores.
  const signosCapturados = (c) => {
    const fila = (rotulo, valores) => `<tr><th>${rotulo}</th>${valores.map((v) => `<td>${esc(v)}</td>`).join("")}</tr>`;
    const de = (signo) => SIGNOS_TIEMPOS.map((_, i) => c.valor(signo, i));
    const ta = SIGNOS_TIEMPOS.map((_, i) => {
      const sis = c.valor("TA sistólica (mm Hg)", i), dia = c.valor("TA diastólica (mm Hg)", i);
      return sis || dia ? `${sis}/${dia}` : "";
    });
    return `<div class="b-captura">
        <div class="b-curvas">${graficaSignosHTML(c.vitals, { alto: 86 })}</div>
        <table class="b-tabla b-valores">
          <thead><tr><th>Signo</th>${TIEMPOS.map((t) => `<th>${t}</th>`).join("")}</tr></thead>
          <tbody>
            ${fila("FC (lpm)", de("FC (lpm)"))}${fila("FR (rpm)", de("FR (rpm)"))}${fila("TA (mm Hg)", ta)}
            ${fila("Temp (°C)", de("Temperatura (°C)"))}${fila("SatO2 (%)", de("SatO2 (%)"))}${fila("Dolor (ENA)", de("Dolor (ENA 0-10)"))}
          </tbody>
        </table>
      </div>`;
  };

  // Texto en una caja de alto fijo: si no cabe, ajustarTextos() le baja la letra en lugar de agrandar la celda.
  const caja = (html, lineas = "") => `<div class="ajusta${lineas ? ` ${lineas}` : ""}">${html}</div>`;

  // Una hoja por dia de aplicacion: cambia la fecha y resalta lo que toca aplicar ese dia.
  const hojaDelDia = (hoy, c = capturaDelDia(hoy)) => `
  <article class="hoja bitacora">
    <img class="umo-figura" src="/membrete/umo_figura_arriba.png" alt="" />
    <div class="umo-cabecera">
      <img class="umo-logo" src="/membrete/umo_logo.jpg" alt="UMO Unidad Médica Oncológica" />
      <div class="umo-titulo">
        <h3 class="b-titulo">BITÁCORA DE TRATAMIENTO</h3>
        <p class="b-sub">Hoja de indicaciones y signos de quimioterapia ambulatoria</p>
      </div>
    </div>
    <div class="umo-linea"><span>${esc(b.clinic)}</span>${fechas[hoy]
      ? `<span class="b-hoy">${fechas.length > 1 ? `Día ${delCiclo[hoy]} del ciclo · ` : ""}Fecha de aplicación ${esc(corta(fechas[hoy]))}</span>`
      : `<span>Fecha: <b>${esc(ddmmaaaa(b.doc_date))}</b></span>`}</div>
    <table class="b-tabla b-datos">
      <tr><th>Nombre del Paciente</th><td class="ancho">${caja(o(b.patient_full_name, "Falta el nombre"))}</td><th>Edad</th><td>${caja(esc(b.patient_age))}</td><th>F. Nac</th><td>${caja(esc(b.patient_birth_date))}</td></tr>
      <tr><th>Diagnóstico</th><td class="ancho">${caja(o(b.diagnosis, "Falta el diagnóstico"))}</td><th>Etapa</th><td>${caja(esc(b.stage))}</td><th>No Línea</th><td>${caja(esc(b.line_number))}</td></tr>
      <tr><th>Esquema de QT</th><td class="ancho">${caja(o(b.scheme_name, "Falta el esquema"))}</td><th>No Ciclo</th><td>${caja(esc(b.cycle_number))}</td><th>Objetivo</th><td>${caja(esc(b.goal))}</td></tr>
      <tr><th>Comórbidos</th><td class="ancho">${caja(esc(b.comorbidities), "l3")}</td><th>Alergias</th><td colspan="3">${caja(esc(b.allergies), "l3")}</td></tr>
    </table>
    ${bloques.map((bloque, b) => {
      // El primer bloque lleva todos los medicamentos y los renglones libres; los siguientes, solo los que tocan en sus dias.
      const delBloque = b === 0 ? meds : meds.filter((med) => med.drug.trim()
        && bloque.fechas.some((fecha, j) => fecha && med.days && diasDe(med.days).has(delCiclo[bloque.desde + j])));
      return `<table class="b-tabla b-meds">
      <thead>
        <tr><th rowspan="2" class="izq">Nombre del Medicamento</th><th>Dosis</th><th>Dilución</th><th>Tiempo</th><th colspan="${porFila}">Fechas de Aplicación${b ? " (continuación)" : ""} (${muchas ? "dd/mm" : "dd/mm/aa"})</th><th>Reacción</th></tr>
        <tr><th>(mg)</th><th>(Sol/ml)</th><th>(min)</th>${Array.from({ length: porFila }, (_, j) => {
          const i = bloque.desde + j, fecha = bloque.fechas[j] || "";
          return `<th class="b-dia${fecha && i === hoy ? " b-hoy" : ""}"${anchoDia}>${esc(muchas ? corta(fecha).slice(0, 5) : corta(fecha))}</th>`;
        }).join("")}<th>Adversa (s/n)</th></tr>
      </thead>
      <tbody>${delBloque.map((med) => {
        const dias = med.days ? diasDe(med.days) : new Set();
        const toca = Boolean(fechas[hoy]) && dias.has(delCiclo[hoy]);
        return `<tr><td class="izq">${caja(esc(med.drug), "l2")}</td><td${toca ? ' class="b-hoy"' : ""}>${caja(esc(med.dose), "l2")}</td><td>${caja(esc(med.dilution), "l2")}</td><td>${caja(esc(med.time), "l2")}</td>${Array.from({ length: porFila }, (_, j) => {
          const i = bloque.desde + j, fecha = bloque.fechas[j] || "";
          return `<td${toca && i === hoy ? ' class="b-hoy"' : ""}>${fecha && dias.has(delCiclo[i]) ? caja(esc(med.dose.replace(/\s*[a-zA-Zµ²/]+$/, "")), "l2") : ""}</td>`;
        }).join("")}<td></td></tr>`;
      }).join("")}</tbody>
    </table>`;
    }).join("")}
    <table class="b-tabla b-medico">
      <tr><th>Nombre del Médico</th><td class="ancho">${caja(`Dr. ${esc(nombreDoctor(doctor))}`)}</td><th>Firma</th><td class="b-firma">${firma}</td><th>Ced Prof</th><td>${esc(cedula)}</td></tr>
    </table>
    <h4 class="b-banda">Para Uso de Enfermería durante Quimioterapia</h4>
    <table class="b-tabla b-verificadores">
      <tr><td colspan="3" class="b-enfermero">${caja(`<b>${c.rotuloEnfermero}:</b> ${esc(c.enfermero)}`)}</td></tr>
      <tr><th>Primer Verificador</th><th>Segundo Verificador</th><th>Firma del Paciente</th></tr>
      <tr><td>${caja(c.verificador("Primer"), "l2")}</td><td>${caja(c.verificador("Segundo"), "l2")}</td><td class="b-firma-paciente"></td></tr>
      <tr><td class="b-nota">Nombre / Firma</td><td class="b-nota">Nombre / Firma</td><td class="b-nota">${caja(`<span class="b-sobrelinea">${esc(b.patient_full_name)}</span>`)}</td></tr>
    </table>
    <h4 class="b-banda">Registro de Signos Vitales Durante la Infusión</h4>
    <table class="b-tabla b-soma">
      <tr><th>Peso (Kg)</th><td>${esc(b.weight)}</td><th>Talla (m)</th><td>${esc(b.height)}</td><th>SC (m2)</th><td>${sc ? sc.toFixed(2) : ""}</td><th>ECOG</th><td>${esc(b.ecog)}</td><th>R. Caídas</th><td>${esc(b.fall_risk)}</td></tr>
    </table>
    <div class="b-signos">
      ${c.conSignos ? signosCapturados(c) : `<table class="b-tabla b-grafica">
        <thead><tr><th>FC</th><th>FR</th>${TIEMPOS.map((t) => `<th>${t}</th>`).join("")}</tr></thead>
        <tbody>
          ${ESCALA_FC.map((fc, i) => `<tr><th>${fc}</th><th>${ESCALA_FR[i] || ""}</th>${celdas(TIEMPOS.length)}</tr>`).join("")}
          <tr class="b-fila-alta"><th colspan="2">TA (mm Hg)</th>${celdas(TIEMPOS.length, "/")}</tr>
          <tr><th colspan="2">Temp (°C)</th>${celdas(TIEMPOS.length)}</tr>
          <tr><th colspan="2">SatO2 (%)</th>${celdas(TIEMPOS.length)}</tr>
          <tr><th colspan="2">Dolor (ENA)</th>${celdas(TIEMPOS.length)}</tr>
        </tbody>
      </table>`}
      <table class="b-tabla b-balance">
        <tr><th colspan="2">Balance de Líquidos</th></tr>
        <tr><th colspan="2" class="b-sec">Ingresos (ml)</th></tr>
        <tr><td>Oral</td><td>${c.balance("Ingreso oral")}</td></tr><tr><td>IV</td><td>${c.balance("Ingreso IV")}</td></tr><tr><td>Otro</td><td>${c.balance("Ingreso otro")}</td></tr>
        <tr><th colspan="2" class="b-sec">Egresos (ml)</th></tr>
        <tr><td>Uresis</td><td>${c.balance("Uresis")}</td></tr><tr><td>Evacuación</td><td>${c.balance("Evacuación")}</td></tr><tr><td>Otros</td><td>${c.balance("Egreso otros")}</td></tr>
        <tr><th>Balance</th><td>${c.balance("Balance")}</td></tr>
      </table>
    </div>
    ${c.conSignos ? "" : `<p class="b-simbologia"><b>Simbología:</b> FC frecuencia cardiaca en latidos por minuto (verde) · FR frecuencia respiratoria (azul) · TA tensión arterial en mm Hg (rojo) · Dolor: escala análoga ENA 0-10 (negro)</p>`}
    <h4 class="b-banda">Valoración de Enfermería</h4>
    <table class="b-tabla b-valoracion">
      <tr><th>Condición Previa a QT</th><th>Condición Durante QT</th><th>Condición Posterior a QT</th></tr>
      <tr><td>${caja(c.valoracion("Condición previa"), "l5")}</td><td>${caja(c.valoracion("Condición durante"), "l5")}</td><td>${caja(c.valoracion("Condición posterior"), "l5")}</td></tr>
    </table>
  </article>`;

  $("paper").innerHTML = `${fechas.map((_, hoy) => hojaDelDia(hoy)).join("")}
  <article class="hoja bitacora">
    <img class="umo-figura" src="/membrete/umo_figura_arriba.png" alt="" />
    <img class="umo-figura-pie" src="/membrete/umo_figura_abajo.png" alt="" />
    <div class="umo-cabecera">
      <img class="umo-logo" src="/membrete/umo_logo.jpg" alt="UMO Unidad Médica Oncológica" />
      <div class="umo-titulo">
        <h3 class="b-titulo">BITÁCORA DE TRATAMIENTO</h3>
        <p class="b-sub">Anotaciones médicas del ciclo</p>
      </div>
    </div>
    <p class="b-cabeza2"><b>${esc(b.patient_full_name)}</b> · ${esc(b.scheme_name)} · Ciclo ${esc(b.cycle_number)} · ${esc(ddmmaaaa(fechas[0] || b.doc_date))}</p>
    <h4 class="b-banda">Anotaciones Médicas del ciclo de Quimioterapia</h4>
    <div class="b-soap"><b>S.</b>${renglones(5)}</div>
    <div class="b-soap"><b>O.</b>${renglones(7)}</div>
    <div class="b-soap"><b>A.</b>${renglones(4)}</div>
    <div class="b-soap"><b>P.</b>${renglones(5)}</div>
    <div class="b-final">
      <div class="b-soap"><b>Anotaciones:</b>${renglones(5)}</div>
      <table class="b-tabla b-reportes">
        <tr><th colspan="2">Reporte de RAM</th></tr><tr><td>S</td><td>N</td></tr>
        <tr><th colspan="2">Reporte VENCER II</th></tr><tr><td>S</td><td>N</td></tr>
      </table>
    </div>
    <div class="b-firma-final">${firma || '<div class="renglon"></div>'}${firma ? '<div class="renglon" style="height:0"></div>' : ""}<p>Dr. ${esc(nombreDoctor(doctor))}${cedula ? ` · Ced Prof ${esc(cedula)}` : ""}</p></div>
    <p class="umo-pie">${esc(b.clinic)}</p>
  </article>`;
  ajustarHoja();
  ajustarTextos();
  programarAutoguardado(() => Boolean(state.b.id), () => guardar(true));
}

// Cada caja .ajusta tiene el alto de su celda en la Vista Previa: si el texto no cabe, se reduce la letra
// (hasta 5 px) en lugar de agrandar la celda. Asi la hoja de cada dia, con su grafica, cabe en una pagina.
function ajustarTextos() {
  // En tablet y telefono la hoja puede estar oculta tras la vista "Datos": se pone invisible fuera de
  // pantalla mientras se mide, para que al imprimir desde ahi tambien salga ajustada.
  const oculta = !$("paper").offsetParent;
  if (oculta) document.body.classList.add("midiendo-hoja");
  try {
    for (const el of $("paper").querySelectorAll(".ajusta")) {
      el.style.fontSize = "";
      if (!el.clientHeight) continue;
      let tam = parseFloat(getComputedStyle(el).fontSize);
      while (el.scrollHeight > el.clientHeight + 0.5 && tam > 5) {
        tam -= 0.25;
        el.style.fontSize = `${tam}px`;
      }
    }
  } finally {
    if (oculta) document.body.classList.remove("midiendo-hoja");
  }
}

/* ---------- Acciones ---------- */

// Cada ciclo es su propia bitacora. Si en una ya guardada se cambia el numero de ciclo, no se guarda encima
// sin preguntar: lo mas probable es que se quiera una bitacora nueva para ese ciclo.
let cicloGuardado = "";

function cicloPorConfirmar() {
  return Boolean(state.b.id) && String(state.b.cycle_number || "").trim() !== ""
    && String(state.b.cycle_number).trim() !== String(cicloGuardado || "").trim();
}

// Devuelve true si se creo una bitacora nueva (la actual queda como estaba).
async function confirmarCambioDeCiclo() {
  if (!cicloPorConfirmar()) return false;
  const anterior = String(cicloGuardado || "").trim() || "sin número";
  const nuevo = String(state.b.cycle_number).trim();
  const crear = window.confirm(`Cambiaste el ciclo de esta bitácora guardada: de ${anterior} a ${nuevo}.\n\n`
    + `Aceptar: crear una bitácora NUEVA para el ciclo ${nuevo}. La del ciclo ${anterior} queda guardada como está.\n`
    + `Cancelar: solo corregir el número de ciclo de esta misma bitácora.`);
  if (!crear) {
    cicloGuardado = nuevo;
    return false;
  }
  state.b.cycle_number = cicloGuardado;
  await nuevaParaSiguienteCiclo(nuevo);
  return true;
}

// Bitacora nueva para otro ciclo: mismo paciente, tratamiento y medicamentos; sin fechas, hoja de Google ni
// lo capturado por enfermeria (eso es del ciclo anterior). Se guarda de inmediato como documento aparte.
async function nuevaParaSiguienteCiclo(ciclo) {
  const copia = JSON.parse(JSON.stringify(state.b));
  for (const clave of ["id", "sheet_id", "sheet_url", "shared_with", "sheet_created_at", "sheet_modified", "xlsx_file",
    "filled", "filled_file", "filled_pdf", "filled_at", "nurse_name"]) delete copia[clave];
  copia.cycle_number = String(ciclo || (parseInt(state.b.cycle_number, 10) || 0) + 1);
  copia.doc_date = isoHoy();
  copia.first_date = "";
  copia.manual_dates = {};
  copia.dates = [];
  abrir(copia);
  await guardar(true);
  setStatus(`Bitácora nueva del ciclo ${copia.cycle_number} guardada en la Biblioteca. Revisa peso, dosis y fechas; la del ciclo anterior quedó como estaba.`);
}

async function guardar(automatico = false) {
  if (!state.b.patient_full_name.trim()) throw new Error("Escribe el nombre del paciente antes de guardar.");
  clearTimeout(autoguardadoTimer);
  if (cicloPorConfirmar()) {
    // El guardado automatico espera la respuesta; el manual la pide.
    if (automatico || await confirmarCambioDeCiclo()) return;
  }
  const saved = await postJson("/api/bitacoras", state.b);
  state.b.id = saved.item.id;
  cicloGuardado = state.b.cycle_number || "";
  state.saved = [saved.item, ...state.saved.filter((item) => item.id !== saved.item.id)];
  refrescarListas();
  if (!automatico) setStatus("Bitácora guardada. Desde ahora los cambios se guardan solos.");
}

function abrir(item) {
  state.b = { ...bitacoraNueva(), ...JSON.parse(JSON.stringify(item)) };
  state.b.manual_dates = state.b.manual_dates || {};
  state.b.meds = (state.b.meds || []).map((med) => medNuevo(med));
  cicloGuardado = state.b.cycle_number || "";
  aFormulario();
}

function conectar() {
  const informar = (error) => setStatus(error.message);
  for (const id of CAMPOS) {
    $(id).addEventListener("input", () => {
      state.b[id] = $(id).value;
      if (id === "patient_birth_date" || id === "doc_date") {
        const edad = edadEn(state.b.patient_birth_date, state.b.doc_date);
        if (edad != null) {
          state.b.patient_age = String(edad);
          $("patient_age").value = state.b.patient_age;
        }
      }
      if (id === "first_date") state.b.manual_dates = {};
      if (id === "first_date" || id === "day_count") {
        pintarFechas();
        pintarSignos();
      }
      pintarHoja();
    });
  }
  $("doctorSelect").addEventListener("change", () => { state.b.doctor_id = $("doctorSelect").value; pintarHoja(); });
  $("use_signature").addEventListener("change", () => { state.b.use_signature = $("use_signature").checked; pintarHoja(); });
  $("patientSelect").addEventListener("change", () => {
    const paciente = state.patients.find((item) => item.id === $("patientSelect").value);
    if (!paciente) return;
    // Con indicaciones guardadas se trae todo el tratamiento, medicamentos incluidos.
    const ultima = indicacionesDe(paciente.patient_full_name);
    if (ultima && !hayMedicamentos() && !state.b.id) return cargarDesdeIndicacion(ultima);
    recuperarPaciente(paciente);
    aFormulario();
    return setStatus(ultima
      ? "Datos del paciente recuperados. Sus medicamentos no se reemplazaron: usa \"Cargar datos del tratamiento\" para traerlos de sus indicaciones."
      : "Datos del paciente recuperados. No tiene indicaciones guardadas: agrega los medicamentos a mano.");
  });
  $("addMed").addEventListener("click", () => {
    state.b.meds.push(medNuevo());
    pintarFechas();
    pintarMeds();
    pintarHoja();
    const tarjetas = $("meds").querySelectorAll(".med");
    tarjetas[tarjetas.length - 1].querySelector("input").focus();
  });
  const cargarElegida = () => {
    const indicacion = state.indicaciones.find((item) => item.id === $("indicacionSelect").value);
    if (!indicacion) return setStatus("Elige primero unas indicaciones guardadas.");
    return cargarDesdeIndicacion(indicacion);
  };
  $("loadIndicacion").addEventListener("click", cargarElegida);
  // Al elegir unas indicaciones se cargan solas; en una bitacora ya guardada se pide el boton, para no reemplazarla por accidente.
  $("indicacionSelect").addEventListener("change", () => { if ($("indicacionSelect").value && !state.b.id) cargarElegida(); });
  $("saveDoc").addEventListener("click", () => guardar().catch(informar));
  $("makeSheet").addEventListener("click", () => generarHoja().catch(informar));
  $("createGoogle").addEventListener("click", () => crearEnGoogle().catch(informar));
  $("nurseSelect").addEventListener("change", pintarHoja);
  $("assignNurse").addEventListener("click",() => asignarEnfermero().catch(informar));
  $("addNurse").addEventListener("click", () => agregarEnfermero().catch(informar));
  $("cancelNurse").addEventListener("click", () => { limpiarFormularioEnfermero(); setStatus("Sin cambios en el enfermero."); });
  $("collectGoogle").addEventListener("click", () => traerDeGoogle().catch(informar));
  $("filledInput").addEventListener("change", () => {
    const file = $("filledInput").files[0];
    $("filledInput").value = "";
    if (file) subirHojaLlena(file).catch(informar);
  });
  $("printDoc").addEventListener("click", () => imprimirBitacora().catch(informar));
  $("newDoc").addEventListener("click", () => { state.b = bitacoraNueva(); cicloGuardado = ""; aFormulario(); setStatus("Bitácora nueva."); });
  $("duplicateDoc").addEventListener("click", () => nuevaParaSiguienteCiclo().catch(informar));
  // Al terminar de escribir el ciclo (salir del campo o Enter) se pregunta si es una bitacora nueva.
  $("cycle_number").addEventListener("change", () => confirmarCambioDeCiclo().then((nueva) => {
    if (!nueva) programarAutoguardado(() => Boolean(state.b.id), () => guardar(true));
  }).catch(informar));
  $("loadSaved").addEventListener("click", () => {
    const item = state.saved.find((entry) => entry.id === $("savedSelect").value);
    if (item) { abrir(item); setStatus("Bitácora abierta."); }
  });
  $("deleteDoc").addEventListener("click", () => {
    if (!state.b.id || !window.confirm("¿Eliminar esta bitácora guardada? No se puede deshacer.")) return;
    const id = state.b.id;
    postJson("/api/bitacoras/delete", { id }).then(() => {
      state.saved = state.saved.filter((item) => item.id !== id);
      state.b = bitacoraNueva();
      aFormulario();
      setStatus("Bitácora eliminada.");
    }).catch(informar);
  });
  window.addEventListener("resize", () => { ajustarHoja(); ajustarTextos(); });
  window.addEventListener("beforeprint", ajustarTextos);
  // La letra Calibri llega despues del primer pintado y cambia lo que cabe en cada celda.
  if (document.fonts) document.fonts.ready.then(ajustarTextos);
}

document.addEventListener("DOMContentLoaded", async () => {
  try {
    const [doctors, indicaciones, saved, google, nurses, patients] = await Promise.all([
      api("/api/doctors"), api("/api/indicaciones"), api("/api/bitacoras"), api("/api/google/estado"), api("/api/enfermeros"),
      api("/api/patients"),
    ]);
    state.patients = patients.items;
    state.google = google.configurado;
    state.nurses = nurses.items.sort((a, b) => String(a.name).localeCompare(String(b.name), "es"));
    state.doctors = doctors.items;
    state.indicaciones = indicaciones.items;
    state.saved = saved.items;
    llenarSelect($("doctorSelect"), state.doctors, (item) => nombreDoctor(item) || "Médico sin nombre", "Seleccionar médico");
    llenarSelect($("patientSelect"), state.patients, (item) => item.patient_full_name || "Paciente sin nombre", "Seleccionar paciente guardado");
    conectar();
    // bitacora.html?indicacion=... llega desde Indicaciones con el tratamiento ya elegido.
    const params = new URLSearchParams(location.search);
    const pedida = state.indicaciones.find((item) => item.id === params.get("indicacion"));
    // bitacora.html?id=... abre una bitacora guardada (desde la Biblioteca).
    const guardada = state.saved.find((item) => item.id === params.get("id"));
    if (guardada) {
      abrir(guardada);
    } else {
      if (pedida) {
        cargarDesdeIndicacion(pedida);
      } else {
        state.b = bitacoraNueva();
        aFormulario();
      }
    }
  } catch (error) {
    setStatus(error.message);
  }
});
