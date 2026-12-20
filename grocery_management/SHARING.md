# Grocery sharing contract (web and future native client)

The web app and future native client use the same Firebase project, auth, list paths and grants. This branch prepares the change locally; it has not changed production rules or member records.

## Access model

Sign in with Google and require a verified email. The document ID under `grocery_access_members` is that email, trimmed and lowercase. The owner record stays `role: "owner"` with a matching `authUid`. Only a Firebase administrator can create or change it. The owner and delegated admins manage sharing, create lists and can read and edit the global product catalog. Ordinary recipients cannot query the roster or the list directory.

A recipient record uses only explicit list IDs (illustrative email):

```json
{"email":"friend@example.test","role":"shared","grantVersion":2,"listCollection":"grocery_shopping_list","lists":{"supermarket":"view","list-produce":"write"}}
```

An admin record has the same fields, with `role: "admin"`. It confers management authority and edit access to every list in its Grocery namespace, including future lists, independent of the stored `lists` map. The map holds the explicit grants that survive demotion. An admin has no access to another namespace through this record. An admin can appoint or demote other admins and cannot change or remove the original owner's record. No client can delete any recipient record or mutate the policy marker.

- **Manage admins** is separate in Settings and available only to the owner and admins while the server policy is active. Promotion and demotion require confirmation. Settings does not manage ordinary sharing. Admin rows in the per-list roster are labeled and have no list-level controls. Admins query membership with a filter for the connected `listCollection`; they never use an unfiltered roster query.
- Missing key means no access. `view` can read and copy the list but cannot modify it. `write` can also add, edit, check and remove its items. No ordinary list grant automatically covers a new list. An ordinary account is an editor if any entry is `write`, otherwise a viewer. This derived classification adds no permissions: `lists: {}` is a viewer record with no access to any list.
- The people icon beside the current list title is the only entry point for ordinary sharing. The dialog has one heading, "ניהול גישה ל־<list name>". Each save changes one list and preserves the person's other grants. For an existing grant, the eye shows the fixed view baseline, the pencil toggles editing and the red X revokes access to this list. X does not delete the recipient document. The owner can re-grant access using the add row, where the checkmark saves, clears the input and returns the draft role to view. A guest sees only the eye or pencil for the current list. A setup link contains connection information and confers no access; copying plain-text items is a separate action.
- The default key `supermarket` maps directly to `<listCollection>/{itemId}`. Other list documents are `grocery_list_groups/<listCollection>/lists/{listId}` and their items are in the `items` subcollection. An ordinary recipient reads their own grant and only the document and items of each explicitly granted list. Firestore rules enforce every request. The list map is limited to 100 entries.
- Supported namespace pairs: `grocery_shopping_list` / `grocery_product_catalog`, and `supermarket_grocery_v1_shopping_list` / `supermarket_grocery_v1_catalog` for the shared-project template. A record belongs to one pair. Do not overwrite records for another namespace.
- The administrator-managed `grocery_access_members/grocery-policy-v2` document is `{ "version": 2 }`, using a numeric field. A client must receive that marker and its own grant from the server before using recipient grants; shared content and queued writes must not survive loss of validation, revocation or downgrade. Drop affected subscriptions, screen state, pending writes and shared cache accordingly. Private local data is separate.
- The old `role: "member"` record and draft broader record shapes are not valid grants under the new rules. The distinct `shared` role avoids legacy rules turning explicit grants into broad access; an older client may only show a denied state until upgraded.

## Personal and shared projects

People who use another household's lists can also connect their own Firebase project. An invite adds a saved project without replacing the existing project. The selection lives locally; a project name or setup link never grants access. Every project uses its own Google Auth session and its own rules and membership; the owner can create lists and use that project's private catalog. Switching closes the current project's listeners, clears its lists and catalog from the screen, then checks the next project. Lists and catalogs are never combined across projects. Our Trips stays connected to its explicitly selected project when Grocery changes selection. This implements the web workflow; future native clients should preserve the same separation.

## RV compatibility in the shared project

The optional `rvAccess` boolean is independent of Grocery. A Grocery admin is not an RV admin and cannot grant, revoke, or overwrite that flag. Only the UID-bound original owner can toggle it through RV sharing; Grocery updates and the admin migration preserve an existing boolean unchanged. An absent or false flag does not grant RV checklist access. Existing eligible RV users do not lose RV access just because the Grocery policy marker is absent. This compatibility rule and the existing RV fallback exclusion apply to the shared project, not a new dedicated Grocery project.

## Release gate for an existing project

1. Confirm the exact Firebase project, active rules, namespace, protected owner email and UID, and exact membership record IDs for both people the owner approved as admins. Neither may be the owner record. If identity, authority or namespace does not match, stop before applying anything. `migration/prepare-admin-grants.mjs` builds a preview from verified inputs only; it has no live reads or writes.
2. Test the reviewed policy and exact migration sequence in staging. Back up current rules and records via approved tooling and verify that existing clients can upgrade. The shared-project rules file is a review template, not a drop-in replacement for unreviewed rules; overlapping Firestore matches are OR-ed. A broader existing match must not be allowed to cover any Grocery path. The dedicated-project template denies unrelated paths.
3. After separate production approval, recheck the exact two legacy records and their versions. Make the updated Our Trips client available before changing member roles. Publish the reviewed rules, verify owner access and current RV access, then atomically replace only the two verified legacy records with namespace-bound `admin` records and activate the numeric marker using an administrator batch with write preconditions. Leave the owner record unchanged. Use `lists: {}` for the converted legacy accounts: they gain access through their approved admin role, not separate editor grants. If demoted later, their current explicit grants are the only remaining access. During policy propagation or the gap before activation, recipients may temporarily lose access. Never enable the marker to work around failed enforcement.
4. Verify both admins can edit existing and future lists, create lists, manage sharing and edit the catalog in their namespace. Verify an ordinary recipient cannot read a new unshared list, and verify both admins cannot change or remove the owner record or access another namespace through these grants. Test promotion and demotion in staging. Leave any mismatched record untouched and report it. Disabling the marker suspends non-owner access without restoring legacy authority. Prefer a restrictive forward fix; never restore broad access as a rollback without separate owner approval.

## Unified list strip, photos and list removal (1.1.3)

Both clients show authorized lists in a single strip and keep projects isolated. Shipped rule templates are opt-in per project: review and merge the appropriate template without discarding any unrelated rules. Then add numeric `listAttribution: 1`, `listPhotos: 1`, and `listDeletion: 1` to the existing `grocery_access_members/grocery-policy-v2` document (keep `version: 2` and any unrelated fields). Never enable the switches against older rules. Projects without the new switches keep the unified strip, recipient placeholder and their previous data access; shared-list removal and photos are off.

- A new share can record its authenticated sender. An older share with no sender uses a neutral icon. No existing roster photo counts as consent to show a photo to list recipients. Sign in with the optional unchecked box to enable the sender photo; to turn it off, sign out, then sign in with the box unchecked. This uses the existing Google profile scope and applies only to the selected project and account. Firestore checks both the recipient’s current grant and the authenticated sender's attribution for the specific witness list on every photo read. Old managers-only roster photos are no longer read by the new clients, and the new rules stop legacy roster-photo disclosure when the photo switch is active.
- The built-in סופר list cannot be removed. For a custom shared list, confirmation removes the directory name and prevents further recipient reads and item writes; an online owner or admin then purges only that list's items in batches. If interrupted, the next online manager directory load resumes cleanup. The minimal tombstone prevents delayed writes or old grants from bringing the list back. Creating the same display name uses a different list ID with no inherited grants. Local Android deletion applies to that device only.

## Local verification

- Node 22+ with `playwright`, `firebase@10` and `@firebase/rules-unit-testing@3`. Install dependencies without changing the repo, for example `npm install --prefix grocery_management/tests --no-save --package-lock=false playwright firebase@10 @firebase/rules-unit-testing@3`. Use Playwright Chromium or point `CHROME_BIN` to a local Chrome.
- `node --test grocery_management/tests/*.test.mjs` runs app and model tests. Browser tests route Firebase calls to fixtures.
- With a Firestore Emulator bound to loopback, set `FIRESTORE_EMULATOR_HOST=127.0.0.1:8185` (or the chosen port) and run the same command to include both rule templates. Rules tests use synthetic `demo-grocery-*` projects only. No Firebase deploy or live credentials are needed.

For combined executable JavaScript line coverage (including the external application entry and setup wizard):

```sh
npm install --prefix grocery_management/tests --no-save --package-lock=false playwright@1.66.0 firebase@10 @firebase/rules-unit-testing@3 @bcoe/v8-coverage@1.0.2 istanbul-lib-coverage@3.2.2 v8-to-istanbul@9.3.0 acorn@8
node grocery_management/tests/coverage.mjs 90
```

The browser needs Playwright Chromium installed (`grocery_management/tests/node_modules/.bin/playwright install chromium`) or `CHROME_BIN` pointing to a local Chrome. Coverage counts application JavaScript code lines only (not blank or comment-only lines); it does not count test mocks, the hosted Firebase SDK, or Firestore rules. The rules are exercised in the separate emulator checks above.

## More than one household and optional profile photos

The shopping tab can show a small directory of authorized lists from several connected projects. Each entry shows the household and its source project. Opening a list switches to its originating project; catalog, items, role checks and writes never use a different project. Only list summaries are read from inactive projects. Each connection still needs its own Google sign-in and Firestore grant. A setup link does not grant access.

On Android, the existing household remains connected after an upgrade. To add another, paste its setup link in Settings. The project owner supplies public Android client settings (`appId` and `apiKey`) along with its web config and can optionally give it a readable household label. Before sending the link, the owner must register an Android app for the project's Firebase client settings and allow the existing Makolet Google sign-in web client ID as an external Google audience, where available. The Google package/SHA-1 OAuth registration is unique; do not move the original registration or try to make a duplicate. Never include an OAuth client secret, private key, service account key or user token in the setup link. Do not enable billing or switch identity products as part of these setup steps.

- [Firebase project and Android registration guidance](https://firebase.google.com/docs/projects/dev-workflows/general-best-practices)
- [Google provider and external client IDs](https://docs.cloud.google.com/identity-platform/docs/web/google)

Photos are off by default. After the person opts in in Settings, their own Firebase-authenticated Google profile photo URL is saved only for that household, in `grocery_list_groups/{scope}/grocery_profiles/{email}`. Only the person or permitted roster managers may fetch it; it is not listed or copied into a membership grant. The settings button also removes it. The roster shows initials for anyone without a photo or on projects still using older rules. Apply the optional profile rule to reviewed live rules without weakening any existing paths. New dedicated projects can use the updated rules template.
