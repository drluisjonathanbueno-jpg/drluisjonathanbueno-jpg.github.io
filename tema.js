// Modo claro / oscuro. Se carga en <head> para aplicar el tema antes de pintar la pagina (sin destello blanco).
// La eleccion se guarda en este navegador; nav.js pone el boton para cambiarla.
const TEMA_CLAVE = "documed_tema";

function temaActual() {
  return document.documentElement.dataset.tema === "oscuro" ? "oscuro" : "claro";
}

function aplicarTema(tema, recordar = false) {
  document.documentElement.dataset.tema = tema === "oscuro" ? "oscuro" : "claro";
  const color = document.querySelector('meta[name="theme-color"]');
  if (color) color.content = tema === "oscuro" ? "#000000" : "#ffffff";
  if (!recordar) return;
  try {
    localStorage.setItem(TEMA_CLAVE, temaActual());
  } catch (error) {
    // Sin almacenamiento local el tema solo dura mientras la pagina este abierta.
  }
}

(function temaGuardado() {
  let guardado = "";
  try {
    guardado = localStorage.getItem(TEMA_CLAVE) || "";
  } catch (error) {
    guardado = "";
  }
  aplicarTema(guardado);
})();

// Recien entrado a DocuMed: la pagina se tapa desde el primer pintado; nav.js pone la bienvenida encima.
(function tapaDeBienvenida() {
  try {
    if (sessionStorage.getItem("documed_bienvenida")) {
      document.documentElement.classList.add("entrando");
      // Seguro: si la bienvenida no llegara a montarse, la pagina se destapa sola.
      setTimeout(() => document.documentElement.classList.remove("entrando"), 3000);
    }
  } catch (error) {
    // Sin almacenamiento de sesion no hay bienvenida.
  }
})();
