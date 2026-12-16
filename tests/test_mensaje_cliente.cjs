const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const source = fs.readFileSync(require('node:path').join(__dirname, '../static/app.js'), 'utf8');
const codigo = source.slice(source.indexOf('const ALIAS_TRANSFERENCIA'), source.indexOf('function mensajeDesdeForm('))
  + source.slice(source.indexOf('function mensajeDesdePedido('), source.indexOf('async function copiarMensaje('));
const money = (n) => '$' + (Math.round(n || 0)).toLocaleString('es-AR');
const ctx = { money };
vm.runInNewContext(codigo, ctx);

const pedido = (extra) => ({
  tipo: 'Envío', costo_envio: 0, no_cobrar_envio: false,
  descuento_tipo: null, descuento_valor: 0, pago_efectivo_detalle: '',
  items: [
    { nombre: 'Tarta de verdura', cantidad: 1, precio_unitario: 6500 },
    { nombre: 'Empanada', cantidad: 2, precio_unitario: 1500 },
  ],
  total: 9500, metodo_pago: 'Efectivo', ...extra,
});

test('efectivo sin "paga con": pregunta por el cambio', () => {
  assert.equal(ctx.mensajeDesdePedido(pedido()), [
    '*Tu pedido*',
    '* 1 x Tarta de verdura: $6.500',
    '* 2 x Empanada: $3.000 ($1.500 c/u)',
    '',
    '*Total: $9.500*',
    '_Pago: Efectivo_',
    '¿Pagás justo o enviamos cambio? ¿De cuánto?',
    '',
    'Gracias!',
  ].join('\n'));
});

test('efectivo con "paga con": no agrega nada', () => {
  const m = ctx.mensajeDesdePedido(pedido({ pago_efectivo_detalle: '20000' }));
  assert.ok(!m.includes('cambio'));
  assert.ok(m.includes('_Pago: Efectivo_\n\nGracias!'));
});

test('transferencia con envío y descuento porcentaje', () => {
  const m = ctx.mensajeDesdePedido(pedido({
    metodo_pago: 'Transferencia', costo_envio: 1500,
    descuento_tipo: 'porcentaje', descuento_valor: 10, total: 10050,
  }));
  assert.ok(m.includes('* Envío: $1.500'));
  assert.ok(m.includes('* Descuento 10%: -$950'));
  assert.ok(m.includes('El alias es *lima.ensaladas*\nAguardo el comprobante para confirmar el pedido.'));
});

test('descuento por monto, envío sin cobrar y reserva no muestran envío', () => {
  const m = ctx.mensajeDesdePedido(pedido({ costo_envio: 1500, no_cobrar_envio: true, descuento_tipo: 'monto', descuento_valor: 1000 }));
  assert.ok(m.includes('* Descuento: -$1.000'));
  assert.ok(!m.includes('Envío'));
  assert.ok(!ctx.mensajeDesdePedido(pedido({ tipo: 'Reserva', costo_envio: 1500 })).includes('Envío'));
});
