// Desplegables propios en lugar de los <select> nativos: abren al instante,
// siguen los colores del tema y, con muchas opciones, traen buscador.
//
// El <select> original queda en el DOM (oculto) como fuente de verdad: el resto
// de la app sigue leyendo y escribiendo `select.value`, cambiando sus <option>
// y escuchando "change" como siempre. Este archivo solo dibuja un botón al
// lado y una lista flotante, y los mantiene sincronizados.
//
// Opciones con data-sub="..." muestran ese texto a la derecha (p. ej. el
// precio); los <optgroup> se ven como encabezados. Un <select data-nativo>
// queda nativo.
(() => {
  const BUSCADOR_DESDE = 8; // opciones a partir de las cuales aparece el buscador
  const proto = HTMLSelectElement.prototype;
  const botones = new WeakMap(); // select -> botón

  // Escribir value/selectedIndex por código no dispara eventos: se interceptan
  // para refrescar el botón.
  for (const prop of ["value", "selectedIndex"]) {
    const d = Object.getOwnPropertyDescriptor(proto, prop);
    Object.defineProperty(proto, prop, {
      configurable: true, enumerable: d.enumerable,
      get() { return d.get.call(this); },
      set(v) { d.set.call(this, v); refrescar(this); },
    });
  }
  const setValorNativo = Object.getOwnPropertyDescriptor(proto, "value").set;

  const norm = (s) => (s || "").toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");

  function refrescar(sel) {
    const btn = botones.get(sel);
    if (!btn) return;
    // La app reescribe className (p. ej. el color de #f-pago): volver a ocultarlo.
    if (!sel.classList.contains("dd-native")) sel.classList.add("dd-native");
    btn.className = "dd-btn " + [...sel.classList].filter((c) => c !== "dd-native").join(" ");
    const opt = sel.options[sel.selectedIndex];
    btn.firstChild.textContent = opt ? opt.text : "";
    btn.disabled = sel.disabled;
    btn.hidden = sel.hidden || sel.style.display === "none";
    btn.title = sel.title || (opt ? opt.text : "");
  }

  function mejorar(sel) {
    if (botones.has(sel) || sel.multiple || sel.size > 1 || sel.hasAttribute("data-nativo")) return;
    const btn = document.createElement("button");
    btn.type = "button";
    btn.setAttribute("aria-haspopup", "listbox");
    btn.setAttribute("aria-expanded", "false");
    btn.innerHTML = '<span class="dd-val"></span><svg class="dd-caret" viewBox="0 0 12 12" aria-hidden="true"><path d="M3 4.5l3 3 3-3"/></svg>';
    if (sel.id) {
      const lbl = document.querySelector(`label[for="${CSS.escape(sel.id)}"]`);
      if (lbl) btn.setAttribute("aria-label", lbl.textContent.trim());
    }
    botones.set(sel, btn);
    sel.classList.add("dd-native");
    sel.tabIndex = -1;
    sel.after(btn);
    refrescar(sel);
    btn.addEventListener("click", () => (abierto && abierto.sel === sel ? cerrar(true) : abrir(sel)));
    btn.addEventListener("keydown", (e) => teclaEnBoton(e, sel));
    // Un <label for> o un .focus() por código apuntan al select oculto.
    sel.addEventListener("focus", () => btn.focus());
    new MutationObserver(() => refrescar(sel)).observe(sel, {
      childList: true, subtree: true, characterData: true,
      attributes: true, attributeFilter: ["class", "disabled", "style", "hidden", "title"],
    });
  }

  function mejorarEn(nodo) {
    if (nodo.nodeType !== 1) return;
    if (nodo.tagName === "SELECT") mejorar(nodo);
    else nodo.querySelectorAll("select").forEach(mejorar);
  }

  // ------------------------------------------------------------- lista abierta
  let abierto = null; // {sel, btn, pop, buscar, filas, activo}

  // desdeArriba: lista arriba de todo en vez de centrada en lo elegido (al
  // agregar un plato nuevo lo elegido por defecto no significa nada).
  function abrir(sel, textoInicial = "", desdeArriba = false) {
    cerrar(false);
    const btn = botones.get(sel);
    if (!btn || btn.disabled) return;
    const pop = document.createElement("div");
    pop.className = "dd-pop";
    const opciones = [...sel.options];
    const conBuscador = opciones.length >= BUSCADOR_DESDE;
    if (conBuscador) {
      pop.insertAdjacentHTML("beforeend", '<input class="dd-buscar" type="search" placeholder="Buscar…" autocomplete="off" spellcheck="false">');
    }
    const lista = document.createElement("div");
    lista.className = "dd-lista";
    lista.setAttribute("role", "listbox");
    const filas = [];
    let grupoActual = null;
    for (const opt of opciones) {
      const grupo = opt.parentElement.tagName === "OPTGROUP" ? opt.parentElement : null;
      if (grupo && grupo !== grupoActual) {
        const h = document.createElement("div");
        h.className = "dd-grupo";
        h.textContent = grupo.label;
        lista.appendChild(h);
        grupoActual = grupo;
      } else if (!grupo) grupoActual = null;
      const f = document.createElement("div");
      f.className = "dd-opt";
      f.setAttribute("role", "option");
      if (opt.disabled) f.classList.add("dd-disabled");
      if (opt.selected) { f.classList.add("dd-sel"); f.setAttribute("aria-selected", "true"); }
      const t = document.createElement("span");
      t.className = "dd-txt";
      t.textContent = opt.text;
      f.appendChild(t);
      if (opt.dataset.sub) {
        const s = document.createElement("span");
        s.className = "dd-sub";
        s.textContent = opt.dataset.sub;
        f.appendChild(s);
      }
      f.addEventListener("click", () => elegir(opt));
      f.addEventListener("mousemove", () => marcar(filas.indexOf(fila)));
      // Se busca también por el nombre del grupo ("bebidas" muestra todas).
      const fila = { opt, el: f, texto: norm(opt.text + " " + (grupo ? grupo.label : "")) };
      filas.push(fila);
      lista.appendChild(f);
    }
    pop.appendChild(lista);
    // Clics dentro de la lista (opciones, encabezados, barra) no le sacan el
    // foco al buscador; si no, el focusout la cerraría.
    pop.addEventListener("mousedown", (e) => { if (!e.target.classList.contains("dd-buscar")) e.preventDefault(); });
    document.body.appendChild(pop);
    abierto = { sel, btn, pop, lista, filas, activo: -1, buscar: pop.querySelector(".dd-buscar") };
    btn.setAttribute("aria-expanded", "true");
    btn.classList.add("dd-open");
    ubicar();
    if (desdeArriba) marcar(filas.findIndex((f) => !f.opt.disabled));
    else marcar(Math.max(0, filas.findIndex((f) => f.opt.selected)), true);
    if (abierto.buscar) {
      const b = abierto.buscar;
      b.value = textoInicial;
      b.addEventListener("input", filtrar);
      b.addEventListener("keydown", teclaEnLista);
      b.focus();
      if (textoInicial) filtrar();
    } else {
      pop.tabIndex = -1;
      pop.addEventListener("keydown", teclaEnLista);
      pop.focus();
      if (textoInicial) saltarA(textoInicial);
    }
    pop.addEventListener("focusout", (e) => { if (!pop.contains(e.relatedTarget) && e.relatedTarget !== btn) cerrar(false); });
  }

  // Debajo del botón; arriba si no entra. Ancho mínimo, el del botón.
  function ubicar() {
    const { btn, pop } = abierto;
    const r = btn.getBoundingClientRect();
    const margen = 8;
    pop.style.minWidth = Math.min(r.width, 420) + "px";
    pop.style.left = Math.max(margen, Math.min(r.left, window.innerWidth - pop.offsetWidth - margen)) + "px";
    const abajo = window.innerHeight - r.bottom - margen;
    const arriba = r.top - margen;
    const alto = pop.offsetHeight;
    if (alto <= abajo || abajo >= arriba) {
      pop.style.top = r.bottom + 4 + "px";
      pop.style.maxHeight = Math.min(360, abajo - 4) + "px";
      pop.classList.remove("dd-arriba");
    } else {
      pop.style.maxHeight = Math.min(360, arriba - 4) + "px";
      pop.style.top = Math.max(margen, r.top - 4 - Math.min(alto, arriba - 4)) + "px";
      pop.classList.add("dd-arriba");
    }
  }

  function visibles() {
    return abierto.filas.filter((f) => !f.el.hidden && !f.opt.disabled);
  }

  function marcar(i, centrar = false) {
    const a = abierto;
    if (a.activo >= 0 && a.filas[a.activo]) a.filas[a.activo].el.classList.remove("dd-activo");
    a.activo = i;
    const f = a.filas[i];
    if (!f) return;
    f.el.classList.add("dd-activo");
    const l = a.lista, top = f.el.offsetTop, bottom = top + f.el.offsetHeight;
    if (centrar) l.scrollTop = top - l.clientHeight / 2 + f.el.offsetHeight / 2;
    else if (top < l.scrollTop) l.scrollTop = top;
    else if (bottom > l.scrollTop + l.clientHeight) l.scrollTop = bottom - l.clientHeight;
  }

  function mover(delta) {
    const vis = visibles();
    if (!vis.length) return;
    const actual = vis.indexOf(abierto.filas[abierto.activo]);
    const sig = actual < 0 ? (delta > 0 ? 0 : vis.length - 1) : Math.max(0, Math.min(vis.length - 1, actual + delta));
    marcar(abierto.filas.indexOf(vis[sig]));
  }

  function filtrar() {
    const q = norm(abierto.buscar.value).trim().split(/\s+/).filter(Boolean);
    for (const f of abierto.filas) f.el.hidden = !q.every((w) => f.texto.includes(w));
    // Encabezados de grupo sin opciones visibles se ocultan.
    for (const h of abierto.lista.querySelectorAll(".dd-grupo")) {
      let n = h.nextElementSibling, alguna = false;
      while (n && !n.classList.contains("dd-grupo")) { if (!n.hidden) { alguna = true; break; } n = n.nextElementSibling; }
      h.hidden = !alguna;
    }
    let vacio = abierto.lista.querySelector(".dd-vacio");
    const hay = visibles().length > 0;
    if (!hay && !vacio) abierto.lista.insertAdjacentHTML("beforeend", '<div class="dd-vacio">Sin resultados</div>');
    if (hay && vacio) vacio.remove();
    const vis = visibles();
    marcar(vis.length ? abierto.filas.indexOf(vis[0]) : -1);
    abierto.lista.scrollTop = 0;
  }

  // Sin buscador: tipear salta a la primera opción que empieza con eso.
  let tipeo = "", tipeoHasta = 0;
  function saltarA(ch) {
    const ahora = Date.now();
    tipeo = (ahora < tipeoHasta ? tipeo : "") + norm(ch);
    tipeoHasta = ahora + 700;
    const i = abierto.filas.findIndex((f) => !f.opt.disabled && norm(f.opt.text).replace(/^[^a-z0-9]+/, "").startsWith(tipeo));
    if (i >= 0) marcar(i);
  }

  function teclaEnLista(e) {
    if (!abierto) return;
    if (e.key === "ArrowDown") { e.preventDefault(); mover(1); }
    else if (e.key === "ArrowUp") { e.preventDefault(); mover(-1); }
    else if (e.key === "PageDown") { e.preventDefault(); mover(8); }
    else if (e.key === "PageUp") { e.preventDefault(); mover(-8); }
    else if (e.key === "Enter") {
      e.preventDefault();
      const f = abierto.filas[abierto.activo];
      if (f && !f.el.hidden && !f.opt.disabled) elegir(f.opt); else cerrar(true);
    }
    else if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); cerrar(true); }
    else if (e.key === "Tab") { cerrar(false); }
    else if (!abierto.buscar && e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) saltarA(e.key);
  }

  function teclaEnBoton(e, sel) {
    if (["ArrowDown", "ArrowUp", "Enter", " ", "F4"].includes(e.key)) {
      e.preventDefault();
      abrir(sel);
    } else if (e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) {
      e.preventDefault();
      abrir(sel, e.key);
    }
  }

  function elegir(opt) {
    const { sel } = abierto;
    cerrar(true);
    if (opt.disabled || opt.selected) return;
    setValorNativo.call(sel, opt.value);
    refrescar(sel);
    sel.dispatchEvent(new Event("input", { bubbles: true }));
    sel.dispatchEvent(new Event("change", { bubbles: true }));
  }

  function cerrar(enfocarBoton) {
    if (!abierto) return;
    const { btn, pop } = abierto;
    abierto = null;
    pop.remove();
    btn.setAttribute("aria-expanded", "false");
    btn.classList.remove("dd-open");
    if (enfocarBoton && btn.isConnected) btn.focus();
  }

  document.addEventListener("mousedown", (e) => {
    if (abierto && !abierto.pop.contains(e.target) && !abierto.btn.contains(e.target)) cerrar(false);
  }, true);
  // Si la página se mueve, la lista quedaría flotando en otro lado.
  window.addEventListener("scroll", (e) => { if (abierto && !abierto.pop.contains(e.target)) cerrar(false); }, true);
  window.addEventListener("resize", () => cerrar(false));
  // form.reset() cambia los selects sin pasar por value.
  document.addEventListener("reset", (e) => {
    setTimeout(() => e.target.querySelectorAll("select").forEach(refrescar), 0);
  }, true);

  // Para abrir uno por código (p. ej. al agregar un plato). Si el select se
  // acaba de crear, se mejora en el momento.
  window.Desplegable = {
    abrir(sel, { desdeArriba = false } = {}) { mejorar(sel); abrir(sel, "", desdeArriba); },
  };

  mejorarEn(document.body);
  new MutationObserver((muts) => {
    for (const m of muts) m.addedNodes.forEach(mejorarEn);
    // La tabla se redibujó con la lista abierta: su botón ya no existe.
    if (abierto && !abierto.btn.isConnected) cerrar(false);
  }).observe(document.body, { childList: true, subtree: true });
})();
