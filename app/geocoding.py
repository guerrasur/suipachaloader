"""Geocoding de direcciones vía Nominatim (OpenStreetMap), con caché en DB.

No requiere API key. Nominatim pide un User-Agent identificable y respetar
aprox. 1 request/segundo. Sólo se consulta lo que no está cacheado.

Los errores de red/HTTP NO se guardan como "dirección inválida": antes un
timeout podía dejar una dirección válida cacheada como None para siempre y
romper toda optimización futura de esa parada.
"""
from __future__ import annotations

import re
import time
from datetime import datetime, timedelta

import requests
from sqlalchemy.orm import Session

from .models import GeocodeCache
from .routing import direccion_para_maps

NOMINATIM_URL = "https://nominatim.openstreetmap.org/search"
USER_AGENT = "SuipachaLoader/1.0 (gestor de pedidos, uso interno)"
TIMEOUT = 8
NEGATIVE_CACHE_TTL = timedelta(hours=6)


def _normalizar(direccion: str) -> str:
    return " ".join((direccion or "").strip().lower().split())


def _consulta(direccion: str, ciudad_default: str) -> str:
    # Reutiliza exactamente la misma limpieza que los links de Maps: evita
    # mandar piso/depto pegado a la altura y agrega la ciudad de forma idempotente.
    return direccion_para_maps(direccion, ciudad_default)


# "Esmeralda 1080, CABA" → calle "Esmeralda", altura "1080", ciudad "CABA".
_CALLE_ALTURA = re.compile(r"^(?P<calle>.*?\D)\s+(?P<altura>\d{1,5})$")


def _es_solo_calle(resultado: dict) -> bool:
    """True si Nominatim devolvió la calle entera y no la altura pedida.

    Con una búsqueda libre, cuando no encuentra la altura devuelve un tramo
    cualquiera de la calle (para "Esmeralda 1080" daba la cuadra de Rivadavia,
    a 1,3 km). Eso desordena la optimización sin avisar.
    """
    return resultado.get("class") == "highway"


def _buscar(params: dict) -> list:
    resp = requests.get(
        NOMINATIM_URL,
        params={**params, "format": "json", "limit": 1},
        headers={"User-Agent": USER_AGENT},
        timeout=TIMEOUT,
    )
    resp.raise_for_status()
    return resp.json()


def geocode(db: Session, direccion: str, ciudad_default: str = "") -> tuple[float, float] | None:
    """Devuelve (lat, lon) para la dirección, usando caché si existe.

    La clave de caché incluye la ciudad ya normalizada. Esto evita reutilizar
    una coordenada obtenida para otra ciudad cuando cambia `ciudad_default`.

    Los "sin resultados" reales se cachean sólo por unas horas; los fallos de
    red, timeout, rate-limit o respuesta inválida no se cachean.
    """
    consulta = _consulta(direccion, ciudad_default)
    clave = _normalizar(consulta)
    if not clave:
        return None

    cacheada = db.get(GeocodeCache, clave)
    if cacheada is not None:
        if cacheada.lat is not None and cacheada.lon is not None:
            return (cacheada.lat, cacheada.lon)

        actualizado = cacheada.actualizado or datetime.min
        if datetime.now() - actualizado < NEGATIVE_CACHE_TTL:
            return None

    try:
        resultados = _buscar({"q": consulta})
        # Si la consulta traía altura y la búsqueda libre sólo encontró la
        # calle, se reintenta estructurada (street="1080 Esmeralda"), que sí
        # resuelve la altura. Si tampoco la encuentra, queda la calle.
        calle, _, ciudad = consulta.partition(",")
        m = _CALLE_ALTURA.match(calle.strip())
        if m and resultados and isinstance(resultados[0], dict) and _es_solo_calle(resultados[0]):
            time.sleep(1)  # rate limit de Nominatim entre los dos requests
            params = {"street": f"{m['altura']} {m['calle'].strip()}"}
            if ciudad.strip():
                params["city"] = ciudad.strip()
            estructurada = _buscar(params)
            if estructurada and not _es_solo_calle(estructurada[0]):
                resultados = estructurada
    except (requests.RequestException, ValueError):
        # Fue un fallo transitorio o una respuesta inválida. No contaminar la
        # caché: al próximo intento se consulta de nuevo.
        time.sleep(1)
        return None

    lat: float | None = None
    lon: float | None = None
    try:
        if resultados:
            lat = float(resultados[0]["lat"])
            lon = float(resultados[0]["lon"])
    except (TypeError, ValueError, KeyError, IndexError):
        # JSON válido pero formato inesperado: tampoco lo tratamos como una
        # dirección definitivamente inexistente.
        time.sleep(1)
        return None

    ahora = datetime.now()
    if cacheada is None:
        cacheada = GeocodeCache(
            direccion=clave,
            lat=lat,
            lon=lon,
            actualizado=ahora,
        )
        db.add(cacheada)
    else:
        cacheada.lat = lat
        cacheada.lon = lon
        cacheada.actualizado = ahora

    db.commit()
    # Respeta el rate limit de Nominatim sólo cuando hubo un request real.
    time.sleep(1)

    return (lat, lon) if lat is not None and lon is not None else None
