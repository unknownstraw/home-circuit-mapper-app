# Home Circuit Mapper

An installable, offline-first PWA for documenting home electrical circuits, rooms, individual devices, breaker panels, subpanels, box-to-box cable paths, conductor terminations, and reference photos.

## Privacy

There is no backend, account, analytics, or cloud sync. Project records and photo blobs are stored in IndexedDB in the browser that created them. Data leaves the device only when the user explicitly downloads a JSON backup.

## Features

- Main panels and nested subpanels with feeder links
- Clearly labeled single-pole, tandem, two-pole, and three-pole breakers with an occupied-position preview
- Circuit-to-breaker mapping and printable directories
- Room → physical box → individual device mapping
- Device-to-circuit-to-panel/breaker lookup
- Multiple devices on different circuits inside one multi-gang box
- Switch-to-light and switch-to-receptacle relationships
- Whole, top-half, and bottom-half duplex receptacle records
- Wiring boxes, cables, conductor terminations, and SVG diagrams
- Local photo attachments
- Versioned backup and atomic restore
- Offline app shell and install support

Projects created by schema version 2 are migrated locally to version 3 on first load. Existing boxes, circuit links, cables, notes, and photos remain on the device; old combined box/device records become individual devices inside their original physical boxes.

## Local development

Serve the repository root over HTTP, for example `python3 -m http.server 8080`, then open `http://localhost:8080`. Run model and static contract tests with `npm test`.

> Documentation only. De-energize and verify before opening equipment. This application does not provide electrical installation instructions or certify code compliance.
