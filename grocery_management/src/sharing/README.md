# Sharing and access modules

- `access.js`: derives client permissions from validated Firebase membership and version checks; it does not grant access or replace Firestore rules.
- `admin-row.js`: shared administration row/action presentation.

The previous flat import URLs still work as re-exports for cached clients. The refactor does not alter Firestore rules, document paths, membership records, or access decisions.
