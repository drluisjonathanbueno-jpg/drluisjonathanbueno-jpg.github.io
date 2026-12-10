// Catalogo local de codigos CIE-10 de uso frecuente en oncologia y sugerencia del codigo a partir del
// texto del diagnostico. Cada renglon: [codigo, descripcion, frases que lo sugieren]. Las frases se comparan
// sin acentos y por inicio de palabra ("testicul" cubre testiculo y testicular). Es una ayuda para elegir:
// el codigo final lo confirma el medico.
const CIE10 = [
  // Cabeza y cuello
  ["C00.9", "Tumor maligno del labio", ["labio"]],
  ["C01", "Tumor maligno de la base de la lengua", ["base de lengua", "base de la lengua"]],
  ["C02.9", "Tumor maligno de la lengua", ["lengua"]],
  ["C04.9", "Tumor maligno del piso de la boca", ["piso de boca", "piso de la boca"]],
  ["C05.9", "Tumor maligno del paladar", ["paladar"]],
  ["C06.9", "Tumor maligno de la boca", ["cavidad oral", "boca", "mucosa oral"]],
  ["C07", "Tumor maligno de la glándula parótida", ["parotida"]],
  ["C08.9", "Tumor maligno de glándula salival mayor", ["glandula salival", "submandibular", "submaxilar"]],
  ["C09.9", "Tumor maligno de la amígdala", ["amigdala"]],
  ["C10.9", "Tumor maligno de la orofaringe", ["orofaringe", "orofaring"]],
  ["C11.9", "Tumor maligno de la nasofaringe", ["nasofaringe", "nasofaring", "cavum"]],
  ["C13.9", "Tumor maligno de la hipofaringe", ["hipofaringe", "hipofaring"]],
  ["C30.0", "Tumor maligno de la fosa nasal", ["fosa nasal", "cavidad nasal"]],
  ["C31.9", "Tumor maligno de seno paranasal", ["seno paranasal", "senos paranasales", "seno maxilar"]],
  ["C32.9", "Tumor maligno de la laringe", ["laringe", "laring", "glotis", "cuerda vocal"]],
  ["C73", "Tumor maligno de la glándula tiroides", ["tiroides", "tiroide"]],
  // Digestivo
  ["C15.9", "Tumor maligno del esófago", ["esofago", "esofag"]],
  ["C16.0", "Tumor maligno del cardias", ["cardias", "union esofagogastrica", "union gastroesofagica"]],
  ["C16.9", "Tumor maligno del estómago", ["estomago", "gastric"]],
  ["C17.9", "Tumor maligno del intestino delgado", ["intestino delgado", "duodeno", "yeyuno", "ileon"]],
  ["C18.0", "Tumor maligno del ciego", ["ciego", "cecal"]],
  ["C18.2", "Tumor maligno del colon ascendente", ["colon ascendente", "colon derecho"]],
  ["C18.4", "Tumor maligno del colon transverso", ["colon transverso"]],
  ["C18.6", "Tumor maligno del colon descendente", ["colon descendente", "colon izquierdo"]],
  ["C18.7", "Tumor maligno del colon sigmoide", ["sigmoides", "sigmoide"]],
  ["C18.9", "Tumor maligno del colon", ["colon", "colonic", "colorrectal"]],
  ["C19", "Tumor maligno de la unión rectosigmoidea", ["rectosigmoide", "rectosigmoidea", "union rectosigmoidea"]],
  ["C20", "Tumor maligno del recto", ["recto", "rectal", "colorrectal"]],
  ["C21.1", "Tumor maligno del conducto anal", ["conducto anal", "canal anal"]],
  ["C21.0", "Tumor maligno del ano", ["ano", "anal"]],
  ["C22.0", "Carcinoma de células hepáticas", ["hepatocarcinoma", "hepatocelular", "carcinoma hepatico"]],
  ["C22.1", "Carcinoma de vías biliares intrahepáticas", ["colangiocarcinoma intrahepatico", "colangiocarcinoma"]],
  ["C22.9", "Tumor maligno del hígado", ["cancer de higado", "tumor hepatico", "higado primario"]],
  ["C23", "Tumor maligno de la vesícula biliar", ["vesicula biliar", "vesicula"]],
  ["C24.0", "Tumor maligno de vías biliares extrahepáticas", ["via biliar", "vias biliares", "coledoco", "klatskin"]],
  ["C24.1", "Tumor maligno de la ampolla de Vater", ["ampolla de vater", "ampuloma", "ampular", "periampular"]],
  ["C25.0", "Tumor maligno de la cabeza del páncreas", ["cabeza de pancreas", "cabeza del pancreas"]],
  ["C25.9", "Tumor maligno del páncreas", ["pancreas", "pancreatic"]],
  ["C48.0", "Tumor maligno del retroperitoneo", ["retroperitoneo", "retroperitoneal"]],
  ["C48.2", "Tumor maligno del peritoneo", ["primario peritoneal", "cancer de peritoneo", "carcinoma peritoneal"]],
  // Torax
  ["C33", "Tumor maligno de la tráquea", ["traquea"]],
  ["C34.1", "Tumor maligno del lóbulo superior, bronquio o pulmón", ["lobulo superior"]],
  ["C34.2", "Tumor maligno del lóbulo medio, bronquio o pulmón", ["lobulo medio"]],
  ["C34.3", "Tumor maligno del lóbulo inferior, bronquio o pulmón", ["lobulo inferior"]],
  ["C34.9", "Tumor maligno de bronquio o pulmón", ["pulmon", "pulmonar", "bronquio", "broncogenico", "celulas pequenas", "celulas no pequenas"]],
  ["C37", "Tumor maligno del timo", ["timo", "timoma", "timic"]],
  ["C38.4", "Tumor maligno de la pleura", ["cancer de pleura", "tumor pleural"]],
  ["C45.0", "Mesotelioma de la pleura", ["mesotelioma pleural", "mesotelioma"]],
  ["C45.1", "Mesotelioma del peritoneo", ["mesotelioma peritoneal"]],
  // Hueso, piel y tejidos blandos
  ["C40.9", "Tumor maligno de hueso de un miembro", ["osteosarcoma", "sarcoma de ewing", "condrosarcoma", "tumor oseo primario"]],
  ["C41.9", "Tumor maligno de hueso y cartílago articular", ["osteosarcoma", "sarcoma de ewing", "condrosarcoma", "cordoma"]],
  ["C43.9", "Melanoma maligno de piel", ["melanoma"]],
  ["C44.9", "Tumor maligno de la piel (no melanoma)", ["carcinoma basocelular", "basocelular", "epidermoide de piel", "carcinoma de piel", "espinocelular"]],
  ["C46.9", "Sarcoma de Kaposi", ["kaposi"]],
  ["C49.9", "Tumor maligno de tejido conjuntivo y tejidos blandos", ["sarcoma de tejidos blandos", "sarcoma", "liposarcoma", "leiomiosarcoma", "rabdomiosarcoma", "sarcoma sinovial"]],
  // Mama y ginecologico
  ["C50.9", "Tumor maligno de la mama", ["mama", "mamari", "ductal infiltrante", "lobulillar infiltrante"]],
  ["D05.1", "Carcinoma intraductal in situ de la mama", ["ductal in situ", "intraductal", "cdis"]],
  ["C51.9", "Tumor maligno de la vulva", ["vulva", "vulvar"]],
  ["C52", "Tumor maligno de la vagina", ["vagina", "vaginal"]],
  ["C53.9", "Tumor maligno del cuello del útero", ["cuello uterino", "cuello del utero", "cervicouterino", "cervico uterino", "cervix", "cacu"]],
  ["D06.9", "Carcinoma in situ del cuello del útero", ["in situ de cervix", "in situ de cuello", "nic iii", "nic 3"]],
  ["C54.1", "Tumor maligno del endometrio", ["endometrio", "endometrial"]],
  ["C55", "Tumor maligno del útero, parte no especificada", ["utero", "uterin"]],
  ["C56", "Tumor maligno del ovario", ["ovario", "ovaric"]],
  ["C57.0", "Tumor maligno de la trompa de Falopio", ["trompa de falopio", "tubario", "tuba uterina"]],
  ["C58", "Tumor maligno de la placenta (coriocarcinoma)", ["coriocarcinoma", "enfermedad trofoblastica", "neoplasia trofoblastica"]],
  // Urologico y genital masculino
  ["C60.9", "Tumor maligno del pene", ["pene", "peneano"]],
  ["C61", "Tumor maligno de la próstata", ["prostata", "prostatic"]],
  ["C62.9", "Tumor maligno del testículo", ["testiculo", "testicul", "seminoma", "tumor germinal", "germinal mixto", "no seminoma", "tgm"]],
  ["C64", "Tumor maligno del riñón", ["rinon", "renal", "celulas claras", "hipernefroma"]],
  ["C65", "Tumor maligno de la pelvis renal", ["pelvis renal", "pielocalicial"]],
  ["C66", "Tumor maligno del uréter", ["ureter", "ureteral"]],
  ["C67.9", "Tumor maligno de la vejiga urinaria", ["vejiga", "vesical", "urotelial"]],
  ["C68.0", "Tumor maligno de la uretra", ["uretra", "uretral"]],
  // Sistema nervioso, ojo y endocrino
  ["C69.9", "Tumor maligno del ojo", ["retinoblastoma", "melanoma uveal", "melanoma ocular", "tumor ocular"]],
  ["C70.9", "Tumor maligno de las meninges", ["meningioma maligno", "meningioma anaplasico"]],
  ["C71.9", "Tumor maligno del encéfalo", ["glioblastoma", "glioma", "astrocitoma", "oligodendroglioma", "meduloblastoma", "ependimoma", "tumor cerebral primario"]],
  ["C72.0", "Tumor maligno de la médula espinal", ["medula espinal"]],
  ["C74.9", "Tumor maligno de la glándula suprarrenal", ["suprarrenal primario", "carcinoma suprarrenal", "adrenocortical", "feocromocitoma maligno", "neuroblastoma"]],
  // Sitios mal definidos, secundarios y primario desconocido
  ["C76.0", "Tumor maligno de cabeza, cara y cuello (sitio mal definido)", ["cabeza y cuello"]],
  ["C77.9", "Tumor maligno secundario de ganglios linfáticos", ["metastasis ganglionar", "metastasis ganglionares", "ganglionar metastasic", "mets ganglionares"]],
  ["C78.0", "Tumor maligno secundario del pulmón", ["metastasis pulmonar", "metastasis pulmonares", "mets pulmonares", "metastasis a pulmon", "metastasis en pulmon"]],
  ["C78.2", "Tumor maligno secundario de la pleura", ["metastasis pleural", "metastasis pleurales", "derrame pleural maligno"]],
  ["C78.6", "Tumor maligno secundario del peritoneo y retroperitoneo", ["carcinomatosis", "metastasis peritoneal", "metastasis peritoneales", "metastasis retroperitoneal", "metastasis retroperitoneales"]],
  ["C78.7", "Tumor maligno secundario del hígado", ["metastasis hepatica", "metastasis hepaticas", "mets hepaticas", "metastasis a higado", "metastasis en higado"]],
  ["C79.3", "Tumor maligno secundario del encéfalo y las meninges", ["metastasis cerebral", "metastasis cerebrales", "mets cerebrales", "metastasis a snc", "metastasis en snc", "carcinomatosis meningea"]],
  ["C79.5", "Tumor maligno secundario de hueso y médula ósea", ["metastasis osea", "metastasis oseas", "mets oseas", "metastasis a hueso", "metastasis en hueso"]],
  ["C79.7", "Tumor maligno secundario de la glándula suprarrenal", ["metastasis suprarrenal", "metastasis suprarrenales", "metastasis adrenal"]],
  ["C80", "Tumor maligno de sitio primario desconocido", ["primario desconocido", "primario no conocido", "origen desconocido", "primario oculto"]],
  // Hematologia
  ["C81.9", "Linfoma de Hodgkin", ["hodgkin"]],
  ["C82.9", "Linfoma folicular", ["linfoma folicular"]],
  ["C83.1", "Linfoma de células del manto", ["celulas del manto", "linfoma del manto"]],
  ["C83.3", "Linfoma difuso de células grandes B", ["difuso de celulas grandes", "celulas grandes b", "lbdcg", "ldcgb"]],
  ["C83.7", "Linfoma de Burkitt", ["burkitt"]],
  ["C84.0", "Micosis fungoide", ["micosis fungoide"]],
  ["C84.4", "Linfoma de células T periférico", ["linfoma t periferico", "celulas t periferico"]],
  ["C85.9", "Linfoma no Hodgkin, no especificado", ["linfoma no hodgkin", "no hodgkin", "linfoma"]],
  ["C88.0", "Macroglobulinemia de Waldenström", ["waldenstrom"]],
  ["C90.0", "Mieloma múltiple", ["mieloma"]],
  ["C91.0", "Leucemia linfoblástica aguda", ["linfoblastica aguda", "leucemia linfoblastica", "lla"]],
  ["C91.1", "Leucemia linfocítica crónica", ["linfocitica cronica", "llc"]],
  ["C92.0", "Leucemia mieloide aguda", ["mieloide aguda", "mieloblastica aguda", "lma"]],
  ["C92.1", "Leucemia mieloide crónica", ["mieloide cronica", "granulocitica cronica", "lmc"]],
  ["C92.4", "Leucemia promielocítica aguda", ["promielocitica"]],
  ["C95.9", "Leucemia, no especificada", ["leucemia"]],
  ["D45", "Policitemia vera", ["policitemia vera"]],
  ["D46.9", "Síndrome mielodisplásico", ["mielodisplasic", "mielodisplasia"]],
  ["D47.3", "Trombocitemia esencial", ["trombocitemia esencial"]],
  // Atencion
  ["Z51.1", "Sesión de quimioterapia por tumor", ["sesion de quimioterapia", "aplicacion de quimioterapia"]],
];

function textoCie(valor) {
  return ` ${String(valor || "").normalize("NFKD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9.]+/g, " ").trim()} `;
}

// Sitios de metastasis: palabra que lo nombra y codigo del tumor secundario.
const CIE10_SECUNDARIOS = [
  ["hepatic", "C78.7"], ["higado", "C78.7"], ["pulmon", "C78.0"], ["ose", "C79.5"], ["hueso", "C79.5"],
  ["cerebr", "C79.3"], ["snc", "C79.3"], ["encefal", "C79.3"], ["mening", "C79.3"], ["ganglion", "C77.9"],
  ["pleur", "C78.2"], ["periton", "C78.6"], ["suprarrenal", "C79.7"], ["adrenal", "C79.7"],
];

// Codigos sugeridos para un diagnostico: primero el tumor primario, del mas especifico al mas general, y al
// final los sitios de metastasis que nombre. Si se escribe un codigo o su inicio ("C18"), lista los que empiezan asi.
function sugerirCie10(diagnostico, maximo = 6) {
  const texto = textoCie(diagnostico);
  const limpio = texto.trim();
  if (limpio.length < 2) return [];
  if (/^[a-z]\d{1,2}(\.\d?)?$/.test(limpio)) {
    return CIE10.filter(([codigo]) => codigo.toLowerCase().startsWith(limpio)).slice(0, maximo).map(([codigo, nombre]) => ({ codigo, nombre }));
  }
  // Lo que sigue a "metastasis" nombra sitios secundarios, no el tumor primario.
  const corte = texto.search(/ (metastas|mets |secundari)/);
  const primario = corte < 0 ? texto : `${texto.slice(0, corte)} `;
  const resto = corte < 0 ? "" : texto.slice(corte);
  const hodgkin = / hodgkin/.test(primario.replace(/ no hodgkin/g, " "));
  const encontrados = [];
  for (const [codigo, nombre, frases] of CIE10) {
    if (/^C7[789]/.test(codigo)) continue;
    let peso = 0;
    for (const frase of frases) {
      if (codigo === "C81.9" && !hodgkin) continue;
      // Con linfoma de Hodgkin no se ofrece el "no Hodgkin" generico.
      if (codigo === "C85.9" && hodgkin) continue;
      if (primario.includes(` ${frase}`)) peso = Math.max(peso, frase.length);
    }
    if (peso) encontrados.push({ codigo, nombre, peso });
  }
  encontrados.sort((a, b) => b.peso - a.peso);
  const secundarios = [];
  const agregar = (codigo) => {
    if (secundarios.some((item) => item.codigo === codigo)) return;
    const fila = CIE10.find((item) => item[0] === codigo);
    if (fila) secundarios.push({ codigo, nombre: fila[1] });
  };
  for (const [palabra, codigo] of CIE10_SECUNDARIOS) {
    if (resto.includes(` ${palabra}`)) agregar(codigo);
  }
  if (texto.includes(" carcinomatosis")) agregar("C78.6");
  if (texto.includes(" primario desconocido") || texto.includes(" origen desconocido") || texto.includes(" primario oculto")) agregar("C80");
  // Busqueda mientras se escribe ("pulm", "ovar"): palabras que empiezan asi en la descripcion o en sus frases.
  if (!encontrados.length && !secundarios.length && limpio.length >= 3) {
    return CIE10.filter(([, nombre, frases]) => textoCie(`${nombre} ${frases.join(" ")}`).includes(` ${limpio}`))
      .slice(0, maximo).map(([codigo, nombre]) => ({ codigo, nombre }));
  }
  const primarios = encontrados.filter((item) => !secundarios.some((otro) => otro.codigo === item.codigo));
  return [...primarios.slice(0, Math.max(1, maximo - secundarios.length)), ...secundarios].slice(0, maximo);
}

function descripcionCie10(codigo) {
  const fila = CIE10.find((item) => item[0].toLowerCase() === String(codigo || "").trim().toLowerCase());
  return fila ? fila[1] : "";
}
