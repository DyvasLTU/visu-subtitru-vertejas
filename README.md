# Visų subtitrų vertėjas

Programa „Windows“, „Linux“ ir „macOS“ kompiuteriams: išima subtitrus iš filmų, atidaro senus ir naujus subtitrų formatus, perskaito vaizdinius subtitrus ir išverčia juos į pasirinktas kalbas. Sukūrė Dovilis Malinauskas.

**Atsisiųsti:** [naujausia versija](https://github.com/DyvasLTU/visu-subtitru-vertejas/releases/latest)

## Kaip išleisti naujinimą

1. Pakeiskite programą, aprašykite naujienas faile `NAUJIENOS.md` ir padidinkite numerį faile `VERSION` (pvz., `2.2`).
2. „GitHub“ pats sukuria diegimo failus, išbando juos „Windows“, „Linux“ ir „macOS“ sistemose ir paruošia **juodraštį** skiltyje [Releases](https://github.com/DyvasLTU/visu-subtitru-vertejas/releases). Juodraščio naudotojai nemato. Apie jį gausite „GitHub“ pranešimą.
3. Atsisiųskite failus iš juodraščio ir patikrinkite programą.
4. Jei viskas gerai, spauskite **Edit** ir **Publish release**. Tik tada programa naudotojams pasiūlys atnaujinti ir atnaujins, kai jie sutiks.

Vertėjų sąrašas, formatai ir įdėti teksto atpažinimo duomenys yra programos dalis, todėl atsinaujina kartu su ja.

## Sandara

- `main.go` – vietinis serveris ir programos langas, `engines.go` – vertėjai, `update.go` – naujinimai.
- `web/` – sąsaja; `web/video.js`, `web/mkv.js`, `web/dvb.js` – subtitrai iš filmų, `web/formats.js` – tekstiniai formatai, `web/images.js` ir `web/ocr.js` – vaizdiniai subtitrai.
- `tools/build` – diegimo failai: `go run ./tools/build`. Reikia `makensis`, o `.dmg` sukuriamas tik „macOS“ kompiuteryje.
- `packaging/` – diegimo aprašai: `windows.nsi`, `linux.yaml`, `Info.plist`.
- Testai: `go test ./...`

## Licencijos

Šriftas „Commissioner“ (OFL) ir „Tesseract“ (Apache 2.0), žr. `packaging/licencijos`.
