// Imagen del día: una imagen al azar de Imgur (código inventado al azar, como
// imgur-random.netlify.app) que queda fija todo el día en un cuadrito flotante,
// en una posición también sorteada por día.
//
// Filtro de contenido: antes de mostrarla se analiza en el navegador con
// NSFWJS (modelo MobileNetV2Mid, ~93% de acierto). El corte es muy estricto:
// alcanza con un poco de probabilidad de "Porn", "Hentai" o "Sexy" para
// descartarla y probar otra. Reduce mucho el riesgo pero no lo hace cero.
// Imgur rechaza (403) las imágenes pedidas con Referer de localhost, así que
// todas se piden con referrerPolicy "no-referrer".
// Las librerías y el modelo (~8 MB) se bajan sólo si la opción está activa y
// hace falta sortear una imagen nueva (una vez por día; después quedan en la
// caché del navegador).
(() => {
  const KEY_ACTIVA = "suipacha-imagen-diaria";        // "1" = activa
  const KEY_DIA = "suipacha-imagen-diaria-dia";       // {"fecha","id","pos","oculta"}

  // Umbrales: la imagen pasa sólo si es claramente "Neutral"/"Drawing".
  const MAX_NO_APTO = 0.05;    // Porn + Hentai + Sexy
  const MIN_APTO = 0.85;       // Neutral + Drawing
  const MAX_INTENTOS = 60;     // códigos a probar antes de rendirse por hoy
  const LADO_MIN = 200;        // descarta íconos y miniaturas

  const CDN = "https://cdn.jsdelivr.net/npm/";
  // nsfwjs.min.js ya trae TensorFlow.js adentro: no cargarlo aparte (se
  // registra dos veces y llena la consola de avisos).
  const SCRIPTS = [
    CDN + "nsfwjs@4.4.0/dist/models/mobilenet_v2_mid/model.min.js",
    CDN + "nsfwjs@4.4.0/dist/models/mobilenet_v2_mid/group1-shard1of2.min.js",
    CDN + "nsfwjs@4.4.0/dist/models/mobilenet_v2_mid/group1-shard2of2.min.js",
    CDN + "nsfwjs@4.4.0/dist/browser/nsfwjs.min.js",
  ];
  // Lugares posibles, sorteados por día. "barra-*" va en el espacio libre de
  // la barra de arriba, al costado del menú. Los de costado flotan en el
  // margen de la pantalla y sólo se usan si el margen alcanza para no tapar
  // nada; si no, la imagen pasa a la barra. Abajo a la derecha no, porque
  // ahí salen los avisos.
  const POSICIONES = [
    "barra-izq", "barra-centro", "barra-der",
    "arriba-izq", "arriba-der", "medio-izq", "medio-der", "abajo-izq",
  ];
  const MARGEN_MIN = 150;   // px libres al costado de las tarjetas para flotar ahí

  const leer = (k) => { try { return localStorage.getItem(k); } catch { return null; } };
  const guardar = (k, v) => { try { localStorage.setItem(k, v); } catch { /* sin persistencia */ } };
  const hoy = () => new Date().toLocaleDateString("en-CA");
  const azar = (arr) => arr[Math.floor(Math.random() * arr.length)];
  const urlDe = (id) => `https://i.imgur.com/${id}.jpg`;

  function codigoAlAzar() {
    const abc = "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789";
    let s = "";
    for (let i = 0; i < 5; i++) s += abc[Math.floor(Math.random() * abc.length)];
    return s;
  }

  function registroDeHoy() {
    try {
      const r = JSON.parse(leer(KEY_DIA) || "null");
      return r && r.fecha === hoy() ? r : null;
    } catch { return null; }
  }

  // ---- carga perezosa de TensorFlow.js + NSFWJS ---------------------------
  let _modelo = null;
  function cargarScript(src) {
    return new Promise((ok, mal) => {
      const s = document.createElement("script");
      s.src = src; s.async = false;
      s.onload = ok; s.onerror = () => mal(new Error("No se pudo cargar " + src));
      document.head.appendChild(s);
    });
  }
  async function modelo() {
    if (_modelo) return _modelo;
    for (const src of SCRIPTS) await cargarScript(src);
    _modelo = await window.nsfwjs.load("MobileNetV2Mid");
    return _modelo;
  }

  function cargarImagen(id) {
    return new Promise((ok) => {
      const img = new Image();
      img.crossOrigin = "anonymous";   // Imgur manda CORS: hace falta para analizarla
      img.referrerPolicy = "no-referrer";
      const t = setTimeout(() => ok(null), 10000);
      img.onload = () => { clearTimeout(t); ok(img); };
      img.onerror = () => { clearTimeout(t); ok(null); };
      img.src = urlDe(id);
    });
  }

  // Exportado para tests: decide con las predicciones de NSFWJS.
  function esApta(predicciones) {
    const p = Object.fromEntries(predicciones.map((x) => [x.className, x.probability]));
    const noApto = (p.Porn || 0) + (p.Hentai || 0) + (p.Sexy || 0);
    const apto = (p.Neutral || 0) + (p.Drawing || 0);
    return noApto < MAX_NO_APTO && apto >= MIN_APTO;
  }

  let _buscando = false;
  async function sortearImagen() {
    if (_buscando) return null;
    _buscando = true;
    try {
      const m = await modelo();
      for (let i = 0; i < MAX_INTENTOS; i++) {
        const id = codigoAlAzar();
        const img = await cargarImagen(id);
        // Un código inexistente redirige a "removed.png" (161×81).
        if (!img || img.naturalWidth < LADO_MIN || img.naturalHeight < LADO_MIN) continue;
        let preds;
        try { preds = await m.classify(img); } catch { continue; }
        if (esApta(preds)) return id;
      }
      return null;
    } catch (e) {
      console.warn("Imagen del día:", e);
      return null;
    } finally {
      _buscando = false;
    }
  }

  // ---- UI -------------------------------------------------------------------
  function quitar() {
    document.getElementById("imagen-diaria")?.remove();
    document.getElementById("imagen-diaria-grande")?.remove();
  }

  // Espacio libre entre el borde de la ventana y las tarjetas de <main>.
  function margenLibre() {
    const main = document.querySelector("main");
    if (!main) return 0;
    const pad = parseFloat(getComputedStyle(main).paddingLeft) || 0;
    return main.getBoundingClientRect().left + pad;
  }

  function ocultarHoy(reg) {
    guardar(KEY_DIA, JSON.stringify({ ...reg, oculta: true }));
    quitar();
  }

  function mostrar(reg) {
    document.getElementById("imagen-diaria")?.remove();
    let pos = POSICIONES.includes(reg.pos) ? reg.pos : "barra-centro";
    const margen = margenLibre();
    if (!pos.startsWith("barra") && margen < MARGEN_MIN) pos = "barra-centro";
    const enBarra = pos.startsWith("barra");
    const caja = document.createElement("div");
    caja.id = "imagen-diaria";
    caja.className = "imagen-diaria pos-" + pos;
    caja.innerHTML = `<img alt="Imagen del día" title="Imagen del día (clic para agrandar)" />`
      + (enBarra ? "" : `<button type="button" class="imagen-diaria-x" title="Ocultar hasta mañana" aria-label="Ocultar hasta mañana">✕</button>`);
    const img = caja.querySelector("img");
    img.referrerPolicy = "no-referrer";
    img.src = urlDe(reg.id);
    img.addEventListener("click", () => agrandar(reg));
    caja.querySelector(".imagen-diaria-x")?.addEventListener("click", () => ocultarHoy(reg));
    if (enBarra) {
      const barra = document.querySelector("header.topbar");
      barra.insertBefore(caja, barra.querySelector(".tabs"));
    } else {
      caja.style.width = Math.min(margen - 20, 180) + "px";
      document.body.appendChild(caja);
    }
  }

  function agrandar(reg) {
    const fondo = document.createElement("div");
    fondo.id = "imagen-diaria-grande";
    fondo.className = "imagen-diaria-grande";
    fondo.innerHTML = `<img alt="Imagen del día" />
      <button type="button" class="btn secondary sm">Ocultar hasta mañana</button>`;
    fondo.querySelector("img").referrerPolicy = "no-referrer";
    fondo.querySelector("img").src = urlDe(reg.id);
    fondo.querySelector("button").addEventListener("click", (e) => { e.stopPropagation(); ocultarHoy(reg); });
    fondo.addEventListener("click", () => fondo.remove());
    document.addEventListener("keydown", function esc(e) {
      if (e.key === "Escape") { fondo.remove(); document.removeEventListener("keydown", esc); }
    });
    document.body.appendChild(fondo);
  }

  async function actualizar({ forzarNueva = false } = {}) {
    if (leer(KEY_ACTIVA) !== "1") { quitar(); return; }
    let reg = forzarNueva ? null : registroDeHoy();
    if (reg && reg.oculta) { quitar(); return; }
    if (!reg || !reg.id) {
      const id = await sortearImagen();
      if (!id || leer(KEY_ACTIVA) !== "1") return;   // sin conexión o la apagaron mientras buscaba
      reg = { fecha: hoy(), id, pos: azar(POSICIONES), oculta: false };
      guardar(KEY_DIA, JSON.stringify(reg));
    }
    mostrar(reg);
  }

  // API para el modal de Temas (static/app.js).
  window.SuipachaImagenDiaria = {
    activa: () => leer(KEY_ACTIVA) === "1",
    setActiva(v) { guardar(KEY_ACTIVA, v ? "1" : "0"); return actualizar(); },
    otra: () => actualizar({ forzarNueva: true }),
    buscando: () => _buscando,
    esApta,
  };

  document.addEventListener("DOMContentLoaded", () => actualizar());
  // Al cambiar el tamaño de la ventana se recalcula si entra al costado.
  let _resize = 0;
  window.addEventListener("resize", () => {
    clearTimeout(_resize);
    _resize = setTimeout(() => {
      const reg = registroDeHoy();
      if (reg && reg.id && !reg.oculta && document.getElementById("imagen-diaria")) mostrar(reg);
    }, 200);
  });
  // Si la app queda abierta de un día para el otro, cambia al volver a la pestaña.
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState !== "visible") return;
    const reg = registroDeHoy();
    if (!reg && leer(KEY_ACTIVA) === "1") actualizar();
  });
})();
