#!/usr/bin/env python3
"""Records every plane and ship seen in the Sierra Leone area, keeping 3 days of history.

Run every few minutes by GitHub Actions (.github/workflows/collect.yml).
Usage: python collector/collect.py path/to/history.json

Planes: adsb.lol (fallback airplanes.live), routes and operators from adsbdb. No key needed.
Ships:  AISStream.io – only if the AISSTREAM_API_KEY environment variable is set.
"""
import asyncio
import json
import math
import os
import re
import sys
import time
import urllib.error
import urllib.parse
import urllib.request

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
KEEP_SECONDS = 72 * 3600          # 3 days
PLANE_GAP = 45 * 60               # unseen this long = plane has left
SHIP_GAP = 6 * 3600               # ships are slow and coverage is patchy
SHIP_LISTEN_SECONDS = 50
LUNGI = (8.6164, -13.1955)        # Freetown International Airport
FREETOWN_PORT = (8.49, -13.23)    # Queen Elizabeth II Quay area
HEADERS = {"User-Agent": "sl-sky-sea-collector/1.0", "Accept": "application/json"}
PLANE_SOURCES = [
    "https://api.adsb.lol/v2/point/8.3/-13.0/250",
    "https://api.airplanes.live/v2/point/8.3/-13.0/250",
    "https://opendata.adsb.fi/api/v2/lat/8.3/lon/-13.0/dist/250",
    "https://opensky-network.org/api/states/all?lamin=4.9&lomin=-16.3&lamax=10.2&lomax=-10.1",
]
AIS_BOX = [[4.9, -16.3], [10.2, -10.1]]

AIS_TYPES = [
    (30, 30, "Fishing"), (31, 32, "Towing"), (33, 33, "Dredging"), (34, 34, "Diving"),
    (35, 35, "Military"), (36, 36, "Sailing"), (37, 37, "Pleasure craft"), (40, 49, "High-speed craft"),
    (50, 50, "Pilot boat"), (51, 51, "Search and rescue"), (52, 52, "Tug"), (53, 53, "Port tender"),
    (55, 55, "Law enforcement"), (58, 58, "Medical"), (60, 69, "Passenger"), (70, 79, "Cargo"),
    (80, 89, "Tanker"),
]
FLAGS = {
    "667": "Sierra Leone", "636": "Liberia", "637": "Liberia", "632": "Guinea", "630": "Côte d'Ivoire",
    "627": "Ghana", "657": "Nigeria", "663": "Senegal", "629": "Gambia", "610": "Benin", "671": "Togo",
    "613": "Cameroon", "620": "Comoros", "645": "Mauritius", "538": "Marshall Islands",
    "351": "Panama", "352": "Panama", "353": "Panama", "354": "Panama", "355": "Panama", "356": "Panama",
    "357": "Panama", "370": "Panama", "371": "Panama", "372": "Panama", "373": "Panama",
    "215": "Malta", "229": "Malta", "248": "Malta", "249": "Malta", "256": "Malta",
    "209": "Cyprus", "210": "Cyprus", "212": "Cyprus", "237": "Greece", "239": "Greece", "240": "Greece",
    "241": "Greece", "477": "Hong Kong", "563": "Singapore", "564": "Singapore", "565": "Singapore",
    "566": "Singapore", "412": "China", "413": "China", "414": "China", "416": "Taiwan", "431": "Japan",
    "432": "Japan", "440": "South Korea", "441": "South Korea", "419": "India",
    "232": "United Kingdom", "233": "United Kingdom", "234": "United Kingdom", "235": "United Kingdom",
    "226": "France", "227": "France", "228": "France", "211": "Germany", "218": "Germany",
    "244": "Netherlands", "245": "Netherlands", "246": "Netherlands", "219": "Denmark", "220": "Denmark",
    "257": "Norway", "258": "Norway", "259": "Norway", "265": "Sweden", "266": "Sweden",
    "224": "Spain", "225": "Spain", "247": "Italy", "263": "Portugal", "255": "Portugal (Madeira)",
    "271": "Türkiye", "273": "Russia", "338": "United States", "366": "United States",
    "367": "United States", "368": "United States", "369": "United States", "316": "Canada",
    "710": "Brazil", "518": "Cook Islands", "341": "St Kitts and Nevis", "375": "St Vincent and the Grenadines",
    "376": "St Vincent and the Grenadines", "377": "St Vincent and the Grenadines", "312": "Belize",
    "314": "Barbados", "304": "Antigua and Barbuda", "305": "Antigua and Barbuda", "308": "Bahamas",
    "309": "Bahamas", "311": "Bahamas", "572": "Tuvalu", "577": "Vanuatu", "511": "Palau",
}


# ---------------------------------------------------------------- geography
def load_geo():
    src = open(os.path.join(ROOT, "geo.js"), encoding="utf-8").read()

    def grab(name):
        m = re.search(r"\b" + name + r":\s*(\[[\s\S]*?\]\s*\])", src)
        return json.loads(m.group(1))

    return grab("land"), grab("sea")


def inside(lon, lat, poly):
    c = False
    j = len(poly) - 1
    for i in range(len(poly)):
        xi, yi = poly[i]
        xj, yj = poly[j]
        if (yi > lat) != (yj > lat) and lon < (xj - xi) * (lat - yi) / (yj - yi) + xi:
            c = not c
        j = i
    return c


def km(a, b):
    la1, lo1, la2, lo2 = map(math.radians, (a[0], a[1], b[0], b[1]))
    h = math.sin((la2 - la1) / 2) ** 2 + math.cos(la1) * math.cos(la2) * math.sin((lo2 - lo1) / 2) ** 2
    return 6371 * 2 * math.asin(math.sqrt(h))


# ---------------------------------------------------------------- web helpers
def get_json(url, timeout=20):
    req = urllib.request.Request(url, headers=HEADERS)
    try:
        with urllib.request.urlopen(req, timeout=timeout) as r:
            return json.loads(r.read().decode("utf-8"))
    except urllib.error.HTTPError as e:
        if e.code == 404:
            return None
        body = e.read()[:200].decode("utf-8", "replace").replace("\n", " ")
        raise RuntimeError(f"HTTP {e.code} from {urllib.parse.urlparse(url).hostname}: {body}") from None


def opensky_to_adsb(data):
    """Convert OpenSky's state vectors to the same shape as the other sources."""
    out = []
    for s in (data or {}).get("states") or []:
        alt_m = s[7] if s[7] is not None else s[13]
        out.append({"hex": s[0], "flight": s[1], "lon": s[5], "lat": s[6],
                    "alt_baro": "ground" if s[8] else (alt_m and round(alt_m * 3.281)),
                    "gs": s[9] and s[9] * 1.944, "track": s[10], "squawk": s[14]})
    return out


def fetch_planes():
    errors = []
    for url in PLANE_SOURCES:
        try:
            data = get_json(url)
            if "opensky" in url:
                return opensky_to_adsb(data), "opensky-network.org"
            return (data or {}).get("ac") or (data or {}).get("aircraft") or [], urllib.parse.urlparse(url).hostname
        except Exception as e:  # noqa: BLE001 – try the next source
            errors.append(str(e))
    raise RuntimeError("all plane sources failed: " + " | ".join(errors))


def adsbdb(path):
    try:
        data = get_json("https://api.adsbdb.com/v0/" + path, timeout=15)
    except Exception:  # noqa: BLE001
        return None
    resp = (data or {}).get("response")
    return resp if isinstance(resp, dict) else None


def place(a):
    if not a:
        return None
    return {"code": a.get("iata_code") or a.get("icao_code"), "icao": a.get("icao_code"),
            "city": a.get("municipality") or a.get("name"), "country": a.get("country_name")}


def plane_details(hex_, cs):
    aircraft = route = None
    if cs:
        both = adsbdb(f"aircraft/{hex_}?callsign={urllib.parse.quote(cs)}")
        if both:
            aircraft, route = both.get("aircraft"), both.get("flightroute")
    if not aircraft:
        a = adsbdb(f"aircraft/{hex_}")
        aircraft = a and a.get("aircraft")
    if not route and cs:
        c = adsbdb(f"callsign/{urllib.parse.quote(cs)}")
        route = c and c.get("flightroute")
    aircraft, route = aircraft or {}, route or {}
    return {
        "operator": (route.get("airline") or {}).get("name"),
        "owner": aircraft.get("registered_owner"),
        "aircraft": " ".join(x for x in (aircraft.get("manufacturer"), aircraft.get("type")) if x) or None,
        "reg_country": aircraft.get("registered_owner_country_name"),
        "origin": place(route.get("origin")),
        "destination": place(route.get("destination")),
    }


# ---------------------------------------------------------------- ships
async def ais_listen(key, seconds):
    import websockets  # installed by the workflow

    sub = {"APIKey": key, "BoundingBoxes": [AIS_BOX],
           "FilterMessageTypes": ["PositionReport", "StandardClassBPositionReport",
                                  "ShipStaticData", "StaticDataReport"]}
    ships = {}
    end = time.time() + seconds
    async with websockets.connect("wss://stream.aisstream.io/v0/stream", open_timeout=20) as ws:
        await ws.send(json.dumps(sub))
        while time.time() < end:
            try:
                raw = await asyncio.wait_for(ws.recv(), timeout=max(1, end - time.time()))
            except asyncio.TimeoutError:
                break
            m = json.loads(raw)
            if "error" in m:
                raise RuntimeError(m["error"])
            md = m.get("MetaData") or {}
            if not md.get("MMSI"):
                continue
            s = ships.setdefault(str(md["MMSI"]), {"mmsi": str(md["MMSI"])})
            if (md.get("ShipName") or "").strip():
                s["name"] = md["ShipName"].strip()
            if md.get("latitude") is not None:
                s["lat"], s["lon"] = md["latitude"], md["longitude"]
            kind = m.get("MessageType")
            body = (m.get("Message") or {}).get(kind) or {}
            if kind in ("PositionReport", "StandardClassBPositionReport"):
                sog = body.get("Sog")
                s["sog"] = sog if sog is not None and sog < 102 else None
            elif kind == "ShipStaticData":
                if (body.get("Name") or "").strip():
                    s["name"] = body["Name"].strip()
                s["imo"] = body.get("ImoNumber") or None
                s["callsign"] = (body.get("CallSign") or "").strip() or None
                s["type_code"] = body.get("Type")
                s["destination"] = (body.get("Destination") or "").strip() or None
                d = body.get("Dimension") or {}
                length = (d.get("A") or 0) + (d.get("B") or 0)
                if length:
                    s["length"] = length
            elif kind == "StaticDataReport":
                a, b = body.get("ReportA") or {}, body.get("ReportB") or {}
                if a.get("Valid") and (a.get("Name") or "").strip():
                    s["name"] = a["Name"].strip()
                if b.get("Valid"):
                    s["type_code"] = b.get("ShipType") or s.get("type_code")
                    s["callsign"] = (b.get("CallSign") or "").strip() or s.get("callsign")
    return list(ships.values())


def ship_type(code):
    for lo, hi, name in AIS_TYPES:
        if code is not None and lo <= code <= hi:
            return name
    return None


# ---------------------------------------------------------------- history
def latest_visit(visits, key, value, now, gap):
    for v in reversed(visits):
        if v.get(key) == value and now - v["last_seen"] <= gap:
            return v
    return None


def plane_category(v):
    o, d = v.get("origin") or {}, v.get("destination") or {}
    if d.get("icao") == "GFLL":
        return "Arrival – Freetown"
    if o.get("icao") == "GFLL":
        return "Departure – Freetown"
    if v.get("near_fna"):
        return "Freetown (route not known)"
    return "Overflight"


def update_planes(hist, raw, land, sea, now, details=plane_details):
    for a in raw:
        lat, lon = a.get("lat"), a.get("lon")
        if lat is None or lon is None or (a.get("seen_pos") or 0) > 60:
            continue
        if not (inside(lon, lat, land) or inside(lon, lat, sea)):
            continue
        hex_ = str(a.get("hex", "")).lower().lstrip("~")
        cs = (a.get("flight") or "").strip() or None
        alt = a.get("alt_baro", a.get("alt_geom"))
        point = {"lat": round(lat, 3), "lon": round(lon, 3), "alt": alt}
        v = latest_visit(hist["planes"], "hex", hex_, now, PLANE_GAP)
        if v and cs and v.get("callsign") and cs != v["callsign"]:
            v = None  # same aircraft, new flight
        if not v:
            v = {"hex": hex_, "callsign": cs, "reg": a.get("r"), "type": a.get("t"),
                 "first_seen": now, "entry": point, "near_fna": False}
            v.update(details(hex_, cs))
            if not v.get("operator") and a.get("ownOp"):
                v["operator"] = a["ownOp"]
            hist["planes"].append(v)
        v["last_seen"], v["exit"] = now, point
        v["callsign"] = v.get("callsign") or cs
        if a.get("squawk") in ("7500", "7600", "7700"):
            v["emergency"] = a["squawk"]
        low = alt == "ground" or (isinstance(alt, (int, float)) and alt < 4000)
        if low and km((lat, lon), LUNGI) < 20:
            v["near_fna"] = True
        v["category"] = plane_category(v)


def update_ships(hist, raw, land, sea, now):
    for s in raw:
        lat, lon = s.get("lat"), s.get("lon")
        if lat is None or lon is None or not (inside(lon, lat, land) or inside(lon, lat, sea)):
            continue
        v = latest_visit(hist["ships"], "mmsi", s["mmsi"], now, SHIP_GAP)
        point = {"lat": round(lat, 3), "lon": round(lon, 3)}
        if not v:
            v = {"mmsi": s["mmsi"], "first_seen": now, "entry": point,
                 "flag": FLAGS.get(s["mmsi"][:3]), "in_port": False}
            hist["ships"].append(v)
        v["last_seen"], v["exit"] = now, point
        for k in ("name", "imo", "callsign", "destination", "length"):
            if s.get(k):
                v[k] = s[k]
        if s.get("type_code") is not None:
            v["type"] = ship_type(s["type_code"]) or v.get("type")
        if s.get("sog") is not None:
            v["speed"] = round(s["sog"], 1)
            if s["sog"] < 1 and km((lat, lon), FREETOWN_PORT) < 15:
                v["in_port"] = True


def main():
    out = sys.argv[1] if len(sys.argv) > 1 else "history.json"
    now = int(time.time())
    try:
        hist = json.load(open(out, encoding="utf-8"))
    except (OSError, ValueError):
        hist = {}
    hist.setdefault("planes", [])
    hist.setdefault("ships", [])
    land, sea = load_geo()
    status = {"updated": now, "planes_ok": False, "ships_enabled": False, "ships_ok": False}

    try:
        raw, source = fetch_planes()
        update_planes(hist, raw, land, sea, now)
        status["planes_ok"], status["planes_source"] = True, source
        print(f"Planes: {len(raw)} received from {source}")
    except Exception as e:  # noqa: BLE001
        print("Planes:", e, file=sys.stderr)

    key = os.environ.get("AISSTREAM_API_KEY", "").strip()
    if key:
        status["ships_enabled"] = True
        try:
            update_ships(hist, asyncio.run(ais_listen(key, SHIP_LISTEN_SECONDS)), land, sea, now)
            status["ships_ok"] = True
        except Exception as e:  # noqa: BLE001
            print("Ships:", e, file=sys.stderr)

    for k in ("planes", "ships"):
        hist[k] = [v for v in hist[k] if now - v["last_seen"] <= KEEP_SECONDS]
    if status["planes_ok"]:
        status["planes_last_ok"] = now
    else:
        status["planes_last_ok"] = (hist.get("status") or {}).get("planes_last_ok")
    if status["ships_ok"]:
        status["ships_last_ok"] = now
    else:
        status["ships_last_ok"] = (hist.get("status") or {}).get("ships_last_ok")
    hist["status"] = status
    hist["plane_gap"], hist["ship_gap"] = PLANE_GAP, SHIP_GAP

    with open(out, "w", encoding="utf-8") as f:
        json.dump(hist, f, ensure_ascii=False, separators=(",", ":"))
    print(f"Planes in history: {len(hist['planes'])}, ships: {len(hist['ships'])}, status: {status}")


if __name__ == "__main__":
    main()
