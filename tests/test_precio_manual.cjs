const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const source = fs.readFileSync(require('node:path').join(__dirname, '../static/app.js'), 'utf8');
const reapply = source.slice(source.indexOf('function reapplyPrices('), source.indexOf('function subtotalItems('));
const precio = source.slice(source.indexOf('function precioSegunMetodo('), source.indexOf('// Plato del día cargado que coincida'));

test('changing the payment method keeps a hand-edited price', () => {
  const pago = { value: 'Efectivo' };
  const state = {
    platos: [{ id: 1, precio_efectivo: 15500, precio_lista: 17000 }],
    items: [
      { plato_id: 1, es_pdd: false, precio_unitario: 12000, precio_manual: true },
      { plato_id: 1, es_pdd: false, precio_unitario: 15500 },
    ],
  };
  const context = { state, $: () => pago, renderItems() {} };
  vm.runInNewContext(precio + reapply, context);
  pago.value = 'Transferencia';
  context.reapplyPrices();
  assert.equal(state.items[0].precio_unitario, 12000);   // manual: se respeta
  assert.equal(state.items[1].precio_unitario, 17000);   // catálogo: pasa a lista
});
