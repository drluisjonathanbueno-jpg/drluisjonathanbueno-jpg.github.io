// DocuMed portatil: motor de "Informes de aseguradoras" que corre dentro del iPad (lo usa sw.js).
// Es la traduccion a JavaScript de lo que hace server.py en la Mac:
//   - leerDocx:      texto del Word de la nota (extract_docx_text), sin python-docx: se abre el .docx (un ZIP) aqui.
//   - leerNota:      lectura de la nota (parse_note y parse_single_note), con el rastro de que frase salio cada dato.
//   - llenarInforme: llenado del PDF de la aseguradora (generate_pdf y fill_pdf_fields) con pdf-lib en vez de PyMuPDF.
// Si cambia la lectura de la nota en server.py, hay que cambiarla tambien aqui: pruebas/informes_motor.test.js compara
// ambas lecturas con las mismas notas.
/* global PDFLib */
const InformesMotor = (() => {
  /* ---------- Utilidades ---------- */

  const espacios = (texto) => String(texto == null ? "" : texto).replace(/\s+/g, " ").trim();

  function identidad(valor) {
    return String(valor == null ? "" : valor).normalize("NFKD").replace(/[̀-ͯ]/g, "").toLowerCase()
      .replace(/[^a-z0-9]+/g, " ").trim();
  }

  // Letras de palabra como las entiende Python (\w con acentos); JavaScript solo reconoce las de ASCII.
  const W = "[A-Za-z0-9_\\u00C0-\\u00D6\\u00D8-\\u00F6\\u00F8-\\u024F]";
  const NW = "[^A-Za-z0-9_\\u00C0-\\u00D6\\u00D8-\\u00F6\\u00F8-\\u024F]";

  // (?i:...) de Python: cada letra acepta mayuscula y minuscula. Sin rangos dentro de corchetes.
  function ci(patron) {
    let salida = "";
    let enClase = false;
    for (let i = 0; i < patron.length; i += 1) {
      const c = patron[i];
      if (c === "\\") { salida += c + patron[i + 1]; i += 1; continue; }
      const mayus = c.toUpperCase();
      const minus = c.toLowerCase();
      const letra = mayus !== minus && mayus.length === 1;
      if (enClase) {
        if (c === "]") enClase = false;
        salida += letra ? minus + mayus : c;
        continue;
      }
      if (c === "[") { enClase = true; salida += c; continue; }
      salida += letra ? `[${minus}${mayus}]` : c;
    }
    return salida;
  }

  const banderas = (python) => python; // "i", "is", "" ... ya en formato JavaScript

  /* ---------- Rastro: de que parte de la nota salio cada dato ---------- */

  let rastro = null;

  function marcar(texto, inicio, fin) {
    rastro = [espacios(texto.slice(inicio, fin)), {
      before: texto.slice(Math.max(0, inicio - 70), inicio),
      match: texto.slice(inicio, fin).slice(0, 240),
      after: fin - inicio <= 240 ? texto.slice(fin, fin + 45) : "",
    }];
  }

  // Como TracedValues: poner() recuerda el origen; asignar() (dict.update / dict.__setitem__) no.
  class Valores {
    constructor() { this.v = {}; this.sources = {}; this.consultation = null; }
    get(clave) { return this.v[clave]; }
    poner(clave, valor) {
      this.v[clave] = valor;
      const ultimo = rastro;
      rastro = null;
      if (!valor) return;
      if (ultimo && ultimo[0] === valor) { this.sources[clave] = ultimo[1]; return; }
      for (const [otro, origen] of Object.entries(this.sources)) {
        if (otro !== clave && this.v[otro] === valor) { this.sources[clave] = origen; return; }
      }
    }
    asignar(datos) { Object.assign(this.v, datos); }
  }

  function primero(patron, texto, flags = "i") {
    const m = new RegExp(patron, banderas(flags) + "d").exec(texto);
    if (!m) return "";
    for (let i = 1; i < m.length; i += 1) {
      if (m[i]) {
        marcar(texto, m.indices[i][0], m.indices[i][1]);
        return espacios(m[i]);
      }
    }
    return "";
  }

  function entre(texto, inicio, finales) {
    const m = new RegExp(inicio, "is").exec(texto);
    if (!m) return "";
    const desde = m.index + m[0].length;
    const cola = texto.slice(desde);
    const posiciones = [];
    for (const patron of finales) {
      const f = new RegExp(patron, "is").exec(cola);
      if (f) posiciones.push(f.index);
    }
    const alto = posiciones.length ? Math.min(...posiciones) : cola.length;
    marcar(texto, desde, desde + alto);
    return espacios(cola.slice(0, alto));
  }

  /* ---------- Nombres y fechas ---------- */

  function partirNombre(completo) {
    const n = espacios(completo).split(" ").filter(Boolean);
    if (n.length >= 4) return { patient_first_names: n.slice(0, -2).join(" "), patient_last_name_father: n[n.length - 2], patient_last_name_mother: n[n.length - 1] };
    if (n.length === 3) return { patient_first_names: n[0], patient_last_name_father: n[1], patient_last_name_mother: n[2] };
    return { patient_first_names: completo, patient_last_name_father: "", patient_last_name_mother: "" };
  }

  function partirMedico(completo) {
    const n = espacios(completo).replaceAll("Dr ", "").replaceAll("Dra ", "").split(" ").filter(Boolean);
    if (n.length >= 4) return { doctor_first_names: n.slice(0, -2).join(" "), doctor_last_name_father: n[n.length - 2], doctor_last_name_mother: n[n.length - 1] };
    return { doctor_first_names: espacios(completo) };
  }

  const MESES = { enero: 1, febrero: 2, marzo: 3, abril: 4, mayo: 5, junio: 6, julio: 7, agosto: 8, septiembre: 9,
    setiembre: 9, octubre: 10, noviembre: 11, diciembre: 12 };
  const NOMBRES_MES = Object.keys(MESES).join("|");
  const dos = (n) => String(Number(n)).padStart(2, "0");

  function hoy() {
    const d = new Date();
    return new Date(d.getFullYear(), d.getMonth(), d.getDate());
  }

  function fechaValida(anio, mes, dia) {
    const d = new Date(anio, mes - 1, dia);
    return d.getFullYear() === anio && d.getMonth() === mes - 1 && d.getDate() === dia ? d : null;
  }

  function partesDeFecha(valor) {
    const texto = espacios(valor).toLowerCase();
    let m = /(\d{1,2})\s*[/.-]\s*(\d{1,2})\s*[/.-]\s*(\d{4}|\d{2})\b/.exec(texto);
    if (m) {
      let anio = m[3];
      if (anio.length === 2) anio = String((Number(anio) <= new Date().getFullYear() % 100 ? 2000 : 1900) + Number(anio));
      return [dos(m[1]), dos(m[2]), anio];
    }
    m = new RegExp(`(?:(\\d{1,2})\\s+de\\s+)?(${NOMBRES_MES})\\s*(?:de|del)?\\s*(\\d{4})`).exec(texto);
    if (m) return [m[1] ? dos(m[1]) : "", dos(MESES[m[2]]), m[3]];
    m = /\b(\d{1,2})\s*[/.-]\s*(\d{4})\b/.exec(texto);
    if (m) return ["", dos(m[1]), m[2]];
    return ["", "", ""];
  }

  function formatoFecha([dia, mes, anio], formato) {
    if (!(dia && mes && anio)) return null;
    return formato.replace("dd", dia).replace("mm", mes).replace("yyyy", anio).replace("yy", anio.slice(-2));
  }

  function fechaPlausible(valor) {
    const numeros = (valor.match(/\d+/g) || []).map(Number);
    if (!numeros.length) return false;
    const ultimo = numeros[numeros.length - 1];
    const anio = ultimo >= 100 ? ultimo : 2000 + ultimo;
    if (anio < 1900 || anio > 2100) return false;
    if (/[a-z]/i.test(valor)) return true;
    const dm = numeros.slice(0, -1);
    if (dm.length === 1) return dm[0] >= 1 && dm[0] <= 12;
    return dm[1] >= 1 && dm[1] <= 12 && dm[0] >= 1 && dm[0] <= 31;
  }

  /* ---------- Secciones de la nota ---------- */

  const RHP_INICIO = `RHP\\b|${ci("reporte\\s+(?:de\\s+)?(?:histo)?patol[oó]g(?:ic[oa]|[ií]a)")}|${ci("histopatolog[ií]a")}`;
  const ESTUDIO_INICIO = new RegExp(`^${NW}*(?:${ci("laboratorios?")}|${ci("labs?")}\\b`
    + `|(?:(?:${ci("uro")}|${ci("angio")})[ -]?)?TAC\\b|${ci("tomograf[ií]a")}`
    + `|${RHP_INICIO}`
    + `|IRM\\b|RMN?\\b|${ci("resonancia")}`
    + `|${ci("marcador(?:es)?\\s+tumoral(?:es)?")}`
    + `|IHQ\\b|${ci("inmunohistoqu[ií]mica")})`);
  const RHP_RENGLON = new RegExp(`^${NW}*(?:${RHP_INICIO})`);

  function estudios(texto) {
    const lista = [];
    for (let parrafo of texto.split("\n")) {
      parrafo = espacios(parrafo);
      if (!ESTUDIO_INICIO.test(parrafo)) continue;
      parrafo = parrafo.split(/\s+AyP\./)[0];
      lista.push(/[.;]$/.test(parrafo) ? parrafo : parrafo + ".");
    }
    return lista.join(" ");
  }

  const SIGUIENTE_NOTA = "\\bNombre:\\s";
  const SECCION = new RegExp(`^${NW}*(?:AHF|APP|APNP|Antecedentes\\b|Padecimiento\\b|EF|Exploraci[oó]n\\b|Somatometr[ií]a|Paracl[ií]nicos\\b`
    + "|AyP|An[aá]lisis\\b|Plan|Se\\s+indica|Se\\s+programa|Dr\\.?\\s)", "i");
  const EF_INICIO = "\\bEF\\.|\\bExploraci[oó]n\\s+F[ií]sica\\s*:";
  const ANALISIS_INICIO = "\\bAn[aá]lisis(?:\\s+del\\s+caso)?\\s*:";
  const PLAN_INICIO = "\\bPlan(?:\\s+de\\s+(?:manejo|tratamiento))?\\s*:";

  function resumenYSecuencia(texto) {
    const renglones = texto.split("\n").map(espacios).filter(Boolean);
    const inicio = renglones.findIndex((r) => /^Paciente\s+(?:masculino|femenino|de\s+\d)/i.test(r));
    if (inicio < 0) return ["", ""];
    const secuencia = [];
    for (const r of renglones.slice(inicio + 1)) {
      if (SECCION.test(r) || (ESTUDIO_INICIO.test(r) && !/^RHP\b/.test(r))) break;
      secuencia.push(r.replace(/^[-•* ]+/, ""));
      if (secuencia.length === 12) break;
    }
    return [renglones[inicio], secuencia.join("\n")];
  }

  const ETAPA = `\\b((?:${ci("EC")}|${ci("Etapa")}(?:\\s+${ci("Cl[ií]nica")})?)\\s*(?:IV|I{1,3})[ABC]?\\d?)\\b`;
  const TNM = "\\(?\\b((?:[cpy]{0,2})T(?:[0-4][a-d]?|is|x)\\s*,?\\s*(?:[cp]?)N(?:[0-3][a-c]?|x)\\s*,?\\s*(?:[cp]?)M(?:[01][a-c]?|x|O))\\b";
  const escapar = (t) => t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

  function etapaDe(...textos) {
    const junto = textos.map((t) => t || "").join(" ");
    const clinica = primero(ETAPA, junto, "");
    const tnm = primero(TNM, junto, "i");
    return espacios([clinica, tnm ? `(${tnm})` : ""].filter(Boolean).join(" "));
  }

  function etapaEnDocumento(plano) {
    const m = new RegExp(ETAPA, "d").exec(plano);
    if (!m) return "";
    marcar(plano, m.indices[1][0], m.indices[1][1]);
    const tnm = new RegExp(escapar(m[1]) + "\\s*" + TNM, "i").exec(plano);
    return espacios(tnm ? `${m[1]} (${tnm[1]})` : m[1]);
  }

  function alergias(antecedentes) {
    if (new RegExp(`nieg${W}*[^.]*al[eé]rgi`, "i").test(antecedentes || "")) return "Negadas";
    return primero(`al[eé]rgi${W}*\\s*(?:a|al|:)\\s*([^.;]+)`, antecedentes || "");
  }

  function fechaProgramada(plano) {
    const hallada = primero(
      `Se\\s+programa${W}*\\s+(?:(?:para|el|la|su|d[ií]a|inicio|de|del|tratamiento|quimioterapia|QT|ciclo|\\d{1,2}[°º]?`
      + "|siguiente|pr[oó]ximo|ingreso|aplicaci[oó]n)\\s+){0,6}"
      + "(\\d{1,2}\\s*[/.\\-]\\s*\\d{1,2}\\s*[/.\\-]\\s*\\d{2,4}"
      + "|\\d{1,2}\\s+de\\s+[A-Za-zñ]+\\s+(?:de|del)\\s+\\d{4})",
      plano,
    );
    const [dia, mes, anio] = partesDeFecha(hallada);
    if (!(dia && mes && anio)) return "";
    const fecha = fechaValida(Number(anio), Number(mes), Number(dia));
    if (!fecha) return "";
    return fecha >= hoy() ? `${dia}/${mes}/${anio}` : "";
  }

  function fechaRhp(texto) {
    const fecha = new RegExp(`\\b(\\d{1,2}\\s*[/.\\-]\\s*\\d{1,2}\\s*[/.\\-]\\s*(?:\\d{4}|\\d{2})`
      + `|(?:\\d{1,2}\\s+de\\s+)?(?:${NOMBRES_MES})\\s*(?:de|del)?\\s*\\d{4}`
      + "|\\d{1,2}\\s*[/\\-]\\s*\\d{4})\\b", "gi");
    for (let parrafo of texto.split("\n")) {
      parrafo = espacios(parrafo);
      if (!RHP_RENGLON.test(parrafo)) continue;
      for (const m of parrafo.matchAll(fecha)) if (fechaPlausible(m[1])) return espacios(m[1]);
    }
    return "";
  }

  /* ---------- Nota modelo ("Nota DocuMed") ---------- */

  const MARCA_MODELO = "Nota DocuMed";
  const MODELO = [
    ["consultation_date", "Lugar y fecha", "Identificación"], ["patient_full_name", "Nombre", "Identificación"],
    ["patient_birth_date", "Fecha de nacimiento", "Identificación"], ["patient_age", "Edad", "Identificación"],
    ["patient_sex", "Sexo", "Identificación"], ["patient_occupation", "Ocupación", "Identificación"],
    ["policy_number", "Póliza", "Identificación"], ["diagnosis", "Diagnóstico", "Diagnóstico"],
    ["diagnosis_cie10", "CIE-10", "Diagnóstico"], ["stage", "Etapa", "Diagnóstico"],
    ["diagnosis_date", "Fecha de diagnóstico", "Diagnóstico"], ["condition_start_date", "Inicio del padecimiento", "Diagnóstico"],
    ["allergies", "Alergias", "Antecedentes"], ["pathological_history", "APP", "Antecedentes"],
    ["non_pathological_history", "APNP", "Antecedentes"], ["gyneco_obstetric_history", "AGO", "Antecedentes"],
    ["origin_condition", "Padecimiento actual", "Padecimiento"], ["patient_weight", "Peso", "Exploración"],
    ["patient_height", "Talla", "Exploración"], ["ecog", "ECOG", "Exploración"], ["blood_pressure", "TA", "Exploración"],
    ["pulse", "FC", "Exploración"], ["respiration", "FR", "Exploración"], ["temperature", "Temperatura", "Exploración"],
    ["physical_exam", "Exploración física", "Exploración"], ["studies", "Estudios", "Estudios y resumen"],
    ["clinical_summary", "Resumen clínico", "Estudios y resumen"], ["treatment_sequence", "Secuencia de tratamiento", "Estudios y resumen"],
    ["treatment", "Plan de tratamiento", "Plan"], ["treatment_start_date", "Inicio de tratamiento", "Plan"],
    ["treatment_schedule_date", "Fecha de programación", "Plan"], ["hospital_name", "Hospital", "Plan"],
    ["stay_type", "Tipo de estancia", "Plan"], ["complications_detail", "Complicaciones", "Estado actual"],
    ["patient_current_state", "Estado actual", "Estado actual"], ["final_prognosis", "Pronóstico", "Estado actual"],
    ["additional_info", "Información adicional", "Estado actual"],
  ];
  const MODELO_LISTAS = new Set(["studies", "treatment_sequence"]);

  function camposDelModelo(texto) {
    const etiquetas = Object.fromEntries(MODELO.map(([clave, etiqueta]) => [identidad(etiqueta), clave]));
    const secciones = new Set(MODELO.map(([, , seccion]) => identidad(seccion)));
    const hallados = {};
    let actual = null;
    for (const crudo of texto.split(/\r\n|[\n\r\x0b\x0c\x1c-\x1e\x85\u2028\u2029]/)) {
      const renglon = espacios(crudo.replace(/\[[^\]]*\]/g, " "));
      if (!renglon || secciones.has(identidad(renglon)) || renglon.toLowerCase().includes(MARCA_MODELO.toLowerCase())) continue;
      const corte = renglon.indexOf(":");
      const clave = corte >= 0 ? etiquetas[identidad(renglon.slice(0, corte))] : null;
      if (clave) {
        actual = clave;
        hallados[clave] = renglon.slice(corte + 1).trim();
      } else if (actual) {
        hallados[actual] = (hallados[actual] + (MODELO_LISTAS.has(actual) ? "\n" : " ") + renglon).trim();
      }
    }
    return hallados;
  }

  function aplicarModelo(valores, texto) {
    const campos = camposDelModelo(texto);
    for (const [clave] of MODELO) {
      rastro = null;
      valores.poner(clave, campos[clave] || "");
    }
    if (valores.get("patient_full_name")) valores.asignar(partirNombre(valores.get("patient_full_name")));
    const fecha = primero("\\ba\\s+([0-9]{1,2}\\s+de\\s+[A-Za-zÁÉÍÓÚÜÑáéíóúüñ]+\\s+del?\\s+[0-9]{4})", valores.get("consultation_date") || "");
    valores.poner("consultation_date", fecha || valores.get("consultation_date") || "");
    for (const clave of ["patient_weight", "patient_height", "patient_age", "pulse", "respiration", "temperature"]) {
      valores.poner(clave, primero("([0-9]+(?:\\.[0-9]+)?)", valores.get(clave) || ""));
    }
    valores.poner("symptoms", valores.get("origin_condition") || "");
    valores.poner("comorbidities", valores.get("pathological_history") || "");
    valores.poner("tnm_stage", valores.get("stage") || "");
    valores.poner("current_status", espacios([
      valores.get("ecog") ? `ECOG ${valores.get("ecog")}` : "", valores.get("physical_exam") || "", valores.get("patient_current_state") || "",
    ].filter(Boolean).join(" ")));
    if (valores.get("complications_detail")) {
      valores.poner("complications", /^\s*(ningun|no\b|sin\b|negad)/i.test(valores.get("complications_detail")) ? "No" : "Sí");
    }
  }

  /* ---------- Lectura de una consulta (parse_single_note) ---------- */

  function leerConsulta(texto) {
    const plano = espacios(texto);
    const v = new Valores();
    rastro = null;

    const nombre = primero("Nombre:\\s*([A-Za-zÁÉÍÓÚÜÑáéíóúüñ .'-]+?)\\s+Diagn[oó]stico\\s*:", plano);
    if (nombre) {
      v.poner("patient_full_name", nombre);
      v.asignar(partirNombre(nombre));
    }
    v.poner("diagnosis", primero("^\\W*Diagn[oó]stico\\s*:\\s*(.+?)\\s*(?:(?:\\bF\\s*echa|\\bF\\.?\\s*Nac|\\bF\\.\\s?N\\.|\\s\\|\\s).*)?$", texto, "im"));
    if (!v.get("diagnosis")) v.poner("diagnosis", primero("diagnostico de\\s+(.+?)(?:\\.| Diagnostico| RHP| AHF)", plano));

    v.poner("patient_birth_date", primero("\\b(?:F(?:\\s*echa|\\.)?\\s*(?:de\\s+)?Nac(?:\\s*imiento|\\.)?|F\\.?\\s?N\\.?)\\s*:?\\s*(\\d[0-9 /.\\-]*\\d)", plano));
    v.poner("patient_age", primero("Paciente masculino de\\s+(\\d+)\\s+años", plano));
    if (!v.get("patient_age")) v.poner("patient_age", primero("Paciente femenino de\\s+(\\d+)\\s+años", plano));
    v.poner("patient_sex", /\bmasculino\b/i.test(plano) ? "Masculino" : "");
    if (!v.get("patient_sex") && /\bfemenino\b/i.test(plano)) v.poner("patient_sex", "Femenino");

    v.poner("patient_weight", primero("Peso\\s*:?\\s*([0-9.]+)", plano));
    v.poner("patient_height", primero("Talla\\s*:?\\s*([0-9.]+)", plano));
    v.poner("ecog", primero("ECOG\\s*([0-4])", plano));
    v.poner("blood_pressure", primero("\\bTA\\s*:?\\s*(\\d{2,3}\\s*/\\s*\\d{2,3})", plano, ""));
    v.poner("pulse", primero("\\bFC\\s*:?\\s*(\\d{2,3})\\b", plano, ""));
    v.poner("respiration", primero("\\bFR\\s*:?\\s*(\\d{1,2})\\b", plano, ""));
    v.poner("temperature", primero("\\bTemp(?:eratura)?\\.?\\s*:?\\s*(\\d{2}(?:\\.\\d)?)", plano));
    v.poner("consultation_date", primero(
      "(?:León,\\s*Guanajuato\\s*a|Fecha\\s+y\\s+Hora\\s*:?)\\s*([0-9]{1,2}\\s+de\\s+[A-Za-zÁÉÍÓÚÜÑáéíóúüñ]+\\s+del?\\s+[0-9]{4})", plano,
    ));
    v.poner("diagnosis_date", fechaRhp(texto) || primero("Fecha de Diagn[oó]stico\\s*:?\\s*([0-9/ -]+)", plano));
    v.poner("condition_start_date", primero("Inicia en\\s+([A-Za-zÁÉÍÓÚÜÑáéíóúüñ]+\\s*(?:del\\s*)?[0-9]{4})", plano));

    v.poner("pathological_history", entre(plano, "APP\\.", ["Padecimiento\\b", "\\bEF\\.", "\\bO\\.\\s", "\\bECOG\\b", "Exploraci[oó]n", "Laboratorio", "AyP\\.", SIGUIENTE_NOTA]));
    v.poner("origin_condition", primero(`Padecimiento\\s+(?:Actual|oncol[oó]gico)\\s*:\\s*(.+?)\\s+(?:${EF_INICIO})`, plano, "is"));
    v.poner("symptoms", v.get("origin_condition"));
    const finExploracion = ["Laboratorio", "Marcador tumoral", "URO TAC", "Paracl[ií]nicos", "AyP\\.", ANALISIS_INICIO, PLAN_INICIO, SIGUIENTE_NOTA];
    const exploracion = entre(plano, EF_INICIO, finExploracion);
    let analisis;
    let plan;
    if (/AyP\./.test(plano)) {
      analisis = plan = entre(plano, "AyP\\.", ["Dr\\s", SIGUIENTE_NOTA]);
    } else {
      analisis = entre(plano, ANALISIS_INICIO, [PLAN_INICIO, "Dr\\s", SIGUIENTE_NOTA]);
      plan = entre(plano, PLAN_INICIO, ["Dr\\s", SIGUIENTE_NOTA]) || analisis;
    }
    v.poner("current_status", espacios([
      v.get("ecog") && !/^ECOG\b/.test(exploracion) ? `ECOG ${v.get("ecog")}` : "", exploracion, analisis,
    ].filter(Boolean).join(" ")));
    v.poner("physical_exam", exploracion);
    v.poner("treatment", plan);
    v.poner("studies", estudios(texto));
    v.poner("treatment_schedule_date", fechaProgramada(plano));
    if (v.get("treatment_schedule_date") && /Se\s+programa[A-Za-z0-9_À-ɏ]*\s+(?:el\s+|su\s+)?inicio/i.test(plano)) {
      v.poner("treatment_start_date", v.get("treatment_schedule_date"));
    }
    const [resumen, secuencia] = resumenYSecuencia(texto);
    v.poner("clinical_summary", resumen);
    v.poner("treatment_sequence", secuencia);
    v.poner("stage", etapaDe(v.get("diagnosis"), v.get("clinical_summary"), v.get("treatment_sequence")) || etapaEnDocumento(plano));
    v.poner("allergies", alergias(v.get("pathological_history")));
    v.poner("comorbidities", v.get("pathological_history") || "");
    v.poner("final_prognosis", "");
    v.poner("hospital_history", "No documentada en la nota; confirmar con el paciente.");

    const medico = primero("(Dr\\s+[A-Za-zÁÉÍÓÚÜÑáéíóúüñ ]+?)\\s*\\|?\\s*Oncólogo", plano);
    if (medico) {
      v.poner("doctor_full_name", espacios(medico.replaceAll("Dr ", "")));
      v.asignar(partirMedico(v.get("doctor_full_name")));
    }
    v.poner("doctor_specialty", plano.includes("Oncólogo") ? "Oncología Médica" : "");
    v.poner("doctor_license", primero("CP\\s*([0-9]+)", plano));
    v.poner("document_date", v.get("consultation_date") || "");

    if (texto.toLowerCase().includes(MARCA_MODELO.toLowerCase())) {
      aplicarModelo(v, texto);
      v.poner("document_date", v.get("consultation_date") || "");
    }

    const hallados = new Valores();
    for (const [clave, valor] of Object.entries(v.v)) if (valor) hallados.v[clave] = valor;
    for (const [clave, origen] of Object.entries(v.sources)) if (clave in hallados.v) hallados.sources[clave] = origen;
    return hallados;
  }

  /* ---------- Varias consultas en un documento (parse_note) ---------- */

  const VITALES = ["blood_pressure", "pulse", "respiration", "temperature"];
  const RECIENTES = ["patient_weight", "ecog", "physical_exam", "current_status", "treatment", "treatment_schedule_date"];
  const DIAS_PESO_ECOG = 45;
  const NO_HEREDADOS = ["document_date"];

  function consultas(texto) {
    const inicios = [...texto.matchAll(/^\W*Nombre\s*:/gm)].map((m) => m.index);
    if (inicios.length < 2) return [texto];
    inicios[0] = 0;
    return inicios.map((inicio, i) => texto.slice(inicio, i + 1 < inicios.length ? inicios[i + 1] : texto.length));
  }

  function diaDeConsulta(valores) {
    const m = /^(\d{1,2})\s+de\s+([A-Za-z0-9_À-ɏ]+)\s+del?\s+(\d{4})/i.exec(valores.get("consultation_date") || "");
    if (!m) return null;
    const mes = MESES[m[2].normalize("NFKD").replace(/[^\x00-\x7f]/g, "").toLowerCase()];
    return mes ? fechaValida(Number(m[3]), mes, Number(m[1])) : null;
  }

  const diasEntre = (a, b) => Math.round((a - b) / 86400000);

  function leerNota(texto) {
    const partes = consultas(texto);
    if (partes.length === 1 || texto.toLowerCase().includes(MARCA_MODELO.toLowerCase())) {
      const unica = leerConsulta(texto);
      return { values: unica.v, sources: unica.sources, consultation: null };
    }
    const leidas = partes.map(leerConsulta);
    const orden = leidas.map((_, i) => i).reverse();
    const valores = leidas[orden[0]];
    let dia = diaDeConsulta(valores);
    if (!valores.get("consultation_date")) {
      const fuente = orden.slice(1).map((i) => leidas[i]).find((p) => p.get("consultation_date"));
      dia = fuente ? diaDeConsulta(fuente) : null;
    }
    const vigente = (campo, fuente) => {
      if (VITALES.includes(campo)) {
        const otro = diaDeConsulta(fuente);
        return dia !== null && otro !== null && otro.getTime() === dia.getTime();
      }
      if (RECIENTES.includes(campo)) {
        const otro = diaDeConsulta(fuente);
        if (dia === null || otro === null) return false;
        const d = diasEntre(dia, otro);
        return d >= 0 && d <= DIAS_PESO_ECOG;
      }
      return true;
    };
    const heredados = [];
    const campos = [];
    for (const p of leidas) for (const campo of Object.keys(p.v)) if (!campos.includes(campo)) campos.push(campo);
    for (const campo of campos) {
      if (valores.get(campo) || NO_HEREDADOS.includes(campo)) continue;
      const fuente = orden.slice(1).map((i) => leidas[i]).find((p) => p.get(campo) && vigente(campo, p));
      if (!fuente) continue;
      valores.v[campo] = fuente.get(campo);
      heredados.push(campo);
      const origen = { ...(fuente.sources[campo] || { before: "", match: "", after: "" }) };
      origen.consultation = fuente.get("consultation_date") || "";
      valores.sources[campo] = origen;
    }
    if (valores.get("consultation_date") && !valores.get("document_date")) valores.v.document_date = valores.get("consultation_date");
    return {
      values: valores.v,
      sources: valores.sources,
      consultation: { date: valores.get("consultation_date") || "", position: orden[0] + 1, total: leidas.length, inherited: heredados },
    };
  }

  /* ---------- Word (.docx) sin python-docx ---------- */

  // Descompresion "deflate" escrita aqui mismo: no depende de que el navegador del iPad traiga DecompressionStream.
  function inflarJs(entrada) {
    let pos = 0;
    let bits = 0;
    let cuenta = 0;
    let salida = new Uint8Array(Math.max(1024, entrada.length * 4));
    let largo = 0;
    const asegurar = (n) => {
      if (largo + n <= salida.length) return;
      const mayor = new Uint8Array(Math.max(salida.length * 2, largo + n));
      mayor.set(salida.subarray(0, largo));
      salida = mayor;
    };
    const bit = (n) => {
      while (cuenta < n) {
        if (pos >= entrada.length) throw new Error("el Word está incompleto o dañado");
        bits |= entrada[pos++] << cuenta;
        cuenta += 8;
      }
      const v = bits & ((1 << n) - 1);
      bits >>>= n;
      cuenta -= n;
      return v;
    };
    const tabla = (longitudes) => {
      const cuantos = new Uint16Array(16);
      for (const l of longitudes) cuantos[l] += 1;
      cuantos[0] = 0;
      const desde = new Uint16Array(16);
      for (let i = 1; i < 16; i += 1) desde[i] = desde[i - 1] + cuantos[i - 1];
      const simbolos = new Uint16Array(longitudes.length);
      longitudes.forEach((l, s) => { if (l) simbolos[desde[l]++] = s; });
      return { cuantos, simbolos };
    };
    const decodificar = ({ cuantos, simbolos }) => {
      let codigo = 0;
      let primero = 0;
      let indice = 0;
      for (let l = 1; l < 16; l += 1) {
        codigo |= bit(1);
        const n = cuantos[l];
        if (codigo - n < primero) return simbolos[indice + (codigo - primero)];
        indice += n;
        primero += n;
        primero <<= 1;
        codigo <<= 1;
      }
      throw new Error("el Word está dañado");
    };
    const BASE_LARGO = [3, 4, 5, 6, 7, 8, 9, 10, 11, 13, 15, 17, 19, 23, 27, 31, 35, 43, 51, 59, 67, 83, 99, 115, 131, 163, 195, 227, 258];
    const EXTRA_LARGO = [0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 2, 2, 2, 2, 3, 3, 3, 3, 4, 4, 4, 4, 5, 5, 5, 5, 0];
    const BASE_DIST = [1, 2, 3, 4, 5, 7, 9, 13, 17, 25, 33, 49, 65, 97, 129, 193, 257, 385, 513, 769, 1025, 1537, 2049, 3073, 4097, 6145, 8193, 12289, 16385, 24577];
    const EXTRA_DIST = [0, 0, 0, 0, 1, 1, 2, 2, 3, 3, 4, 4, 5, 5, 6, 6, 7, 7, 8, 8, 9, 9, 10, 10, 11, 11, 12, 12, 13, 13];
    const ORDEN = [16, 17, 18, 0, 8, 7, 9, 6, 10, 5, 11, 4, 12, 3, 13, 2, 14, 1, 15];
    let fijas = null;
    let ultimo = 0;
    while (!ultimo) {
      ultimo = bit(1);
      const tipo = bit(2);
      if (tipo === 0) {
        bits = 0;
        cuenta = 0;
        const n = entrada[pos] | (entrada[pos + 1] << 8);
        pos += 4;
        asegurar(n);
        salida.set(entrada.subarray(pos, pos + n), largo);
        largo += n;
        pos += n;
        continue;
      }
      let literales;
      let distancias;
      if (tipo === 1) {
        if (!fijas) {
          const l = new Array(288).fill(8, 0, 144).fill(9, 144, 256).fill(7, 256, 280).fill(8, 280, 288);
          fijas = [tabla(l), tabla(new Array(30).fill(5))];
        }
        [literales, distancias] = fijas;
      } else if (tipo === 2) {
        const hlit = bit(5) + 257;
        const hdist = bit(5) + 1;
        const hclen = bit(4) + 4;
        const largosCodigo = new Array(19).fill(0);
        for (let i = 0; i < hclen; i += 1) largosCodigo[ORDEN[i]] = bit(3);
        const tablaCodigo = tabla(largosCodigo);
        const largos = [];
        while (largos.length < hlit + hdist) {
          const s = decodificar(tablaCodigo);
          if (s < 16) largos.push(s);
          else if (s === 16) { const previo = largos[largos.length - 1]; for (let r = bit(2) + 3; r > 0; r -= 1) largos.push(previo); }
          else if (s === 17) for (let r = bit(3) + 3; r > 0; r -= 1) largos.push(0);
          else for (let r = bit(7) + 11; r > 0; r -= 1) largos.push(0);
        }
        literales = tabla(largos.slice(0, hlit));
        distancias = tabla(largos.slice(hlit));
      } else {
        throw new Error("el Word está dañado");
      }
      for (;;) {
        const s = decodificar(literales);
        if (s < 256) { asegurar(1); salida[largo++] = s; continue; }
        if (s === 256) break;
        const i = s - 257;
        const n = BASE_LARGO[i] + bit(EXTRA_LARGO[i]);
        const d = decodificar(distancias);
        const atras = BASE_DIST[d] + bit(EXTRA_DIST[d]);
        asegurar(n);
        for (let k = 0; k < n; k += 1, largo += 1) salida[largo] = salida[largo - atras];
      }
    }
    return salida.slice(0, largo);
  }

  async function inflar(bytes) {
    try {
      return inflarJs(bytes);
    } catch (error) {
      if (typeof DecompressionStream === "undefined") throw error;
      const flujo = new Blob([bytes]).stream().pipeThrough(new DecompressionStream("deflate-raw"));
      return new Uint8Array(await new Response(flujo).arrayBuffer());
    }
  }

  // Lee un archivo de dentro de un ZIP (el .docx es un ZIP).
  async function archivoDelZip(bytes, buscado) {
    const vista = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    let fin = -1;
    for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 65557); i -= 1) {
      if (vista.getUint32(i, true) === 0x06054b50) { fin = i; break; }
    }
    if (fin < 0) throw new Error("La nota no es un archivo de Word (.docx) válido.");
    const total = vista.getUint16(fin + 10, true);
    let p = vista.getUint32(fin + 16, true);
    const decodificar = new TextDecoder();
    for (let n = 0; n < total; n += 1) {
      if (vista.getUint32(p, true) !== 0x02014b50) break;
      const metodo = vista.getUint16(p + 10, true);
      const comprimido = vista.getUint32(p + 20, true);
      const largoNombre = vista.getUint16(p + 28, true);
      const largoExtra = vista.getUint16(p + 30, true);
      const largoComentario = vista.getUint16(p + 32, true);
      const local = vista.getUint32(p + 42, true);
      const nombre = decodificar.decode(bytes.subarray(p + 46, p + 46 + largoNombre));
      if (nombre === buscado) {
        const datosEn = local + 30 + vista.getUint16(local + 26, true) + vista.getUint16(local + 28, true);
        const datos = bytes.subarray(datosEn, datosEn + comprimido);
        if (metodo === 0) return datos;
        if (metodo === 8) return inflar(datos);
        throw new Error("El Word de la nota usa una compresión que el iPad no lee.");
      }
      p += 46 + largoNombre + largoExtra + largoComentario;
    }
    throw new Error("La nota no es un archivo de Word (.docx) válido.");
  }

  const ENTIDADES = { lt: "<", gt: ">", amp: "&", quot: "\"", apos: "'" };
  const desentidad = (t) => t.replace(/&(#x[0-9a-f]+|#\d+|\w+);/gi, (todo, e) => {
    if (e[0] === "#") return String.fromCodePoint(e[1] === "x" || e[1] === "X" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10));
    return ENTIDADES[e] ?? todo;
  });

  // Arbol minimo del XML: { n: nombre, a: atributos, h: hijos (nodos o texto) }.
  function arbolXml(xml) {
    const raiz = { n: "#raiz", a: {}, h: [] };
    const pila = [raiz];
    const marca = /<!\[CDATA\[([\s\S]*?)\]\]>|<!--[\s\S]*?-->|<\?[\s\S]*?\?>|<!DOCTYPE[^>]*>|<(\/?)([^\s/>]+)((?:\s+[^\s=]+\s*=\s*(?:"[^"]*"|'[^']*'))*)\s*(\/?)>|([^<]+)/g;
    let m;
    while ((m = marca.exec(xml))) {
      const actual = pila[pila.length - 1];
      if (m[1] !== undefined) { actual.h.push(m[1]); continue; }
      if (m[6] !== undefined) { actual.h.push(desentidad(m[6])); continue; }
      if (!m[3]) continue; // comentario, declaracion
      if (m[2] === "/") { if (pila.length > 1) pila.pop(); continue; }
      const atributos = {};
      for (const a of (m[4] || "").matchAll(/([^\s=]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)) atributos[a[1]] = desentidad(a[2] ?? a[3]);
      const nodo = { n: m[3], a: atributos, h: [] };
      actual.h.push(nodo);
      if (!m[5]) pila.push(nodo);
    }
    return raiz;
  }

  const hijos = (nodo, nombre) => nodo.h.filter((h) => typeof h === "object" && h.n === nombre);
  const hijo = (nodo, nombre) => hijos(nodo, nombre)[0];
  const textoPlano = (nodo) => nodo.h.map((h) => (typeof h === "string" ? h : textoPlano(h))).join("");

  // Como python-docx: w:t, tabuladores, saltos de renglon; los saltos de pagina no cuentan.
  function textoDeCorrida(r) {
    let t = "";
    for (const e of r.h) {
      if (typeof e !== "object") continue;
      if (e.n === "w:t") t += textoPlano(e);
      else if (e.n === "w:tab" || e.n === "w:ptab") t += "\t";
      else if (e.n === "w:br") t += (e.a["w:type"] || "textWrapping") === "textWrapping" ? "\n" : "";
      else if (e.n === "w:cr") t += "\n";
      else if (e.n === "w:noBreakHyphen") t += "-";
    }
    return t;
  }

  function textoDeParrafo(p) {
    return p.h.filter((e) => typeof e === "object" && (e.n === "w:r" || e.n === "w:hyperlink"))
      .map((e) => (e.n === "w:r" ? textoDeCorrida(e) : hijos(e, "w:r").map(textoDeCorrida).join(""))).join("");
  }

  function renglonesDeTabla(tabla) {
    const renglones = [];
    let anterior = []; // por columna de la cuadricula: el texto de la celda que la ocupa
    for (const tr of hijos(tabla, "w:tr")) {
      const props = hijo(tr, "w:trPr");
      const antes = props && hijo(props, "w:gridBefore") ? Number(hijo(props, "w:gridBefore").a["w:val"] || 0) : 0;
      let columna = antes;
      const actual = [];
      const celdas = [];
      for (const tc of hijos(tr, "w:tc")) {
        const tcPr = hijo(tc, "w:tcPr");
        const span = tcPr && hijo(tcPr, "w:gridSpan") ? Number(hijo(tcPr, "w:gridSpan").a["w:val"] || 1) : 1;
        const vMerge = tcPr && hijo(tcPr, "w:vMerge");
        let texto;
        if (vMerge && (vMerge.a["w:val"] || "continue") === "continue") texto = anterior[columna] ?? "";
        else texto = hijos(tc, "w:p").map(textoDeParrafo).join("\n");
        for (let i = 0; i < span; i += 1) { celdas.push(texto); actual[columna + i] = texto; }
        columna += span;
      }
      anterior = actual;
      const unicas = [];
      for (const c of celdas) {
        const t = c.trim();
        if (t && (!unicas.length || unicas[unicas.length - 1] !== t)) unicas.push(t);
      }
      if (unicas.length) renglones.push(unicas.join(" | "));
    }
    return renglones;
  }

  async function leerDocx(bytes) {
    const xml = new TextDecoder().decode(await archivoDelZip(bytes, "word/document.xml"));
    const documento = hijo(arbolXml(xml), "w:document");
    const cuerpo = documento && hijo(documento, "w:body");
    if (!cuerpo) throw new Error("La nota no es un archivo de Word (.docx) válido.");
    const partes = [];
    for (const e of cuerpo.h) {
      if (typeof e !== "object") continue;
      if (e.n === "w:p") {
        const t = textoDeParrafo(e).trim();
        if (t) partes.push(t);
      } else if (e.n === "w:tbl") {
        partes.push(...renglonesDeTabla(e));
      }
    }
    return partes.join("\n").normalize("NFC");
  }

  /* ---------- Llenado del PDF (generate_pdf / fill_pdf_fields) ---------- */

  const MIN_LETRA = 5;

  // Helvetica de los PDF solo tiene letras de Europa occidental: lo demas se cambia por algo parecido.
  const CAMBIOS = { "≥": ">=", "≤": "<=", "→": "->", "←": "<-", "≈": "~", "✓": "v", "✔": "v", "−": "-", " ": " ", "\t": " ",
    "Ω": "Ohm", "α": "alfa", "β": "beta", "γ": "gamma", "δ": "delta", "κ": "kappa", "λ": "lambda", " ": " ", " ": " " };

  function preparador(fuente) {
    const tiene = new Set(fuente.getCharacterSet());
    const limpiar = (texto) => [...String(texto)].map((c) => {
      if (c === "\n") return c;
      if (tiene.has(c.codePointAt(0))) return c;
      if (CAMBIOS[c] !== undefined) return CAMBIOS[c];
      const sinAcento = c.normalize("NFKD").replace(/[̀-ͯ]/g, "");
      return sinAcento && [...sinAcento].every((x) => tiene.has(x.codePointAt(0))) ? sinAcento : "?";
    }).join("");
    // Mide como PyMuPDF en la Mac, para que el texto se acomode igual en los dos equipos: letra por letra, sin el
    // ajuste entre pares (kerning) de pdf-lib, con anchos en precision simple; las letras fuera de Latin-1 miden lo
    // que un espacio y, como hace PyMuPDF, una letra con acento "se come" la letra que le sigue al medir.
    const anchos = new Map();
    const anchoLetra = (c) => {
      if (!anchos.has(c)) {
        const cp = c.codePointAt(0);
        anchos.set(c, Math.fround((cp <= 0xff && tiene.has(cp) ? fuente.widthOfTextAtSize(c, 1000) : 278) / 1000));
      }
      return anchos.get(c);
    };
    const ancho = (texto, tam) => {
      const letras = [...String(texto).replace(/\n/g, " ")];
      let total = 0;
      for (let i = 0; i < letras.length;) {
        const c = letras[i];
        total = Math.fround(total + anchoLetra(c));
        const cp = c.codePointAt(0);
        i += cp < 0x80 ? 1 : cp < 0x800 ? 2 : cp < 0x10000 ? 3 : 4;
      }
      return total * tam;
    };
    return { limpiar, ancho };
  }

  // textwrap.wrap de Python: cuantos renglones ocupa el texto con "ancho" caracteres por renglon.
  function envolver(texto, ancho) {
    const trozos = [];
    for (const palabra of String(texto).split(/\s+/).filter(Boolean)) {
      const partes = palabra.split(/(?<=[A-Za-zÀ-ɏ]-)(?=[A-Za-zÀ-ɏ])/);
      partes.forEach((parte, i) => trozos.push({ t: parte, unir: i > 0 }));
    }
    const renglones = [];
    let actual = "";
    for (const { t, unir } of trozos) {
      let resto = t;
      const pegado = unir ? actual + resto : (actual ? `${actual} ${resto}` : resto);
      if (pegado.length <= ancho) { actual = pegado; continue; }
      if (actual) renglones.push(actual);
      actual = "";
      while (resto.length > ancho) { renglones.push(resto.slice(0, ancho)); resto = resto.slice(ancho); }
      actual = resto;
    }
    if (actual) renglones.push(actual);
    return renglones;
  }

  function usaCamposDelPdf(campo) {
    return Boolean(campo.pdf_field || campo.pdf_fields || campo.pdf_lines || campo.pdf_chars || campo.options);
  }

  const RESPUESTA_NEGATIVA = /^(no\b|neg|niega|ningun|sin\b|nada\b|ausente|0\b|-+$)/i;
  const esAfirmativo = (valor) => Boolean(espacios(valor)) && !RESPUESTA_NEGATIVA.test(espacios(valor));

  function destinos(plantilla, valores) {
    const salida = {};
    const avisos = [];
    for (const campo of plantilla.fields || []) {
      const valor = espacios(valores[campo.key] ?? "");
      if (!valor || !usaCamposDelPdf(campo)) continue;
      const etiqueta = campo.label || campo.key;
      // "check": casilla junto al dato que se marca cuando el dato es positivo (no "Negado", "No", "Ninguno").
      if (campo.check && esAfirmativo(valor)) salida[campo.check] = true;
      if (campo.type === "choice") {
        for (const elegido of campo.multiple ? valor.split(/\s*,\s*/) : [valor]) {
          const opcion = (campo.options || []).find((o) => o.value === elegido);
          if (opcion && opcion.state) continue; // boton redondo de un grupo: se marca despues
          if (opcion) salida[opcion.pdf_field] = true;
          else if (elegido) avisos.push(`${etiqueta}: "${elegido}" no es una opcion del formato`);
        }
      } else if (campo.type === "date") {
        const partes = partesDeFecha(valor);
        if (!partes.some(Boolean)) { avisos.push(`${etiqueta}: no se pudo leer la fecha "${valor}" (usa dd/mm/aaaa)`); continue; }
        if (campo.pdf_fields) {
          campo.pdf_fields.forEach((nombre, i) => { if (i < 3 && partes[i]) salida[nombre] = partes[i]; });
          continue;
        }
        const texto = formatoFecha(partes, campo.date_format || "dd/mm/yyyy");
        if (texto === null) avisos.push(`${etiqueta}: la fecha "${valor}" esta incompleta (usa dd/mm/aaaa)`);
        else if (campo.pdf_chars) campo.pdf_chars.forEach((nombre, i) => { if (i < texto.length) salida[nombre] = texto[i]; });
        else salida[campo.pdf_field] = texto;
      } else if (campo.pdf_field) {
        salida[campo.pdf_field] = valor;
      }
    }
    return [salida, avisos];
  }

  const TAMANOS = [12, 11, 10, 9, 8, 7, 6, 5];
  const INTERLINEA_FILAS = 1.15; // alto de cada renglon al dividir en filas un campo de una linea

  function letraQueCabe(medir, texto, rect, multirenglon) {
    return planDeLetra(medir, texto, rect, multirenglon, false)[0];
  }

  // fit_plan: [tamano, en varias filas]. Un campo de una linea, si es lo bastante alto, se divide en filas.
  function planDeLetra(medir, texto, rect, multirenglon, dividir = true) {
    const ancho = rect.width - 4;
    if (!multirenglon) {
      for (const tam of TAMANOS) {
        if ((tam * 1.2 <= rect.height || tam <= 6) && medir(texto, tam) <= ancho) return [tam, false];
      }
      if (dividir) {
        for (const tam of TAMANOS) {
          const filas = Math.floor(rect.height / (tam * INTERLINEA_FILAS));
          if (filas >= 2 && filasOcupadas(medir, texto, ancho, tam) <= filas) return [tam, true];
        }
      }
      return [null, false];
    }
    for (const tam of TAMANOS) {
      const caracteres = Math.max(1, Math.floor(ancho / (tam * 0.5)));
      if (envolver(texto, caracteres).length * tam * 1.2 <= rect.height - 2) return [tam, true];
    }
    return [null, true];
  }

  function filasOcupadas(medir, texto, ancho, tam) {
    let filas = 1;
    let renglon = "";
    for (const palabra of String(texto).split(/\s+/).filter(Boolean)) {
      const candidato = `${renglon} ${palabra}`.trim();
      if (renglon && medir(candidato, tam) > ancho) { filas += 1; renglon = palabra; } else renglon = candidato;
    }
    return filas;
  }

  // fitting_capacity: cuantos caracteres del principio caben (por palabras completas).
  function capacidad(texto, cabe) {
    const palabras = String(texto).split(/\s+/).filter(Boolean);
    let bajo = 0;
    let alto = palabras.length;
    while (bajo < alto) {
      const medio = Math.floor((bajo + alto + 1) / 2);
      if (cabe(palabras.slice(0, medio).join(" "))) bajo = medio; else alto = medio - 1;
    }
    return palabras.slice(0, bajo).join(" ").length;
  }

  const noCabe = (etiqueta, texto, cupo) =>
    `${etiqueta}: el texto no cabe completo, resumelo (caben ~${cupo} de ${texto.length} caracteres)`;

  function repartir(medir, texto, anchos, tam) {
    const renglones = [];
    const palabras = texto.split(" ").filter(Boolean);
    for (const ancho of anchos) {
      let renglon = "";
      while (palabras.length) {
        const candidato = `${renglon} ${palabras[0]}`.trim();
        if (medir(candidato, tam) > ancho - 4 && renglon) break;
        renglon = candidato;
        palabras.shift();
      }
      renglones.push(renglon);
    }
    return palabras.length ? null : renglones;
  }

  function destinosPorRenglon(medir, plantilla, valores, anchos) {
    const salida = {};
    const tamanos = {};
    const avisos = [];
    for (const campo of plantilla.fields || []) {
      const valor = espacios(valores[campo.key] ?? "");
      const filas = (campo.pdf_lines || []).filter((n) => n in anchos);
      if (!valor || !filas.length) continue;
      const anchosFila = filas.map((n) => anchos[n]);
      let renglones = null;
      let tam = 5;
      for (const t of [10, 9, 8, 7, 6, 5]) {
        renglones = repartir(medir, valor, anchosFila, t);
        if (renglones) { tam = t; break; }
      }
      if (!renglones) {
        tam = 5;
        renglones = repartir(medir, valor, [...anchosFila.slice(0, -1), 1e6], tam);
        const cupo = capacidad(valor, (parte) => repartir(medir, parte, anchosFila, 5) !== null);
        avisos.push(noCabe(campo.label || campo.key, valor, cupo));
      }
      filas.forEach((nombre, i) => {
        if (renglones[i]) { salida[nombre] = renglones[i]; tamanos[nombre] = tam; }
      });
    }
    return [salida, tamanos, avisos];
  }

  // Rectangulo de un widget con el origen arriba a la izquierda (como PyMuPDF).
  // PyMuPDF guarda las coordenadas en precision simple (float32): se redondean igual para que un texto que en la Mac
  // cabe justo tambien quepa aqui.
  function rectDe(widget, alto) {
    const r = widget.getRectangle();
    const f = Math.fround;
    const x0 = f(r.x);
    const x1 = f(r.x + r.width);
    const y0 = f(f(alto) - f(r.y + r.height));
    const y1 = f(f(alto) - f(r.y));
    return { x0, y0, width: x1 - x0, height: y1 - y0 };
  }

  function paginaDe(pdf, widget) {
    const ref = widget.P();
    const paginas = pdf.getPages();
    const i = ref ? paginas.findIndex((p) => p.ref === ref) : -1;
    return paginas[i >= 0 ? i : 0];
  }

  async function llenarInforme({ pdfBytes, plantilla, valores, firma, editable }) {
    const { PDFDocument, StandardFonts, PDFName, PDFTextField, PDFCheckBox, PDFRadioGroup, TextAlignment, rgb } = PDFLib;
    const pdf = await PDFDocument.load(pdfBytes, { ignoreEncryption: true, updateMetadata: false });
    const helv = await pdf.embedFont(StandardFonts.Helvetica);
    const { limpiar, ancho: medir } = preparador(helv);
    const formulario = pdf.getForm();
    const campos = formulario.getFields();
    const [metas, avisos] = destinos(plantilla, valores);
    const etiquetas = {};
    const maximos = {};
    for (const c of plantilla.fields || []) {
      if (c.pdf_field) etiquetas[c.pdf_field] = c.label || c.key;
      if (c.pdf_field && c.max_font_size) maximos[c.pdf_field] = c.max_font_size;
    }
    const rects = {};
    for (const campo of campos) {
      for (const w of campo.acroField.getWidgets()) rects[campo.getName()] = rectDe(w, paginaDe(pdf, w).getHeight());
    }
    const anchos = Object.fromEntries(Object.entries(rects).map(([n, r]) => [n, r.width]));
    const [porRenglon, tamRenglon, avisosRenglon] = destinosPorRenglon(medir, plantilla, valores, anchos);
    Object.assign(metas, porRenglon);
    avisos.push(...avisosRenglon);
    const nombresFecha = new Set((plantilla.fields || []).flatMap((c) => c.pdf_fields || []));
    let tamFecha = 6;
    const partesFecha = [...nombresFecha].filter((n) => n in metas && n in rects).map((n) => [String(metas[n]), rects[n]]);
    for (const t of [10, 9, 8, 7, 6]) {
      if (partesFecha.every(([texto, r]) => t * 1.2 <= r.height && medir(texto, t) <= r.width - 3)) { tamFecha = t; break; }
    }

    const letra = (campo, tam) => {
      try { campo.setFontSize(tam); } catch (_) { campo.acroField.setDefaultAppearance(`/Helv ${tam} Tf 0 g`); }
    };
    const hallados = new Set();
    for (const campo of campos) {
      const nombre = campo.getName();
      if (!(nombre in metas)) continue;
      const valor = metas[nombre];
      if (campo instanceof PDFCheckBox) {
        campo.check();
      } else if (campo instanceof PDFRadioGroup) {
        const opciones = campo.getOptions();
        if (opciones.length) campo.select(opciones[0]);
      } else if (campo instanceof PDFTextField) {
        let texto = limpiar(String(valor));
        const rect = rects[nombre];
        if (nombre in tamRenglon) letra(campo, tamRenglon[nombre]);
        else if (nombresFecha.has(nombre)) letra(campo, tamFecha);
        else if (nombre in etiquetas) {
          const multi = campo.isMultiline();
          const [tam, filas] = planDeLetra(medir, String(valor), rect, multi);
          if (tam === null) {
            const cupo = capacidad(espacios(valor), (parte) => planDeLetra(medir, parte, rect, multi)[0] !== null);
            avisos.push(noCabe(etiquetas[nombre], espacios(valor), cupo));
          } else if (filas && !multi) {
            campo.enableMultiline(); // no cabe en un renglon: el campo se divide en filas
          }
          const maximo = campo.getMaxLength();
          if (maximo && [...String(valor)].length > maximo) avisos.push(`${etiquetas[nombre]}: el formato admite maximo ${maximo} caracteres`);
          letra(campo, Math.min(tam || 5, maximos[nombre] || 12));
        }
        const maximo = campo.getMaxLength();
        if (maximo && texto.length > maximo) texto = texto.slice(0, maximo);
        campo.setText(texto);
      } else {
        continue;
      }
      hallados.add(nombre);
    }
    if (Object.keys(metas).length && !hallados.size) {
      throw new Error("El PDF cargado no contiene los campos de esta plantilla. Verifica que el PDF corresponda al informe seleccionado.");
    }
    // Grupos de casillas con un mismo nombre (also_check): se marca la opcion indicada.
    // Tambien las opciones de botones redondos (radio): {"pdf_field": grupo, "state": valor de la opcion}.
    const estados = {};
    const agregar = (nombre, estado) => { (estados[nombre] = estados[nombre] || []).push(String(estado)); };
    for (const c of plantilla.fields || []) {
      const valor = espacios(valores[c.key] ?? "");
      if (!valor) continue;
      for (const [nombre, estado] of Object.entries(c.also_check || {})) agregar(nombre, estado);
      if (c.type === "choice") {
        for (const elegido of c.multiple ? valor.split(/\s*,\s*/) : [valor]) {
          const opcion = (c.options || []).find((o) => o.value === elegido);
          if (opcion && opcion.state) agregar(opcion.pdf_field, opcion.state);
        }
      }
    }
    // "Opci#F3n1" (como lo nombra el PDF) es "Opción1" ya leido.
    const sinEscapes = (t) => t.replace(/#([0-9a-f]{2})/gi, (_, h) => String.fromCharCode(parseInt(h, 16)));
    for (const [nombre, lista] of Object.entries(estados)) {
      const campo = formulario.getFieldMaybe(nombre);
      if (!campo) continue;
      const buscados = lista.map(sinEscapes);
      let primero = null;
      for (const w of campo.acroField.getWidgets()) {
        const encendido = w.getOnValue();
        const elegido = Boolean(encendido) && buscados.includes(encendido.decodeText());
        w.dict.set(PDFName.of("AS"), elegido ? encendido : PDFName.of("Off"));
        if (elegido && (!primero || encendido.decodeText() === buscados[0])) primero = encendido;
      }
      if (primero) campo.acroField.dict.set(PDFName.of("V"), primero);
    }
    const faltan = Object.keys(metas).filter((n) => !hallados.has(n)).sort();
    if (faltan.length) avisos.push("Campos no encontrados en el PDF: " + faltan.join(", "));

    // Campos por coordenadas (formatos sin campos propios) y la firma.
    const llenoNativo = (plantilla.fields || []).some(usaCamposDelPdf);
    const paginas = pdf.getPages();
    const usados = new Set(campos.map((c) => c.getName()));
    const nombreLibre = (base) => {
      let nombre = base;
      for (let i = 2; usados.has(nombre); i += 1) nombre = `${base}_${i}`;
      usados.add(nombre);
      return nombre;
    };
    for (const campo of plantilla.fields || []) {
      if (usaCamposDelPdf(campo)) continue;
      const pagina = paginas[Number(campo.page || 0)];
      if (!pagina) continue;
      const alto = pagina.getHeight();
      const r = { x0: campo.x, y0: campo.y, width: campo.w, height: campo.h };
      const caja = { x: r.x0, y: alto - r.y0 - r.height, width: r.width, height: r.height };
      if (campo.type === "signature") {
        if (firma) {
          let imagen;
          try { imagen = await pdf.embedPng(firma); } catch (_) { imagen = await pdf.embedJpg(firma); }
          const escala = Math.min(caja.width / imagen.width, caja.height / imagen.height);
          const w = imagen.width * escala;
          const h = imagen.height * escala;
          pagina.drawImage(imagen, { x: caja.x + (caja.width - w) / 2, y: caja.y + (caja.height - h) / 2, width: w, height: h });
        }
        continue;
      }
      let valor = valores[campo.key] || "";
      if (!valor) continue;
      if (campo.type === "date") {
        const partes = partesDeFecha(valor);
        valor = formatoFecha(partes, campo.date_format || "dd/mm/yyyy") || (campo.comb ? "" : espacios(valor));
        if (!partes.some(Boolean) || !valor) {
          avisos.push(`${campo.label || campo.key}: no se pudo leer la fecha completa (usa dd/mm/aaaa)`);
          continue;
        }
        if (campo.comb) {
          const tam = campo.font_size || 8;
          if (editable) {
            const f = formulario.createTextField(nombreLibre(campo.key));
            f.setMaxLength(valor.length);
            f.enableCombing();
            f.setText(valor);
            f.addToPage(pagina, { ...caja, font: helv, borderWidth: 0, backgroundColor: undefined, borderColor: undefined });
            letra(f, tam);
          } else {
            const celda = caja.width / valor.length;
            [...valor].forEach((c, i) => pagina.drawText(c, {
              x: caja.x + celda * i + (celda - medir(c, tam)) / 2, y: caja.y + 2, size: tam, font: helv,
            }));
          }
          continue;
        }
      }
      const esAlto = r.height > 20;
      const [tam, multirenglon] = planDeLetra(medir, String(valor), r, esAlto);
      const texto = limpiar(esAlto ? String(valor) : espacios(valor));
      let cabe;
      if (editable) {
        const f = formulario.createTextField(nombreLibre(campo.key));
        if (multirenglon) f.enableMultiline();
        f.setText(texto);
        f.addToPage(pagina, { ...caja, font: helv, borderWidth: 0, backgroundColor: undefined, borderColor: undefined });
        letra(f, Math.min(tam || 5, campo.font_size || 8));
        f.setAlignment(TextAlignment.Left);
        cabe = tam !== null;
      } else {
        cabe = escribirEnCaja(pagina, helv, medir, caja, espacios(texto), campo.font_size || 8, rgb);
      }
      if (!cabe) {
        const plano = espacios(valor);
        avisos.push(noCabe(campo.label || campo.key, plano, capacidad(plano, (parte) => planDeLetra(medir, parte, r, esAlto)[0] !== null)));
      }
    }
    formulario.updateFieldAppearances(helv);
    if (llenoNativo && !editable) formulario.flatten();
    const bytes = await pdf.save();
    return { bytes, avisos };
  }

  // fit_text: texto fijo dentro de la caja, bajando la letra hasta 5 y recortando con "..." si aun no cabe.
  function escribirEnCaja(pagina, fuente, medir, caja, texto, tamBase, rgb) {
    if (!texto) return true;
    const negro = rgb(0, 0, 0);
    const renglones = (t, tam) => {
      const salida = [];
      let actual = "";
      for (const palabra of t.split(" ")) {
        const prueba = actual ? `${actual} ${palabra}` : palabra;
        if (medir(prueba, tam) <= caja.width - 2 || !actual) actual = prueba;
        else { salida.push(actual); actual = palabra; }
      }
      if (actual) salida.push(actual);
      return salida;
    };
    const intentar = (t, tam) => {
      const unaLinea = medir(t, tam) <= caja.width - 2;
      if (unaLinea && caja.height < tam * 2.4) {
        pagina.drawText(t, { x: caja.x + 1, y: caja.y + (caja.height - tam * 0.72) / 2, size: tam, font: fuente, color: negro });
        return true;
      }
      const lineas = renglones(t, tam);
      if (lineas.length * tam * 1.2 > caja.height || lineas.some((l) => medir(l, tam) > caja.width - 2)) return false;
      lineas.forEach((l, i) => pagina.drawText(l, {
        x: caja.x + 1, y: caja.y + caja.height - tam * (i + 1) * 1.2 + tam * 0.25, size: tam, font: fuente, color: negro,
      }));
      return true;
    };
    for (const tam of [tamBase, 7, 6, MIN_LETRA].filter((t) => t <= tamBase)) if (intentar(texto, tam)) return true;
    const palabras = texto.split(" ");
    while (palabras.length > 1) {
      palabras.pop();
      if (intentar(palabras.join(" ") + "...", MIN_LETRA)) break;
    }
    return false;
  }

  async function infoPdf(pdfBytes) {
    const pdf = await PDFLib.PDFDocument.load(pdfBytes, { ignoreEncryption: true, updateMetadata: false });
    const paginas = pdf.getPages();
    return {
      pages: paginas.length,
      form_fields: pdf.getForm().getFields().some((c) => c.acroField.getWidgets().length),
      page_sizes: paginas.map((p) => ({ width: Math.round(p.getWidth() * 100) / 100, height: Math.round(p.getHeight() * 100) / 100 })),
    };
  }

  return { leerDocx, leerNota, llenarInforme, infoPdf, partesDeFecha, identidad, espacios, inflarJs };
})();

if (typeof module !== "undefined") module.exports = InformesMotor;
