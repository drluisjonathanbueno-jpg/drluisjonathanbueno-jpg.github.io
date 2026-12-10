// Modulo "Inventario y costos": listado de medicamentos con su costo por presentacion.
// Es el mismo catalogo de precios que usa la Cotizacion (/api/precios). El costo de un medicamento nuevo
// se toma de farmaciasespecializadas.com; el que se ajusta a mano se recuerda como ultimo costo manual.

// Servicios que la Cotizacion cobra por hora o por dia: tienen costo, pero no presentacion ni existencias.
const SERVICIOS_INVENTARIO = [
  "Área de infusión (por hora)", "Insumos y desechables (por día)", "Honorarios de enfermería (por día)", "Honorarios médicos (por día)",
];

// Farmacias de referencia: no permiten consultas automaticas, asi que se abre su busqueda en el navegador
// y el costo que se vea ahi se anota a mano como "costo de referencia".
const REFERENCIAS = [
  { nombre: "Farmacia San Pablo", buscar: (texto) => `https://www.farmaciasanpablo.com.mx/search?text=${encodeURIComponent(texto)}` },
];

const state = { items: [] };

function abrirReferencia(referencia, texto) {
  const buscado = String(texto || "").trim();
  if (!buscado) return setStatus("Escribe primero el nombre del medicamento.");
  window.open(referencia.buscar(buscado), "_blank", "noopener");
  return setStatus(`Se abrió ${referencia.nombre} con "${buscado}". Anota el precio que veas en "Costo de referencia".`);
}

function esServicio(item) {
  return /\(por (hora|d[ií]a)\)/i.test(item.name || "");
}

function fechaCorta(iso) {
  return ddmmaaaa(String(iso || "").slice(0, 10));
}

// "CISPLATINO" o "etopósido" como "Cisplatino", "Etopósido".
function nombrePropio(texto) {
  const limpio = String(texto || "").trim().toLowerCase();
  return limpio.replace(/(^|[\s(/-])(\p{L})/gu, (_, antes, letra) => antes + letra.toUpperCase());
}

// Contenido de la presentacion en la unidad de la dosis: "50MG/50ML ... C/1" son 50; "100MG/5ML ... C/10" son 1000.
function contenidoDe(presentacion) {
  const texto = String(presentacion || "").toLowerCase();
  const dosis = /(\d+(?:\.\d+)?)\s*(mg|mcg|g|ui)\b/.exec(texto);
  if (!dosis) return "";
  const piezas = /\bc\/\s*(\d+)(?!\s*(?:ml|mg|g\b|\d|\.))/.exec(texto);
  return String(Number(dosis[1]) * (piezas ? Number(piezas[1]) : 1));
}

async function guardar(item) {
  const { _fila, ...datos } = item;
  const saved = await postJson("/api/precios", datos);
  Object.assign(item, saved.item);
  return item;
}

/* ---------- Busqueda en la farmacia ---------- */

// Farmacias que DocuMed consulta sola (clave que entiende el servidor y nombre que se muestra).
// El orden es el de preferencia: la referencia principal es Farmacias Especializadas y la segunda, Aros Medicamentos.
// Aros muestra su catalogo pero no publica precios (cotiza a solicitud): su costo se anota a mano como referencia.
const FARMACIAS = [
  { clave: "especializadas", nombre: "Farmacias Especializadas" },
  { clave: "aros", nombre: "Aros Medicamentos", porCotizacion: true },
  { clave: "farmasmart", nombre: "Farmasmart" },
  { clave: "lapaz", nombre: "Farmacia La Paz" },
];
const AROS_PRESUPUESTO = "https://arosmedicamentos.com/solicitar-presupuesto/";
// De donde puede venir un costo de referencia anotado a mano.
const ORIGENES_REFERENCIA = ["Aros Medicamentos", "Farmasmart", "Farmacia La Paz", "Farmacia San Pablo", "Otra"];

function ordenDeFarmacia(nombre) {
  const lugar = FARMACIAS.findIndex((farmacia) => farmacia.nombre === nombre);
  return lugar < 0 ? FARMACIAS.length : lugar;
}

function precioVisible(resultado) {
  return numero(resultado.price) === null ? "por cotización" : dinero(numero(resultado.price));
}

async function buscarEnFarmacia(texto, fuente = "especializadas") {
  const data = await api(`/api/farmacia/buscar?fuente=${encodeURIComponent(fuente)}&q=${encodeURIComponent(texto)}`);
  return data.items.map((item) => ({ ...item, fuente }));
}

// Busca en todas las farmacias a la vez; si una falla, se muestran las demas y se avisa cual fallo.
async function buscarEnTodas(texto) {
  const respuestas = await Promise.allSettled(FARMACIAS.map((farmacia) => buscarEnFarmacia(texto, farmacia.clave)));
  const fallas = respuestas.map((respuesta, i) => (respuesta.status === "rejected" ? `${FARMACIAS[i].nombre}: ${respuesta.reason.message}` : "")).filter(Boolean);
  if (fallas.length === FARMACIAS.length) throw new Error(fallas.join(" · "));
  return { resultados: respuestas.flatMap((respuesta) => (respuesta.status === "fulfilled" ? respuesta.value : [])), fallas };
}

function yaEnInventario(resultado) {
  return state.items.some((item) => (resultado.url && item.web_url === resultado.url) || identidad(item.web_name || item.presentation) === identidad(resultado.name));
}

// Presentaciones que ofrece la farmacia, con su costo: se marcan una o varias y se agregan juntas.
function pintarResultados(resultados, buscado) {
  const cont = $("resultados");
  cont.innerHTML = "";
  if (!resultados.length) {
    cont.appendChild(control("p", { className: "hint", text: `La farmacia no muestra resultados para "${buscado}". Prueba con el nombre genérico o agrégalo sin buscar y escribe el costo.` }));
    return;
  }
  const casillas = [];
  const barra = control("div", { className: "inv-seleccion" });
  const todas = control("button", { type: "button", text: "Marcar todas" });
  const agregar = control("button", { type: "button", className: "primary" });
  const marcadas = () => casillas.filter(({ casilla }) => casilla.checked && !casilla.disabled);
  const rotular = () => {
    const n = marcadas().length;
    agregar.textContent = n ? `Agregar ${n} seleccionada(s)` : "Agregar seleccionadas";
    agregar.disabled = !n;
    const libres = casillas.filter(({ casilla }) => !casilla.disabled);
    todas.textContent = libres.length && libres.every(({ casilla }) => casilla.checked) ? "Desmarcar todas" : "Marcar todas";
    todas.disabled = !libres.length;
  };
  for (const resultado of [...resultados].sort((a, b) => ordenDeFarmacia(a.source) - ordenDeFarmacia(b.source) || a.name.localeCompare(b.name, "es"))) {
    const existe = yaEnInventario(resultado);
    const fila = control("label", { className: `inv-resultado${existe ? " existe" : ""}` });
    const casilla = control("input", { type: "checkbox" });
    casilla.disabled = existe;
    casilla.addEventListener("change", rotular);
    const texto = control("div");
    texto.append(
      control("strong", { text: resultado.name }),
      control("span", { className: "hint", text: [resultado.source, nombrePropio(resultado.molecule), resultado.lab, resultado.stock === false ? "sin existencia" : "", existe ? "ya está en el inventario" : ""].filter(Boolean).join(" · ") }),
    );
    fila.append(casilla, texto, control("span", { className: "inv-precio", text: precioVisible(resultado) }));
    cont.appendChild(fila);
    casillas.push({ casilla, resultado });
  }
  todas.addEventListener("click", () => {
    const libres = casillas.filter(({ casilla }) => !casilla.disabled);
    const marcar = !libres.every(({ casilla }) => casilla.checked);
    libres.forEach(({ casilla }) => { casilla.checked = marcar; });
    rotular();
  });
  agregar.addEventListener("click", async () => {
    const elegidas = marcadas();
    agregar.disabled = true;
    const agregados = [];
    try {
      for (const { resultado } of elegidas) {
        const item = await guardar({
          name: nombrePropio(resultado.molecule) || nombrePropio(buscado), presentation: resultado.name, content: contenidoDe(resultado.name),
          price: resultado.price, web_price: resultado.price, web_name: resultado.name, web_url: resultado.url, web_at: new Date().toISOString(),
          web_source: resultado.source || "", web_fuente: resultado.fuente || "especializadas",
          stock: "",
        });
        state.items.push(item);
        agregados.push(item);
      }
      const sinCosto = agregados.filter((item) => numero(item.price) === null).length;
      setStatus(`${agregados.length} presentación(es) agregadas${sinCosto ? `; ${sinCosto} sin costo (Aros cotiza a solicitud): anótalo cuando te lo coticen` : " con el costo de su farmacia"}. Revisa el contenido de cada una.`);
    } catch (error) {
      setStatus(`${agregados.length ? `Se agregaron ${agregados.length}; ` : ""}${error.message}`);
    }
    pintarTodo();
    pintarResultados(resultados, buscado);
  });
  barra.append(todas, agregar, control("span", { className: "hint", text: "Costos en pesos. Aros Medicamentos no publica precios: se piden por cotización." }));
  cont.prepend(barra);
  rotular();
}

// Vuelve a consultar el costo de la farmacia para una presentacion ya guardada.
async function actualizarDeFarmacia(item) {
  setStatus(`Consultando el costo de ${item.name} en la farmacia...`);
  const resultados = await buscarEnFarmacia(item.web_name || item.name, item.web_fuente || "especializadas");
  const mismo = resultados.find((resultado) => item.web_url && resultado.url === item.web_url)
    || resultados.find((resultado) => identidad(resultado.name) === identidad(item.web_name || item.presentation));
  if (!mismo) {
    $("buscarMedicamento").value = item.name;
    pintarResultados(resultados, item.name);
    throw new Error(`La farmacia ya no muestra esa presentación de ${item.name}. Arriba están las que ofrece ahora.`);
  }
  const cambio = numero(mismo.price) !== numero(item.web_price);
  item.web_price = mismo.price;
  item.web_at = new Date().toISOString();
  // El costo manual manda: el de la farmacia solo se aplica si es el que estaba en uso.
  if (item.price_source !== "manual") item.price = mismo.price;
  await guardar(item);
  pintarTodo();
  setStatus(`${item.name}: la farmacia marca ${dinero(numero(mismo.price))}${cambio ? " (cambió)" : " (sin cambio)"}${item.price_source === "manual" ? "; se conserva tu costo manual" : ""}.`);
}

/* ---------- Listado ---------- */

function notaDeCosto(item) {
  const partes = [];
  if (numero(item.web_price) !== null) partes.push(`${item.web_source || "Farmacias Especializadas"}: ${dinero(numero(item.web_price))}${item.web_at ? ` (${fechaCorta(item.web_at)})` : ""}`);
  if (numero(item.ref_price) !== null) partes.push(`Referencia ${item.ref_source || REFERENCIAS[0].nombre}: ${dinero(numero(item.ref_price))}${item.ref_at ? ` (${fechaCorta(item.ref_at)})` : ""}`);
  if (numero(item.manual_price) !== null) partes.push(`Último costo manual: ${dinero(numero(item.manual_price))}${item.manual_at ? ` (${fechaCorta(item.manual_at)})` : ""}`);
  if (numero(item.price) !== null) partes.push(`En uso: ${item.price_source === "web" ? "el de la farmacia" : "el manual"}`);
  return partes.join(" · ") || "Sin costo: escríbelo o búscalo en la farmacia.";
}

function filaDe(item, servicio) {
  const fila = control("div", { className: `inv-fila${servicio ? " servicio" : ""}` });
  const nota = control("p", { className: "hint inv-nota", text: notaDeCosto(item) });
  const campos = servicio
    ? [["name", "Servicio", "inv-nombre", {}], ["price", "Costo (MXN)", "", { inputmode: "decimal" }]]
    : [
      ["name", "Medicamento", "inv-nombre", {}], ["presentation", "Presentación", "inv-presentacion", {}],
      ["content", "Contenido", "", { inputmode: "decimal" }], ["price", "Costo por presentación (MXN)", "", { inputmode: "decimal" }],
      ["stock", "Existencias (piezas)", "", { inputmode: "numeric" }],
      ["ref_price", "Costo de referencia (MXN)", "inv-referencia", { inputmode: "decimal" }],
      ["ref_source", "Origen de la referencia", "inv-referencia", {}],
    ];
  for (const [key, etiqueta, clase, attrs] of campos) {
    const label = control("label", { className: clase });
    label.append(etiqueta);
    const input = key === "ref_source"
      ? selector(ORIGENES_REFERENCIA.includes(item.ref_source) ? item.ref_source : ORIGENES_REFERENCIA[0], ORIGENES_REFERENCIA)
      : entrada(item[key], attrs);
    // Se guarda al terminar de escribir en el cuadro (al salir de el).
    input.addEventListener("change", async () => {
      item[key] = input.value.trim();
      if (key === "ref_price") {
        item.ref_at = item.ref_price ? new Date().toISOString() : "";
        // Sin origen elegido, la referencia anotada a mano se toma como cotizacion de Aros (la segunda referencia).
        if (!ORIGENES_REFERENCIA.includes(item.ref_source)) item.ref_source = ORIGENES_REFERENCIA[0];
      }
      if (!String(item.name || "").trim()) return setStatus("Escribe el nombre para guardar el renglón.");
      try {
        await guardar(item);
        nota.textContent = notaDeCosto(item);
        acciones.replaceWith(acciones = accionesDe(item, servicio));
        return setStatus(key === "price" ? `${item.name}: costo ${dinero(numero(item.price) || 0)} guardado${item.price_source === "manual" ? " como costo manual" : ""}.` : `${item.name}: guardado.`);
      } catch (error) {
        return setStatus(error.message);
      }
    });
    label.appendChild(input);
    fila.appendChild(label);
  }
  let acciones = accionesDe(item, servicio);
  fila.append(nota, acciones);
  item._fila = fila;
  return fila;
}

function accionesDe(item, servicio) {
  const acciones = control("div", { className: "inv-acciones" });
  const boton = (texto, accion, clase = "") => {
    const b = control("button", { type: "button", text: texto, className: clase });
    b.addEventListener("click", () => accion().catch((error) => setStatus(error.message)));
    acciones.appendChild(b);
  };
  const usar = (precio, origen) => async () => {
    item.price = precio;
    await guardar(item);
    pintarTodo();
    setStatus(`${item.name}: ahora se usa el costo ${origen}, ${dinero(numero(precio))}.`);
  };
  const propia = FARMACIAS.find((farmacia) => farmacia.clave === (item.web_fuente || "especializadas")) || FARMACIAS[0];
  const actualizable = Boolean(item.web_url || item.web_name) && !propia.porCotizacion;
  if (!servicio) boton(actualizable ? "Actualizar de la farmacia" : "Buscar en las farmacias", async () => {
    if (actualizable) return actualizarDeFarmacia(item);
    $("buscarMedicamento").value = item.name;
    $("buscarForm").requestSubmit();
    return $("buscarForm").scrollIntoView({ block: "center" });
  });
  const web = numero(item.web_price);
  const manual = numero(item.manual_price);
  if (web !== null && numero(item.price) !== web) boton("Usar costo de la farmacia", usar(item.web_price, "de la farmacia"));
  if (manual !== null && numero(item.price) !== manual) boton("Usar último costo manual", usar(item.manual_price, "manual"));
  if (!servicio) {
    for (const farmacia of FARMACIAS.filter((otra) => otra.clave !== (item.web_fuente || (item.web_url ? "especializadas" : "")))) {
      boton(`Comparar en ${farmacia.nombre}`, () => compararEn(item, farmacia));
    }
    for (const referencia of REFERENCIAS) boton(`Buscar en ${referencia.nombre}`, async () => abrirReferencia(referencia, item.name));
    const ref = numero(item.ref_price);
    if (ref !== null && numero(item.price) !== ref) boton("Usar costo de referencia", usar(item.ref_price, "de referencia"));
  }
  if (item.web_url) acciones.appendChild(control("a", { href: item.web_url, target: "_blank", rel: "noreferrer", text: "Ver en la farmacia" }));
  boton("Quitar", async () => {
    if (!window.confirm(`¿Quitar ${item.name || "este renglón"} del inventario? La Cotización ya no tendrá su costo.`)) return;
    if (item.id) await postJson("/api/precios/delete", { id: item.id });
    state.items.splice(state.items.indexOf(item), 1);
    pintarTodo();
    setStatus("Renglón quitado del inventario.");
  }, "link-button");
  return acciones;
}

// Precios de otra farmacia para un medicamento ya guardado: se listan bajo su renglon y uno se toma como referencia.
async function compararEn(item, farmacia) {
  setStatus(`Buscando ${item.name} en ${farmacia.nombre}...`);
  const resultados = await buscarEnFarmacia(item.name, farmacia.clave);
  const fila = item._fila;
  fila.querySelectorAll(".inv-comparar").forEach((nodo) => nodo.remove());
  const caja = control("div", { className: "inv-comparar" });
  caja.appendChild(control("p", { className: "hint", text: resultados.length
    ? `${farmacia.nombre}: ${resultados.length} presentación(es). ${farmacia.porCotizacion ? "No publica precios: ábrela para pedir cotización y anota el precio en \"Costo de referencia\"." : "Elige la equivalente para tomar su precio como referencia."}`
    : `${farmacia.nombre} no muestra resultados para "${item.name}".` }));
  for (const resultado of resultados) {
    const renglon = control("div", { className: "inv-resultado" });
    const texto = control("div");
    texto.append(
      control("strong", { text: resultado.name }),
      control("span", { className: "hint", text: [nombrePropio(resultado.molecule), resultado.lab, resultado.stock === false ? "sin existencia" : ""].filter(Boolean).join(" · ") }),
    );
    const conPrecio = numero(resultado.price) !== null;
    const usar = control("button", { type: "button", text: conPrecio ? "Tomar como referencia" : "Abrir para cotizar" });
    usar.addEventListener("click", async () => {
      if (!conPrecio) {
        window.open(resultado.url || AROS_PRESUPUESTO, "_blank", "noopener");
        setStatus(`${farmacia.nombre} cotiza a solicitud: agrega el producto a su lista y, cuando te respondan, anota el precio en "Costo de referencia".`);
        return;
      }
      try {
        Object.assign(item, { ref_price: resultado.price, ref_at: new Date().toISOString(), ref_source: farmacia.nombre, ref_name: resultado.name, ref_url: resultado.url });
        await guardar(item);
        pintarTodo();
        setStatus(`${item.name}: referencia de ${farmacia.nombre}, ${dinero(numero(resultado.price))}. El costo en uso no cambió.`);
      } catch (error) {
        setStatus(error.message);
      }
    });
    renglon.append(texto, control("span", { className: "inv-precio", text: precioVisible(resultado) }), usar);
    caja.appendChild(renglon);
  }
  fila.appendChild(caja);
  setStatus(resultados.length ? `${resultados.length} presentación(es) en ${farmacia.nombre}.` : `Sin resultados en ${farmacia.nombre}.`);
}

function pintarTodo() {
  const filtro = identidad($("filtro").value);
  const orden = (a, b) => String(a.name).localeCompare(String(b.name), "es") || String(a.presentation).localeCompare(String(b.presentation), "es");
  const meds = state.items.filter((item) => !esServicio(item)).sort(orden);
  const visibles = meds.filter((item) => !filtro || identidad(`${item.name} ${item.presentation}`).includes(filtro));
  const lista = $("medicamentos");
  lista.innerHTML = "";
  if (!visibles.length) {
    lista.appendChild(control("p", { className: "hint", text: meds.length ? "Ningún medicamento coincide con el filtro." : "Aún no hay medicamentos: agrega el primero arriba." }));
  }
  for (const item of visibles) lista.appendChild(filaDe(item, false));
  const servicios = $("servicios");
  servicios.innerHTML = "";
  for (const item of state.items.filter(esServicio).sort(orden)) servicios.appendChild(filaDe(item, true));
  const sinCosto = meds.filter((item) => numero(item.price) === null).length;
  $("resumen").textContent = `${meds.length} medicamento(s)${sinCosto ? `, ${sinCosto} sin costo` : ""}. La Cotización toma de aquí los precios por presentación.`;
}

document.addEventListener("DOMContentLoaded", async () => {
  const informar = (error) => setStatus(error.message);
  try {
    state.items = (await api("/api/precios")).items;
    // Los servicios de la Cotizacion siempre aparecen, aunque aun no tengan costo.
    for (const nombre of SERVICIOS_INVENTARIO) {
      if (!state.items.some((item) => identidad(item.name) === identidad(nombre))) state.items.push({ name: nombre, presentation: "", content: "", price: "" });
    }
    pintarTodo();
  } catch (error) {
    informar(error);
  }
  $("filtro").addEventListener("input", pintarTodo);
  $("buscarForm").addEventListener("submit", async (event) => {
    event.preventDefault();
    const texto = $("buscarMedicamento").value.trim();
    $("buscarCosto").disabled = true;
    setStatus(`Buscando "${texto}" en ${FARMACIAS.map((farmacia) => farmacia.nombre).join(" y ")}...`);
    try {
      const { resultados, fallas } = await buscarEnTodas(texto);
      pintarResultados(resultados, texto);
      const aviso = fallas.length ? ` No se pudo consultar ${fallas.join(" · ")}.` : "";
      setStatus((resultados.length ? `${resultados.length} presentación(es) encontradas: marca las que usas y agrégalas juntas.` : "Sin resultados en las farmacias.") + aviso);
    } catch (error) {
      informar(error);
    } finally {
      $("buscarCosto").disabled = false;
    }
  });
  $("buscarReferencia").addEventListener("click", () => abrirReferencia(REFERENCIAS[0], $("buscarMedicamento").value));
  $("presupuestoAros").addEventListener("click", () => {
    window.open(AROS_PRESUPUESTO, "_blank", "noopener");
    setStatus("Se abrió la lista de cotización de Aros Medicamentos. Anota los precios que te coticen en \"Costo de referencia\".");
  });
  $("agregarManual").addEventListener("click", () => {
    state.items.push({ name: nombrePropio($("buscarMedicamento").value), presentation: "", content: "", price: "", stock: "" });
    $("filtro").value = "";
    pintarTodo();
    const nuevos = $("medicamentos").querySelectorAll(".inv-fila");
    const fila = [...nuevos].find((nodo) => !nodo.querySelector("input").value) || nuevos[nuevos.length - 1];
    fila.scrollIntoView({ block: "center" });
    fila.querySelector(numero($("buscarMedicamento").value) === null && $("buscarMedicamento").value.trim() ? ".inv-presentacion input" : "input").focus();
    setStatus("Renglón nuevo: escribe nombre, presentación y costo. Se guarda al salir de cada cuadro.");
  });
});
