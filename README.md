# CAD Viewer

Offline 3D-viewer til **STL** og **STEP** filer med måleværktøjer i millimeter.

## Funktioner

- Åbn `.stl`, `.step` og `.stp` filer (drag & drop eller filvælger)
- Mål afstand mellem to punkter på modellen (mm)
- Vis omsluttende mål (bredde × dybde × højde) i mm
- Orbit, zoom og pan
- Gitter og akser med skala i mm
- Wireframe-visning
- Alt kører lokalt – ingen internetforbindelse nødvendig efter opsætning

## Start

```bash
cd ~/Projects/cad-viewer
chmod +x start.sh open-firewall.sh
./start.sh
```

Åbn derefter **http://localhost:8080** i din browser.

### Adgang fra andre enheder på netværket

Serveren lytter på alle interfaces (`0.0.0.0`). Åbn firewall én gang:

```bash
./open-firewall.sh
```

Derefter kan du åbne vieweren fra f.eks. telefon/tablet:

**http://192.168.50.119:8080** (din maskines IP kan afvige – se output fra `./start.sh`)

Du kan også angive en anden port: `./start.sh 3000`

## Brug

1. Klik **Vælg fil** eller træk en STL/STEP-fil ind i visningsområdet
2. Brug musen til at rotere (venstre), panorere (højre/midter) og zoome (scroll)
3. **Mål afstand** – klik to punkter på modellen for at se afstanden i mm
4. **Vis mål (bbox)** – viser modellens samlede dimensioner
5. **Tilpas visning** – zoomer til hele modellen

## Enheder

Modeller antages at være i **millimeter** (standard for STL og de fleste STEP-eksport). Målinger vises altid i mm.

## Teknologi

- [Three.js](https://threejs.org/) – 3D-rendering
- [occt-import-js](https://github.com/kovacsv/occt-import-js) – STEP-import via OpenCascade (WASM)

## Bemærkninger

- STEP-filer kan tage lidt tid at konvertere (især store modeller)
- WASM kræver en lokal webserver – derfor `start.sh` (åbn ikke `index.html` direkte fra filsystemet)
