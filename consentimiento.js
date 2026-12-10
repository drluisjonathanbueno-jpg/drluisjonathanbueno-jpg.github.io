// Modulo "Consentimiento informado de tratamiento oncologico".
// Se llena con los datos del paciente tomados en la ventana de Informes (nota medica).

const CAMPOS = [
  "patient_full_name", "patient_address", "patient_identification", "patient_phone", "doc_date", "diagnosis",
  "scheme_name", "treatment_kind", "risks", "witness1", "witness2", "patient_email", "witness1_email", "witness2_email",
];
const ROLES_FIRMA = { paciente: "Paciente", testigo1: "Familiar o testigo 1", testigo2: "Familiar o testigo 2" };
const RIESGOS_BASE = [
  "Riesgo de reacciones de hipersensibilidad o alergia",
  "Riesgo de Citopenias inducidas por la Quimioterapia (disminución de las células de defensa, hemoglobina o plaquetas)",
  "Riesgo de Neuropatía (sensaciones anormales, disminución de la sensibilidad o dolor por efecto del tratamiento)",
  "Riesgo de Nausea, Vómito, Diarrea y dolor abdominal",
  "Riesgo de alteraciones del ritmo y frecuencia cardiaca así como de Cardiomiopatía dilatada",
  "Riesgo de Infertilidad y Teratogénesis",
  "Riesgos de complicaciones renales o hepáticas agudas por efecto de los medicamentos",
  "Riesgo de segundas neoplasias",
  "Riesgo de que el tratamiento no sea efectivo ante la heterogeneidad de la enfermedad",
];
// Datos que la ventana de Informes deja al pulsar "Hacer consentimiento informado".
const TRASPASO = "documed.consentimiento";

const state = { doctors: [], patients: [], indicaciones: [], saved: [], c: null, google: false };

/* ---------- Documento ---------- */

function consentimientoNuevo() {
  const doctor = state.doctors[0] || {};
  return {
    id: "", doctor_id: doctor.id || "",
    patient_full_name: "", patient_address: "", patient_identification: "", patient_phone: "",
    doc_date: isoHoy(), diagnosis: "", scheme_name: "", treatment_kind: "Quimioterapia",
    risks: RIESGOS_BASE.join("\n"), witness1: "", witness2: "", use_signature: false,
    patient_email: "", witness1_email: "", witness2_email: "",
  };
}

function doctorActual() {
  return state.doctors.find((item) => item.id === state.c.doctor_id) || null;
}

function esquemaDe(nombre) {
  const buscado = identidad(nombre);
  const ultima = buscado && state.indicaciones.find((item) => identidad(item.patient_full_name) === buscado);
  if (!ultima) return "";
  const esquema = String(ultima.scheme_name || "").trim();
  const medicamentos = String(ultima.scheme_drugs || "").trim();
  return esquema && medicamentos && identidad(esquema) !== identidad(medicamentos) ? `${esquema} (${medicamentos})` : (esquema || medicamentos);
}

// Trae al consentimiento lo que ya se sabe del paciente; no borra lo escrito si el origen no lo tiene.
function recuperar(datos) {
  const c = state.c;
  for (const campo of ["patient_full_name", "patient_address", "patient_identification", "patient_phone", "patient_email", "diagnosis"]) {
    if (datos[campo]) c[campo] = datos[campo];
  }
  if (datos.doctor_id && state.doctors.some((item) => item.id === datos.doctor_id)) c.doctor_id = datos.doctor_id;
  const esquema = datos.scheme_name || esquemaDe(c.patient_full_name);
  if (esquema) c.scheme_name = esquema;
}

/* ---------- Formulario ---------- */

function refrescarListas() {
  const guardado = state.patients.find((item) => identidad(item.patient_full_name) === identidad(state.c.patient_full_name));
  $("patientSelect").value = guardado ? guardado.id : "";
  llenarSelect($("savedSelect"), state.saved, (item) => [item.patient_full_name || "Sin paciente", item.scheme_name, ddmmaaaa(item.doc_date)].filter(Boolean).join(" - "), "Seleccionar consentimiento guardado");
  $("savedSelect").value = state.c.id || "";
  $("deleteDoc").classList.toggle("hidden", !state.c.id);
}

function aFormulario() {
  for (const id of CAMPOS) $(id).value = state.c[id] || "";
  $("doctorSelect").value = state.c.doctor_id || "";
  $("use_signature").checked = Boolean(state.c.use_signature);
  refrescarListas();
  pintarFirmas();
  pausarAutoguardado(pintarHoja);
}

/* ---------- Firma electronica ---------- */

function firmante(rol) {
  const signing = state.c.signing;
  return (signing && signing.signers.find((item) => item.role === rol)) || null;
}

function pintarFirmas() {
  const c = state.c;
  const signing = c.signing;
  $("sendToSign").disabled = !state.google;
  $("signOff").classList.toggle("hidden", state.google);
  $("sendToSign").textContent = signing ? "Volver a enviar a firma" : "Enviar a firma electrónica";
  $("checkSigns").classList.toggle("hidden", !signing || Boolean(c.signed_pdf));
  $("signedLink").classList.toggle("hidden", !c.signed_pdf);
  if (c.signed_pdf) $("signedLink").href = `/files/consentimientos/${encodeURIComponent(c.signed_pdf)}`;
  const cont = $("signStatus");
  cont.innerHTML = "";
  if (!signing) return;
  const cabeza = control("p", { className: "hint" });
  cabeza.textContent = c.signed_pdf
    ? `Documento firmado por todos el ${String(c.signed_at || "").replace("T", " ").slice(0, 16)}. Ya está en la Biblioteca del paciente.`
    : `Enviado a firma el ${String(signing.sent_at || "").replace("T", " ").slice(0, 16)}.`;
  cont.appendChild(cabeza);
  for (const signer of signing.signers) {
    const fila = control("div", { className: "firma-fila" });
    const firmado = signer.status === "firmado";
    const datos = control("div");
    datos.append(
      control("strong", { text: `${ROLES_FIRMA[signer.role]}: ${signer.signed_name || signer.name || "sin nombre"}` }),
      control("span", { text: firmado
        ? `Firmó el ${String(signer.signed_at || "").replace("T", " ").slice(0, 16)}`
        : `${signer.emailed ? `Liga enviada a ${signer.email}` : "Liga sin enviar por correo"} · pendiente` }),
    );
    fila.append(datos, control("span", { className: `sello ${firmado ? "llena" : "pendiente"}`, text: firmado ? "Firmó" : "Pendiente" }));
    if (!firmado && signer.link) {
      const copiar = control("button", { type: "button", className: "link-button", text: "Copiar liga" });
      copiar.addEventListener("click", () => {
        navigator.clipboard.writeText(signer.link).then(
          () => setStatus(`Liga de ${ROLES_FIRMA[signer.role].toLowerCase()} copiada: pégala en WhatsApp o en un correo.`),
          () => setStatus("No se pudo copiar la liga."),
        );
      });
      fila.appendChild(copiar);
    }
    cont.appendChild(fila);
  }
}

function recibirConsentimiento(item, mensaje) {
  state.saved = [item, ...state.saved.filter((entry) => entry.id !== item.id)];
  abrir(item);
  setStatus(mensaje);
}

async function enviarAFirma() {
  if (!state.c.patient_full_name.trim()) throw new Error("Escribe el nombre del paciente antes de enviar a firma.");
  const correo = $("sendEmails").checked;
  if (state.c.signing && !window.confirm("Este consentimiento ya se envió a firma. Si lo envías de nuevo, las ligas anteriores dejan de servir y las firmas ya hechas se descartan. ¿Continuar?")) return;
  clearTimeout(autoguardadoTimer);
  setStatus(correo ? "Generando el PDF y enviando las ligas de firma..." : "Generando el PDF y las ligas de firma...");
  const data = await postJson("/api/consentimientos/firma/enviar", { consentimiento: state.c, correo });
  const enviados = data.item.signing.signers.filter((signer) => signer.emailed).length;
  recibirConsentimiento(data.item, correo
    ? `Enviado a firma: ${enviados} correo(s) con su liga personal.`
    : "Ligas de firma listas: cópialas y compártelas con cada firmante.");
}

async function revisarFirmas() {
  clearTimeout(autoguardadoTimer);
  setStatus("Revisando las firmas recibidas...");
  const data = await postJson("/api/consentimientos/firma/revisar", { id: state.c.id });
  const signers = data.item.signing.signers;
  const firmados = signers.filter((signer) => signer.status === "firmado").length;
  recibirConsentimiento(data.item, data.item.signed_pdf
    ? "Firmaron todos: el documento firmado quedó guardado en la Biblioteca del paciente."
    : `Han firmado ${firmados} de ${signers.length}. El documento firmado se arma cuando firmen todos.`);
}

/* ---------- Hoja ---------- */

// Un dato escrito sobre su linea; vacio, queda la linea para llenarse a mano.
function linea(valor, clase = "") {
  return `<span class="relleno ${clase}">${esc(String(valor || "").trim())}</span>`;
}

function pintarHoja() {
  const c = state.c;
  const doctor = doctorActual() || {};
  const membrete = membreteDe(doctor);
  const nombre = nombreDoctor(doctor);
  const especialidad = /oncolog/i.test(doctor.doctor_specialty || "") ? "Oncólogo Médico" : (doctor.doctor_specialty || "");
  const fecha = fechaDe(c.doc_date);
  const partes = fecha ? [String(fecha.getDate()).padStart(2, "0"), String(fecha.getMonth() + 1).padStart(2, "0"), String(fecha.getFullYear())] : ["", "", ""];
  const cedulas = [doctor.doctor_license ? `CP ${doctor.doctor_license}` : "", doctor.doctor_specialty_license ? `CP Esp ${doctor.doctor_specialty_license}` : ""].filter(Boolean).join(" / ");
  // El texto alternativo "...-sin-cargar" permite al servidor detectar un PDF al que le falto una imagen.
  const firma = c.use_signature && doctor.signature_file
    ? `<img class="c-firma-img" src="/files/signatures/${encodeURIComponent(doctor.signature_file)}" alt="firma-sin-cargar" />`
    : "";
  // Firma electronica de cada firmante, cuando ya la hizo, con su nombre y la fecha.
  const firmaDe = (rol) => {
    const signer = firmante(rol);
    return signer && signer.file ? `<img class="c-firma-img" src="/files/consentimientos/${encodeURIComponent(signer.file)}" alt="firma-sin-cargar" />` : "";
  };
  const constanciaDe = (rol) => {
    const signer = firmante(rol);
    return signer && signer.file
      ? `<p class="c-constancia">${esc(signer.signed_name || "")} · firma electrónica ${esc(String(signer.signed_at || "").replace("T", " ").slice(0, 16))}</p>`
      : "";
  };

  $("paper").innerHTML = `
    ${membreteHTML(membrete.header)}
    <h3 class="c-titulo">Consentimiento Informado de Tratamiento Oncológico</h3>
    <div class="c-fecha">
      <span>Fecha:</span>
      <span class="c-fecha-parte">${linea(partes[0])}<small>(Día)</small></span><span>/</span>
      <span class="c-fecha-parte">${linea(partes[1])}<small>(Mes)</small></span><span>/</span>
      <span class="c-fecha-parte">${linea(partes[2])}<small>(Año)</small></span>
    </div>
    <p class="c-renglon"><span>Nombre del Paciente:</span>${linea(c.patient_full_name, "crece")}</p>
    <p class="c-renglon"><span>Domicilio:</span>${linea(c.patient_address, "crece")}<span>Identificación:</span>${linea(c.patient_identification, "medio")}<span>Teléfono:</span>${linea(c.patient_phone, "medio")}</p>
    <p class="c-renglon"><span>Médico Tratante:</span><b class="c-medico">Dr. ${esc(nombre)}${especialidad ? ` (${esc(especialidad)})` : ""}</b></p>
    <p class="c-legal">El presente documento tiene como finalidad formalizar y hacer constar el <b><i>CONSENTIMIENTO INFORMADO PARA ADMINISTRACION DE TRATAMIENTO DE ALTO RIESGO (QUIMIOTERAPIA, TERAPIA BIOLOGICA, INMUNOTERAPIA),</i></b> entre el paciente o usuario, familiar, tutor o representante legal y el profesional administrador del servicio <b><i>DR ${esc(nombre.toUpperCase())}</i></b>, en cumplimiento de los Artículos 6º, 59º y 64º del Reglamento de Servicios Médicos; 50, 51 y 103 de la Ley General de Salud; 29, 80, 81 y 83 del Reglamento General de Salud en Materia de Prestación de Servicios de Atención Médica y a los puntos 4.2 y 10.1.1 de la NOM -004-SSA3-2012 sobre el Expediente Clínico publicada el día 15 de Octubre del 2012 en el Diario Oficial de la Federación.</p>
    <p class="c-yo">Yo: ${linea(c.patient_full_name, "largo")}, en pleno uso de mis facultades mentales y de manera libre confirmo en este documento se me ha explicado ampliamente de mi padecimiento con diagnóstico de: ${linea(c.diagnosis, "largo")} y <b><u>SI</u></b> estoy de acuerdo en iniciar el tratamiento que se me ha propuesto Esquema: ${linea(c.scheme_name, "largo")}</p>
    <p class="c-texto">Así mismo se me han informado de los <b><i>efectos secundarios del tratamiento</i></b> de ${esc(c.treatment_kind || "Quimioterapia")} los cuales incluyen:</p>
    <ol class="c-riesgos">${lineasDe(c.risks).map((riesgo) => `<li>${esc(riesgo)}</li>`).join("")}</ol>
    <p class="c-texto justo">Doy autorización a los Médicos a cargo de mi cuidado para atender y manejar cualquier eventualidad aguda que se origine con el tratamiento antes mencionado y firmo el presente consentimiento como voluntad de inicio de tratamiento:</p>
    <div class="c-firmas">
      <div>${firmaDe("paciente")}<div class="c-raya"></div><p>Paciente: <b>(Nombre y Firma)</b></p><p>${esc(c.patient_full_name)}</p>${constanciaDe("paciente")}</div>
      <div>${firma}<div class="c-raya"></div><p class="c-una-linea">Médico: <b class="c-medico">Dr. ${esc(nombre)}</b></p><p>${esc([especialidad, cedulas].filter(Boolean).join(" "))}</p></div>
      <div>${firmaDe("testigo1")}<div class="c-raya"></div><p>Familiar o Testigo 1: ${linea(c.witness1, "punteada")}</p>${constanciaDe("testigo1")}</div>
      <div>${firmaDe("testigo2")}<div class="c-raya"></div><p>Familiar o Testigo 2: ${linea(c.witness2, "punteada")}</p>${constanciaDe("testigo2")}</div>
    </div>
    <div class="pie c-pie">
      <img src="/membrete/consent_pie_angeles.png" alt="pie-sin-cargar" />
      <img src="/membrete/consent_pie_umo.png" alt="pie-sin-cargar" />
    </div>`;
  ajustarHoja();
  programarAutoguardado(() => Boolean(state.c.id), () => guardar(true));
}

/* ---------- Acciones ---------- */

async function guardar(automatico = false) {
  if (!state.c.patient_full_name.trim()) throw new Error("Escribe el nombre del paciente antes de guardar.");
  clearTimeout(autoguardadoTimer);
  const saved = await postJson("/api/consentimientos", state.c);
  state.c.id = saved.item.id;
  state.saved = [saved.item, ...state.saved.filter((item) => item.id !== saved.item.id)];
  refrescarListas();
  if (!automatico) setStatus("Consentimiento guardado. Desde ahora los cambios se guardan solos.");
}

function abrir(item) {
  state.c = { ...consentimientoNuevo(), ...JSON.parse(JSON.stringify(item)) };
  aFormulario();
}

function conectar() {
  const informar = (error) => setStatus(error.message);
  for (const id of CAMPOS) {
    $(id).addEventListener("input", () => {
      state.c[id] = $(id).value;
      pintarHoja();
    });
  }
  $("doctorSelect").addEventListener("change", () => { state.c.doctor_id = $("doctorSelect").value; pintarHoja(); });
  $("use_signature").addEventListener("change", () => { state.c.use_signature = $("use_signature").checked; pintarHoja(); });
  $("patientSelect").addEventListener("change", () => {
    const paciente = state.patients.find((item) => item.id === $("patientSelect").value);
    if (!paciente) return;
    recuperar(paciente);
    aFormulario();
    setStatus(state.c.scheme_name ? "Datos del paciente recuperados." : "Datos del paciente recuperados: falta el esquema de tratamiento.");
  });
  $("resetRisks").addEventListener("click", () => {
    state.c.risks = RIESGOS_BASE.join("\n");
    $("risks").value = state.c.risks;
    pintarHoja();
  });
  $("saveDoc").addEventListener("click", () => guardar().catch(informar));
  $("sendToSign").addEventListener("click", () => enviarAFirma().catch(informar));
  $("checkSigns").addEventListener("click", () => revisarFirmas().catch(informar));
  $("printDoc").addEventListener("click", () => imprimirCon(["Consentimiento informado", state.c.patient_full_name].filter(Boolean).join(" - ")));
  $("newDoc").addEventListener("click", () => { state.c = consentimientoNuevo(); aFormulario(); setStatus("Consentimiento nuevo."); });
  $("blankDoc").addEventListener("click", () => {
    state.c = { ...consentimientoNuevo(), doc_date: "" };
    aFormulario();
    setStatus("Formato en blanco: imprímelo para llenarlo a mano.");
  });
  $("loadSaved").addEventListener("click", () => {
    const item = state.saved.find((entry) => entry.id === $("savedSelect").value);
    if (item) { abrir(item); setStatus("Consentimiento abierto."); }
  });
  $("deleteDoc").addEventListener("click", () => {
    if (!state.c.id || !window.confirm("¿Eliminar este consentimiento guardado? No se puede deshacer.")) return;
    const id = state.c.id;
    postJson("/api/consentimientos/delete", { id }).then(() => {
      state.saved = state.saved.filter((item) => item.id !== id);
      state.c = consentimientoNuevo();
      aFormulario();
      setStatus("Consentimiento eliminado.");
    }).catch(informar);
  });
  window.addEventListener("resize", ajustarHoja);
}

document.addEventListener("DOMContentLoaded", async () => {
  try {
    const [doctors, patients, indicaciones, saved, google] = await Promise.all([
      api("/api/doctors"), api("/api/patients"), api("/api/indicaciones"), api("/api/consentimientos"), api("/api/google/estado"),
    ]);
    state.google = google.configurado;
    state.doctors = doctors.items;
    state.patients = patients.items;
    state.indicaciones = indicaciones.items;
    state.saved = saved.items;
    llenarSelect($("doctorSelect"), state.doctors, (item) => nombreDoctor(item) || "Médico sin nombre", "Seleccionar médico");
    llenarSelect($("patientSelect"), state.patients, (item) => item.patient_full_name || "Paciente sin nombre", "Seleccionar paciente guardado");
    conectar();
    state.c = consentimientoNuevo();
    const params = new URLSearchParams(location.search);
    const guardado = state.saved.find((item) => item.id === params.get("id"));
    const paciente = state.patients.find((item) => identidad(item.patient_full_name) === identidad(params.get("paciente")) && identidad(params.get("paciente")));
    // Datos dejados por la ventana de Informes: se usan una sola vez.
    let traspaso = null;
    try {
      traspaso = JSON.parse(sessionStorage.getItem(TRASPASO) || "null");
      sessionStorage.removeItem(TRASPASO);
    } catch (error) {
      traspaso = null;
    }
    if (guardado) {
      abrir(guardado);
      return;
    }
    if (paciente) recuperar(paciente);
    if (traspaso) recuperar(traspaso);
    aFormulario();
    if (traspaso || paciente) setStatus("Datos tomados del informe médico: revisa esquema, domicilio e identificación.");
  } catch (error) {
    setStatus(error.message);
  }
});
