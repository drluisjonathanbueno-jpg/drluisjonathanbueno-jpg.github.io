// Biblioteca de pacientes: reune por paciente todo lo guardado en DocuMed
// (indicaciones, cotizaciones, bitacoras e informes medicos) y lo muestra como libros.

// Lomos de piel antigua (static/estudio/lomo-N.webp): proporcion ancho/alto de cada imagen y color de sus tapas.
const LOMOS = [
  { n: 1, proporcion: 0.1867, color: "#4a2e19" },
  { n: 2, proporcion: 0.1779, color: "#7a4a22" },
  { n: 3, proporcion: 0.1981, color: "#182f58" },
  { n: 4, proporcion: 0.2086, color: "#6e1a22" },
  { n: 5, proporcion: 0.1823, color: "#1f4a33" },
];
// El librero es el de la foto del estudio. Medidas en pixeles de la foto original (las mismas que usa
// herramientas/armar_estudio.py): encuadre de la escena, interior del librero, postes negros del frente y, de
// cada repisa libre, su techo y su piso a la izquierda y a la derecha (el mueble se ve en ligera perspectiva).
const ENCUADRE = { x: 0, y: 300, ancho: 4096, alto: 2120 };
const LIBRERO = { izq: 2840, der: 3912 };
const POSTES = [[3012, 3046], [3686, 3720]];
const REPISAS = [
  { techo: [1147, 1070], piso: [1463, 1418], apoyo: 3 },
  { techo: [1486, 1446], piso: [1781, 1781], apoyo: 4 },
  { techo: [1942, 1962], piso: [2225, 2273], apoyo: 9 },
];
// Dias sin documentos nuevos para considerar un expediente reciente (cinta dorada) o inactivo (lomo atenuado).
const DIAS_RECIENTE = 7;
const DIAS_INACTIVO = 180;
const CAPITULOS = [
  ["indicaciones", "Indicaciones médicas"],
  ["consentimientos", "Consentimientos informados"],
  ["cotizaciones", "Cotizaciones"],
  ["bitacoras", "Bitácoras de tratamiento"],
  ["informes", "Informes médicos"],
  ["resumenes", "Resúmenes clínicos"],
];
const SIN_PACIENTE = "__sueltos__";

// vista: que muestra el librero: "recientes" (los de actividad mas reciente), una letra ("a".."z") o "todos".
const state = { libros: [], abierto: null, capitulo: "indicaciones", vista: "recientes", pagina: 0 };
// Cuantos libros caben a la vista en el librero: son los que muestra "Recientes".
const RECIENTES = 10;

function huellaDe(nombre) {
  let suma = 0;
  for (const letra of identidad(nombre)) suma = (suma * 31 + letra.charCodeAt(0)) % 9973;
  return suma;
}

function lomoDe(nombre) {
  return LOMOS[huellaDe(nombre) % LOMOS.length];
}

function colorDe(nombre) {
  return lomoDe(nombre).color;
}

// "2026-10-09T23:10:00" o "2026-10-09" como dd/mm/aaaa.
function fechaDeRegistro(valor) {
  return ddmmaaaa(String(valor || "").slice(0, 10));
}

function masReciente(a, b) {
  return String(b.fecha || "").localeCompare(String(a.fecha || ""));
}

/* ---------- Armado de los libros ---------- */

function armarLibros(datos) {
  const libros = new Map();
  const libroDe = (nombre) => {
    const id = identidad(nombre);
    if (!id) return null;
    if (!libros.has(id)) {
      libros.set(id, { id, nombre: String(nombre).trim(), paciente: null, indicaciones: [], consentimientos: [], cotizaciones: [], bitacoras: [], informes: [], resumenes: [] });
    }
    return libros.get(id);
  };
  for (const paciente of datos.patients) {
    const libro = libroDe(paciente.patient_full_name);
    if (libro) libro.paciente = paciente;
  }
  const fechas = { indicaciones: "doc_date", consentimientos: "doc_date", cotizaciones: "doc_date", bitacoras: "first_date", informes: "doc_date", resumenes: "doc_date" };
  for (const [tipo, campo] of Object.entries(fechas)) {
    for (const item of datos[tipo]) {
      const libro = libroDe(item.patient_full_name);
      if (libro) libro[tipo].push({ ...item, fecha: item[campo] || item.doc_date || "" });
    }
  }
  const lista = [...libros.values()];
  for (const libro of lista) {
    for (const [tipo] of CAPITULOS) libro[tipo].sort(masReciente);
    const fuente = libro.indicaciones[0] || libro.consentimientos[0] || libro.cotizaciones[0] || libro.bitacoras[0] || libro.informes[0] || {};
    libro.diagnostico = (libro.paciente && libro.paciente.diagnosis) || fuente.diagnosis || "";
    libro.total = CAPITULOS.reduce((suma, [tipo]) => suma + libro[tipo].length, 0);
    // Fecha de su documento mas reciente: con ella se ordena la vista "Recientes".
    libro.reciente = CAPITULOS.flatMap(([tipo]) => libro[tipo].map((item) => String(item.fecha || "").slice(0, 10))).sort().pop() || "";
  }
  lista.sort((a, b) => a.nombre.localeCompare(b.nombre, "es"));
  if (datos.sueltos.length) {
    lista.push({
      id: SIN_PACIENTE, nombre: "Informes anteriores", diagnostico: "Informes generados antes de que existiera la Biblioteca; no quedaron ligados a un paciente.",
      paciente: null, indicaciones: [], consentimientos: [], cotizaciones: [], bitacoras: [], resumenes: [],
      informes: datos.sueltos.map((file) => ({ file, template_name: file.replace(/^informe_lleno_|_\d{8}_\d{6}\.pdf$/g, "").replace(/_/g, " "), fecha: (/_(\d{4})(\d{2})(\d{2})_/.exec(file) || []).slice(1).join("-") })),
      total: datos.sueltos.length,
    });
  }
  return lista;
}

/* ---------- Estante ---------- */

function letraDe(libro) {
  const inicial = identidad(libro.nombre).charAt(0);
  return libro.id !== SIN_PACIENTE && /[a-z]/.test(inicial) ? inicial : "#";
}

// Libros que van al librero: lo buscado (en toda la biblioteca), los recientes, los de una letra o todos.
function librosVisibles() {
  const buscado = identidad($("buscar").value);
  if (buscado) return state.libros.filter((libro) => identidad(`${libro.nombre} ${libro.diagnostico}`).includes(buscado));
  if (state.vista === "todos") return state.libros;
  if (state.vista === "recientes") {
    return state.libros.filter((libro) => libro.id !== SIN_PACIENTE)
      .sort((a, b) => b.reciente.localeCompare(a.reciente) || a.nombre.localeCompare(b.nombre, "es"))
      .slice(0, RECIENTES);
  }
  return state.libros.filter((libro) => letraDe(libro) === state.vista);
}

// Indice del librero: Recientes, una pestaña por letra (apagada si no hay pacientes con ella) y Todos.
function pintarIndice() {
  const indice = $("indice");
  const buscando = Boolean(identidad($("buscar").value));
  const cuenta = {};
  for (const libro of state.libros) cuenta[letraDe(libro)] = (cuenta[letraDe(libro)] || 0) + 1;
  const pacientes = state.libros.filter((libro) => libro.id !== SIN_PACIENTE).length;
  const pestañas = [
    ["recientes", "Recientes", Math.min(RECIENTES, pacientes)],
    ..."abcdefghijklmnopqrstuvwxyz".split("").map((letra) => [letra, letra.toUpperCase(), cuenta[letra] || 0]),
    ...(cuenta["#"] ? [["#", "Otros", cuenta["#"]]] : []),
    ["todos", "Todos", state.libros.length],
  ];
  indice.innerHTML = "";
  const actual = pestañas.find(([clave]) => clave === state.vista);
  $("abrirIndice").textContent = `${buscando ? "Búsqueda" : (actual ? actual[1] : "Recientes")} ▾`;
  for (const [clave, rotulo, cuantos] of pestañas) {
    const boton = control("button", { type: "button", text: rotulo, className: clave.length > 1 ? "ancha" : "" });
    boton.disabled = !cuantos;
    boton.title = cuantos ? `${cuantos} libro(s)` : "Sin pacientes con esta letra";
    // Mientras se busca, el indice no aplica: la busqueda recorre toda la biblioteca.
    boton.setAttribute("aria-pressed", String(!buscando && state.vista === clave));
    boton.addEventListener("click", () => {
      state.vista = clave;
      state.pagina = 0;
      $("buscar").value = "";
      desplegarIndice(false);
      pintarEstante();
    });
    indice.appendChild(boton);
  }
}

// Altura (en pixeles de la foto) de una linea del librero en la columna x: va de su valor a la izquierda al de la derecha.
function enColumna([izq, der], x) {
  return izq + (der - izq) * (x - 2816) / (3928 - 2816);
}

function diasDesde(fecha) {
  const dia = Date.parse(`${String(fecha || "").slice(0, 10)}T00:00:00`);
  return Number.isNaN(dia) ? Infinity : Math.floor((Date.now() - dia) / 86400000);
}

// Estado del expediente, que se ve en el lomo: pendiente (tramite de un informe sin resolver), reciente o inactivo.
function estadoDe(libro) {
  if (libro.id === SIN_PACIENTE) return "";
  if (libro.informes.some((item) => ["Enviado", "En revisión"].includes(item.status))) return "pendiente";
  const dias = diasDesde(libro.reciente);
  if (dias <= DIAS_RECIENTE) return "reciente";
  return dias > DIAS_INACTIVO ? "atenuado" : "";
}

// Medidas de un libro: alto como fraccion del hueco de la repisa y ancho en pixeles de la foto (hueco de 315).
// Siempre las mismas para el mismo paciente; el grosor crece un poco con sus documentos.
function medidasDe(libro) {
  const medida = huellaDe(libro.nombre);
  const lomo = libro.id === SIN_PACIENTE ? LOMOS[0] : lomoDe(libro.nombre);
  const alto = 0.78 + (medida % 5) * 0.03;
  const grosor = 1.16 + Math.min(0.2, libro.total * 0.03) + (medida % 3) * 0.03;
  return { lomo, alto, razon: lomo.proporcion * grosor, ancho: 315 * alto * lomo.proporcion * grosor };
}

// Reparte los libros en paginas de tres repisas. Dentro de la pagina se reparten parejo, en orden de lectura.
function repartir(libros) {
  const cabe = (LIBRERO.der - LIBRERO.izq) * 0.84;
  const paginas = [[]];
  let lleno = 0;
  for (const libro of libros) {
    const ancho = medidasDe(libro).ancho + 2;
    if (lleno + ancho > cabe * REPISAS.length) {
      paginas.push([]);
      lleno = 0;
    }
    paginas[paginas.length - 1].push(libro);
    lleno += ancho;
  }
  return paginas.map((pagina) => {
    const total = pagina.reduce((suma, libro) => suma + medidasDe(libro).ancho + 2, 0);
    const filas = REPISAS.map(() => []);
    let fila = 0;
    let usado = 0;
    for (const libro of pagina) {
      const ancho = medidasDe(libro).ancho + 2;
      const ultima = fila === REPISAS.length - 1;
      if (!ultima && filas[fila].length >= 3 && (usado + ancho / 2 > total / REPISAS.length || usado + ancho > cabe)) {
        fila += 1;
        usado = 0;
      }
      filas[fila].push(libro);
      usado += ancho;
    }
    return filas;
  });
}

function pintarPaginador(paginas) {
  const paginador = $("paginador");
  paginador.innerHTML = "";
  if (paginas < 2) return;
  const ir = (paso) => () => { state.pagina = Math.max(0, Math.min(paginas - 1, state.pagina + paso)); pintarEstante(); };
  const antes = control("button", { type: "button", text: "‹", title: "Repisas anteriores", "aria-label": "Repisas anteriores" });
  const despues = control("button", { type: "button", text: "›", title: "Repisas siguientes", "aria-label": "Repisas siguientes" });
  antes.disabled = state.pagina === 0;
  despues.disabled = state.pagina === paginas - 1;
  antes.addEventListener("click", ir(-1));
  despues.addEventListener("click", ir(1));
  paginador.append(antes, control("span", { text: `${state.pagina + 1}/${paginas}`, title: `Librero ${state.pagina + 1} de ${paginas}` }), despues);
}

function porcentaje(valor) {
  return `${(valor * 100).toFixed(3)}%`;
}

// El abecedario vive plegado en la tira del buscador: se despliega con su boton y se pliega al elegir.
function desplegarIndice(abierto) {
  $("panelIndice").classList.toggle("hidden", !abierto);
  $("abrirIndice").setAttribute("aria-expanded", String(abierto));
}

// La tira del buscador se puede arrastrar por su asa a cualquier parte de la escena; recuerda donde se dejo.
function tiraMovil() {
  const tira = $("tira");
  const asa = $("tiraAsa");
  const CLAVE = "documed_biblioteca_tira";
  const colocar = (fx, fy) => {
    const marco = tira.parentElement;
    const x = Math.max(4, Math.min(marco.clientWidth - tira.offsetWidth - 4, fx * marco.clientWidth));
    const y = Math.max(4, Math.min(marco.clientHeight - tira.offsetHeight - 4, fy * marco.clientHeight));
    tira.style.left = `${x}px`;
    tira.style.top = `${y}px`;
  };
  let guardado = null;
  try { guardado = JSON.parse(localStorage.getItem(CLAVE)); } catch (error) { guardado = null; }
  if (guardado && Number.isFinite(guardado.x) && Number.isFinite(guardado.y)) colocar(guardado.x, guardado.y);
  window.addEventListener("resize", () => { if (guardado) colocar(guardado.x, guardado.y); });
  let agarre = null;
  asa.addEventListener("pointerdown", (event) => {
    const caja = tira.getBoundingClientRect();
    agarre = { dx: event.clientX - caja.left, dy: event.clientY - caja.top };
    asa.setPointerCapture(event.pointerId);
    tira.classList.add("moviendo");
    event.preventDefault();
  });
  asa.addEventListener("pointermove", (event) => {
    if (!agarre) return;
    const marco = tira.parentElement.getBoundingClientRect();
    guardado = { x: (event.clientX - agarre.dx - marco.left) / marco.width, y: (event.clientY - agarre.dy - marco.top) / marco.height };
    colocar(guardado.x, guardado.y);
  });
  const soltar = () => {
    if (!agarre) return;
    agarre = null;
    tira.classList.remove("moviendo");
    try { localStorage.setItem(CLAVE, JSON.stringify(guardado)); } catch (error) { /* sin almacenamiento: no se recuerda */ }
  };
  asa.addEventListener("pointerup", soltar);
  asa.addEventListener("pointercancel", soltar);
  // Doble clic en el asa: la tira vuelve a su sitio.
  asa.addEventListener("dblclick", () => {
    guardado = null;
    tira.style.removeProperty("left");
    tira.style.removeProperty("top");
    try { localStorage.removeItem(CLAVE); } catch (error) { /* nada que borrar */ }
  });
}

function pintarEstante() {
  const estante = $("estante");
  const buscado = identidad($("buscar").value);
  const visibles = librosVisibles();
  const paginas = repartir(visibles);
  state.pagina = Math.max(0, Math.min(paginas.length - 1, state.pagina));
  pintarIndice();
  pintarPaginador(paginas.length);
  ocultarFicha();
  estante.innerHTML = "";
  if (!visibles.length) {
    estante.appendChild(control("p", {
      className: "estante-vacio",
      text: !state.libros.length
        ? "Aún no hay pacientes ni documentos guardados. Cada documento que guardes en DocuMed aparece aquí en el libro de su paciente."
        : (buscado ? "Ningún paciente coincide con la búsqueda." : "No hay libros en esta parte del índice."),
    }));
    return;
  }
  paginas[state.pagina].forEach((fila, numero) => {
    const repisa = REPISAS[numero];
    let x = LIBRERO.izq;
    fila.forEach((libro, puesto) => {
      const { lomo, alto, razon } = medidasDe(libro);
      const hueco = enColumna(repisa.piso, x) - enColumna(repisa.techo, x);
      const h = hueco * alto;
      const w = h * razon;
      // El ultimo de la repisa a veces descansa recargado en su vecino, si queda sitio a su derecha.
      const recargado = puesto === fila.length - 1 && puesto >= 2 && huellaDe(libro.nombre) % 2 === 0 && x + w + h * 0.2 < LIBRERO.der - 90;
      if (recargado) x += h * 0.105;
      // Ningun libro queda tapado por un poste: si lo tocaria, se coloca del otro lado.
      for (const [izq, der] of POSTES) {
        if (x + w > izq - 4 && x - (recargado ? h * 0.105 : 0) < der + 4) x = der + 8 + (recargado ? h * 0.105 : 0);
      }
      const base = enColumna(repisa.piso, x + w / 2) + repisa.apoyo;
      const estado = estadoDe(libro);
      const boton = control("button", {
        type: "button",
        className: ["tomo", estado, recargado ? "recargado" : ""].filter(Boolean).join(" "),
        "aria-label": `Abrir el expediente de ${libro.nombre}`,
      });
      boton.dataset.libro = libro.id;
      boton.style.setProperty("--x", porcentaje((x - ENCUADRE.x) / ENCUADRE.ancho));
      boton.style.setProperty("--y", porcentaje((base - h - ENCUADRE.y) / ENCUADRE.alto));
      boton.style.setProperty("--w", porcentaje(w / ENCUADRE.ancho));
      boton.style.setProperty("--h", porcentaje(h / ENCUADRE.alto));
      boton.style.setProperty("--ancho", w.toFixed(1));
      boton.style.setProperty("--razon", razon.toFixed(4));
      // Nombre en el tejuelo: en un renglon si cabe a lo largo del lomo; si no, en dos mas pequeños.
      const largo = h * 0.5;
      const corto = libro.nombre.length * w * 0.5 * 0.6 <= largo;
      const imagen = control("img", { src: `/estudio/lomo-${lomo.n}.webp`, alt: "" });
      imagen.draggable = false;
      const tejuelo = control("span", { className: corto ? "tejuelo" : "tejuelo doble" });
      tejuelo.appendChild(control("span", { className: "tomo-nombre", text: libro.nombre }));
      boton.append(imagen, tejuelo);
      if (estado === "reciente") boton.appendChild(control("span", { className: "cinta" }));
      if (estado === "pendiente") boton.appendChild(control("span", { className: "marca" }));
      boton.classList.toggle("fuera", Boolean(state.abierto) && state.abierto.id === libro.id);
      boton.addEventListener("click", () => abrirLibro(libro, boton));
      for (const evento of ["pointerenter", "focus"]) boton.addEventListener(evento, () => mostrarFicha(libro, boton, estado));
      for (const evento of ["pointerleave", "blur"]) boton.addEventListener(evento, ocultarFicha);
      estante.appendChild(boton);
      x += w + 2;
    });
    // Los postes negros del mueble van al frente: pasan por delante de los libros.
    for (const [izq, der] of POSTES) {
      const arriba = enColumna(repisa.techo, izq) + 2;
      const abajo = enColumna(repisa.piso, izq) + 1;
      const poste = control("span", { className: "poste" });
      poste.style.setProperty("--x", porcentaje((izq - ENCUADRE.x) / ENCUADRE.ancho));
      poste.style.setProperty("--y", porcentaje((arriba - ENCUADRE.y) / ENCUADRE.alto));
      poste.style.setProperty("--w", porcentaje((der - izq) / ENCUADRE.ancho));
      poste.style.setProperty("--h", porcentaje((abajo - arriba) / ENCUADRE.alto));
      estante.appendChild(poste);
    }
  });
}

// Ficha al pasar sobre un lomo. No lleva diagnostico ni otros datos sensibles: solo el nombre y la ultima fecha.
function mostrarFicha(libro, boton, estado) {
  const ficha = $("ficha");
  const notas = { pendiente: "Trámite de informe pendiente", reciente: "Actualizado recientemente", atenuado: "Sin actividad reciente" };
  ficha.innerHTML = `<strong>${esc(libro.nombre)}</strong><span>Abrir expediente</span>
    <span>Última actualización: ${esc(libro.reciente ? fechaDeRegistro(libro.reciente) : "sin documentos")}</span>
    ${notas[estado] ? `<span class="ficha-estado ${estado}">${notas[estado]}</span>` : ""}`;
  ficha.classList.remove("hidden");
  const marco = ficha.parentElement.getBoundingClientRect();
  const lomo = boton.getBoundingClientRect();
  const centro = lomo.left + lomo.width / 2 - marco.left;
  const mitad = ficha.offsetWidth / 2;
  ficha.style.left = `${Math.max(mitad + 8, Math.min(marco.width - mitad - 8, centro))}px`;
  // Arriba del lomo (que al señalarlo crece); si no cabe, debajo.
  const arriba = lomo.top - marco.top - lomo.height * 0.9 - ficha.offsetHeight - 10;
  ficha.style.top = `${arriba > 6 ? arriba : lomo.bottom - marco.top + 10}px`;
}

function ocultarFicha() {
  $("ficha").classList.add("hidden");
}

/* ---------- Libro abierto ---------- */

function listaHTML(lineas) {
  return lineas.length ? `<ul>${lineas.map((linea) => `<li>${esc(linea)}</li>`).join("")}</ul>` : "";
}

function antecedentesHTML(libro) {
  const paciente = libro.paciente || {};
  const ultima = libro.indicaciones[0];
  const edad = edadEn(paciente.patient_birth_date || (ultima && ultima.patient_birth_date), isoHoy());
  const peso = paciente.patient_weight || (ultima && ultima.weight);
  const talla = paciente.patient_height || (ultima && ultima.height);
  const ficha = [
    ["Diagnóstico", libro.diagnostico],
    ["Etapa TNM", (ultima && ultima.stage) || paciente.stage],
    ["ECOG", (ultima && ultima.ecog) || paciente.ecog],
    ["Alergias", (ultima && ultima.allergies) || paciente.allergies],
    ["Comórbidos", (ultima && ultima.comorbidities) || paciente.comorbidities],
    ["Nacimiento", paciente.patient_birth_date || (ultima && ultima.patient_birth_date)],
    ["Edad", edad == null ? "" : `${edad} años`],
    // El registro del paciente trae lo mas reciente: lo de sus ultimas indicaciones o lo modificado en Informes.
    ["Peso / talla", peso && talla ? `${peso} kg / ${talla} m` : ""],
  ].filter(([, valor]) => valor);
  const secuencia = ultima ? lineasDe(ultima.sequence).map((linea) => linea.replace(/^[-•*]\s*/, "")) : [];
  return `
    <h3 id="libroTitulo">${esc(libro.nombre)}</h3>
    ${ficha.length ? `<dl class="ficha">${ficha.map(([nombre, valor]) => `<dt>${esc(nombre)}</dt><dd>${esc(valor)}</dd>`).join("")}</dl>` : ""}
    <h4>Antecedentes</h4>
    ${ultima && (ultima.summary || secuencia.length)
      ? `${ultima.summary ? `<p>${esc(ultima.summary)}</p>` : ""}${secuencia.length ? `<ul class="antecedentes">${secuencia.map((linea) => `<li>${esc(linea)}</li>`).join("")}</ul>` : ""}
         <p class="hint">Tomados de las indicaciones del ${esc(fechaDeRegistro(ultima.fecha))}.</p>`
      : `<p class="hint">${libro.id === SIN_PACIENTE ? "Sin antecedentes: estos informes no están ligados a un paciente." : "Sin antecedentes capturados. Se toman del resumen y la secuencia de tratamiento de sus indicaciones médicas."}</p>`}
    ${libro.id === SIN_PACIENTE ? "" : `<div class="acciones-libro"><a href="/indicaciones.html?paciente=${encodeURIComponent(libro.nombre)}">Nuevas indicaciones</a><a href="/consentimiento.html?paciente=${encodeURIComponent(libro.nombre)}">Consentimiento informado</a><a href="/resumen.html?paciente=${encodeURIComponent(libro.nombre)}" data-requiere-mac>Resumen clínico</a><a href="/?informe=${encodeURIComponent(libro.nombre)}">Nuevo informe de aseguradora</a><a href="/?paciente=${encodeURIComponent(libro.nombre)}">Modificar datos</a><button type="button" class="borrar-paciente" id="borrarPaciente">Borrar paciente</button></div>`}
    <h4>Capítulos</h4>
    <div class="capitulos">${CAPITULOS.map(([tipo, titulo]) => `<button type="button" data-capitulo="${tipo}" aria-current="${tipo === state.capitulo}"><span>${titulo}</span><span class="cuenta">${libro[tipo].length}</span></button>`).join("")}</div>`;
}

function indicacionHTML(item) {
  const grupos = (item.groups || []).filter((grupo) => !grupo.none && grupo.items.some((med) => med.drug.trim()));
  const ciclos = item.calendar && item.calendar.cycles ? `${item.calendar.cycles} ciclo(s) cada ${item.calendar.cycle_days} días` : "";
  return `<div class="registro">
    <div class="registro-cabeza"><span class="registro-titulo">${esc(item.scheme_name || "Indicaciones")}${item.cycle_number ? ` · ciclo ${esc(item.cycle_number)}` : ""}</span><span class="registro-fecha">${esc(fechaDeRegistro(item.fecha))}</span></div>
    <p>${esc([item.scheme_drugs, item.application_date ? `aplicación ${ddmmaaaa(item.application_date)}` : "", ciclos].filter(Boolean).join(" · "))}</p>
    ${grupos.map((grupo) => `<p><b>${esc(grupo.title)}</b></p>${listaHTML(grupo.items.filter((med) => med.drug.trim()).map((med) => textoMedicamentoDe(med, item)))}`).join("")}
    <div class="enlaces"><a href="/indicaciones.html?id=${encodeURIComponent(item.id)}">Abrir indicaciones</a></div>
  </div>`;
}

function consentimientoHTML(item) {
  const signers = (item.signing && item.signing.signers) || [];
  const firmados = signers.filter((signer) => signer.status === "firmado").length;
  const sello = item.signed_pdf
    ? '<span class="sello llena">Firmado</span>'
    : (signers.length ? `<span class="sello pendiente">En firma ${firmados} de ${signers.length}</span>` : "");
  return `<div class="registro">
    <div class="registro-cabeza"><span class="registro-titulo">Consentimiento informado${item.scheme_name ? ` · ${esc(item.scheme_name)}` : ""}</span>${sello || `<span class="registro-fecha">${esc(fechaDeRegistro(item.fecha))}</span>`}</div>
    <p>${esc(item.diagnosis || "")}</p>
    ${signers.length ? `<p class="registro-fecha">${signers.map((signer) => `${esc(signer.signed_name || signer.name || signer.role)}: ${signer.status === "firmado" ? `firmó el ${esc(fechaDeRegistro(signer.signed_at))}` : "pendiente"}`).join(" · ")}</p>` : ""}
    <div class="enlaces">
      ${item.signed_pdf ? `<a href="/files/consentimientos/${encodeURIComponent(item.signed_pdf)}" target="_blank" rel="noreferrer">Abrir documento firmado (PDF)</a>` : ""}
      <a href="/consentimiento.html?id=${encodeURIComponent(item.id)}">Abrir consentimiento</a>
    </div>
  </div>`;
}

function cotizacionHTML(item) {
  const ciclo = (item.sections || []).reduce((suma, sec) => suma + sec.items.reduce((s, entry) => s + (numero(entry.qty) || 0) * (numero(entry.price) || 0), 0), 0);
  const ciclos = parseInt(item.cycles, 10) || 1;
  return `<div class="registro">
    <div class="registro-cabeza"><span class="registro-titulo">${esc(item.plan || item.scheme_name || "Cotización")}</span><span class="registro-fecha">${esc(fechaDeRegistro(item.fecha))}</span></div>
    <p>${esc(dinero(ciclo))} por ciclo · ${esc(dinero(ciclo * ciclos))} por ${ciclos} ciclo(s)</p>
    <div class="enlaces"><a href="/cotizacion.html?id=${encodeURIComponent(item.id)}" data-requiere-mac>Abrir cotización</a></div>
  </div>`;
}

function diaHTML(dia) {
  const tiempos = ["Basal", "30", "45", "60", "90", "120", "150", "180"];
  const signos = Object.entries(dia.vitals || {}).filter(([, valores]) => valores.some(Boolean));
  const aplicados = (dia.meds || []).filter((med) => med.start || med.end || med.applied || med.reaction || med.notes);
  const pares = (objeto) => Object.entries(objeto || {}).filter(([, valor]) => valor);
  const textos = [...pares(dia.verifiers), ...pares(dia.assessment), ...pares(dia.notes), ...pares(dia.reports)];
  const balance = pares(dia.balance);
  if (!signos.length && !aplicados.length && !textos.length && !balance.length) {
    return `<p class="dia-titulo">${esc(dia.title)}</p><p class="hint">Sin datos capturados.</p>`;
  }
  return `<p class="dia-titulo">${esc(dia.title)}${dia.date ? ` · ${esc(dia.date)}` : ""}</p>
    ${signos.length ? `<div class="grafica-dia">${graficaSignosHTML(dia.vitals)}</div>` : ""}
    ${signos.length ? `<table class="tabla-signos"><thead><tr><th>Signo</th>${tiempos.map((t) => `<th>${t}</th>`).join("")}</tr></thead>
      <tbody>${signos.map(([nombre, valores]) => `<tr><td>${esc(nombre)}</td>${tiempos.map((_, i) => `<td>${esc(valores[i] || "")}</td>`).join("")}</tr>`).join("")}</tbody></table>` : ""}
    ${aplicados.length ? `<table class="tabla-signos"><thead><tr><th>Medicamento</th><th>Inicio</th><th>Término</th><th>Aplicó</th><th>RAM</th><th>Observaciones</th></tr></thead>
      <tbody>${aplicados.map((med) => `<tr><td>${esc(`${med.drug} ${med.dose}`)}</td><td>${esc(med.start)}</td><td>${esc(med.end)}</td><td>${esc(med.applied)}</td><td>${esc(med.reaction)}</td><td>${esc(med.notes)}</td></tr>`).join("")}</tbody></table>` : ""}
    ${balance.length ? `<p><b>Balance de líquidos (ml):</b> ${esc(balance.map(([nombre, valor]) => `${nombre} ${valor}`).join(" · "))}</p>` : ""}
    ${textos.map(([nombre, valor]) => `<p><b>${esc(nombre)}:</b> ${esc(valor)}</p>`).join("")}`;
}

function bitacoraHTML(item) {
  const llena = item.filled && item.filled.days && item.filled.days.length;
  return `<div class="registro">
    <div class="registro-cabeza"><span class="registro-titulo">${esc(item.scheme_name || "Bitácora")}${item.cycle_number ? ` · ciclo ${esc(item.cycle_number)}` : ""}</span>
      <span class="sello ${llena ? "llena" : "pendiente"}">${llena ? (item.filled_pdf ? "Hoja llena (PDF)" : (item.filled_file ? "Hoja llena" : "Signos capturados")) : (item.sheet_id ? "En Google Sheets" : "Pendiente de llenar")}</span></div>
    <p class="registro-fecha">${item.nurse_name ? `Enfermero: ${esc(item.nurse_name)} · ` : ""}Aplicación ${esc(fechaDeRegistro(item.fecha)) || "sin fecha"}${llena ? ` · ${item.filled_pdf || item.filled_file ? "hoja recibida" : "captura"} del ${esc(fechaDeRegistro(item.filled_at))} · ${item.filled.captured} dato(s) capturados` : ""}</p>
    ${llena ? `<details ${item.filled.captured ? "open" : ""}><summary>Signos vitales y anotaciones durante la quimioterapia</summary>${item.filled.days.map(diaHTML).join("")}</details>` : `<p class="hint">${item.sheet_id
      ? "Cuando enfermería termine de llenar la hoja en Google Sheets, usa «Traer hoja llena de Google»: aquí quedarán los signos y las anotaciones."
      : "Cuando enfermería termine, sube la hoja llena desde la Bitácora y aquí quedarán los signos y las anotaciones."}</p>`}
    <div class="enlaces">
      <a href="/bitacora.html?id=${encodeURIComponent(item.id)}">Abrir bitácora</a>
      ${llena && item.filled_pdf ? `<a href="/files/bitacoras/${encodeURIComponent(item.filled_pdf)}" target="_blank" rel="noreferrer">Abrir hoja llena (PDF)</a>` : ""}
      ${llena && !item.filled_pdf ? `<a href="/files/bitacoras/${encodeURIComponent(item.filled_file)}" download>Descargar hoja llena (.xlsx)</a>` : ""}
      ${item.sheet_url ? `<a href="${esc(item.sheet_url)}" target="_blank" rel="noreferrer">Ver en Google Sheets</a>` : ""}
      ${item.sheet_id ? `<button type="button" class="traer-hoja" data-requiere-mac data-traer="${esc(item.id)}">${llena ? "Actualizar desde Google" : "Traer hoja llena de Google"}</button>` : ""}
    </div>
  </div>`;
}

// Estados del tramite de un informe ante la aseguradora.
const ESTADOS_TRAMITE = ["Generado", "Enviado", "En revisión", "Autorizado", "Rechazado"];

function informeHTML(item) {
  const estado = ESTADOS_TRAMITE.includes(item.status) ? item.status : ESTADOS_TRAMITE[0];
  const sello = estado === "Autorizado" ? "llena" : "pendiente";
  // Los informes sueltos (anteriores a la Biblioteca) no tienen registro donde guardar el seguimiento.
  const seguimiento = item.id ? `<div class="tramite" data-informe="${esc(item.id)}">
      <label>Estado del trámite<select data-campo="status">${ESTADOS_TRAMITE.map((nombre) => `<option${nombre === estado ? " selected" : ""}>${nombre}</option>`).join("")}</select></label>
      <label>Folio de la aseguradora<input data-campo="folio" value="${esc(item.folio || "")}" /></label>
      <label class="tramite-nota">Nota de seguimiento<input data-campo="status_note" value="${esc(item.status_note || "")}" placeholder="Ej. pidieron estudios, autorizado por 3 ciclos" /></label>
    </div>` : "";
  return `<div class="registro">
    <div class="registro-cabeza"><span class="registro-titulo">${esc(item.template_name || "Informe médico")}</span>
      ${item.id ? `<span class="sello ${sello}">${esc(estado)}</span>` : `<span class="registro-fecha">${esc(fechaDeRegistro(item.fecha))}</span>`}</div>
    <p class="registro-fecha">Generado el ${esc(fechaDeRegistro(item.fecha)) || "sin fecha"}${item.status_date ? ` · ${esc(estado.toLowerCase())} desde el ${esc(fechaDeRegistro(item.status_date))}` : ""}${item.folio ? ` · folio ${esc(item.folio)}` : ""}</p>
    ${seguimiento}
    <div class="enlaces"><a href="/files/generated/${encodeURIComponent(item.file)}" target="_blank" rel="noreferrer">Abrir PDF</a></div>
  </div>`;
}

// Guarda el seguimiento del tramite al cambiar cualquiera de sus cuadros.
async function guardarTramite(caja) {
  const item = state.abierto.informes.find((informe) => informe.id === caja.dataset.informe);
  if (!item) return;
  const antes = item.status;
  for (const control of caja.querySelectorAll("[data-campo]")) item[control.dataset.campo] = control.value.trim();
  if (item.status !== antes) item.status_date = isoHoy();
  // "fecha" es solo para ordenar en pantalla; el resto del registro se conserva tal cual.
  const { fecha, ...registro } = item;
  await postJson("/api/informes", registro);
  pintarLibro();
  setStatus(`Trámite ${item.template_name || "del informe"}: ${item.status}${item.folio ? `, folio ${item.folio}` : ""}.`);
}

function resumenHTML(item) {
  const ciclos = (item.cycles || []).length;
  return `<div class="registro">
    <div class="registro-cabeza"><span class="registro-titulo">Resumen clínico</span><span class="registro-fecha">${esc(fechaDeRegistro(item.fecha))}</span></div>
    <p>${esc([`${ciclos} ciclo(s) resumidos`, item.oncologic_prognosis ? `pronóstico oncológico: ${item.oncologic_prognosis}` : ""].filter(Boolean).join(" · "))}</p>
    ${item.current_condition ? `<p>${esc(item.current_condition)}</p>` : ""}
    <div class="enlaces"><a href="/resumen.html?id=${encodeURIComponent(item.id)}" data-requiere-mac>Abrir resumen</a></div>
  </div>`;
}

function capituloHTML(libro) {
  const pintores = { indicaciones: indicacionHTML, consentimientos: consentimientoHTML, cotizaciones: cotizacionHTML, bitacoras: bitacoraHTML, informes: informeHTML, resumenes: resumenHTML };
  const titulo = CAPITULOS.find(([tipo]) => tipo === state.capitulo)[1];
  const items = libro[state.capitulo];
  return `<h4 style="margin-top:0">${esc(titulo)}</h4>${items.length ? items.map(pintores[state.capitulo]).join("") : `<p class="vacio-capitulo">Este paciente no tiene ${esc(titulo.toLowerCase())} guardadas.</p>`}`;
}

function pintarLibro() {
  const libro = state.abierto;
  $("paginaIzquierda").innerHTML = antecedentesHTML(libro);
  $("paginaDerecha").innerHTML = capituloHTML(libro);
  // Cada grafica se traza desde el inicio al abrir el capitulo.
  $("paginaDerecha").querySelectorAll(".grafica-dia").forEach((grafica) => trazarGrafica(grafica, {}));
  $("paginaDerecha").querySelectorAll("[data-traer]").forEach((boton) => {
    boton.addEventListener("click", () => traerHojaLlena(boton).catch((error) => {
      boton.disabled = false;
      boton.textContent = "Reintentar";
      setStatus(error.message);
    }));
  });
  $("paginaDerecha").querySelectorAll(".tramite").forEach((caja) => {
    caja.addEventListener("change", () => guardarTramite(caja).catch((error) => setStatus(error.message)));
  });
  const borrar = $("borrarPaciente");
  if (borrar) borrar.addEventListener("click", () => borrarPaciente().catch((error) => setStatus(error.message)));
  $("paginaIzquierda").querySelectorAll("[data-capitulo]").forEach((boton) => {
    boton.addEventListener("click", () => {
      state.capitulo = boton.dataset.capitulo;
      pintarLibro();
      $("paginaDerecha").scrollTop = 0;
    });
  });
}

// Trae de Google Sheets la hoja que lleno enfermeria, sin pedirsela a nadie: la guarda en la bitacora
// (signos, verificadores, balance) y su PDF en la Biblioteca. Se puede repetir si enfermeria agrega datos.
async function traerHojaLlena(boton) {
  const libro = state.abierto;
  const lista = libro.bitacoras;
  const indice = lista.findIndex((item) => item.id === boton.dataset.traer);
  if (indice < 0) return;
  boton.disabled = true;
  boton.textContent = "Trayendo de Google…";
  setStatus("Trayendo la hoja llena de Google Sheets…");
  const data = await postJson("/api/bitacoras/google/recoger", { id: boton.dataset.traer });
  // "fecha" es solo para ordenar en pantalla: se conserva la que ya tenia.
  lista[indice] = { ...data.item, fecha: lista[indice].fecha };
  pintarLibro();
  setStatus(data.item.filled && data.item.filled.captured
    ? `Hoja llena traída de Google: ${data.item.filled.captured} dato(s) capturados. Ya puedes imprimir la bitácora con sus signos.`
    : "Se trajo la hoja, pero viene sin datos capturados: ¿ya terminó enfermería?");
}

async function borrarPaciente() {
  const libro = state.abierto;
  const partes = CAPITULOS.filter(([tipo]) => libro[tipo].length).map(([tipo, titulo]) => `${libro[tipo].length} ${titulo.toLowerCase()}`);
  const aviso = `¿Borrar a ${libro.nombre} de DocuMed?\n\nSe borran sus datos${partes.length ? ` y sus documentos: ${partes.join(", ")}` : " (no tiene documentos guardados)"}.\n\nLas hojas que ya estén en Google Sheets no se borran de tu Drive.`;
  if (!window.confirm(aviso)) return;
  await postJson("/api/patients/delete", { name: libro.nombre });
  state.libros = state.libros.filter((item) => item !== libro);
  regresarA = null;
  cerrarLibro();
  pintarResumen();
  pintarEstante();
  setStatus(`Paciente borrado: ${libro.nombre}.`);
}

function pintarResumen() {
  const documentos = state.libros.reduce((suma, libro) => suma + libro.total, 0);
  $("resumen").textContent = `${state.libros.filter((libro) => libro.id !== SIN_PACIENTE).length} paciente(s) · ${documentos} documento(s)`;
}

let regresarA = null;

function abrirLibro(libro, origen) {
  state.abierto = libro;
  // Se abre en el primer capitulo que tenga algo.
  state.capitulo = (CAPITULOS.find(([tipo]) => libro[tipo].length) || CAPITULOS[0])[0];
  regresarA = origen || null;
  ocultarFicha();
  // Las tapas y la cubierta son del color del lomo que se saco del librero.
  $("libroAbierto").style.setProperty("--lomo", libro.id === SIN_PACIENTE ? "#5d6470" : colorDe(libro.nombre));
  $("tapa").textContent = libro.nombre;
  pintarLibro();
  $("libroAbierto").classList.remove("abierto");
  $("libroAbierto").classList.remove("hidden");
  document.body.classList.add("consultando");
  marcarFuera();
  // Una pausa minima: el navegador debe pintar la tapa cerrada antes de girarla.
  setTimeout(() => $("libroAbierto").classList.add("abierto"), 60);
  $("cerrarLibro").focus();
}

function cerrarLibro() {
  $("libroAbierto").classList.add("hidden");
  $("libroAbierto").classList.remove("abierto");
  document.body.classList.remove("consultando");
  state.abierto = null;
  marcarFuera();
  if (regresarA && regresarA.isConnected) regresarA.focus();
}

// El libro que esta en el escritorio deja su hueco en el librero.
function marcarFuera() {
  $("estante").querySelectorAll(".tomo").forEach((boton) => {
    boton.classList.toggle("fuera", Boolean(state.abierto) && boton.dataset.libro === state.abierto.id);
  });
}

// En el iPad un PDF abierto aparte deja la pantalla sin forma de volver: los documentos se abren con la hoja de
// Compartir de Apple (Ver, Imprimir, Guardar en Archivos, Mail, WhatsApp).
const BIBLIOTECA_EN_IPAD = /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);

async function compartirDocumento(enlace) {
  const ruta = enlace.getAttribute("href");
  const nombre = decodeURIComponent(ruta.split("/").pop());
  try {
    const respuesta = await fetch(ruta);
    if (!respuesta.ok) throw new Error("Este documento no está en el iPad: vuelve a pasar el respaldo completo desde la Mac.");
    const blob = await respuesta.blob();
    const archivo = new File([blob], nombre, { type: blob.type || "application/pdf" });
    if (navigator.canShare && navigator.canShare({ files: [archivo] })) {
      await navigator.share({ files: [archivo], title: nombre });
    } else {
      window.open(URL.createObjectURL(blob), "_blank");
    }
  } catch (error) {
    if (error && error.name !== "AbortError") setStatus(error.message);
  }
}

document.addEventListener("click", (evento) => {
  const enlace = evento.target.closest && evento.target.closest('a[href^="/files/"]');
  if (!enlace || !BIBLIOTECA_EN_IPAD) return;
  evento.preventDefault();
  compartirDocumento(enlace);
});

document.addEventListener("DOMContentLoaded", async () => {
  try {
    const [patients, indicaciones, cotizaciones, bitacoras, informes, consentimientos, resumenes] = await Promise.all([
      api("/api/patients"), api("/api/indicaciones"), api("/api/cotizaciones"), api("/api/bitacoras"), api("/api/informes"),
      api("/api/consentimientos"), api("/api/resumenes"),
    ]);
    state.libros = armarLibros({
      patients: patients.items, indicaciones: indicaciones.items, consentimientos: consentimientos.items, cotizaciones: cotizaciones.items,
      bitacoras: bitacoras.items, informes: informes.items, resumenes: resumenes.items, sueltos: informes.sueltos || [],
    });
    pintarResumen();
    pintarEstante();
    $("buscar").addEventListener("input", () => { state.pagina = 0; pintarEstante(); });
    $("cerrarLibro").addEventListener("click", cerrarLibro);
    $("abrirIndice").addEventListener("click", () => desplegarIndice($("panelIndice").classList.contains("hidden")));
    document.addEventListener("pointerdown", (event) => { if (!$("tira").contains(event.target)) desplegarIndice(false); });
    tiraMovil();
    document.addEventListener("keydown", (event) => { if (event.key !== "Escape") return; if (state.abierto) cerrarLibro(); else desplegarIndice(false); });
    // biblioteca.html?paciente=Nombre abre directamente ese libro.
    const pedido = identidad(new URLSearchParams(location.search).get("paciente"));
    const libro = pedido && state.libros.find((item) => item.id === pedido);
    if (libro) abrirLibro(libro, null);
  } catch (error) {
    setStatus(error.message);
  }
});
