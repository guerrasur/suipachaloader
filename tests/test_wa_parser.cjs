// Parser de pegado de WhatsApp contra charlas reales (nombres, direcciones y
// local cambiados). Los contactos se agendan como "Nombre (nota) // Dirección".
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const source = fs.readFileSync(require('node:path').join(__dirname, '../static/app.js'), 'utf8');
const parser = source.slice(source.indexOf('// Normaliza para comparar'), source.indexOf('// Si el cliente ya está en la base'));
const ctx = {};
vm.runInNewContext(parser + ';this.parse = parseMensajeWhatsApp;', ctx);

const NOMBRES = ['Caesar', 'Brie', 'Cobb', 'Clásica', 'Cala', 'Atún', 'Falafel', 'Porto', 'Ravioles EyP',
  'Risotto', 'Wrap Caesar con batatas', 'Wrap de pollo a la Toscana', 'Wrap Hummus',
  'Wrap Hummus con batatas', 'Coca', 'Extra', 'Arroz Chaufa', 'Pastel de Papa',
  'Guiso de lentejas veggie', 'Agua', 'Agua c gas', 'Coca Zero', 'Wrap Falafel'];
const PLATOS = NOMBRES.map((nombre, id) => ({ id, nombre, es_plato_del_dia: false }));
// JSON: los arrays del vm son de otro realm y deepEqual estricto los rechaza.
const parse = (t) => JSON.parse(JSON.stringify(ctx.parse(t, PLATOS)));
const items = (r) => r.items.map((i) => `${i.cantidad}x ${i.nombre}`);
const L = 'Local Ensaladas';

test('nombre con nota, dirección del contacto, hora, "con $20 mil" y plato fuera de Carta', () => {
  const r = parse(`[10:38 a.m., 14/12/2026] Ramiro Pérez (posiblemente pide 12.30) // San martin 275: buen día te pido un wrap mexicano para las 12.30hs pago efvo con $20 mil traer cambio. San Martín 275. Ramiro.
[10:41 a.m., 14/12/2026] ${L}: buenas, dale!
[10:41 a.m., 14/12/2026] ${L}: es $15.500
[10:41 a.m., 14/12/2026] Ramiro Pérez (posiblemente pide 12.30) // San martin 275: perfecto`);
  assert.equal(r.nombre, 'Ramiro Pérez');
  assert.equal(r.nota_contacto, 'posiblemente pide 12.30');
  assert.equal(r.direccion, 'San martin 275');
  assert.equal(r.metodo_pago, 'Efectivo');
  assert.equal(r.paga_con, '20000');
  assert.equal(r.hora, '12:30');
  assert.equal(r.precio_cotizado, 15500);
  assert.deepEqual(r.items, []);
  assert.deepEqual(r.desconocidos, ['1× wrap mexicano']);
});

test('ítem aclarado más tarde, "cob" por Cobb, extra y cambio a transferencia', () => {
  const G = 'Gonzalo // Tucumán 900 piso 12';
  const r = parse(`[10:37 a.m., 14/12/2026] ${G}: Hola te pido 2 ensaladas
[10:40 a.m., 14/12/2026] ${G}: 1 ensalada cob y otra pollo con extra pollo
[10:41 a.m., 14/12/2026] ${L}: buenas dale, para delivery?
[11:06 a.m., 14/12/2026] ${G}: Si
[11:08 a.m., 14/12/2026] ${L}: Dale! Como abonas? Transferencia o efectivo?
[11:11 a.m., 14/12/2026] ${G}: Efectivo
[11:11 a.m., 14/12/2026] ${G}: Cuánto sería ?
[11:11 a.m., 14/12/2026] ${L}: depende, cual es la de pollo que querias?
[11:11 a.m., 14/12/2026] ${L}: 📋 Encontrá la carta completa en el siguiente link:
https://drive.google.com/file/d/xxxx/view
[11:12 a.m., 14/12/2026] ${G}: Clásica
[11:14 a.m., 14/12/2026] ${L}: $30.500
[11:37 a.m., 14/12/2026] ${L}: Hola Gonzalo, me avisó el repartidor que vas a transferir al final. Con transferencia te quedaría en 32.500.
[11:37 a.m., 14/12/2026] ${L}: el alias es local.alias
[11:42 a.m., 14/12/2026] ${G}: el alias es local.alias
Ok`);
  assert.equal(r.nombre, 'Gonzalo');
  assert.equal(r.direccion, 'Tucumán 900');
  assert.equal(r.indicaciones, 'piso 12');
  assert.deepEqual(items(r), ['1x Cobb', '1x Clásica', '1x Extra']);
  assert.deepEqual(r.desconocidos, []);
  assert.equal(r.metodo_pago, 'Transferencia');
  assert.equal(r.precio_cotizado, 32500);
});

test('las preguntas del local no cuentan como datos del cliente', () => {
  const T = 'Tito // Esmeralda 1000';
  const r = parse(`[11:13 a.m., 14/12/2026] ${T}: Podre pedirles una ensalada Cala por favor?
[11:15 a.m., 14/12/2026] ${L}: como abonas?
[11:17 a.m., 14/12/2026] ${T}: Jaja hoy en efectivo!!
[11:18 a.m., 14/12/2026] ${L}: Sería 15.500, ¿abonás justo?
[11:31 a.m., 14/12/2026] ${T}: Pago con 20.000!
[11:31 a.m., 14/12/2026] ${T}: Traeme 3mil de vuelto`);
  assert.equal(r.nombre, 'Tito');
  assert.equal(r.direccion, 'Esmeralda 1000');
  assert.deepEqual(items(r), ['1x Cala']);
  assert.equal(r.metodo_pago, 'Efectivo');
  assert.equal(r.paga_con, '20000');
  assert.equal(r.precio_cotizado, 15500);
});

test('aclaraciones escritas junto a la dirección en el chat van a Indicaciones', () => {
  const J = 'Juana Gómez // Bartolome Mitre 1400 Piso 5to';
  const r = parse(`[11:08 a.m., 14/12/2026] ${J}: BARTOLOME MITRE 1400 PISO 5TO OFICINA (DEJAR EN LA ENTRADA)
1 ENSALADA CALA
A NOMBRE DE JUANA
TRANSFERENCIA
[11:09 a.m., 14/12/2026] ${L}: Dale, sería $16.500.
El alias es local.alias`);
  assert.equal(r.nombre, 'Juana Gómez');
  assert.equal(r.direccion, 'Bartolome Mitre 1400');
  assert.equal(r.indicaciones, 'Piso 5to · OFICINA (DEJAR EN LA ENTRADA)');
  assert.deepEqual(items(r), ['1x Cala']);
  assert.equal(r.metodo_pago, 'Transferencia');
  assert.equal(r.precio_cotizado, 16500);
});

test('"con 40 mil te pago", emoji en el nombre y unidad tras coma', () => {
  const M = 'Marina 🦋 // avenida cordoba 1100, 1A,';
  const r = parse(`[11:15 a.m., 14/12/2026] ${M}: holaa te pido dos ensaladas clasicas, te pago con efectivo
[11:16 a.m., 14/12/2026] ${L}: 28mil sería
[11:16 a.m., 14/12/2026] ${L}: pagas justo?
[11:17 a.m., 14/12/2026] ${M}: nono con 40 mil te pago`);
  assert.equal(r.nombre, 'Marina');
  assert.equal(r.direccion, 'avenida cordoba 1100');
  assert.equal(r.indicaciones, '1A');
  assert.deepEqual(items(r), ['2x Clásica']);
  assert.equal(r.metodo_pago, 'Efectivo');
  assert.equal(r.paga_con, '40000');
  assert.equal(r.precio_cotizado, 28000);
});

test('gana la última decisión de pago y el precio de ese medio', () => {
  const M = 'Marina 🦋 // avenida cordoba 1100, 1A,';
  const r = parse(`[1:38 p.m., 11/12/2026] ${M}: con efectivo? o transf?
[1:38 p.m., 11/12/2026] ${L}: en efectivo 14.500
[1:38 p.m., 11/12/2026] ${L}: si no 15.500
[1:39 p.m., 11/12/2026] ${M}: oki en efectivo
[1:39 p.m., 11/12/2026] ${L}: $15.500 efectivo $16.500 transf
[1:39 p.m., 11/12/2026] ${M}: avenida cordoba 1100 1A
[1:50 p.m., 11/12/2026] ${M}: perdon me podrias mandar el alias? no me di cuenta de avisar que el chico venga con cambio`);
  assert.equal(r.metodo_pago, 'Efectivo');
  assert.equal(r.precio_cotizado, 15500);
  assert.equal(r.indicaciones, '1A');
});

test('un mensaje suelto sin prefijos sigue funcionando', () => {
  const r = parse('Juan Pérez\nAv. Suipacha 1234, piso 3\n2 cala y 1 coca\nEfectivo, paga con 20000');
  assert.equal(r.nombre, 'Juan Pérez');
  assert.equal(r.direccion, 'Av. Suipacha 1234');
  assert.deepEqual(items(r), ['2x Cala', '1x Coca']);
  assert.equal(r.metodo_pago, 'Efectivo');
  assert.equal(r.paga_con, '20000');
});
