# CAD Viewer – Delivery Summary

**Dato:** 5. juni 2026  
**Projekt:** `/home/per/Projects/cad-viewer`  
**Status:** Funktionel prototype – klar til videre udvikling

---

## Hvad er leveret

Offline 3D-viewer til **STL** og **STEP** med dansk UI, måling i mm og placering i origo (0,0,0). Alt kører lokalt i browseren via Python HTTP-server.

### Kernefunktioner

| Funktion | Status |
|----------|--------|
| STL-import (drag & drop + filvælger) | ✅ |
| STEP-import via occt-import-js (WASM) | ✅ |
| 3D-visning (orbit, zoom, pan) | ✅ |
| Z-up koordinatsystem (gitter i XY, blå Z op) | ✅ |
| Mål afstand punkt-til-punkt (mm) | ✅ |
| Vis omsluttende mål (bbox) | ✅ |
| Placering i origo (dropdown) | ✅ |
| STL pre-analyse log (før import) | ✅ |
| Klik punkt → origo (manuel placering) | ✅ |
| LAN-adgang (`0.0.0.0` + `open-firewall.sh`) | ✅ |

### Placeringstilstande (origo)

- **Cirkulært hul** – automatisk detektion (STL)
- **Min-hjørne** – bbox minimum i (0,0,0)
- **Bund på Z=0** – centreret i XY, bund på Z=0
- **BBox-centrum** – geometrisk centrum i origo
- **Valgt punkt** – manuelt klikket punkt (gemmes separat)
- **Original position** – ingen flytning

### Vigtige filer

```
cad-viewer/
├── index.html              # UI + import map
├── css/style.css           # Layout og tema
├── js/
│   ├── app.js              # Filindlæsning, placering, events
│   ├── viewer.js           # Three.js scene, kamera, helpers
│   ├── geometry-analysis.js # Bbox, flatten, align, snapshots
│   ├── stl-preanalysis.js  # STL-log + hul-detektion
│   ├── pick-origin.js      # Manuel origo-vælger
│   ├── measurement.js      # Afstand + bbox-måling
│   └── mesh-utils.js       # Mesh-bygning, formatering
├── lib/three/              # Three.js (manuelt hentet)
├── lib/occt-import-js/     # STEP WASM
├── samples/                # cube.stl, washer-offset.stl
├── start.sh                # Starter server på port 8080
├── open-firewall.sh        # UFW-regel for LAN
└── README.md
```

### Teknologi

- Vanilla JavaScript (ES modules)
- Three.js r160+ (lokale filer, ingen npm)
- occt-import-js (STEP → mesh)
- Python 3 `http.server`

---

## Kendte begrænsninger

1. **Hul-detektion** virker ikke på alle emner (fx `001.stl` – plade ~60×4×60 mm uden detekteret cirkulært hul). Oval/slot/firkantet hul understøttes ikke endnu.
2. **Manuel pick** flytter ét punkt ad gangen – flere klik overskriver hinanden (kun sidste pick tæller).
3. **«Anvend placering igen»** kræver at dropdown står på **«Valgt punkt i origo»** for at gendanne manuel placering; andre tilstande erstatter pick (med besked).
4. **BBox-centrum ≠ hul-centrum** – emnet kan se forskudt ud selvom hul er i origo.
5. **Ingen npm/build** – biblioteker er kopieret manuelt til `lib/`.
6. **STEP** kan være langsom på store filer; ingen progress bar ud over loading-tekst.

---

## Sådan starter du

```bash
cd ~/Projects/cad-viewer
./start.sh
# Åbn http://localhost:8080
# Ctrl+F5 efter kodeændringer (cache-buster i app.js?v=16)
```

Fra andre enheder på LAN:

```bash
./open-firewall.sh   # én gang, kræver sudo
# Brug IP fra start.sh output, fx http://192.168.50.119:8080
```

---

## Testfiler

| Fil | Formål |
|-----|--------|
| `samples/cube.stl` | Simpel test |
| `samples/washer-offset.stl` | Hul + offset fra bbox |
| `001.stl` (brugerfil) | Plade uden detekteret hul – kræver manuel pick |

---

## Session-noter (seneste arbejde)

- Rettet pick-origin: klik målte på vist model men gendannede før flytning
- Separat `baseModelState` / `pickModelState` så «Anvend placering igen» ikke overskriver manuel placering
- Hover viser afstand til origo under pick
- Advarsel når klik-punkt allerede er i origo
- Forbedret hul-detektion (flere snitplaner på tynde plader)
- STL-log med diagnose per akse når hul ikke findes

**Seneste cache-version:** `app.js?v=16`

---

## Udestående issues (TODO)

### Høj prioritet

- [ ] **Hul-detektion for `001.stl`** – test med brugerens fil; understøt oval/slot/firkantet udskæring
- [ ] **Bekræftelse ved pick** – vis valgt punkt + flytning i mm før endelig placering (undgå flere utilsigtede klik)
- [ ] **Visuelt origo-markør vs. emne** – tydeligere feedback når bbox-centrum og hul-centrum afviger

### Medium prioritet

- [ ] **STEP placering** – verificer origo/placering for STEP-samlinger med flere meshes
- [ ] **«Anvend placering igen»** – omdøb eller skjul når pick-tilstand er aktiv (mindre forvirring)
- [ ] **Mål mod origo** – vis afstand fra vilkårligt punkt til (0,0,0) uden at flytte modellen
- [ ] **Gem/hent placering** – eksportér offset som JSON til genbrug ved reload
- [ ] **Progress bar** ved STEP-konvertering

### Lav prioritet / nice-to-have

- [ ] npm-baseret build (valgfrit) for nemmere Three.js-opdateringer
- [ ] Eksport af målt bbox/pick-punkt til udklipsholder
- [ ] Mørkt/lyst tema-toggle
- [ ] Touch-venlig pick på tablet (testet delvist via LAN)
- [ ] Unit-tests for `geometry-analysis.js` og `stl-preanalysis.js` (Node + import map)

### Teknisk gæld

- [ ] Fjern duplikeret `updateAlignModeOptions`-kald ved fil-load
- [ ] Dokumentér Z-up konvention i README (vs. Three.js default Y-up)
- [ ] Tilføj `001.stl` som sample hvis bruger godkender (copyright/størrelse)

---

## Forslag til næste session

1. Indlæs `001.stl` og log hul-detektion per akse fra STL-panelet
2. Ét pick-klik på hul-center set ovenfra → verificer `Valgt punkt i origo` + «Anvend placering igen»
3. Udvid hul-detektion eller tilføj «snap til cirkel» ved pick (vælg 3 punkter på hulkant)

---

*Genereret ved sessionsafslutning – CAD Viewer prototype.*
