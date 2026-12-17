const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const source = fs.readFileSync(require('node:path').join(__dirname, '../static/imagen-diaria.js'), 'utf8');

const store = {};
const ctx = {
  window: { addEventListener() {} },
  document: { addEventListener() {} },
  localStorage: { getItem: (k) => store[k] ?? null, setItem: (k, v) => { store[k] = String(v); } },
  console,
};
vm.runInNewContext(source, ctx);
const { esApta } = ctx.window.SuipachaImagenDiaria;
const p = (o) => Object.entries(o).map(([className, probability]) => ({ className, probability }));

test('una imagen claramente neutral pasa el filtro', () => {
  assert.equal(esApta(p({ Neutral: 0.97, Drawing: 0.02, Sexy: 0.005, Porn: 0.003, Hentai: 0.002 })), true);
  assert.equal(esApta(p({ Drawing: 0.9, Neutral: 0.08, Sexy: 0.01, Porn: 0.005, Hentai: 0.005 })), true);
});

test('un poco de probabilidad de contenido adulto alcanza para descartarla', () => {
  assert.equal(esApta(p({ Neutral: 0.9, Sexy: 0.06, Drawing: 0.02, Porn: 0.01, Hentai: 0.01 })), false);
  assert.equal(esApta(p({ Neutral: 0.5, Porn: 0.5 })), false);
});

test('si el modelo duda (poca confianza en neutral) también se descarta', () => {
  assert.equal(esApta(p({ Neutral: 0.6, Drawing: 0.1, Sexy: 0.02, Porn: 0.02, Hentai: 0.0 })), false);
});
