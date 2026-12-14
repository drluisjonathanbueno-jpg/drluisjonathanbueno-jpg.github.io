// Paisaje del estudio de la Biblioteca. Detras del ventanal pasan fotos del bosque (static/bosque), cada una con un
// movimiento lento de camara y un fundido al cambiar. Segun la foto cambia el ambiente:
//   "nieve": nevada en tres planos de profundidad, con rafagas de viento y bruma fria.
//   "sol":   luz tenue, motas doradas flotando y sombras de ramas de pino que se mecen sobre el piso y el escritorio.
// No usa red. Con "reducir movimiento" o la pestaña oculta, todo queda quieto.

(function estudio() {
  const sala = document.getElementById("sala");
  const marco = document.getElementById("bosque");
  const lienzo = document.getElementById("nieve");
  if (!sala || !marco || !lienzo) return;

  // foco: que parte de la foto se conserva al recortarla al ventanal. giro: hacia donde se desliza la camara.
  const ESCENAS = [
    { archivo: "escarcha-sendero.jpg", ambiente: "nieve", foco: "50% 46%", giro: "derecha" },
    { archivo: "escarcha-amanecer.jpg", ambiente: "nieve", foco: "60% 34%", giro: "izquierda" },
    { archivo: "pinar-panorama.jpg", ambiente: "sol", foco: "40% 50%", giro: "derecha" },
    { archivo: "pinos-contraluz.jpg", ambiente: "sol", foco: "50% 30%", giro: "arriba" },
    { archivo: "bosque-verde.jpg", ambiente: "sol", foco: "50% 62%", giro: "izquierda" },
  ];
  const DURACION = 48000; // cada foto, en milisegundos
  const quieto = window.matchMedia("(prefers-reduced-motion: reduce)");

  /* ---------- Fotos ---------- */

  const capas = [document.createElement("img"), document.createElement("img")];
  for (const capa of capas) {
    capa.className = "foto";
    capa.alt = "";
    capa.decoding = "async";
    marco.appendChild(capa);
  }
  let actual = -1;
  let visible = 0;
  let relevo = null;

  function mostrar(indice) {
    const escena = ESCENAS[indice];
    const capa = capas[1 - visible];
    let hecho = false;
    const lista = () => {
      // Se llama desde onload, decode() o la revision de abajo: solo cuenta la primera.
      if (hecho || capa.getAttribute("src") !== `/bosque/${escena.archivo}`) return;
      hecho = true;
      capa.style.objectPosition = escena.foco;
      capa.dataset.giro = escena.giro;
      // Reinicia el movimiento de camara de esta capa y la funde sobre la anterior.
      capa.classList.remove("activa");
      void capa.offsetWidth;
      capa.classList.add("activa");
      capas[visible].classList.remove("activa");
      visible = 1 - visible;
      actual = indice;
      sala.dataset.ambiente = escena.ambiente;
      ambiente = escena.ambiente;
      sembrar();
    };
    capa.onload = lista;
    capa.onerror = () => { if (actual < 0) sala.dataset.ambiente = "nieve"; };
    capa.src = `/bosque/${escena.archivo}`;
    if (capa.complete && capa.naturalWidth) lista();
    // En DocuMed portatil (fotos servidas por el service worker) el aviso "load" a veces no llega al abrir la
    // pagina y el ventanal se quedaba en el cielo de noche: decode() y una revision breve lo cubren.
    else if (capa.decode) capa.decode().then(lista, () => {});
    setTimeout(() => { if (capa.complete && capa.naturalWidth) lista(); }, 1500);
  }

  function programar() {
    clearTimeout(relevo);
    if (quieto.matches || document.hidden) return;
    relevo = setTimeout(() => {
      mostrar((actual + 1) % ESCENAS.length);
      programar();
    }, DURACION);
  }

  /* ---------- Sombras de pino ---------- */

  // Ramas con agujas, dibujadas una vez y usadas como sombra borrosa sobre el piso y el escritorio.
  (function sombrasDePino() {
    let semilla = 7;
    const azar = () => {
      semilla = (semilla * 1664525 + 1013904223) % 4294967296;
      return semilla / 4294967296;
    };
    let trazos = "";
    for (let rama = 0; rama < 9; rama += 1) {
      const x0 = azar() * 900;
      const y0 = azar() * 420;
      const largo = 240 + azar() * 260;
      const angulo = -0.5 + azar() * 1.0;
      const x1 = x0 + Math.cos(angulo) * largo;
      const y1 = y0 + Math.sin(angulo) * largo;
      trazos += `<path d='M${x0.toFixed(0)} ${y0.toFixed(0)} L${x1.toFixed(0)} ${y1.toFixed(0)}' stroke-width='5'/>`;
      for (let k = 0; k < 46; k += 1) {
        const t = k / 46;
        const px = x0 + (x1 - x0) * t;
        const py = y0 + (y1 - y0) * t;
        const lado = k % 2 ? 1 : -1;
        const inclinacion = angulo + lado * (0.75 + azar() * 0.5);
        const aguja = 26 + azar() * 30;
        trazos += `<path d='M${px.toFixed(0)} ${py.toFixed(0)} l${(Math.cos(inclinacion) * aguja).toFixed(0)} ${(Math.sin(inclinacion) * aguja).toFixed(0)}' stroke-width='1.6'/>`;
      }
    }
    const svg = `<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 1100 520'><g stroke='%23101a14' fill='none' stroke-linecap='round'>${trazos}</g></svg>`;
    sala.style.setProperty("--sombra-pino", `url("data:image/svg+xml,${svg.replace(/#/g, "%23").replace(/</g, "%3C").replace(/>/g, "%3E")}")`);
  })();

  /* ---------- Nieve y motas ---------- */

  const pincel = lienzo.getContext("2d");
  let ancho = 0;
  let alto = 0;
  let particulas = [];
  let anterior = 0;
  let cuadro = null;
  let ambiente = "nieve";
  let reloj = 0;

  // Copo suave: nucleo brillante que se desvanece, dibujado una sola vez y estampado en cada posicion.
  function sello(color) {
    const lado = 64;
    const c = document.createElement("canvas");
    c.width = lado;
    c.height = lado;
    const p = c.getContext("2d");
    const degradado = p.createRadialGradient(lado / 2, lado / 2, 0, lado / 2, lado / 2, lado / 2);
    degradado.addColorStop(0, `rgba(${color}, 1)`);
    degradado.addColorStop(0.28, `rgba(${color}, .82)`);
    degradado.addColorStop(0.6, `rgba(${color}, .22)`);
    degradado.addColorStop(1, `rgba(${color}, 0)`);
    p.fillStyle = degradado;
    p.fillRect(0, 0, lado, lado);
    return c;
  }
  const SELLOS = { nieve: sello("255, 255, 255"), sol: sello("255, 236, 190") };

  function medir() {
    const caja = lienzo.getBoundingClientRect();
    const densidad = Math.min(2, window.devicePixelRatio || 1);
    ancho = Math.max(1, Math.round(caja.width));
    alto = Math.max(1, Math.round(caja.height));
    lienzo.width = Math.round(ancho * densidad);
    lienzo.height = Math.round(alto * densidad);
    pincel.setTransform(densidad, 0, 0, densidad, 0, 0);
    sembrar();
  }

  // Tres planos: lejano (copos diminutos y lentos), medio (nitidos) y cercano (grandes, rapidos y desenfocados).
  function particulaNueva(enCualquierParte) {
    const nieve = ambiente === "nieve";
    const azar = Math.random();
    const plano = azar < 0.55 ? 0 : azar < 0.9 ? 1 : 2;
    const tamano = nieve ? [1.6, 3.6, 9][plano] * (0.7 + Math.random() * 0.7) : (1.2 + Math.random() * 2.6);
    return {
      x: Math.random() * ancho,
      y: enCualquierParte ? Math.random() * alto : (nieve ? -12 : alto + 12),
      tamano,
      plano,
      // La nieve cae; las motas de polvo y polen flotan y suben muy despacio.
      caida: nieve ? [22, 48, 96][plano] * (0.8 + Math.random() * 0.4) : -(3 + Math.random() * 9),
      fase: Math.random() * Math.PI * 2,
      vaiven: nieve ? [6, 12, 22][plano] : 14 + Math.random() * 18,
      brillo: nieve ? [0.55, 0.9, 0.34][plano] : 0.25 + Math.random() * 0.45,
      destello: 0.6 + Math.random() * 1.6,
    };
  }

  function sembrar() {
    const nieve = ambiente === "nieve";
    const total = Math.round(Math.min(nieve ? 320 : 70, Math.max(nieve ? 110 : 30, (ancho * alto) / (nieve ? 3400 : 16000))));
    particulas = Array.from({ length: total }, () => particulaNueva(true));
  }

  function dibujar(paso) {
    const nieve = ambiente === "nieve";
    const estampa = SELLOS[nieve ? "nieve" : "sol"];
    reloj += paso;
    // Viento que cambia despacio, con rafagas: empuja mas a los copos cercanos.
    const viento = nieve ? 14 + Math.sin(reloj * 0.23) * 12 + Math.sin(reloj * 0.71) * 6 : 5;
    pincel.clearRect(0, 0, ancho, alto);
    for (const p of particulas) {
      p.y += p.caida * paso;
      p.fase += paso * (nieve ? 0.9 : 0.5);
      p.x += viento * (0.5 + p.plano * 0.5) * paso;
      const x = p.x + Math.sin(p.fase) * p.vaiven;
      if (p.y > alto + 14 || p.y < -14 || p.x > ancho + 40) {
        Object.assign(p, particulaNueva(false));
        if (Math.random() < 0.35) { p.x = -20; p.y = Math.random() * alto; }
      }
      // Las motas titilan al cruzar la luz.
      pincel.globalAlpha = nieve ? p.brillo : p.brillo * (0.55 + 0.45 * Math.sin(p.fase * p.destello));
      const lado = p.tamano * 2.2;
      pincel.drawImage(estampa, x - lado / 2, p.y - lado / 2, lado, lado);
    }
    pincel.globalAlpha = 1;
  }

  function pintar(ahora) {
    const paso = Math.min(0.05, (ahora - anterior) / 1000 || 0);
    anterior = ahora;
    dibujar(paso);
    cuadro = requestAnimationFrame(pintar);
  }

  function arrancar() {
    cancelAnimationFrame(cuadro);
    cuadro = null;
    programar();
    if (quieto.matches || document.hidden) {
      dibujar(0);
      return;
    }
    anterior = performance.now();
    cuadro = requestAnimationFrame(pintar);
  }

  medir();
  mostrar(0);
  arrancar();
  let espera = null;
  window.addEventListener("resize", () => {
    clearTimeout(espera);
    espera = setTimeout(() => { medir(); arrancar(); }, 150);
  });
  document.addEventListener("visibilitychange", arrancar);
  if (quieto.addEventListener) quieto.addEventListener("change", arrancar);
  // La escena cambia de tamaño al acomodarse a la ventana: el lienzo de la nevada se vuelve a medir con ella,
  // para que los copos no se dibujen estirados.
  // La escena avisa cada vez que se acomoda (evento "escena"); el observador cubre cualquier otro cambio.
  sala.addEventListener("escena", () => { medir(); arrancar(); });
  if (window.ResizeObserver) {
    new ResizeObserver(() => {
      clearTimeout(espera);
      espera = setTimeout(() => { medir(); arrancar(); }, 120);
    }).observe(lienzo);
  }
  // Para probar o elegir a mano una escena desde la consola: estudioEscena(2).
  window.estudioEscena = (indice) => { mostrar(((indice % ESCENAS.length) + ESCENAS.length) % ESCENAS.length); programar(); };
})();

// Escena a pantalla completa. La foto del estudio cubre todo el espacio bajo la barra de DocuMed: conserva su
// proporcion y, si la ventana es mas ancha o mas alta, se recorta por los bordes (como "cover") cuidando que el
// librero quede a la vista. --u es cuantos pixeles de pantalla mide un pixel de la foto original (para la letra de
// los lomos) y --vx, --vy, --vw, --vh dicen que parte de la escena se ve, para centrar ahi el libro abierto.
(function escena() {
  const sala = document.getElementById("sala");
  if (!sala) return;
  const marco = sala.parentElement;
  const barra = document.querySelector(".topbar");
  const angosta = window.matchMedia("(max-width: 1080px)");
  // Encuadre de static/estudio/cuarto.webp dentro de la foto original (herramientas/armar_estudio.py).
  const ANCHO = 4096;
  const ALTO = 2120;
  // Punto que se conserva al recortar: a media altura del ventanal y de las repisas con libros.
  const FOCO_X = 0.6;
  const FOCO_Y = 0.52;
  let ultimo = "";

  function medir() {
    document.documentElement.style.setProperty("--alto-barra", `${barra ? barra.offsetHeight : 58}px`);
    if (angosta.matches) {
      // En tableta y telefono no hay escena: solo los libros.
      for (const propiedad of ["width", "height", "left", "top"]) sala.style.removeProperty(propiedad);
      return;
    }
    const ancho = marco.clientWidth;
    const alto = marco.clientHeight;
    const escala = Math.max(ancho / ANCHO, alto / ALTO);
    const w = ANCHO * escala;
    const h = ALTO * escala;
    const x = Math.min(0, Math.max(ancho - w, ancho / 2 - FOCO_X * w));
    const y = Math.min(0, Math.max(alto - h, alto / 2 - FOCO_Y * h));
    sala.style.width = `${w.toFixed(1)}px`;
    sala.style.height = `${h.toFixed(1)}px`;
    sala.style.left = `${x.toFixed(1)}px`;
    sala.style.top = `${y.toFixed(1)}px`;
    sala.style.setProperty("--u", escala.toFixed(4));
    sala.style.setProperty("--vx", `${(-x).toFixed(1)}px`);
    sala.style.setProperty("--vy", `${(-y).toFixed(1)}px`);
    sala.style.setProperty("--vw", `${ancho}px`);
    sala.style.setProperty("--vh", `${alto}px`);
    // Aviso para la nevada: su lienzo debe medirse con el tamaño nuevo de la escena.
    if (`${w.toFixed(0)}x${h.toFixed(0)}` !== ultimo) {
      ultimo = `${w.toFixed(0)}x${h.toFixed(0)}`;
      sala.dispatchEvent(new Event("escena"));
    }
  }

  medir();
  window.addEventListener("resize", medir);
  if (window.ResizeObserver) new ResizeObserver(medir).observe(marco);
})();
