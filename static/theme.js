// Aplicar antes del CSS evita un destello claro al recuperar el modo oscuro
// (y un destello del color de marca por defecto al recuperar el tema).
(() => {
  const key = "suipacha-theme";
  const system = window.matchMedia("(prefers-color-scheme: dark)");
  let preference;
  try { preference = localStorage.getItem(key); } catch { /* Almacenamiento restringido. */ }
  if (preference !== "dark" && preference !== "light") preference = null;

  function apply(theme) {
    document.documentElement.dataset.theme = theme;
    const button = document.getElementById("theme-toggle");
    if (!button) return;
    const dark = theme === "dark";
    button.setAttribute("aria-pressed", String(dark));
    document.getElementById("theme-label").textContent = dark ? "Modo claro" : "Modo oscuro";
  }
  apply(preference || (system.matches ? "dark" : "light"));
  system.addEventListener("change", () => {
    if (!preference) apply(system.matches ? "dark" : "light");
  });

  // ---- Temas de color ------------------------------------------------------
  // Independientes del modo claro/oscuro: cada tema define sus colores de marca
  // para los dos modos en styles.css (`:root[data-palette="..."]`). "clasico"
  // no define nada y deja los colores originales.
  const TEMAS = [
    { id: "clasico",   nombre: "Clásico",   color: "#2f5496" },
    { id: "bosque",    nombre: "Bosque",    color: "#2e7d4f" },
    { id: "oceano",    nombre: "Océano",    color: "#0f7c8c" },
    { id: "uva",       nombre: "Uva",       color: "#6a43a8" },
    { id: "atardecer", nombre: "Atardecer", color: "#c4561d" },
    { id: "cereza",    nombre: "Cereza",    color: "#b3264f" },
    { id: "grafito",   nombre: "Grafito",   color: "#3d4655" },
  ];
  const KEY_TEMA = "suipacha-palette";          // tema elegido a mano
  const KEY_RANDOM = "suipacha-palette-random"; // "1" si rota cada día
  const KEY_DIA = "suipacha-palette-dia";       // {"fecha","tema"} del sorteo

  const leer = (k) => { try { return localStorage.getItem(k); } catch { return null; } };
  const guardar = (k, v) => { try { localStorage.setItem(k, v); } catch { /* sin persistencia */ } };
  const existe = (id) => TEMAS.some((t) => t.id === id);
  const hoy = () => new Date().toLocaleDateString("en-CA");   // YYYY-MM-DD local

  // Con "tema aleatorio" activo, el primer arranque de cada día sortea un tema
  // distinto al del día anterior y lo deja fijo hasta el día siguiente.
  function temaDelDia() {
    let previo = null;
    try { previo = JSON.parse(leer(KEY_DIA) || "null"); } catch { /* corrupto: se resortea */ }
    if (previo && previo.fecha === hoy() && existe(previo.tema)) return previo.tema;
    const opciones = TEMAS.filter((t) => !previo || t.id !== previo.tema);
    const tema = opciones[Math.floor(Math.random() * opciones.length)].id;
    guardar(KEY_DIA, JSON.stringify({ fecha: hoy(), tema }));
    return tema;
  }

  function temaActual() {
    if (leer(KEY_RANDOM) === "1") return temaDelDia();
    const elegido = leer(KEY_TEMA);
    return existe(elegido) ? elegido : "clasico";
  }

  function aplicarTema() {
    const tema = temaActual();
    if (tema === "clasico") delete document.documentElement.dataset.palette;
    else document.documentElement.dataset.palette = tema;
    return tema;
  }
  aplicarTema();

  // API para el modal de Temas en Configuración (static/app.js).
  window.SuipachaTemas = {
    lista: TEMAS,
    actual: temaActual,
    aleatorio: () => leer(KEY_RANDOM) === "1",
    elegir(id) {
      if (!existe(id)) return;
      guardar(KEY_TEMA, id);
      guardar(KEY_RANDOM, "0");
      aplicarTema();
    },
    setAleatorio(activo) {
      guardar(KEY_RANDOM, activo ? "1" : "0");
      aplicarTema();
    },
  };

  // Si la app queda abierta de un día para el otro, el tema cambia al volver
  // a la pestaña.
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") aplicarTema();
  });

  document.addEventListener("DOMContentLoaded", () => {
    apply(document.documentElement.dataset.theme);
    document.getElementById("theme-toggle").addEventListener("click", () => {
      preference = document.documentElement.dataset.theme === "dark" ? "light" : "dark";
      apply(preference);
      try { localStorage.setItem(key, preference); } catch { /* El toggle sigue funcionando. */ }
    });
  });
})();
