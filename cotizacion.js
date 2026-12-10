// Modulo "Cotizaciones": arma la cotizacion de un tratamiento a partir de unas
// indicaciones medicas guardadas y del catalogo de precios.

const CAMPOS = [
  "patient_full_name", "diagnosis", "plan", "scheme_name", "bsa", "days", "hours", "cycles", "frequency_label",
  "doc_date", "intro", "note", "considerations",
];
const FRECUENCIAS = { 7: "Semanal", 14: "Bisemanal", 21: "Trisemanal", 28: "Mensual" };
// Servicios que se cobran por dia o por hora; su precio vive en el catalogo con este nombre.
const SERVICIOS = {
  area: { titulo: "Área de infusión ambulatoria", catalogo: "Área de infusión (por hora)", unidad: "hrs" },
  insumos: { titulo: "Insumos y desechables", catalogo: "Insumos y desechables (por día)", unidad: "días" },
  enfermeria: { titulo: "Honorarios de Enfermería", catalogo: "Honorarios de enfermería (por día)", unidad: "días" },
  medicos: { titulo: "Honorarios Médicos", catalogo: "Honorarios médicos (por día)", unidad: "días" },
};
const CONSIDERACIONES_BASE = [
  "Los costos están expresados en Moneda Nacional.",
  "La cotización es válida por los medicamentos señalados, vigente durante un mes natural a partir de la expedición de la misma.",
  "Se considera la aplicación del tratamiento en el área de Quimioterapia de Clínica UMO ubicada en Calle Orfebres 127 Col Valle del Campestre, León, Guanajuato.",
  "Se deberá confirmar y programar su cita de tratamiento al menos con 24 hrs. de anticipación.",
  "Los honorarios médicos incluyen la consulta previa a la aplicación así como los cuidados y vigilancia de los posibles efectos secundarios del tratamiento durante su infusión.",
  "Todo tratamiento de quimioterapia implica la posibilidad de efectos secundarios a la administración de agentes citotóxicos, biológicos o de terapia blanco, por lo cual sólo se aplicarán previo consentimiento informado por escrito del paciente.",
  "El pago puede ser realizado por transferencia electrónica de fondos, con tarjeta de débito o tarjeta de crédito participantes a 3, 6 o 9 meses sin intereses.",
  "En caso de pago por medio de cheque bancario de su preferencia el pago deberá realizarse con 48 hrs. de anticipación a la administración del tratamiento.",
  "La información proporcionada es parte de su expediente clínico por lo cual es confidencial, para uso exclusivo del paciente.",
];

const state = { doctors: [], indicaciones: [], saved: [], prices: [], schemes: [], patients: [], q: null };

// Renglon del inventario (catalogo de precios) para un medicamento o servicio. Con varias presentaciones del
// mismo medicamento y la dosis a cubrir, elige la que sale mas barata para esa dosis.
function precioDe(nombre, dosis = null) {
  const buscada = identidad(nombre);
  if (!buscada) return null;
  let candidatos = state.prices.filter((item) => identidad(item.name) === buscada);
  // Catalogos anteriores llevan la presentacion en el nombre ("Cisplatino 50 mg/ 50 ml").
  if (!candidatos.length) candidatos = state.prices.filter((item) => ` ${identidad(item.name)} `.includes(` ${buscada} `));
  const conPrecio = candidatos.filter((item) => numero(item.price) !== null);
  if (conPrecio.length) candidatos = conPrecio;
  if (candidatos.length < 2 || !dosis) return candidatos[0] || null;
  const costo = (item) => (numero(item.content) ? Math.ceil(dosis / numero(item.content) - 1e-9) * numero(item.price) : Infinity);
  return candidatos.reduce((mejor, item) => (costo(item) < costo(mejor) ? item : mejor));
}

// El renglon del inventario del que salio el precio de un concepto de la cotizacion.
function catalogoDe(item) {
  return (item.catalog_id && state.prices.find((precio) => precio.id === item.catalog_id)) || precioDe(item.name);
}

/* ---------- Documento ---------- */

function itemNuevo(extra = {}) {
  return { name: "", detail: "", qty: "1", price: "", unit: "", auto: "", ...extra };
}

function seccionesBase() {
  return [
    { key: "quimio", title: "Quimioterapia", intro: "Administración intravenosa de los siguientes medicamentos", sum_only: true, items: [] },
    { key: "premed", title: "Premedicación", intro: "", items: [] },
    { key: "post", title: "Medicamento Posterior a Quimioterapia", intro: "", items: [] },
    ...Object.entries(SERVICIOS).map(([key, servicio]) => ({ key, title: servicio.titulo, intro: "", items: [] })),
  ];
}

function cotizacionNueva() {
  const doctor = state.doctors[0] || {};
  const q = {
    id: "", indicacion_id: "", doctor_id: doctor.id || "",
    patient_full_name: "", diagnosis: "", plan: "", scheme_name: "", bsa: "",
    // quote_scope: "ciclo" cotiza un solo ciclo; "ciclos" agrega el total por el numero de ciclos indicado.
    quote_scope: "ciclo",
    days: "1", hours: "1", cycles: "1", frequency_label: "Trisemanal", doc_date: isoHoy(),
    intro: "", intro_manual: false, note: "",
    considerations: doctor.quote_considerations || CONSIDERACIONES_BASE.join("\n"),
    sections: seccionesBase(), use_signature: false,
  };
  ponerServicios(q);
  return q;
}

function doctorActual() {
  return state.doctors.find((item) => item.id === state.q.doctor_id) || null;
}

function seccion(q, key) {
  return q.sections.find((item) => item.key === key);
}

// Cantidad y texto de los servicios segun dias de aplicacion y horas de infusion.
function ponerServicios(q) {
  const dias = Math.max(1, parseInt(q.days, 10) || 1);
  const horas = numero(q.hours) || 0;
  const detalle = {
    area: `Uso del área de infusión ambulatoria (${horas || "..."} hrs por día)`,
    insumos: "Venoclisis, jeringas, soluciones intravenosas, gasas, material para asepsia y para preparación de quimioterapia",
    enfermeria: `Honorarios por infusión de tratamiento (${horas || "..."} hrs por día)`,
    medicos: "Incluyen seguimiento durante la infusión y consulta médica de valoración previa a cada ciclo de tratamiento",
  };
  for (const [key, servicio] of Object.entries(SERVICIOS)) {
    const sec = seccion(q, key);
    if (!sec) continue;
    if (!sec.items.length) {
      const catalogo = precioDe(servicio.catalogo);
      // La cantidad nace vacia: la calcula el bloque de abajo con los dias y las horas.
      sec.items.push(itemNuevo({ name: servicio.catalogo, qty: "", price: catalogo ? String(catalogo.price) : "", unit: servicio.unidad }));
    }
    const item = sec.items[0];
    const cantidad = String(key === "area" ? Math.round(horas * dias * 10) / 10 : dias);
    // Solo se pisa lo que el sistema puso: lo corregido a mano se respeta.
    if (!item.detail || item.detail === item.auto_detail) item.detail = detalle[key];
    item.auto_detail = detalle[key];
    if (!item.qty || item.qty === item.auto) item.qty = cantidad;
    item.auto = cantidad;
  }
}

// "dias 1-5" o "dias 1 a 5" son 5 aplicaciones; "dias 1, 3 y 5" son 3; sin dias indicados, una.
function aplicacionesPorCiclo(texto) {
  const dias = diasDelEsquema(texto);
  const rango = /^(\d+)-(\d+)$/.exec(dias);
  return rango ? Number(rango[2]) - Number(rango[1]) + 1 : dias.split(",").length;
}

function itemDeMedicamento(med, indicacion) {
  const aplicaciones = aplicacionesPorCiclo(med.schedule);
  const total = numero(dosisTotalDe(med, indicacion)) || (med.unit.includes("/") || med.unit === "AUC" ? null : numero(med.dose));
  const catalogo = precioDe(med.drug, total);
  const contenido = catalogo ? numero(catalogo.content) : null;
  const piezas = contenido && total ? Math.ceil(total / contenido - 1e-9) * aplicaciones : aplicaciones;
  return itemNuevo({
    name: med.drug.trim(),
    detail: textoMedicamentoDe(med, indicacion),
    qty: String(piezas),
    price: catalogo ? String(catalogo.price) : "",
    unit: catalogo && catalogo.presentation ? "pzas" : "",
    catalog_id: catalogo ? catalogo.id || "" : "",
    applications: aplicaciones,
  });
}

// Dias de aplicacion por ciclo segun el calendario: dias de tratamiento por las semanas seguidas de un esquema semanal.
function diasPorCiclo(calendar) {
  const cal = calendar || {};
  const semanas = String(cal.cycle_days) === "7" ? parseInt(cal.weeks_on, 10) || 1 : 1;
  return (parseInt(cal.treatment_days, 10) || 1) * semanas;
}

function cargarIndicacion(indicacion) {
  const q = cotizacionNueva();
  const sc = superficieCorporal(indicacion.weight, indicacion.height);
  const grupos = indicacion.groups || [];
  const meds = grupos.flatMap((grupo) => (grupo.none ? [] : grupo.items.filter((med) => med.drug.trim())));
  const minutos = meds.filter((med) => med.route === "IV").reduce((suma, med) => suma + (numero(med.minutes) || 0), 0);
  Object.assign(q, {
    indicacion_id: indicacion.id,
    doctor_id: indicacion.doctor_id || q.doctor_id,
    patient_full_name: indicacion.patient_full_name || "",
    diagnosis: indicacion.diagnosis || "",
    scheme_name: indicacion.scheme_name || "",
    plan: indicacion.scheme_name ? `Tratamiento con esquema ${indicacion.scheme_name}` : "",
    bsa: sc ? sc.toFixed(2) : "",
    days: String(Math.max(1, diasPorCiclo(indicacion.calendar), ...meds.map((med) => aplicacionesPorCiclo(med.schedule)))),
    // Media hora de margen sobre la suma de los tiempos de infusion intravenosa.
    hours: String(Math.max(1, Math.ceil((minutos + 30) / 30) / 2)),
    cycles: String((indicacion.calendar && indicacion.calendar.cycles) || "1"),
    quote_scope: (parseInt(indicacion.calendar && indicacion.calendar.cycles, 10) || 1) > 1 ? "ciclos" : "ciclo",
    frequency_label: FRECUENCIAS[(indicacion.calendar && indicacion.calendar.cycle_days)] || `cada ${(indicacion.calendar && indicacion.calendar.cycle_days) || "..."} días`,
  });
  grupos.forEach((grupo, i) => {
    if (grupo.none) return;
    const esPremed = i === 0 || /premed/i.test(grupo.title);
    const destino = seccion(q, esPremed ? "premed" : "quimio");
    for (const med of grupo.items.filter((item) => item.drug.trim())) destino.items.push(itemDeMedicamento(med, indicacion));
  });
  seccion(q, "quimio").title = `Quimioterapia esquema ${q.scheme_name}${q.bsa ? ` con una superficie corporal de ${q.bsa} m2` : ""}`.trim();
  for (const key of Object.keys(SERVICIOS)) seccion(q, key).items = [];
  ponerServicios(q);
  q.note = `Nota: Se requieren de ${q.cycles} ciclo(s) del esquema para finalizar el tratamiento, posterior al cual se valora la respuesta.`;
  return q;
}

/* ---------- Cotizacion desde un esquema guardado ---------- */

// Peso y talla del paciente: los de su registro (Informes o Indicaciones) o, si faltan, los de sus ultimas indicaciones.
function somatometriaDe(paciente) {
  const ultima = state.indicaciones.find((item) => identidad(item.patient_full_name) === identidad(paciente.patient_full_name)) || {};
  return { weight: paciente.patient_weight || ultima.weight || "", height: paciente.patient_height || ultima.height || "" };
}

function pintarSuperficie() {
  const sc = superficieCorporal($("schemeWeight").value, $("schemeHeight").value);
  $("schemeBsa").textContent = sc
    ? `Superficie corporal ${sc.toFixed(2)} m2 (DuBois). Peso y talla salen del registro del paciente y puedes corregirlos.`
    : "Peso y talla salen del registro del paciente (Informes o Indicaciones) y puedes corregirlos.";
}

function cotizarEsquema() {
  const esquema = state.schemes.find((item) => item.id === $("schemeSelect").value);
  if (!esquema) return setStatus("Elige primero un esquema guardado. Los esquemas se guardan desde Indicaciones.");
  const paciente = state.patients.find((item) => item.id === $("schemePatient").value) || {};
  const peso = $("schemeWeight").value.trim();
  const talla = $("schemeHeight").value.trim();
  const meds = (esquema.groups || []).flatMap((grupo) => (grupo.none ? [] : grupo.items || []));
  const porM2 = meds.some((med) => /\/m²$/.test(med.unit));
  const porKg = meds.some((med) => /\/kg$/.test(med.unit));
  if ((porM2 && !superficieCorporal(peso, talla)) || (porKg && !numero(peso))) {
    $(numero(peso) ? "schemeHeight" : "schemeWeight").focus();
    return setStatus(`El esquema ${esquema.name} dosifica por ${porM2 ? "m² de superficie corporal" : "kg de peso"}: captura ${porM2 ? "peso y talla" : "el peso"} del paciente.`);
  }
  const q = cargarIndicacion({
    id: "", doctor_id: state.q.doctor_id, patient_full_name: paciente.patient_full_name || state.q.patient_full_name,
    diagnosis: paciente.diagnosis || state.q.diagnosis, scheme_name: esquema.name, weight: peso, height: talla,
    groups: JSON.parse(JSON.stringify(esquema.groups || [])), calendar: { ...(esquema.calendar || {}) },
  });
  Object.assign(q, { scheme_id: esquema.id, weight: peso, height: talla });
  state.q = q;
  aFormulario();
  const faltan = q.sections.flatMap((sec) => sec.items).filter((item) => item.name.trim() && !numero(item.price)).length;
  return setStatus(`Cotización calculada con el esquema ${esquema.name}${q.bsa ? ` para SC ${q.bsa} m2` : ""}${faltan ? `; ${faltan} concepto(s) sin costo en el inventario` : ""}. Puedes modificarla.`);
}

// Las cotizaciones guardadas antes de existir la opcion siempre traian el total por sus ciclos.
function cotizaVariosCiclos(q) {
  return q.quote_scope !== "ciclo";
}

function introAutomatica(q) {
  const dias = parseInt(q.days, 10) || 1;
  return `Por medio de la presente reciba un cordial saludo, el motivo es el de hacerle llegar la cotización de tratamiento con el esquema ${q.scheme_name || "..."} el cual se otorgará durante ${dias} ${dias === 1 ? "día" : "días"} de tratamiento en infusión de aproximadamente ${q.hours || "..."} horas, se describen los costos de medicamentos, honorarios médicos, de enfermería y del área de aplicación ambulatoria.`;
}

function importe(item) {
  return (numero(item.qty) || 0) * (numero(item.price) || 0);
}

function totalSeccion(sec) {
  return sec.items.reduce((suma, item) => suma + importe(item), 0);
}

function totalCiclo() {
  return state.q.sections.reduce((suma, sec) => suma + totalSeccion(sec), 0);
}

/* ---------- Formulario ---------- */

function refrescarListas() {
  llenarSelect($("indicacionSelect"), state.indicaciones, tituloIndicaciones, "Seleccionar indicaciones guardadas");
  $("indicacionSelect").value = state.q.indicacion_id || "";
  llenarSelect($("savedSelect"), state.saved, (item) => [item.patient_full_name || "Sin paciente", item.scheme_name, ddmmaaaa(item.doc_date)].filter(Boolean).join(" - "), "Seleccionar cotización guardada");
  $("savedSelect").value = state.q.id || "";
  $("deleteDoc").classList.toggle("hidden", !state.q.id);
}

function campoItem(item, key, etiqueta, clase, attrs = {}) {
  const label = control("label", { className: clase });
  label.append(etiqueta);
  const input = key === "detail" ? control("textarea", { rows: "2" }) : entrada(item[key], attrs);
  if (key === "detail") input.value = item.detail;
  input.addEventListener("input", () => {
    item[key] = input.value;
    alCambiar();
  });
  label.appendChild(input);
  return label;
}

function tarjetaItem(sec, item) {
  const card = control("div", { className: "med concepto" });
  card.append(
    campoItem(item, "name", "Concepto / medicamento", "c6"),
    campoItem(item, "detail", "Dosis / uso (sale en la carta)", "c6"),
    campoItem(item, "qty", `Cantidad${item.unit ? ` (${item.unit})` : ""}`, "", { inputmode: "decimal" }),
    campoItem(item, "price", "Precio unitario", "", { inputmode: "decimal" }),
  );
  const total = control("label");
  total.append("Importe");
  const salida = entrada(dinero(importe(item)), { readonly: "readonly" });
  salida.dataset.importe = "1";
  total.appendChild(salida);
  card.appendChild(total);
  const acciones = control("div", { className: "med-actions" });
  const pista = control("span", { className: "med-texto" });
  pista.dataset.pista = "1";
  const quitar = control("button", { type: "button", className: "link-button", text: "Quitar" });
  quitar.addEventListener("click", () => {
    sec.items.splice(sec.items.indexOf(item), 1);
    pintarSecciones();
    alCambiar();
  });
  acciones.append(pista, quitar);
  card.appendChild(acciones);
  card._item = item;
  return card;
}

function pintarSecciones() {
  const cont = $("sections");
  cont.innerHTML = "";
  for (const sec of state.q.sections) {
    const box = control("div", { className: "grupo" });
    const head = control("div", { className: "grupo-head" });
    const titulo = entrada(sec.title, { type: "text", "aria-label": "Concepto" });
    titulo.addEventListener("input", () => {
      sec.title = titulo.value;
      pintarHoja();
    });
    const subtotal = control("span", { className: "badge" });
    subtotal.dataset.subtotal = sec.key;
    head.append(titulo, subtotal);
    box.appendChild(head);
    for (const item of sec.items) box.appendChild(tarjetaItem(sec, item));
    const agregar = control("button", { type: "button", text: "Agregar concepto" });
    agregar.addEventListener("click", () => {
      sec.items.push(itemNuevo());
      pintarSecciones();
      alCambiar();
    });
    box.appendChild(agregar);
    cont.appendChild(box);
  }
}

function pistaDe(item) {
  const catalogo = catalogoDe(item);
  if (!item.name.trim()) return "";
  if (!catalogo) return "Sin precio en el inventario: escríbelo y se guardará al guardar la cotización, o agrégalo en Inventario y costos.";
  const partes = [`Catálogo: ${[catalogo.presentation, dinero(catalogo.price)].filter(Boolean).join(" - ")}`];
  if (numero(item.price) !== null && numero(item.price) !== numero(catalogo.price)) partes.push("precio distinto al del catálogo");
  return partes.join(" · ");
}

function aFormulario() {
  const q = state.q;
  for (const id of CAMPOS) $(id).value = q[id] || "";
  $("doctorSelect").value = q.doctor_id || "";
  $("use_signature").checked = Boolean(q.use_signature);
  $("quote_scope").value = cotizaVariosCiclos(q) ? "ciclos" : "ciclo";
  $("cycles_label").classList.toggle("hidden", !cotizaVariosCiclos(q));
  pintarSecciones();
  pausarAutoguardado(alCambiar);
  refrescarListas();
}

function alCambiar() {
  const q = state.q;
  if (!q.intro_manual) {
    q.intro = introAutomatica(q);
    $("intro").value = q.intro;
  }
  document.querySelectorAll("#sections .concepto").forEach((card) => {
    card.querySelector("[data-importe]").value = dinero(importe(card._item));
    card.querySelector("[data-pista]").textContent = pistaDe(card._item);
  });
  for (const sec of q.sections) {
    document.querySelector(`[data-subtotal="${sec.key}"]`).textContent = dinero(totalSeccion(sec));
  }
  const ciclo = totalCiclo();
  const ciclos = parseInt(q.cycles, 10) || 1;
  $("totalBadge").textContent = `${dinero(ciclo)} por ciclo`;
  $("totals").innerHTML = `<div><span>Costo por ciclo</span><b>${dinero(ciclo)}</b></div>${cotizaVariosCiclos(q) ? `
    <div><span>Total por ${ciclos} ${ciclos === 1 ? "ciclo" : "ciclos"}</span><b>${dinero(ciclo * ciclos)}</b></div>` : ""}`;
  pintarHoja();
}

/* ---------- Hoja ---------- */

function celdaPrecio(sec) {
  const items = sec.items.filter((item) => item.name.trim() || importe(item));
  const total = totalSeccion(sec);
  if (!items.length) return "";
  if (sec.sum_only || (items.length === 1 && (numero(items[0].qty) || 1) === 1)) return esc(dinero(total));
  if (items.length === 1) {
    const item = items[0];
    return `${esc(dinero(numero(item.price) || 0))} x ${esc(item.qty)} ${esc(item.unit)}<br /><b>Total: ${esc(dinero(total))}</b>`;
  }
  return `${items.map((item) => esc(dinero(importe(item)))).join("<br />")}<br /><b>Total: ${esc(dinero(total))}</b>`;
}

function pintarHoja() {
  const q = state.q;
  const doctor = doctorActual() || {};
  const membrete = membreteDe(doctor);
  const ciclo = totalCiclo();
  const ciclos = parseInt(q.cycles, 10) || 1;
  const secciones = q.sections.filter((sec) => sec.items.some((item) => item.name.trim() || item.detail.trim()));
  const sinPrecio = q.sections.flatMap((sec) => sec.items).filter((item) => item.name.trim() && !numero(item.price));

  $("paper").innerHTML = `
    ${membreteHTML(membrete.header)}
    <div class="datos cot-datos">
      <b>Nombre del Paciente:</b><span>${o(q.patient_full_name, "Falta el nombre del paciente")}</span>
      <b>Diagnóstico:</b><span>${o(q.diagnosis, "Falta el diagnóstico")}</span>
      <b>Plan de Tratamiento:</b><span>${o(q.plan, "Falta el plan de tratamiento")}</span>
    </div>
    <p class="lugar">${esc(fechaLarga(q.doc_date) ? `León, Guanajuato a ${fechaLarga(q.doc_date)}` : "")}</p>
    <h3 class="titulo centro">Cotización de Tratamiento Oncológico</h3>
    <p class="resumen justo">${esc(q.intro)}</p>
    ${sinPrecio.length ? `<p class="vacio">Sin precio: ${esc(sinPrecio.map((item) => item.name).join(", "))}</p>` : ""}
    <table class="cotizacion">
      <thead><tr><th>Concepto</th><th>Dosis/ Uso</th><th>Precio por Ciclo</th></tr></thead>
      <tbody>${secciones.map((sec) => `<tr>
        <td>${esc(sec.title)}</td>
        <td>${sec.intro ? `${esc(sec.intro)}<br />` : ""}${sec.items.filter((item) => item.detail.trim() || item.name.trim()).map((item) => esc(item.detail.trim() || item.name)).join("<br />")}</td>
        <td class="precio">${celdaPrecio(sec)}</td>
      </tr>`).join("")}</tbody>
    </table>
    <div class="cot-totales">
      <p><span>Costo de tratamiento por Ciclo ${esc(q.frequency_label)}</span><b>${esc(dinero(ciclo))}</b></p>
      ${cotizaVariosCiclos(q) ? `<p><span>Total por Tratamiento por ${ciclos} ${ciclos === 1 ? "ciclo" : "ciclos"}${q.scheme_name ? ` de ${esc(q.scheme_name)}` : ""} (Esquema Completo):</span><b>${esc(dinero(ciclo * ciclos))}</b></p>` : ""}
    </div>
    ${q.note.trim() ? `<p class="justo">${esc(q.note.trim())}</p>` : ""}
    ${lineasDe(q.considerations).length ? `<h3 class="consideraciones-titulo">Consideraciones:</h3><ul class="consideraciones">${lineasDe(q.considerations).map((line) => `<li>${esc(line)}</li>`).join("")}</ul>` : ""}
    <div class="cot-firma">${firmaHTML(doctor, Boolean(q.use_signature), membrete.signature)}</div>
    ${pieHTML(membrete.footer)}`;
  ajustarTablaAUnaPagina();
  ajustarHoja();
  programarAutoguardado(() => Boolean(state.q.id), () => guardar(true));
}

// La cotizacion sale siempre en una pagina: si no cabe, se reduce la letra de la tabla (y su relleno) hasta que quepa.
const LETRA_TABLA = { normal: 10, minima: 5, paso: 0.25 };
const ALTO_PAGINA = 10.95 * 96;

function ajustarTablaAUnaPagina() {
  const hoja = $("paper");
  // Se mide en una copia fuera de la vista, a tamaño real: asi no depende del zoom ni de que la hoja este visible.
  const copia = hoja.cloneNode(true);
  copia.removeAttribute("id");
  copia.style.cssText = "position:absolute;left:-10000px;top:0;visibility:hidden;zoom:1;min-height:0;margin:0";
  // Los avisos de "Sin precio" no se imprimen: no deben contar para la medida.
  copia.querySelectorAll("p.vacio").forEach((aviso) => aviso.remove());
  document.body.appendChild(copia);
  const poner = (el, letra) => {
    el.style.setProperty("--cot-letra", `${letra}pt`);
    el.style.setProperty("--cot-relleno", String(letra / LETRA_TABLA.normal));
  };
  let letra = LETRA_TABLA.normal;
  poner(copia, letra);
  while (copia.offsetHeight > ALTO_PAGINA && letra > LETRA_TABLA.minima) {
    letra -= LETRA_TABLA.paso;
    poner(copia, letra);
  }
  const cabe = copia.offsetHeight <= ALTO_PAGINA;
  copia.remove();
  poner(hoja, letra);
  if (!cabe) setStatus("La cotización no cabe en una página ni con la letra mínima de la tabla: acorta conceptos o consideraciones.");
}

/* ---------- Catalogo ---------- */

function pintarCatalogo() {
  const cont = $("catalog");
  cont.innerHTML = "";
  if (!state.prices.length) cont.appendChild(control("p", { className: "hint", text: "El catálogo está vacío. Se llena solo al guardar cotizaciones, o agrega precios aquí." }));
  for (const item of state.prices) {
    const row = control("div", { className: "catalogo-fila" });
    const campos = [
      ["name", "Medicamento o servicio", {}],
      ["presentation", "Presentación (ej. Frasco 100 mg)", {}],
      ["content", "Contenido", { inputmode: "decimal", title: "Cantidad por presentación, en la unidad de la dosis (ej. 100 para un frasco de 100 mg)" }],
      ["price", "Precio", { inputmode: "decimal" }],
    ];
    for (const [key, placeholder, attrs] of campos) {
      const input = entrada(item[key], { placeholder, "aria-label": placeholder, ...attrs });
      input.addEventListener("input", () => {
        item[key] = input.value;
        item._changed = true;
        alCambiar();
      });
      row.appendChild(input);
    }
    const quitar = control("button", { type: "button", className: "link-button", text: "Quitar" });
    quitar.addEventListener("click", async () => {
      if (item.id) await postJson("/api/precios/delete", { id: item.id });
      state.prices.splice(state.prices.indexOf(item), 1);
      pintarCatalogo();
      alCambiar();
    });
    row.appendChild(quitar);
    cont.appendChild(row);
  }
}

async function guardarPrecio(item) {
  const { _changed, ...datos } = item;
  const saved = await postJson("/api/precios", datos);
  Object.assign(item, saved.item);
  delete item._changed;
}

async function guardarCatalogo() {
  const pendientes = state.prices.filter((item) => (item._changed || !item.id) && String(item.name || "").trim());
  for (const item of pendientes) await guardarPrecio(item);
  pintarCatalogo();
  setStatus(pendientes.length ? `Catálogo guardado (${pendientes.length} precio(s)).` : "El catálogo no tenía cambios.");
}

// Lleva al catalogo los precios capturados en la cotizacion: actualiza los que cambiaron y da de alta los nuevos.
async function actualizarCatalogoDesdeCotizacion() {
  let cambios = 0;
  for (const item of state.q.sections.flatMap((sec) => sec.items)) {
    const precio = numero(item.price);
    if (!item.name.trim() || !precio) continue;
    const existente = catalogoDe(item);
    if (existente && numero(existente.price) === precio) continue;
    const registro = existente || { name: item.name.trim(), presentation: "", content: "" };
    registro.price = String(precio);
    if (!existente) state.prices.push(registro);
    await guardarPrecio(registro);
    cambios += 1;
  }
  if (cambios) pintarCatalogo();
  return cambios;
}

/* ---------- Acciones ---------- */

// El guardado automatico no toca el catalogo de precios: eso solo pasa al pulsar "Guardar".
async function guardar(automatico = false) {
  if (!state.q.patient_full_name.trim()) throw new Error("Escribe el nombre del paciente antes de guardar.");
  clearTimeout(autoguardadoTimer);
  const saved = await postJson("/api/cotizaciones", state.q);
  state.q.id = saved.item.id;
  state.saved = [saved.item, ...state.saved.filter((item) => item.id !== saved.item.id)];
  refrescarListas();
  if (automatico) return;
  const cambios = $("updateCatalog").checked ? await actualizarCatalogoDesdeCotizacion() : 0;
  pausarAutoguardado(alCambiar);
  setStatus(cambios ? `Cotización guardada; ${cambios} precio(s) actualizados en el catálogo.` : "Cotización guardada. Desde ahora los cambios se guardan solos.");
}

function abrir(item) {
  const base = cotizacionNueva();
  state.q = { ...base, ...JSON.parse(JSON.stringify(item)) };
  if (!item.quote_scope) state.q.quote_scope = "ciclos";
  state.q.sections = (state.q.sections || []).map((sec) => ({ ...sec, items: (sec.items || []).map((entry) => itemNuevo(entry)) }));
  aFormulario();
}

function conectar() {
  const informar = (error) => setStatus(error.message);
  for (const id of CAMPOS) {
    $(id).addEventListener("input", () => {
      state.q[id] = $(id).value;
      if (id === "intro") state.q.intro_manual = true;
      if (id === "days" || id === "hours") {
        ponerServicios(state.q);
        pintarSecciones();
      }
      alCambiar();
    });
  }
  $("doctorSelect").addEventListener("change", () => { state.q.doctor_id = $("doctorSelect").value; pintarHoja(); });
  $("use_signature").addEventListener("change", () => { state.q.use_signature = $("use_signature").checked; pintarHoja(); });
  $("quote_scope").addEventListener("change", () => {
    state.q.quote_scope = $("quote_scope").value;
    $("cycles_label").classList.toggle("hidden", !cotizaVariosCiclos(state.q));
    alCambiar();
  });
  $("resetIntro").addEventListener("click", () => { state.q.intro_manual = false; alCambiar(); });
  $("loadIndicacion").addEventListener("click", () => {
    const indicacion = state.indicaciones.find((item) => item.id === $("indicacionSelect").value);
    if (!indicacion) return setStatus("Elige primero unas indicaciones guardadas.");
    state.q = cargarIndicacion(indicacion);
    aFormulario();
    const faltan = state.q.sections.flatMap((sec) => sec.items).filter((item) => item.name.trim() && !numero(item.price)).length;
    return setStatus(faltan ? `Datos cargados: ${faltan} concepto(s) sin precio en el catálogo.` : "Datos cargados con los precios del catálogo.");
  });
  $("quoteScheme").addEventListener("click", cotizarEsquema);
  $("schemePatient").addEventListener("change", () => {
    const paciente = state.patients.find((item) => item.id === $("schemePatient").value);
    if (!paciente) return;
    const datos = somatometriaDe(paciente);
    $("schemeWeight").value = datos.weight;
    $("schemeHeight").value = datos.height;
    pintarSuperficie();
  });
  for (const id of ["schemeWeight", "schemeHeight"]) $(id).addEventListener("input", pintarSuperficie);
  $("saveDoc").addEventListener("click", () => guardar().catch(informar));
  $("printDoc").addEventListener("click", () => imprimirCon(["Cotización", state.q.patient_full_name, state.q.scheme_name].filter(Boolean).join(" - ")));
  $("newDoc").addEventListener("click", () => { state.q = cotizacionNueva(); aFormulario(); setStatus("Cotización nueva."); });
  $("loadSaved").addEventListener("click", () => {
    const item = state.saved.find((entry) => entry.id === $("savedSelect").value);
    if (item) { abrir(item); setStatus("Cotización abierta."); }
  });
  $("deleteDoc").addEventListener("click", () => {
    if (!state.q.id || !window.confirm("¿Eliminar esta cotización guardada? No se puede deshacer.")) return;
    const id = state.q.id;
    postJson("/api/cotizaciones/delete", { id }).then(() => {
      state.saved = state.saved.filter((item) => item.id !== id);
      state.q = cotizacionNueva();
      aFormulario();
      setStatus("Cotización eliminada.");
    }).catch(informar);
  });
  $("addPrice").addEventListener("click", () => {
    state.prices.push({ name: "", presentation: "", content: "", price: "" });
    pintarCatalogo();
    const filas = $("catalog").querySelectorAll(".catalogo-fila");
    filas[filas.length - 1].querySelector("input").focus();
  });
  $("saveCatalog").addEventListener("click", () => guardarCatalogo().catch(informar));
  window.addEventListener("resize", ajustarHoja);
  // La medida cambia cuando termina de cargar Calibri.
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(ajustarTablaAUnaPagina);
}

document.addEventListener("DOMContentLoaded", async () => {
  try {
    const [doctors, indicaciones, saved, prices, schemes, patients] = await Promise.all([
      api("/api/doctors"), api("/api/indicaciones"), api("/api/cotizaciones"), api("/api/precios"), api("/api/esquemas"),
      api("/api/patients"),
    ]);
    state.schemes = schemes.items.sort((a, b) => String(a.name).localeCompare(String(b.name), "es"));
    state.patients = patients.items.sort((a, b) => String(a.patient_full_name).localeCompare(String(b.patient_full_name), "es"));
    llenarSelect($("schemeSelect"), state.schemes, (item) => [item.name, item.drugs].filter(Boolean).join(" - "), state.schemes.length ? "Seleccionar esquema guardado" : "Aún no hay esquemas: guárdalos desde Indicaciones");
    llenarSelect($("schemePatient"), state.patients, (item) => item.patient_full_name || "Paciente sin nombre", "Seleccionar paciente guardado");
    state.doctors = doctors.items;
    state.indicaciones = indicaciones.items;
    state.saved = saved.items;
    state.prices = prices.items.sort((a, b) => String(a.name).localeCompare(String(b.name), "es"));
    llenarSelect($("doctorSelect"), state.doctors, (item) => nombreDoctor(item) || "Médico sin nombre", "Seleccionar médico");
    conectar();
    pintarCatalogo();
    // cotizacion.html?indicacion=... llega desde Indicaciones con el tratamiento ya elegido.
    const params = new URLSearchParams(location.search);
    const pedida = state.indicaciones.find((item) => item.id === params.get("indicacion"));
    // cotizacion.html?id=... abre una cotizacion guardada (desde la Biblioteca).
    const guardada = state.saved.find((item) => item.id === params.get("id"));
    if (guardada) {
      abrir(guardada);
    } else {
      state.q = pedida ? cargarIndicacion(pedida) : cotizacionNueva();
      aFormulario();
    }
  } catch (error) {
    setStatus(error.message);
  }
});
