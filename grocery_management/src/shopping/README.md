# Shopping modules

- `groups.js`: sections, categories, and checked-item grouping.
- `row.js`: list row rendering and shared edit/delete gestures. The catalog imports the same gesture handler.
- `quantity.js`: quantity stepping.
- `share.js`: text export of unchecked shopping items. Project permissions and member sharing are separate.

Older browsers can still import the flat `shopping-*.js` paths. Those files only re-export the modules here; they do not duplicate logic. App startup, list data, and Firebase access are unchanged.
