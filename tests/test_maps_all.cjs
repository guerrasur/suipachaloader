const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const source = fs.readFileSync(require('node:path').join(__dirname, '../static/app.js'), 'utf8');
const section = source.slice(source.indexOf('$("mapa-pendientes-cerrar")'), source.indexOf('function esperandoHoraProgramada'));
const links = source.slice(source.indexOf('function googleMapsRouteLink('), source.indexOf('function openTicket('));

function correr(cantidad) {
  const elements = new Map();
  const $ = id => {
    if (!elements.has(id)) elements.set(id, { events: {}, classList: { add() {}, remove() {} }, addEventListener(e, f) { this.events[e] = f; } });
    return elements.get(id);
  };
  const pedidos = Array.from({length: cantidad}, (_, i) => ({tipo: 'Envío', cliente_direccion: `Calle ${i + 1} 100`}));
  pedidos.push({tipo:'Retira', cliente_direccion:'No incluir 100'});
  const abiertos = [];
  const context = { $, state: {pedidos}, _cfgCache:{direccion_local:'Local 100'}, direccionParaMaps:s=>s,
    esperandoHoraProgramada:()=>false, escapeHtml:s=>s, escapeAttr:s=>s, toast(){},
    window:{ open: (url) => abiertos.push(url) } };
  vm.runInNewContext(links + section, context);
  $('btn-mapa-pendientes').events.click();
  return { abiertos, html: $('mapa-pendientes-contenido').innerHTML };
}

test('with up to 10 stops, one click opens the full route in Maps directly', () => {
  const { abiertos, html } = correr(8);
  assert.equal(abiertos.length, 1);
  assert.equal(html, undefined);   // no modal
  const params = new URL(abiertos[0]).searchParams;
  assert.equal(params.get('destination'), 'Calle 8 100');
  assert.equal(params.get('waypoints').split('|').length, 7);
  assert.equal(params.get('origin'), 'Local 100');
  assert.doesNotMatch(abiertos[0], /No%20incluir/);
  assert.doesNotMatch(abiertos[0], /\|/);   // escaped as %7C for WhatsApp
});

test('with more than 10 stops, falls back to the modal with collapsed segments', () => {
  const { abiertos, html } = correr(12);
  assert.equal(abiertos.length, 0);
  assert.match(html, /Ver todos de una en Google Maps/);
  assert.match(html, /<details><summary/);
  assert.doesNotMatch(html, /<details open/);
  assert.ok(html.indexOf('Ver todos de una') < html.indexOf('Ver por tramos'));
  assert.doesNotMatch(html, /No incluir/);
});
