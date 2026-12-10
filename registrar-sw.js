// DocuMed portatil: activa el "servidor de bolsillo" (sw.js). La primera vez la pagina se recarga una sola vez,
// cuando el service worker ya responde las rutas /api/.
(function () {
  if (!("serviceWorker" in navigator)) {
    document.addEventListener("DOMContentLoaded", () => {
      document.body.insertAdjacentHTML("afterbegin", '<p style="padding:12px;background:#b42339;color:#fff">Este navegador no puede usar DocuMed portátil. Abre la dirección en Safari.</p>');
    });
    return;
  }
  navigator.serviceWorker.register("/sw.js").catch((error) => console.error("DocuMed portátil:", error));
  if (!navigator.serviceWorker.controller) {
    navigator.serviceWorker.addEventListener("controllerchange", () => {
      if (sessionStorage.getItem("documed-sw-recarga")) return;
      sessionStorage.setItem("documed-sw-recarga", "1");
      location.reload();
    });
  }
  // Pide al iPad que no borre los datos de DocuMed por falta de espacio.
  if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
})();
