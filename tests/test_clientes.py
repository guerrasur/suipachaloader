"""Clientes: alta, edición y búsqueda (ilike) por nombre / dirección / teléfono."""


def _crear(client, **campos):
    body = {"nombre": "Sin nombre", **campos}
    r = client.post("/api/clientes", json=body)
    assert r.status_code == 200, r.text
    return r.json()


def test_alta_y_edicion(client):
    c = _crear(client, nombre="Ana Pérez", direccion="Calle Falsa 123", telefono="1122334455")
    assert c["id"] > 0

    r = client.put(f"/api/clientes/{c['id']}", json={"nombre": "Ana P.", "direccion": "Calle Falsa 123"})
    assert r.status_code == 200
    assert r.json()["nombre"] == "Ana P."


def test_editar_inexistente_404(client):
    r = client.put("/api/clientes/999999", json={"nombre": "X"})
    assert r.status_code == 404


def test_busqueda_por_nombre_direccion_telefono(client):
    _crear(client, nombre="Carlos López", direccion="Av. Siempreviva 742", telefono="1199887766")
    _crear(client, nombre="Otro Cliente", direccion="Belgrano 100", telefono="1100000000")

    # Por nombre.
    r = client.get("/api/clientes?q=carlos").json()
    assert any(c["nombre"] == "Carlos López" for c in r)
    # Por dirección.
    r = client.get("/api/clientes?q=siempreviva").json()
    assert any(c["direccion"] == "Av. Siempreviva 742" for c in r)
    # Por teléfono.
    r = client.get("/api/clientes?q=9988").json()
    assert any(c["telefono"] == "1199887766" for c in r)


def test_busqueda_limita_a_20(client):
    for i in range(25):
        _crear(client, nombre=f"Masivo {i:02d}", direccion="Zona Test")
    r = client.get("/api/clientes?q=Zona Test").json()
    assert len(r) == 20


def test_agenda_lista_todos_y_borrado_no_altera_pedidos(client):
    for i in range(25):
        _crear(client, nombre=f"Cliente {i:02d}")
    original = _crear(client, nombre="Histórico", direccion="Calle 123")
    pedido = client.post("/api/pedidos", json={
        "cliente_nombre": "Histórico", "cliente_direccion": "Calle 123", "tipo": "Reserva",
    })
    assert pedido.status_code == 200, pedido.text

    agenda = client.get("/api/clientes/agenda")
    assert agenda.status_code == 200
    assert len(agenda.json()) == 26
    assert agenda.json()[0]["nombre"] == "Cliente 00"

    eliminado = client.delete(f"/api/clientes/{original['id']}")
    assert eliminado.status_code == 204
    assert len(client.get("/api/clientes/agenda").json()) == 25
    assert client.delete(f"/api/clientes/{original['id']}").status_code == 404
    assert any(p["id"] == pedido.json()["id"] and p["cliente_nombre"] == "Histórico"
               for p in client.get("/api/pedidos").json())


def test_autocomplete_ultimo_pago_por_cliente(client):
    from datetime import datetime
    from app.database import SessionLocal
    from app.models import Pedido

    _crear(client, nombre="Ana", direccion="Calle 1")
    _crear(client, nombre="Ana", direccion="Calle 2")
    _crear(client, nombre="Nueva")
    with SessionLocal() as db:
        db.add_all([
            Pedido(cliente_nombre="Ana", cliente_direccion="Calle 1", metodo_pago="Efectivo", hora_pedido=datetime(2026, 1, 1)),
            Pedido(cliente_nombre="Ana", cliente_direccion="Calle 1", metodo_pago="Transferencia", hora_pedido=datetime(2026, 1, 2)),
            Pedido(cliente_nombre="Ana", cliente_direccion="Calle 1", metodo_pago="Efectivo", hora_pedido=datetime(2026, 1, 3), anulado=True),
            Pedido(cliente_nombre="Ana", cliente_direccion="Calle 2", metodo_pago="Efectivo", hora_pedido=datetime(2026, 1, 4)),
        ])
        db.commit()
    resultados = {c["direccion"]: c for c in client.get("/api/clientes?q=Ana").json()}
    assert resultados["Calle 1"]["ultimo_metodo_pago"] == "Transferencia"
    assert resultados["Calle 2"]["ultimo_metodo_pago"] == "Efectivo"
    assert client.get("/api/clientes?q=Nueva").json()[0]["ultimo_metodo_pago"] is None
    # Una corrección de pago en el historial se toma en la próxima selección.
    with SessionLocal() as db:
        p = db.query(Pedido).filter_by(cliente_direccion="Calle 1", metodo_pago="Transferencia").one()
        p.metodo_pago = "Efectivo"
        db.commit()
    assert client.get("/api/clientes?q=Calle 1").json()[0]["ultimo_metodo_pago"] == "Efectivo"


def test_autocomplete_recuerda_envio_y_descuento_del_ultimo_pedido(client):
    from datetime import datetime
    from app.database import SessionLocal
    from app.models import Pedido

    _crear(client, nombre="Beto", direccion="Calle 9", descuento_tipo="porcentaje", descuento_valor=10)
    _crear(client, nombre="Sin Pedidos", descuento_tipo="monto", descuento_valor=500)
    with SessionLocal() as db:
        db.add_all([
            Pedido(cliente_nombre="Beto", cliente_direccion="Calle 9", tipo="Envío", costo_envio=3000,
                   no_cobrar_envio=False, descuento_tipo="porcentaje", descuento_valor=10,
                   hora_pedido=datetime(2026, 1, 1)),
            Pedido(cliente_nombre="Beto", cliente_direccion="Calle 9", tipo="Envío", costo_envio=4500,
                   no_cobrar_envio=True, descuento_tipo=None, descuento_valor=0,
                   metodo_pago="QR", hora_pedido=datetime(2026, 1, 2)),
            # Anulado: no cuenta aunque sea el más reciente.
            Pedido(cliente_nombre="Beto", cliente_direccion="Calle 9", tipo="Reserva", costo_envio=0,
                   descuento_tipo="monto", descuento_valor=999, anulado=True,
                   hora_pedido=datetime(2026, 1, 3)),
        ])
        db.commit()
    beto = client.get("/api/clientes?q=Beto").json()[0]
    assert beto["ultimo_metodo_pago"] == "QR"
    assert beto["ultimo_pedido"] == {
        "tipo": "Envío", "costo_envio": 4500, "no_cobrar_envio": True,
        "descuento_tipo": None, "descuento_valor": 0,
    }
    # El descuento de la ficha se mantiene; el front decide con ultimo_pedido.
    assert beto["descuento_tipo"] == "porcentaje"
    nuevo = client.get("/api/clientes?q=Sin Pedidos").json()[0]
    assert nuevo["ultimo_pedido"] is None
    assert nuevo["descuento_tipo"] == "monto"
