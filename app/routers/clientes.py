"""Clientes: agenda y autocompletado (nombre — dirección)."""
from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import or_, select
from sqlalchemy.orm import Session

from ..database import get_db
from ..models import Cliente, CuentaCliente, Pedido
from ..schemas import ClienteIn, ClienteOut, UltimoPedidoCliente

router = APIRouter(prefix="/api/clientes", tags=["clientes"])


@router.get("/agenda", response_model=list[ClienteOut])
def agenda(db: Session = Depends(get_db)):
    """Listado completo; la búsqueda de autocompletado sigue limitada a 20."""
    return db.query(Cliente).order_by(Cliente.nombre, Cliente.direccion, Cliente.id).all()


@router.get("", response_model=list[ClienteOut])
def listar(q: str = "", db: Session = Depends(get_db)):
    # Nombre y dirección identifican al cliente en los pedidos históricos.
    # Se toma el último pedido no anulado y de ahí se precargan medio de
    # pago, tipo, envío y descuento (siempre lo más reciente, sin guardar
    # copias aparte que puedan quedar desactualizadas).
    ultimo_id = (
        select(Pedido.id)
        .where(
            Pedido.cliente_nombre == Cliente.nombre,
            Pedido.cliente_direccion == Cliente.direccion,
            Pedido.anulado.is_(False),
        )
        .order_by(Pedido.hora_pedido.desc(), Pedido.id.desc())
        .limit(1)
        .correlate(Cliente)
        .scalar_subquery()
    )
    query = db.query(Cliente, ultimo_id)
    if q:
        like = f"%{q}%"
        query = query.filter(
            or_(
                Cliente.nombre.ilike(like),
                Cliente.direccion.ilike(like),
                Cliente.telefono.ilike(like),
            )
        )
    # Nunca asumir que un nombre es único: se ordena por nombre + dirección.
    filas = query.order_by(Cliente.nombre, Cliente.direccion).limit(20).all()
    ids = {pid for _, pid in filas if pid is not None}
    pedidos = {p.id: p for p in db.query(Pedido).filter(Pedido.id.in_(ids))} if ids else {}
    resultado = []
    for cliente, pid in filas:
        out = ClienteOut.model_validate(cliente)
        ultimo = pedidos.get(pid)
        if ultimo is not None:
            out = out.model_copy(update={
                "ultimo_metodo_pago": ultimo.metodo_pago,
                "ultimo_pedido": UltimoPedidoCliente(
                    tipo=ultimo.tipo,
                    costo_envio=ultimo.costo_envio or 0.0,
                    no_cobrar_envio=bool(ultimo.no_cobrar_envio),
                    descuento_tipo=ultimo.descuento_tipo,
                    descuento_valor=ultimo.descuento_valor or 0.0,
                ),
            })
        resultado.append(out)
    return resultado


@router.post("", response_model=ClienteOut)
def crear(data: ClienteIn, db: Session = Depends(get_db)):
    cliente = Cliente(**data.model_dump())
    db.add(cliente)
    db.commit()
    db.refresh(cliente)
    return cliente


@router.put("/{cliente_id}", response_model=ClienteOut)
def editar(cliente_id: int, data: ClienteIn, db: Session = Depends(get_db)):
    cliente = db.get(Cliente, cliente_id)
    if not cliente:
        raise HTTPException(404, "Cliente no encontrado")
    for k, v in data.model_dump().items():
        setattr(cliente, k, v)
    db.commit()
    db.refresh(cliente)
    return cliente


@router.delete("/{cliente_id}", status_code=204)
def borrar(cliente_id: int, db: Session = Depends(get_db)):
    cliente = db.get(Cliente, cliente_id)
    if not cliente:
        raise HTTPException(404, "Cliente no encontrado")
    if db.query(CuentaCliente).filter_by(cliente_id=cliente_id).first():
        raise HTTPException(409, "El cliente tiene una cuenta. Conservá su historial.")
    db.delete(cliente)
    db.commit()
