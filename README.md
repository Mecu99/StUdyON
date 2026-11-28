# StUdyON

**Cititor și bibliotecă personală de cărți pentru Android** – transformă fișiere text, PDF, EPUB, DOCX sau pagini scanate în cărți frumos formatate, pe care le citești cu pagină realistă, le asculți, le cauți, le scrii și le împarți criptat cu prietenii. Totul rămâne pe telefon.

*An Android e-book reader and personal library: turns TXT / PDF / EPUB / DOCX / FB2 / HTML files and scanned pages into well-formatted books, with a realistic page curl, two-page spreads on foldables, text-to-speech (Romanian & English), full-text search, a writer mode and end-to-end encrypted, serverless book sharing between friends.*

## Funcții

- **Import**: TXT (cu Markdown), PDF (paragrafe, titluri, bold/italic, liste, tabele, pagini pe 2 coloane), EPUB, DOCX, FB2, HTML – cu imagini și coperți
- **Scanare**: fotografiezi paginile unei cărți (Google ML Kit, pe telefon) → carte cu text recunoscut; poți adăuga pagini ulterior
- **Citire**: întoarcere realistă a paginii, două pagini pe ecrane late / Fold desfăcut, teme, fonturi (și proprii), luminozitate, filtru cald, cuprins, semne de carte, căutare fără diacritice
- **Ascultă**: citire cu voce (română / engleză, limba detectată automat), alegerea vocii
- **Mod scriitor**: editor pe capitole cu formatare, salvare automată, export EPUB/TXT
- **Bibliotecă 3D**: rafturi pe dulapuri, categorii, filtre
- **Prieteni fără server**: cerere de prietenie cu acceptare din ambele părți, trimitere de cărți/rafturi criptată end-to-end (ECDH P-256 + AES-256-GCM) prin orice aplicație (WhatsApp, Telegram, Bluetooth…)
- **Securitate**: blocare cu parolă / amprentă / PIN-ul telefonului, cod de recuperare, backup complet

## Compilare

Necesar: JDK 17, Android SDK (platform 34, build-tools 34).

```bash
./gradlew assembleRelease      # sau: ./build.sh  → StUdyON-V.X.Y.Z.apk
```

Fără `keystore.properties`, APK-ul se semnează cu cheia de debug. Pentru cheie proprie creează `keystore.properties`:

```
storeFile=keystore/numele-tau.jks
storePassword=…
keyAlias=…
keyPassword=…
```

## Structură

- `app/src/main/assets/www/` – interfața (HTML/CSS/JS, fără framework)
  - `js/book.js` – import și formatare, export EPUB, curățarea conținutului primit din afară
  - `js/pdf.js` – reconstrucția textului din PDF și din paginile scanate
  - `js/reader.js` – paginare, întoarcerea paginii, două pagini
  - `js/shelf.js` · `js/writer.js` · `js/social.js` · `js/app.js`
- `app/src/main/java/…/MainActivity.kt` – partea nativă (WebView, voce, scanare, amprentă, partajare)

## Versionare

`MAJOR.FUNCȚII.PATCH` – reparațiile cresc ultimul număr, funcțiile noi pe cel din mijloc.

## Componente terțe

- [pdf.js](https://github.com/mozilla/pdf.js) – Mozilla, Apache-2.0 (`app/src/main/assets/www/lib/`)
- Google ML Kit (scanare document, recunoaștere text) prin Google Play Services
- AndroidX (WebKit, Core, Biometric)

## Licență

[MIT](LICENSE)
