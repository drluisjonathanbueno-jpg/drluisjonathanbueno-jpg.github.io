// Dictado por voz para cualquier apartado de texto de DocuMed. Al entrar a un campo de texto aparece un microfono
// en su esquina: al tocarlo, lo que se dice se escribe donde esta el cursor (en vivo mientras se habla). Se detiene
// con el mismo boton, con Esc o al salir del campo. Atajo: Ctrl + Opción + D (o Ctrl + Alt + D).
// Usa el reconocedor de voz del navegador: Chrome envia el audio a Google y Safari a Apple para convertirlo en texto.
// Plaud: el boton "P" junto al microfono lee una transcripcion exportada de la app de Plaud (TXT, DOCX, PDF o SRT) y
// la escribe en el campo sin marcas de tiempo ni rotulos de hablante (el servidor la limpia en /api/plaud/texto).
// Comandos de voz: "punto", "coma", "punto y coma", "dos puntos", "punto y aparte", "nuevo renglón",
// "abrir/cerrar paréntesis", "signo de interrogación", "guion", "diagonal", "por ciento".

const DICTADO_COMANDOS = [
  [/\s*\bpunto y aparte\b\s*/gi, ".\n"],
  [/\s*\bpunto y seguido\b\s*/gi, ". "],
  [/\s*\bpunto y coma\b\s*/gi, "; "],
  [/\s*\bdos puntos\b\s*/gi, ": "],
  [/\s*\b(?:nuevo|nueva) (?:rengl[oó]n|l[ií]nea|p[aá]rrafo)\b\s*/gi, "\n"],
  [/\s*\b(?:abre|abrir) par[eé]ntesis\b\s*/gi, " ("],
  [/\s*\b(?:cierra|cerrar) par[eé]ntesis\b/gi, ")"],
  [/\s*\b(?:cierra|cerrar) (?:signo de )?interrogaci[oó]n\b/gi, "?"],
  [/\s*\b(?:abre|abrir) (?:signo de )?interrogaci[oó]n\b\s*/gi, " ¿"],
  [/\s*\bsigno de interrogaci[oó]n\b/gi, "?"],
  [/\s*\bpunto\b(?! de)\s*/gi, ". "],
  [/\s*\bcoma\b\s*/gi, ", "],
  [/\s*\bguion\b\s*/gi, "-"],
  [/\s*\bdiagonal\b\s*/gi, "/"],
  [/\s*\bpor ciento\b/gi, "%"],
];

// Texto reconocido -> texto a escribir: comandos de puntuacion, mayuscula al empezar una oracion y el espacio
// justo para pegarlo despues de lo que ya estaba escrito ("antes").
function textoDictado(reconocido, antes = "", multilinea = true) {
  let texto = String(reconocido || "");
  for (const [patron, signo] of DICTADO_COMANDOS) texto = texto.replace(patron, signo);
  if (!multilinea) texto = texto.replace(/\s*\n\s*/g, " ");
  texto = texto.replace(/[ \t]+/g, " ").replace(/ ([.,;:)?%])/g, "$1").replace(/\n /g, "\n").replace(/ +$/, "");
  // Mayuscula al inicio del campo y despues de punto, ? o renglon nuevo.
  const inicioDeOracion = /(^|[.?!]\s*|\n\s*)$/.test(antes);
  if (inicioDeOracion) texto = texto.replace(/^\s*([a-záéíóúñü])/, (_, letra) => letra.toUpperCase());
  texto = texto.replace(/([.?!]\s+|\n)([a-záéíóúñü])/g, (_, sep, letra) => sep + letra.toUpperCase());
  // Espacio entre lo escrito y lo dictado, salvo al inicio, tras un salto o un parentesis, o si empieza con signo.
  if (antes && !/[\s(¿]$/.test(antes) && !/^[\s.,;:)?%\n]/.test(texto)) texto = " " + texto.trimStart();
  else texto = /[\s(¿]$/.test(antes) || !antes ? texto.replace(/^ +/, "") : texto;
  return texto;
}

// Texto ya puntuado (Plaud) pegado despues de "antes", con un espacio o un renglon de por medio.
function unirTexto(antes, texto, multilinea = true) {
  let limpio = String(texto || "").trim();
  if (!multilinea) limpio = limpio.replace(/\s*\n\s*/g, " ");
  if (!antes || /\s$/.test(antes)) return limpio;
  return (multilinea && /[.?!:]$/.test(antes.trim()) && limpio.includes("\n") ? "\n" : " ") + limpio;
}

(function iniciarDictado() {
  if (typeof window === "undefined" || typeof document === "undefined" || typeof document.createElement !== "function") return;
  if (location.pathname === "/entrar.html") return;
  const Reconocedor = window.SpeechRecognition || window.webkitSpeechRecognition;
  const TIPOS = new Set(["", "text", "search"]);

  const esCampo = (el) => el && !el.readOnly && !el.disabled
    && (el.tagName === "TEXTAREA" || (el.tagName === "INPUT" && TIPOS.has((el.getAttribute("type") || "").toLowerCase())))
    && !el.closest("[data-sin-dictado]");

  const estilo = document.createElement("style");
  estilo.textContent = `
    .dictado-boton { position: fixed; z-index: 9999; width: 28px; height: 28px; border-radius: 50%; padding: 0;
      display: none; align-items: center; justify-content: center; border: 1px solid var(--line, #d1d5db);
      background: var(--panel, #fff); color: var(--brand, #0d4771); cursor: pointer; box-shadow: 0 1px 4px rgba(0,0,0,.15); }
    .dictado-boton svg { width: 16px; height: 16px; }
    .dictado-boton.visible { display: inline-flex; }
    /* Al escribir con el teclado: casi transparentes (se ve el texto de abajo) pero con su contorno para ubicarlos. */
    .dictado-boton { transition: opacity .15s ease; }
    .dictado-boton.atenuado { opacity: .22; box-shadow: none; }
    .dictado-boton.atenuado:hover, .dictado-boton.atenuado:focus-visible { opacity: 1; }
    .dictado-boton.plaud { color: var(--ink, #111827); }
    .dictado-boton.plaud svg { width: 17px; height: 17px; }
    .dictado-boton.escuchando { background: #c62828; border-color: #c62828; color: #fff; animation: dictado-pulso 1.2s infinite; }
    @keyframes dictado-pulso { 0% { box-shadow: 0 0 0 0 rgba(198,40,40,.5); } 70% { box-shadow: 0 0 0 9px rgba(198,40,40,0); } 100% { box-shadow: 0 0 0 0 rgba(198,40,40,0); } }
    .dictado-aviso { position: fixed; z-index: 9999; left: 50%; bottom: 22px; transform: translateX(-50%); max-width: min(92vw, 560px);
      background: #1f2937; color: #fff; font-size: 13px; line-height: 1.35; padding: 9px 14px; border-radius: 10px; display: none; }
    .dictado-aviso.visible { display: block; }
    @media (prefers-reduced-motion: reduce) { .dictado-boton.escuchando { animation: none; } }`;
  document.head.appendChild(estilo);

  const boton = document.createElement("button");
  boton.type = "button";
  boton.className = "dictado-boton";
  boton.setAttribute("aria-label", "Dictar por voz en este campo");
  boton.title = "Dictar por voz (Ctrl + Opción + D)";
  boton.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v3"/></svg>';
  const plaud = document.createElement("button");
  plaud.type = "button";
  plaud.className = "dictado-boton plaud";
  // Signo de la app de Plaud: arco con un punto al centro (dibujado a partir de la imagen que dio el usuario).
  plaud.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4.6 21.6 8.5 6.7a3.6 3.6 0 0 1 7 0l3.9 14.9" fill="none" stroke="currentColor" stroke-width="2.6"/><circle cx="12" cy="13" r="1.75" fill="currentColor"/></svg>';
  plaud.setAttribute("aria-label", "Escribir aquí una transcripción de Plaud");
  plaud.title = "Transcripción de Plaud: elige el archivo exportado (TXT, DOCX, PDF o SRT)";
  const archivo = document.createElement("input");
  archivo.type = "file";
  archivo.accept = ".txt,.md,.srt,.vtt,.docx,.pdf";
  archivo.hidden = true;
  const aviso = document.createElement("div");
  aviso.className = "dictado-aviso";
  aviso.setAttribute("role", "status");
  const agregar = () => document.body.append(boton, plaud, archivo, aviso);
  if (document.body) agregar(); else document.addEventListener("DOMContentLoaded", agregar);

  let campo = null;        // campo con el foco
  let reconocedor = null;
  let activo = false;      // el usuario quiere seguir dictando (el navegador corta tras un silencio largo)
  let inicio = 0;          // donde empieza lo dictado en esta frase
  let provisional = 0;     // largo del texto aun no confirmado
  let vistos = new Set();  // resultados finales ya escritos en esta sesion del reconocedor
  let arranque = 0;        // cuando empezo la sesion actual
  let fallidos = 0;        // sesiones seguidas que terminaron casi al empezar (iPad)
  let reanudar = null;
  let avisoTimer = null;

  function avisar(texto, segundos = 4) {
    aviso.textContent = texto;
    aviso.classList.add("visible");
    clearTimeout(avisoTimer);
    if (segundos) avisoTimer = setTimeout(() => aviso.classList.remove("visible"), segundos * 1000);
  }

  // Escribir con el teclado atenua los botones; vuelven a verse completos al pasar el mouse o al entrar de nuevo al campo.
  function atenuar(si) {
    boton.classList.toggle("atenuado", si && !activo);
    plaud.classList.toggle("atenuado", si);
  }

  function ocultar() {
    boton.classList.remove("visible");
    plaud.classList.remove("visible");
  }

  function colocar() {
    if (!campo || !document.contains(campo)) return ocultar();
    const r = campo.getBoundingClientRect();
    if (r.width < 60 || r.bottom < 0 || r.top > innerHeight) return ocultar();
    const top = `${Math.max(4, r.top + (campo.tagName === "TEXTAREA" ? 4 : (r.height - 28) / 2))}px`;
    const left = Math.min(innerWidth - 32, r.right - 32);
    boton.style.top = plaud.style.top = top;
    boton.style.left = `${left}px`;
    plaud.style.left = `${left - 32}px`;
    boton.classList.add("visible");
    // Plaud solo en campos anchos, donde los dos botones no tapan lo escrito.
    plaud.classList.toggle("visible", r.width >= 160);
  }

  // Transcripcion de Plaud: se manda el archivo al servidor, que devuelve el texto limpio.
  let campoPlaud = null;
  async function leerPlaud(file) {
    const destino = campoPlaud;
    if (!file || !destino) return;
    avisar("Leyendo la transcripción de Plaud…", 0);
    const datos = new FormData();
    datos.append("file", file);
    try {
      const respuesta = await fetch("/api/plaud/texto", { method: "POST", body: datos });
      const json = await respuesta.json();
      if (!respuesta.ok || json.error) throw new Error(json.error || "No se pudo leer el archivo.");
      campo = destino;
      destino.focus();
      const desde = destino.selectionStart ?? destino.value.length;
      const hasta = destino.selectionEnd ?? desde;
      const texto = unirTexto(destino.value.slice(0, desde), json.texto, destino.tagName === "TEXTAREA");
      escribir(desde, hasta, texto);
      destino.dispatchEvent(new Event("change", { bubbles: true }));
      avisar(`Transcripción de Plaud agregada (${json.texto.length} caracteres). Revísala antes de guardar.`, 5);
    } catch (error) {
      avisar(error.message, 7);
    }
  }

  // Escribe en el campo como si se tecleara: el modulo de la pagina se entera (input) y guarda el cambio.
  function escribir(desde, hasta, texto) {
    const valor = campo.value;
    const nuevo = valor.slice(0, desde) + texto + valor.slice(hasta);
    const setter = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(campo), "value").set;
    setter.call(campo, nuevo);
    campo.setSelectionRange(desde + texto.length, desde + texto.length);
    campo.dispatchEvent(new Event("input", { bubbles: true }));
  }

  function arrancar() {
    vistos = new Set();
    arranque = Date.now();
    reconocedor.start();
  }

  function detener() {
    activo = false;
    clearTimeout(reanudar);
    boton.classList.remove("escuchando");
    boton.setAttribute("aria-pressed", "false");
    if (reconocedor) {
      try { reconocedor.stop(); } catch (_) { /* ya estaba detenido */ }
    }
    if (campo) campo.dispatchEvent(new Event("change", { bubbles: true }));
  }

  function empezar() {
    if (!Reconocedor) {
      return avisar("Este navegador no tiene dictado por voz. Usa Chrome o Safari.", 6);
    }
    if (!window.isSecureContext) {
      return avisar("El dictado solo funciona en la Mac (127.0.0.1) o con una conexión segura (https). Desde la tablet usa el micrófono del teclado.", 8);
    }
    if (!localStorage.getItem("documed-dictado-aceptado")) {
      const quien = /Chrome|CriOS/.test(navigator.userAgent) && !/Edg/.test(navigator.userAgent) ? "Google" : "Apple";
      const ok = window.confirm(`Dictado por voz: para convertir tu voz en texto, el navegador envía el audio a ${quien}. `
        + "Evita dictar datos que no deban salir de DocuMed si no estás de acuerdo.\n\n¿Activar el dictado?");
      if (!ok) return;
      localStorage.setItem("documed-dictado-aceptado", "1");
    }
    reconocedor = new Reconocedor();
    reconocedor.lang = "es-MX";
    reconocedor.continuous = true;
    reconocedor.interimResults = true;
    inicio = campo.selectionStart ?? campo.value.length;
    const fin = campo.selectionEnd ?? inicio;
    if (fin > inicio) escribir(inicio, fin, "");  // lo seleccionado se reemplaza con lo dictado
    provisional = 0;
    reconocedor.onresult = (evento) => {
      if (!campo) return;
      fallidos = 0;
      // Safari (iPad) a veces repite todos los resultados desde el primero: cada frase final se escribe una sola vez.
      let final = "", parcial = "";
      for (let i = 0; i < evento.results.length; i += 1) {
        const r = evento.results[i];
        if (r.isFinal) {
          if (!vistos.has(i)) { vistos.add(i); final += r[0].transcript; }
        } else if (i >= evento.resultIndex || !vistos.has(i)) {
          parcial += r[0].transcript;
        }
      }
      const multilinea = campo.tagName === "TEXTAREA";
      const antes = campo.value.slice(0, inicio);
      if (final) {
        const texto = textoDictado(final, antes, multilinea);
        escribir(inicio, inicio + provisional, texto);
        inicio += texto.length;
        provisional = 0;
      }
      if (parcial) {
        const texto = textoDictado(parcial, campo.value.slice(0, inicio), multilinea);
        escribir(inicio, inicio + provisional, texto);
        provisional = texto.length;
      }
    };
    reconocedor.onerror = (evento) => {
      const mensajes = {
        "not-allowed": "El navegador no tiene permiso para el micrófono: actívalo en el candado de la barra de direcciones.",
        "service-not-allowed": "El navegador no permite el dictado en esta página.",
        "audio-capture": "No se encontró un micrófono.",
        network: "El dictado necesita internet (el navegador reconoce la voz en línea).",
        "language-not-supported": "El navegador no reconoce español de México.",
      };
      if (evento.error === "no-speech") return;
      if (evento.error === "aborted") { activo = false; return; }
      avisar(mensajes[evento.error] || `El dictado se detuvo (${evento.error}).`, 7);
      activo = false;
    };
    // El navegador termina solo tras un silencio: si no se detuvo a proposito, se reanuda.
    reconocedor.onend = () => {
      if (provisional && campo) {
        escribir(inicio, inicio + provisional, "");
        provisional = 0;
      }
      // Si el reconocedor se cierra una y otra vez nada mas empezar (pasa en el iPad), no se insiste: eso congelaba la pantalla.
      fallidos = Date.now() - arranque < 1500 ? fallidos + 1 : 0;
      if (activo && fallidos >= 3) {
        avisar("El dictado del navegador no responde en este equipo. Usa el micrófono del teclado del iPad.", 8);
        activo = false;
      }
      if (activo && campo && document.activeElement === campo) {
        clearTimeout(reanudar);
        reanudar = setTimeout(() => {
          if (!activo || !campo || document.activeElement !== campo) return detener();
          try { arrancar(); } catch (_) { detener(); }
        }, 300);
        return;
      }
      detener();
    };
    fallidos = 0;
    try {
      arrancar();
    } catch (error) {
      return avisar(`No se pudo iniciar el dictado: ${error.message}`, 6);
    }
    activo = true;
    boton.classList.add("escuchando");
    boton.setAttribute("aria-pressed", "true");
    avisar("Escuchando… di «punto», «coma» o «nuevo renglón» para puntuar. Esc o el micrófono para terminar.", 5);
  }

  function alternar() {
    if (!campo) return;
    if (activo) detener(); else empezar();
  }

  document.addEventListener("focusin", (evento) => {
    if (esCampo(evento.target)) {
      if (activo && campo !== evento.target) detener();
      campo = evento.target;
      atenuar(false);
      colocar();
    }
  });
  document.addEventListener("focusout", (evento) => {
    // El clic en el microfono no le quita el foco al campo (mousedown se cancela abajo).
    setTimeout(() => {
      if (document.activeElement === campo) return;
      if (activo) detener();
      ocultar();
      if (evento.target === campo) campo = null;
    }, 150);
  });
  for (const b of [boton, plaud]) b.addEventListener("mouseenter", () => atenuar(false));
  boton.addEventListener("mousedown", (evento) => evento.preventDefault());
  plaud.addEventListener("mousedown", (evento) => evento.preventDefault());
  plaud.addEventListener("click", () => {
    if (!campo) return;
    if (activo) detener();
    campoPlaud = campo;
    archivo.value = "";
    archivo.click();
  });
  archivo.addEventListener("change", () => leerPlaud(archivo.files[0]));
  boton.addEventListener("click", () => {
    if (campo) campo.focus();
    alternar();
  });
  document.addEventListener("keydown", (evento) => {
    if (evento.key === "Escape" && activo) {
      evento.preventDefault();
      detener();
    } else if (evento.ctrlKey && evento.altKey && evento.code === "KeyD" && esCampo(document.activeElement)) {
      evento.preventDefault();
      campo = document.activeElement;
      colocar();
      alternar();
    } else if (activo && !evento.metaKey && !evento.ctrlKey && evento.key.length === 1) {
      // Escribir a mano mientras se dicta: se termina el dictado para no mezclar.
      detener();
      atenuar(true);
    } else if (evento.target === campo && !evento.metaKey && !evento.ctrlKey
        && (evento.key.length === 1 || ["Backspace", "Delete", "Enter", "Tab"].includes(evento.key))) {
      atenuar(true);
    }
  });
  addEventListener("scroll", colocar, true);
  addEventListener("resize", colocar);
})();
