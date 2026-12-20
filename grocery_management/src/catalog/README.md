# Grocery source map

- `../grocery-bootstrap.js` and `../grocery-splash.js`: startup before the application module; HTML and style entry points stay at their existing URLs.
- `../grocery-app.js`: application entry point and Firebase/list state wiring.
- `catalog/`: catalog selection (`spaces.js`), display (`view.js`), destination picker (`list-picker.js`), and product imports (`import.js`, `records.js`, `yaml.js`). The flat `catalog-*.js` files are compatibility exports for already-cached app versions. Add new catalog behavior here, not in those exports.
- `../shopping/`: grouped shopping rows, row creation and edit/delete gestures, quantity stepping, and plain-text list sharing. The flat `shopping-*.js` files are compatibility exports.
- `../connections/`: connection management, workspace configuration and storage, and the household directory. Old flat module and stylesheet paths remain available for cached clients.
- `../sharing/`: client-side role and grant checks plus the scoped admin-row control. The original flat imports remain as compatibility exports; server rules stay at their existing locations.

The catalog modules shared by the browser and Android retain a single implementation. The move does not change Firebase paths, rules, storage, or startup behavior.
