# CAD Viewer – Delivery Summary

**Dato:** 5. juni 2026 (opdateret)  
**Projekt:** `/home/per/Projects/cad-viewer`  
**GitHub:** https://github.com/ShadowMasterJedi/cad-viewer  
**Status:** Funktionel prototype – klar til videre udvikling

---

## Hvad er leveret

Offline 3D-viewer til **STL** og **STEP** med dansk UI, måling i mm, placering i origo (0,0,0) og **STL mappebrowser** med 3D-preview. Alt kører lokalt i browseren via Python-server (`server.py`).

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
| **STL mappebrowser** (`preview.html`) | ✅ |
| **Browse mappe på Windows-PC** (Directory Picker) | ✅ |
| **Browse mappe på server** (`/api/list`) | ✅ |
| **Åbn STL fra preview i CAD Viewer** | ✅ |

### STL mappebrowser (`preview.html`)

To tilstande:

1. **Denne PC** (standard) – brugeren vælger en mappe på sin egen maskine (fx `C:\Projekter\STL` på Windows). Browseren læser filer lokalt; serveren ser ikke Windows-stier. Undermapper kan navigeres (Chrome/Edge: `showDirectoryPicker`; fallback: `webkitdirectory`).

2. **Server** – browse mapper på Linux-serveren via REST API (`/api/list`, `/api/browse-root`). Kræver `server.py` (startes med `./start.sh`).

Preview viser: filstørrelse, triangler, mål (mm), bbox-centrum. Knap **«Åbn i CAD Viewer»** overfører filen til fuld viewer.

### Placeringstilstande (origo)

- **Cirkulært hul** – automatisk detektion (STL)
- **Min-hjørne** – bbox minimum i (0,0,0)
- **Bund på Z=0** – centreret i XY, bund på Z=0
- **BBox-centrum** – geometrisk centrum i origo
- **Valgt punkt** – manuelt klikket punkt (gemmes separat i `pickModelState`)
- **Original position** – ingen flytning

### Vigtige filer

```
cad-viewer/
├── index.html              # Fuld CAD Viewer UI
├── preview.html            # STL mappebrowser + preview
├── server.py               # HTTP-server + /api/list JSON API
├── css/
│   ├── style.css           # Fælles tema
│   └── preview.css         # Preview-layout
├── js/
│   ├── app.js              # Filindlæsning, placering, events
│   ├── preview.js          # Mappebrowser (lokal + server)
│   ├── viewer.js           # Three.js scene, kamera, helpers
│   ├── geometry-analysis.js # Bbox, flatten, align, snapshots
│   ├── stl-preanalysis.js  # STL-log + hul-detektion
│   ├── pick-origin.js      # Manuel origo-vælger
│   ├── measurement.js      # Afstand + bbox-måling
│   └── mesh-utils.js       # Mesh-bygning, formatering
├── lib/three/              # Three.js (manuelt hentet)
├── lib/occt-import-js/     # STEP WASM
├── samples/                # cube.stl, washer-offset.stl
├── start.sh                # Starter server.py på port 8080
├── open-firewall.sh        # UFW-regel for LAN
├── delivery_summary.md     # Denne fil
└── README.md
```

### Teknologi

- Vanilla JavaScript (ES modules)
- Three.js r160+ (lokale filer, ingen npm)
- occt-import-js (STEP → mesh)
- Python 3 `server.py` (ThreadingHTTPServer + statiske filer + JSON API)

---

## Sådan starter du

```bash
cd ~/Projects/cad-viewer
./start.sh
```

| Side | URL |
|------|-----|
| CAD Viewer | http://localhost:8080 |
| STL Preview | http://localhost:8080/preview.html |

**Ctrl+F5** efter kodeændringer.

### Fra andre enheder på LAN

```bash
./open-firewall.sh   # én gang, kræver sudo
# Brug IP fra start.sh, fx:
# http://192.168.50.119:8080/preview.html
```

### Browse STL på serveren (anden mappe)

```bash
STL_BROWSE_ROOT=/sti/til/stl-filer ./start.sh
```

Vælg fanen **Server** i preview og indtast relativ sti (fx `samples`).

---

## Kendte begrænsninger

1. **Hul-detektion** virker ikke på alle emner (fx `001.stl`). Oval/slot/firkantet hul understøttes ikke endnu.
2. **Manuel pick** – kun sidste klik tæller; flere klik flytter nye punkter til origo.
3. **«Anvend placering igen»** – vælg **«Valgt punkt i origo»** for at gendanne manuel placering.
4. **BBox-centrum ≠ hul-centrum** – emnet kan se forskudt ud selvom hul er i origo.
5. **Preview «Denne PC»** – kræver moderne browser; ældre browsere indlæser hele mappetræet på én gang.
6. **Server vs. PC** – Windows-stier (`C:\...`) kan ikke indtastes i server-feltet; brug **Denne PC**-fanen.
7. **STEP** kan være langsom; ingen dedikeret progress bar.

---

## Testfiler

| Fil | Formål |
|-----|--------|
| `samples/cube.stl` | Simpel test |
| `samples/washer-offset.stl` | Hul + offset fra bbox |
| `001.stl` (brugerfil) | Plade uden detekteret hul – kræver manuel pick |

---

## Session-noter

### Oprindelig leverance
- Pick-origin, STL pre-analyse, origo-placering, LAN-adgang
- `baseModelState` / `pickModelState` adskilt

### Seneste tilføjelse (STL preview)
- `server.py` med `/api/list` og `/api/browse-root`
- `preview.html` + `preview.js` med to browse-tilstande
- Lokal mappe-vælger på Windows (Directory Picker API)
- Overførsel af lokal STL til CAD Viewer via `sessionStorage` + blob URL
- `start.sh` stopper gammel proces på porten og starter `server.py`
- Tydelig fejlbesked ved forkert server (HTML i stedet for JSON)

**Seneste cache-version:** `preview.js?v=3`, `app.js` (se `index.html`)

---

## Udestående issues (TODO)

### Høj prioritet

- [ ] **Hul-detektion for `001.stl`** – oval/slot/firkantet udskæring
- [ ] **Bekræftelse ved pick** – vis flytning i mm før endelig placering
- [ ] **Visuelt origo-markør vs. emne** – tydeligere feedback ved bbox/hul-afvigelse

### Medium prioritet

- [ ] **STEP i preview** – kun STL understøttes i mappebrowseren pt.
- [ ] **Søg/filter** i STL-liste (mange filer i mappe)
- [ ] **Thumbnail** eller lille wireframe i filliste
- [ ] **Gem/hent placering** – eksportér offset som JSON
- [ ] **Progress bar** ved STEP-konvertering

### Lav prioritet

- [ ] npm-baseret build (valgfrit)
- [ ] Unit-tests for `geometry-analysis.js`, `stl-preanalysis.js`, `server.py`
- [ ] `favicon.ico` (undgå 404 i log)

### Teknisk gæld

- [ ] Dokumentér Z-up konvention tydeligere i README
- [ ] Tilføj `001.stl` som sample hvis bruger godkender

---

## Git

```bash
# Klon
git clone git@github.com:ShadowMasterJedi/cad-viewer.git

# Branch
cursor/cad-viewer-initial-delivery
main
```

---

*Opdateret efter STL mappebrowser – CAD Viewer prototype.*
