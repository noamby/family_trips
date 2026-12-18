# Our Trips itineraries

The planner loads `index.json`, then the selected itinerary file. A file is not in the Trip menu until its ID is listed in the manifest. Use `?trip=its-id` to link to one itinerary, or omit the parameter to open the default trip. Itineraries are viewable without connecting to Firebase.

## Add a trip

1. Use the shared itinerary schema (`version: 2`) in `euro-rv-2027.json` and `italy-2026.json`. Set `mediaSync` to `true` to enable Wikipedia images and simulated weather, or `false` to disable it. Include a display `title`, a `dateLabel`, and a nonempty `camps` array. Choose a stable lowercase ID, with digits or single hyphens if needed, at most 80 characters. Name the file `<id>.json` and match the top-level `id`. Don't change or reuse trip IDs. Keep camp, day, option and packing-list positions stable, since checklists use those positions.
2. Each camp group needs a unique `id`, `shortName`, `title`, at least one day, and a `campSite` with a `name`, numeric `lat` and `lng`, and an HTTPS `mapLink`. For a private or unknown lodging address, use a named public point in the area. Every day needs a `dayLabel` and `optionA`. Add `optionB` and `optionC` as needed, in order. An activity or food stop can be link-only; to give it a map pin, add both `lat` and `lng`. When a plan covers multiple stops, use one identifiable public waypoint for its pin and keep the remaining locations in `places`. Groups like `hospital`, `flight`, `rental` and `emergency` are optional. Use credential-free HTTPS links and keep private booking, family account and checklist details out of the JSON.
3. Add `{ "id": "its-id", "label": "Menu label" }` to `trips` in `index.json`. Change `defaultTripId` only if you intend to change what opens without a URL parameter.
4. Run `node --test our_trips/tests/itineraries.test.mjs` from the repo root, then open the trip in a browser. The unit test validates every listed file. Browser tests use synthetic options that aren't in the deployed menu.

## Family checklist

In Menu, explicitly choose the family project already set up in Groceries and sign in with the same Google account, if asked. Itinerary files and cloud checklists are separate. Without verified cloud access, the checklists are read-only and progress isn't stored in the browser. Images and weather may use a local display cache; it is not checklist state and this does not guarantee an offline reload.

The family owner can grant or revoke RV checklist access for an existing grocery member. This covers all current and future trips in that family project. A grocery invitation alone does not give RV access; RV grant/revocation does not change the person's grocery access. Checklist changes are saved separately for each itinerary ID.

The old RV pairing ID is not an itinerary ID or a shared-account grant. The new checklist starts empty and is created on its first successful save. The old checklist is not read, copied, overwritten or deleted.

The Italy itinerary comes from the original historical deck. Its suggested venues, timing and food notes reflect that source, not current verification. The original page is not altered. Exact private booking and lodging details are not copied. The old Euro RV entry links here with the same selected itinerary ID and family configuration.

Italy map pins use public landmarks: Milan Malpensa Airport, Introd village, and Stresa for the three camp groups, plus one waypoint for each activity option with named destinations. Arrival and rest has no separate activity pin, and food notes and secondary stops remain links. The pins are waypoints for the archived plan, not a verified route or a record of private lodging.
