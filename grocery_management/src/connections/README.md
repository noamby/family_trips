# Connections modules

- `manager.js` and `manager.css`: the connections screen, add/import dialog, and per-project login UI.
- `workspaces.js`: validates public connection configuration and preserves each browser's saved workspace registry.
- `households.js`: derives visible household summaries, attribution, photos and item counts from already-checked access.

The old flat module and stylesheet paths still work for cached clients. Authentication, access checks, Firebase rules, and local storage keys have not changed.
