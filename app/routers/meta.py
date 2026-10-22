"""Config, resumen de caja, pendientes de días anteriores y exportación."""
from __future__ import annotations

from datetime import date
from pathlib import Path

from fastapi import APIRouter, Depends
from fastapi.responses import FileResponse
from sqlalchemy.orm import Session, selectinload

from .. import config as cfg
from ..database import get_db
from ..excel_export import (
    exportar_dia,
    exportar_mes,
    nombre_archivo,
    nombre_archivo_dia,
)
from ..models import Pedido, PlatoDia, PlatoDiaItem, RepartidorDia
from ..schemas import ConfigIn, PlatoDiaIn, RepartidoresDiaIn
from ..totales import calcular_total, monto_descuento, monto_envio, subtotal_items

router = APIRouter(prefix="/api", tags=["meta"])

_VERSION_PATH = Path(__file__).resolve().parent.parent.parent / "VERSION"


def _nombre_local(db: Session) -> str:
    return cfg.get_value(db, "nombre_local").strip() or "Suipacha"


@router.get("/version")
def version():
    try:
        v = _VERSION_PATH.read_text(encoding="utf-8").strip()
    except OSError:
        v = ""
    return {"version": v}


# --- Configuración ----------------------------------------------------------
@router.get("/config")
def get_config(db: Session = Depends(get_db)):
    return cfg.get_all(db)


@router.put("/config")
def set_config(data: ConfigIn, db: Session = Depends(get_db)):
    valores = {k: v for k, v in data.model_dump(exclude_unset=True).items() if v is not None}
    cfg.set_values(db, valores)
    return cfg.get_all(db)


# --- Resumen de caja del día ------------------------------------------------
@router.get("/resumen")
def resumen(fecha: date | None = None, db: Session = Depends(get_db)):
    fecha = fecha or date.today()
    pedidos = (
        db.query(Pedido)
        .filter(Pedido.fecha == fecha, Pedido.anulado.is_(False))
        .all()
    )
    por_metodo: dict[str, float] = {"Efectivo": 0.0, "Transferencia": 0.0, "QR": 0.0, "Posnet": 0.0}
    total = 0.0
    for p in pedidos:
        total += p.total
        por_metodo[p.metodo_pago] = por_metodo.get(p.metodo_pago, 0.0) + p.total
    return {
        "fecha": fecha.isoformat(),
        "cantidad": len(pedidos),
        "total": round(total, 2),
        "por_metodo": {k: round(v, 2) for k, v in por_metodo.items()},
    }


# --- Facturación de fin del día ---------------------------------------------
@router.get("/facturacion")
def facturacion(fecha: date | None = None, db: Session = Depends(get_db)):
    """Cierre para facturar: por cada método de pago, cuántas unidades de cada
    ítem se vendieron y cuántos envíos hubo. Así se facturan juntos todos los
    pedidos en efectivo y, por separado, todos los de transferencia (y QR /
    Posnet si se usaron ese día)."""
    fecha = fecha or date.today()
    pedidos = (
        db.query(Pedido)
        .options(selectinload(Pedido.items))
        .filter(Pedido.fecha == fecha, Pedido.anulado.is_(False))
        .all()
    )

    # Acumulador por método: items (nombre -> cantidad), envíos, pedidos, total.
    acum: dict[str, dict] = {}

    def bucket(metodo: str) -> dict:
        return acum.setdefault(
            metodo, {"items": {}, "envios": 0, "pedidos": 0, "facturados": 0,
                     "total": 0.0, "total_dia": 0.0, "subtotal_items": 0.0,
                     "importe_envios": 0.0, "descuentos": 0.0, "detalle": []}
        )

    for p in pedidos:
        b = bucket(p.metodo_pago)
        b["pedidos"] += 1
        total = calcular_total(p)
        b["total_dia"] += total
        if p.facturado:
            b["facturados"] += 1
            # Ya facturado: no vuelve a figurar en la lista de ítems/envíos
            # a facturar (si no, quedaba pendiente para siempre en la
            # planilla de cierre aunque ya se hubiera pasado al sistema).
            continue
        # Envío facturable: tipo "Envío" que efectivamente se cobra. Los
        # marcados "no cobrar envío" no se facturan, así que no se cuentan
        # (si no, al facturar se les sumaba igual el costo del envío).
        envio = monto_envio(p)
        b["total"] += total
        b["subtotal_items"] += subtotal_items(p)
        b["importe_envios"] += envio
        b["descuentos"] += monto_descuento(p)
        b["detalle"].append({"id": p.id, "numero": p.numero,
                             "cliente": p.cliente_nombre, "total": total})
        if envio > 0:
            b["envios"] += 1
        for it in p.items:
            nombre = (it.nombre or "").strip() or "(sin nombre)"
            b["items"][nombre] = b["items"].get(nombre, 0) + it.cantidad

    # Orden de columnas: primero los métodos habituales, luego el resto usado.
    orden = ["Efectivo", "Transferencia", "QR", "Posnet"]
    metodos = [m for m in orden if m in acum] + [m for m in acum if m not in orden]

    def serializar(b: dict) -> dict:
        items = sorted(
            ({"nombre": n, "cantidad": c} for n, c in b["items"].items()),
            key=lambda x: (-x["cantidad"], x["nombre"].lower()),
        )
        return {
            "items": items,
            "envios": b["envios"],
            "pedidos": b["pedidos"],
            "facturados": b["facturados"],
            "total": round(b["total"], 2),
            "total_dia": round(b["total_dia"], 2),
            "subtotal_items": round(b["subtotal_items"], 2),
            "importe_envios": round(b["importe_envios"], 2),
            "descuentos": round(b["descuentos"], 2),
            "detalle": sorted(b["detalle"], key=lambda p: p["id"]),
        }

    return {
        "fecha": fecha.isoformat(),
        "metodos": metodos,
        "por_metodo": {m: serializar(acum[m]) for m in metodos},
    }


# --- Pendientes / avisos ----------------------------------------------------
@router.get("/pendientes")
def pendientes(db: Session = Depends(get_db)):
    """Avisos de apertura: pedidos de días anteriores sin facturar y badge de
    pedidos ya cargados para mañana."""
    hoy = date.today()
    anteriores = (
        db.query(Pedido)
        .filter(Pedido.fecha < hoy, Pedido.facturado.is_(False), Pedido.anulado.is_(False))
        .order_by(Pedido.fecha)
        .all()
    )
    manana = (
        db.query(Pedido)
        .filter(Pedido.fecha > hoy, Pedido.anulado.is_(False))
        .count()
    )
    return {
        "sin_facturar_anteriores": len(anteriores),
        "fechas_anteriores": sorted({p.fecha.isoformat() for p in anteriores}),
        "pedidos_futuros": manana,
    }


# --- Repartidores del día ---------------------------------------------------
@router.get("/repartidores-dia")
def get_repartidores_dia(fecha: date | None = None, db: Session = Depends(get_db)):
    fecha = fecha or date.today()
    filas = (
        db.query(RepartidorDia)
        .filter(RepartidorDia.fecha == fecha)
        .order_by(RepartidorDia.id)
        .all()
    )
    return {"fecha": fecha.isoformat(), "nombres": [f.nombre for f in filas]}


@router.put("/repartidores-dia")
def set_repartidores_dia(
    data: RepartidoresDiaIn, fecha: date | None = None, db: Session = Depends(get_db)
):
    """Fija (reemplaza) los repartidores de la fecha. 1 o 2 nombres."""
    fecha = fecha or date.today()
    db.query(RepartidorDia).filter(RepartidorDia.fecha == fecha).delete()
    nombres = [n.strip() for n in data.nombres if n and n.strip()][:2]
    for nombre in nombres:
        db.add(RepartidorDia(fecha=fecha, nombre=nombre))
    db.commit()
    return {"fecha": fecha.isoformat(), "nombres": nombres}


# --- Plato del día -----------------------------------------------------------
def _items_dia(db: Session, fecha: date) -> list[PlatoDiaItem]:
    return (
        db.query(PlatoDiaItem)
        .filter(PlatoDiaItem.fecha == fecha)
        .order_by(PlatoDiaItem.id)
        .all()
    )


def _serializar_items(items: list[PlatoDiaItem]) -> list[dict]:
    return [
        {
            "id": i.id,
            "nombre": i.nombre,
            "precio_efectivo": i.precio_efectivo,
            "precio_lista": i.precio_lista,
        }
        for i in items
    ]


@router.get("/plato-del-dia")
def get_plato_dia(fecha: date | None = None, db: Session = Depends(get_db)):
    fecha = fecha or date.today()
    row = db.get(PlatoDia, fecha)
    return {
        "fecha": fecha.isoformat(),
        "definido": row is not None,  # si ya se respondió para ese día
        "hay": bool(row.hay) if row else False,
        "items": _serializar_items(_items_dia(db, fecha)),
    }


@router.put("/plato-del-dia")
def set_plato_dia(
    data: PlatoDiaIn, fecha: date | None = None, db: Session = Depends(get_db)
):
    """Define el/los plato/s del día de la fecha (o marca que ese día no hay).

    Reemplaza siempre la lista completa de platos por la enviada (mismo
    patrón que repartidores-dia)."""
    fecha = fecha or date.today()
    row = db.get(PlatoDia, fecha)
    if row is None:
        row = PlatoDia(fecha=fecha)
        db.add(row)
    row.hay = data.hay

    db.query(PlatoDiaItem).filter(PlatoDiaItem.fecha == fecha).delete()
    nuevos = []
    if data.hay:
        for it in data.items:
            nombre = it.nombre.strip()
            if not nombre:
                continue
            nuevo = PlatoDiaItem(
                fecha=fecha,
                nombre=nombre,
                precio_efectivo=max(0.0, it.precio_efectivo),
                precio_lista=max(0.0, it.precio_lista),
            )
            db.add(nuevo)
            nuevos.append(nuevo)
    db.commit()
    return {
        "fecha": fecha.isoformat(),
        "definido": True,
        "hay": row.hay,
        "items": _serializar_items(nuevos),
    }


# --- Exportación ------------------------------------------------------------
@router.post("/export")
def exportar(anio: int | None = None, mes: int | None = None, db: Session = Depends(get_db)):
    hoy = date.today()
    anio = anio or hoy.year
    mes = mes or hoy.month
    nombre_local = _nombre_local(db)
    ruta = exportar_mes(db, anio, mes, nombre_local)
    return {"ok": True, "archivo": ruta.name, "url": f"/api/export/descargar?anio={anio}&mes={mes}"}


@router.get("/export/descargar")
def descargar(anio: int, mes: int, db: Session = Depends(get_db)):
    nombre_local = _nombre_local(db)
    ruta = exportar_mes(db, anio, mes, nombre_local)
    return FileResponse(
        ruta,
        media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        filename=nombre_archivo(anio, mes, nombre_local),
    )


# Exportación de un solo día (una hoja) para pegar al Excel del mes.
@router.get("/export/dia")
def descargar_dia(fecha: date | None = None, db: Session = Depends(get_db)):
    fecha = fecha or date.today()
    nombre_local = _nombre_local(db)
    ruta = exportar_dia(db, fecha, nombre_local)
    return FileResponse(
        ruta,
        media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        filename=nombre_archivo_dia(fecha, nombre_local),
    )
