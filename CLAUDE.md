# Siddheshwar Transport ERP — project brief (read first)

Lorry Receipt (LR) system for Siddheshwar Transport (Kuruli, Khed, Pune). Replaces the paper
carbon-copy LR: create LRs, print freight invoices, track dispatch → delivery → payment.

## Stack
- **Next.js 16** App Router, plain JavaScript (JSX), Tailwind CSS 3, `lucide-react` icons, Manrope font.
- **Supabase Postgres** via the `postgres` npm client (no Supabase JS SDK, no ORM).
- JWT auth (`jsonwebtoken`, bcrypt-hashed passwords), token kept in `localStorage`.
- Photo scan: Google **Gemini** REST API (free tier). Deploy: **Vercel**.
- Repo: `github.com/billionairekunal/sidd`, branch `main`. Locally the branch is `nextjs`
  and the remote is `sidd`: push with `git push sidd nextjs:main`.

## Run
```
npm install
npm run dev        # http://localhost:3323 (needs .env.local — see .env.example)
npm run build
```
Windows PC with little free RAM: `next build` can die with "out of memory"/"spawn UNKNOWN" —
a machine issue, not code. After deleting/renaming source files, if Tailwind errors with
ENOENT on the old file: stop the dev server, delete `.next/`, restart.

## Layout
- `src/app/**/page.jsx` — one thin page per screen, wraps a view in `<Guard roles={[...]}>`.
- `src/app/api/**/route.js` — one-liners exporting handlers from `src/server/routes/*.js`.
- `src/views/*.jsx` — screen components. `src/components/` — Layout (sidebar, phone drawer,
  bottom tabs), OfficeHeader (top tabs), Guard, StatusBadge, Select (custom dropdown that floats
  so tables can't clip it), ClientCombobox (consignor search), ScanLR (photo scan box).
- `src/server/db.js` — DB layer. Keeps a SQLite-like API: `await db.prepare(sql).get/all/run(...)`
  with `?` placeholders; `withTransaction(async () => ...)` (AsyncLocalStorage). Client is created
  lazily via `getSql()` so builds work without DATABASE_URL. Schema is `CREATE ... IF NOT EXISTS`
  in `SCHEMA` and runs on first query.
- `src/server/auth.js` — `route([options,] handler)` wrapper: JWT check, `roles`, JSON body,
  catches errors → JSON 500. Handlers use an Express-like `res.status().json()`.
- `scripts/sqlite-to-supabase.mjs` — one-time copy from the old local SQLite file.

## Roles (server enforces everything; UI hiding is convenience)
| Role | Login | Can do |
|---|---|---|
| `owner` / `dispatcher` (Office) | `EMP-4920` | everything office: dashboard, LRs, payments (read-only), vehicles & clients, mark Draft → In Transit, cancel |
| `coil` (one per coil truck) | the truck's number | only New Coil LR (`src/views/CoilLR.jsx`), LR History and LR view of its own truck's coil LRs (`users.vehicle_id`). Reaches only routes that name `coil`; no money, no changes |
| `om` (Om Logistic) | own ID | only New LR (`src/views/OmLR.jsx`), LR History and LR view of its own LRs (`lrs.om_trip` set). Reaches only routes that name `om`; no money, no changes |
| `creator` (LR Creator) | `CRT-3001` | only New LR, LR History, LR view + invoice. No status changes, no edits, no money totals, **no Freight Terms** (always "To Pay") |
| `transporter` | set by Office on /transporters | only New LR (Transporter type, own trucks) + own LR History. Never sees client rates; sees its own pay rate |
| `receiver` | `REC-2001` | incoming deliveries, inspect items, Delivered/Disputed, mark Paid, reconciliation |
| `security` | — | **removed** (gate-out step deleted); old accounts are refused at login |

LR status machine lives in `TRANSITIONS` in `src/server/routes/lrs.js`. An LR created **with a
vehicle** starts **In Transit**; without one it is **Draft** until Office marks it In Transit.
LR numbers: 01, 02, … (fresh start 16 Dec 2026): ONE series for LRs and booked trucks, always the lowest number no LR and no booking holds
(`freeNumbers` in bookings.js, inside the lock); transporter LRs too (one series for every type; old SAT-1-style LRs keep their number).

## Database notes
- `DATABASE_URL` must be the Supabase **session pooler, port 5432** (only 15 clients in all: Vercel keeps 3 per
  instance and drops idle ones after 20 s; a full pool is retried for ~6 s in db.js). The transaction pooler (6543)
  stalled concurrent queries — don't switch back (re-tested Dec 2026: postgres.js `begin` breaks there).
  Frozen Vercel instances never run their idle timer, so their connections held all 15 slots for
  minutes → "Something went wrong". Cure: `ALTER ROLE postgres SET idle_session_timeout = '60s'`
  (the DB closes idle sessions itself; undo with `RESET idle_session_timeout`); db.js retries a
  query that hits such a closed connection.
- **Speed** (DB is in Supabase Mumbai `ap-south-1` since 15 Dec 2026, before that Seoul): Vercel runs in `bom1` (Mumbai,
  `vercel.json`) next to the DB. Keep round trips few: one query per screen where possible (`LR_FULL`
  in lrs.js loads an LR with items / log / vehicle / route via json_agg; Promise.all the rest). Startup
  skips the schema when `app_meta.schema` matches the SCHEMA hash. Browser keeps GET answers 15 s
  (`src/lib/api.js`), cleared on any change.
  **Batching:** GETs asked for at the same moment go as ONE `POST /api/batch` (`src/server/routes/batch.js` runs each route's own
  GET with the same login; a new GET route needs one line in its `ROUTES` to join, else it simply goes alone).
  **Instant screens:** `swr(() => api.x(), setX)` shows the answer saved on this phone last time (localStorage `c:<user>:<path>`,
  wiped on login / logout) and then the fresh one; `warm()` pre-fetches (Layout warms New LR's trucks / clients / bookings).
  **Saved screens** (`public/sw.js`): the phone keeps each opened screen's HTML + its JS / CSS and shows it at once (weak signal / no internet
  too), fetching the newest behind it; never `/api` data. After a deploy people may see the old version ONCE, so keep API changes working with
  the previous screens. Off switch: `SAVE = false` in sw.js. Not on port 3323. No internet → `OfflineBar.jsx`. Driver uploads: `DRIVER_PHOTO`.
  Loading = `<Skeleton />` grey boxes. Slow handlers (> 1 s) log `[slow]` in Vercel logs; Speed Insights (`layout.jsx`) needs
  switching on once in the Vercel project. No `?` inside SQL text except parameters.
- All tables have **Row Level Security ON with no policies** so Supabase's public REST API can't
  read them; the server connects as the owner. Keep RLS on for any new table.
- Timestamps are TEXT `'YYYY-MM-DD HH:MM:SS'` UTC (`NOW` helper); "today" counts use India time
  (`TODAY_IST`, `istDate()`). Dates like `lr_date` and vehicle paper expiries are `YYYY-MM-DD` text.
- Search uses `ILIKE`. COUNT/bigint are parsed to numbers.
- **Real business data lives only in Supabase** — 21 fleet vehicles (with owner, fuel, paper
  expiries, engine/chassis no.) and 8 consignor companies with GSTINs. Never put fleet/client data
  in code or seed lists (the repo is on GitHub). Only the 3 first logins are seeded, and only into an empty database (`FIRST_PASSWORD`).

## Features to know
- **Invoice**: `/lrs/[id]/invoice`, formal A4 design (`src/views/LRInvoice.jsx`), opens after
  creating an LR; scales to fit phones, prints at A4.
- **Consignment Note LR = 5 looks, old ones frozen** (`lrLook` in `src/lib/lrFields.js`; print `ConsignmentNote.jsx` / `ConsignmentNoteBig.jsx`, email `lrPdf.js`):
  an LR always prints and emails in the look it was first sent in (paper copies are out). `lrs.print_look = 'named'` on every LR made since 31 Dec 2026: 'short' + a "Transporter :" line, only on Local / Line Transporter and Other trucks (`hiredFrom`). 'short' = LRs of 22–31 Dec 2026:
  like 'centred', but the LR no. and date stand beside their names and the goods are written once (no Weight / DESCRIPTION box; GST By + Method of Packing = one thin line). 'centred' = LRs
  of 18–22 Dec 2026 (letterhead top like a client tax invoice: light grey ST logo left, name + details centred; "Date"; form in the middle of the page); NULL = older: LR 01–04 "old", LR 05–31 "big"
  (big SIDDHESHWAR TRANSPORT name). Never change the look of LRs already sent; design changes go to new LRs only (a new print_look).
- **New LR order** (`src/views/NewLR.jsx`, numbered `Step`s): 1 scan (✕ on a photo removes it and its goods lines, `_photo` tag) → 2 VERY IMPORTANT (truck + driver card with "Change driver", route, From | To, consignor, Invoice No. | E-way Bill No.; each extra invoice photo adds its invoice and e-way bill no. ", "-joined) → 3 consignee → 4 goods → 5 other details (LR Date first; Remarks opens on tap);
  with a rate card route From / To are the card's names on EVERY LR type (owner's order; `onCard` in lib/billing.js, `useCard`; the server puts them too in `createLr`), the real places
  (photo / typed) go to `lrs.from_place` / `to_place` and print small in brackets beside From / To. GPS town / plant matching uses the real place. The Om desk keeps its own places. The scan result box shows only when the photo could not be read,
  then a summary + Create. A box filled by hand (`hand` ref) is never overwritten by a scanned photo; a different truck / company on the paper shows a warning.
  **Blue look**: `data-theme="blue"` on the Layout root (LR Creator login everywhere; Office only on /lrs/new and /bookings) swaps the `--c-*` / `--r-*` values in globals.css that
  tailwind.config reads; everyone else stays teal. Use `bg-primary`, `text-ink-secondary` etc., never hex teal, in shared screens. Step 1 = two big cards (Scan / Upload Photo, `BigCard`
  in ScanLR); "Continue" in step 2 stops at the first empty must-fill box. Solid icons: `SolidIcon.jsx`.
  Top: a light strip in the tapped tile's colours (`tile`/`tileIcon`) with the chosen type + Back (to the type list); no page title, no tablet-app banner (`TabletAppBanner` kept, unused). "Ref No." is shown as
  "PO No." (column `ref_no`). Packing / Seal boxes and the Scan step's webcam button hidden unless Office ticks them in Settings (`app_meta.lr_form_extras`, `GET/PUT /lrs/extras`). Same setting: default company + From (Settings → New LR default company,
  `client` / `from`), filled in when New LR opens; another company typed, picked or scanned drops its address, GST and From. The Route box always shows (transporter LRs have Trip).
- **Invoice No. and E-way Bill No. = exactly 12 digits each, both must-fill** (more than one: comma between). `is12` / `no12Props` in `src/lib/lrFields.js`: boxes take numbers and commas only, red (`aria-invalid`, globals.css) while wrong, browser blocks Continue / Create. `POST /lrs` refuses too (goods-line invoice nos. count). Change LR uses the same rule (screen + `POST /lrs/:id/change`), so an old LR with a short number must get its 12 digits before any change is saved.
- **Other LR** (category `other`; `lrs.other_kind` local / line = Local / Line Other, null on older ones. Returnable Other / Returnable Other Line Transporter = category `returnable` with other_kind `returnable` (market truck) / `transporter` (line transporter's truck): the Returnable form with a typed truck; not in payroll, billed like a line returnable): outside truck when ours are busy. New LR types truck owner's company (`lrs.other_company`), truck no.
  (`other_vehicle_no`), driver name + mobile (`driver_name/phone`); no vehicles row, starts In Transit, book series number. `LR_FULL` gives it a
  `vehicle` object so every print / email / list shows the number. Suggestions: `GET /lrs/others` = `app_meta.other_companies` (list kept in the DB,
  never in code) + names and trucks used before. Not in Salaries.
- **Coil LR** (`src/server/routes/coil.js`, `src/views/CoilLR.jsx`, Office page `/coil` = `src/views/CoilTrucks.jsx`): `lrs.category = 'coil'`, own numbers C01, C02 …
  Own or hired trucks that carry steel coils, many trips a day, paid per TON. A coil truck = a vehicle with a login of role `coil`; its drivers are only names (`coil_drivers`), so coil LRs have no
  `driver_id` and never enter salaries. `coil_routes` = places, company that pays, rate per ton (real ones live only in the database); the rate is copied to `lrs.coil_rate`. Tons are typed once and kept
  as kg in one `lr_items` row. Invoice no. = free form (steel companies), e-way bill optional but 12 digits. Coil LRs are left out of Billing (no coil bill yet) and counted in Trip revenue
  (tons × rate); a hired truck's pay comes from its per-ton `transporter_rates`. LR email: only people with flag `coil`, not even "All LRs". Changed by Office on the CoilLR screen (`PUT /api/coil/:id`).
- **Om Logistic LR** (`src/server/routes/om.js`, `src/views/OmLR.jsx`): own number series T01, T02 … (`freeNumbers(n, "T")`). `lrs.om_trip` = `out` (client plant → Om) /
  `back` (Om → plant): Challan No. in any format, kept in `invoice_no`, e-way bill optional; `line` (Om → line place): normal 12-digit invoice + e-way bill.
  Labels everywhere through `paperOf(lr)`. The server sets places, billing route (same rate both ways; from Om = the plant's rate; local transporters' trucks →
  the Om route that isn't "multi") and the hired trip's rates (none agreed yet = null, Office sees "rate missing"). Scan kind `om` also reads the handwritten last
  4 digits of the truck. LR email: Om LRs go only to people with flag `om` (or "All LRs"), not to those who ticked the client. LR History type "Om Logistic".
- **Returnable LR** (category `returnable`, `src/views/ReturnableLR.jsx`): empty pallets / rings / separators / bags our own truck (local or line, also one still
  In Transit: `truckFree(v, true)`) brings back against the party's returnable document. `lrs.doc_no` = Returnable Doc No. (must-fill), `invoice_date` = its date,
  `seal_no`; no invoice, e-way bill, value, weight or 12-digit rule. Same LR number series. Same doc no. + date + sender twice = 409. Scan = `POST /lrs/scan {kind:"returnable"}`
  (own prompt; a sideways photo is turned and read again, `topEdge`; the default company's GST no. decides who is the receiver; a TOTAL that differs from the lines warns).
  Belongs to the CONSIGNEE's client (`lrParty`: billing, LR email). Billing: only routes that end at the client (`matchBack`, "Chennai → Kalyani (Returnable)");
  on a local truck it is not a billing trip (the ÷ 4 bill pays it) unless a route is set. Salaries: local drivers only by their "… Return" rates, never the default rate.
  No diesel / trip sheet (round trips). Prints: `isReturn` branches of the three designs + lrPdf.
- **Scan LR photo** (New LR): browser shrinks the photo → `POST /api/lrs/scan` → Gemini with a JSON
  schema → form fills, filled fields highlighted "From photo · check". Tries several free models
  (`gemini-flash-lite-latest` first, then `gemini-3.1-flash-lite`, also when the first is silent for 7 s, the busy ones once more; backups must be really different models, see `MODELS` in scan.js). Free tier: Google may use photos.
- **Scanned photos are kept with the LR** (`lr_photos`, bytea, one row a photo): the page holds `photos`, ScanLR shrinks each (1600 px, 200 KB, WebP) and also keeps one the AI
  couldn't read; ✕ / Start over = not saved. They go in the body of `POST /lrs` (same transaction, max `MAX_LR_PHOTOS`). LRs carry only `photo_count`; `LrPhotos.jsx` (icon in LR History,
  full screen, tap = zoom) loads `GET /lrs/:id/photos`, same logins as the LR. LRs made before 24 Dec 2026 have none.
- **Webcam / live camera** (`src/components/DocCamera.jsx`, in ScanLR): the app's own camera for invoices: lists all cameras, opens a USB
  webcam first, remembers the pick (`localStorage.doc_camera`), falls back to the back camera if unplugged. `/camera-test` checks a device:
  cameras seen, picture size, AI read. Android tablets often don't show USB webcams to Chrome, so there is a tablet app:
- **Tablet app** (`tablet-app/`, Java, APK served as `public/tablet.apk`): full-screen WebView of the live site (UA ends `SiddTablet/1`).
  `window.SiddUsb`: `hasCamera()`, `open()` → `UsbCameraActivity` (UVCAndroid library, biggest MJPEG size) → `onSiddUsbPhoto(ok)` → `photo()`
  base64; `print()` (window.print is replaced, Android print screen, A4). Only our host opens inside. LR Creator on Android sees an
  "Install tablet app" banner on New LR. Website changes need no new APK. Rebuild: in `tablet-app/`, JAVA_HOME = Android Studio `jbr`,
  Gradle 8.14 `assembleRelease`, copy `app/build/outputs/apk/release/app-release.apk` to `public/tablet.apk`, raise `versionCode`.
  The signing key is OUTSIDE git (`E:/siddeshwar t/tablet-app-key/`, copy `keystore.properties` into `tablet-app/`): lose it = updates won't install.
- **Vehicles & Clients** (`/settings`): Papers badge (expired / due in 30 days / valid).
- **Billing** (`/billing`, Office only) — modelled on Kalyani's real Excel tax invoices (Nov 2026).
  Fortnights 1–15 / 16–month end per client. Rate card `rate_routes` (rate per trip, `axle` MXL=multi /
  SXL=single, extra charge `mathadi` + `mathadi_label` e.g. "Unloading", `returnable` + `return_rate`,
  default `bill_group_id`). `is_local` ("Local" tick): New LR lists it on Local LRs only (Local, Local Other, Local Transporter), where the route fills
  From / To; Line lists the rest without return loads; Returnable has the return loads + our local trucks' return trips (`routesFor`, `localReturns` in lib/billing.js).
  `bill_groups` = which routes share ONE tax invoice (+ PO no., order).
  LRs match a client by the consignor's first word and a route by place names (Mahindra = M & M,
  Pithampur = Pritampur); office can override the route per LR and set `pod_pending`; the invoice
  (bill group) follows the route; unloading date = when the LR was marked Delivered. "Generate" = one `kind=group` invoice per bill group
  (lines per route: qty = trips; extra-charge line), new trips join the group's existing invoice; ticked
  earlier trips (POD came late) get "Pending PODs" invoices with `period_label` of their dates; one
  return-trip bill (`kind=returnable`): trips on returnable routes ÷ 4, fractions kept (16 → 4, 1 → 0.25),
  no carry-forward. Trips link to their bill via `lrs.bill_id` (deleting a bill frees them). Bill numbers
  plain (prefix optional), never below `clients.next_bill_no` (Kalyani: 3166). GST: CGST+SGST if client
  GSTIN starts 27 or empty, else IGST. Print `/billing/print?half=1|2|both` = trip list per bill/route
  (Sr, Date, LR, Vehicle, Invoice, Qty, From, To, Unloading Date) + POD pending + bills list, then each
  "Tax Invoice"; Creative / Classic designs. Old `kind=trip` bills (one per LR) still display.
  Rules check (rebuilds real Excel bills to the rupee): `node src/lib/billing.check.mjs`.
- **Salaries & Trips** (`/payouts`, Office): `payees` = local drivers / line drivers / office staff
  (fixed salary, bhatta per month, truck, `default_rate`) + `payee_rates` (company/place → ₹ per trip).
  Trips per driver = LRs of the month whose `lrs.driver_id` (set on LR create from the truck's driver)
  or truck is theirs. Local drivers: fixed + bhatta + Σ trip rate (best place match on To / consignee,
  else default rate, else flagged) − advance taken ± adjustment (`payroll` row per person per month).
  Line drivers are paid the trip advance: `trip_norms` (route + SXL/MXL → advance, diesel L, AdBlue,
  maintenance) pre-fill `trip_sheets` per line LR. "Pay" / "Give" write the money into `expenses`
  (Salary / Driver Payment / Diesel & Fuel) and Undo deletes it. Real people & rates live only in the DB.
  Rules check: `node src/lib/payroll.check.mjs`.
- **Transporters** (`/transporters`, Office; `src/lib/transporters.js` = the money, self-check
  `node src/lib/transporters.js`): other companies' hired trucks. `transporters` (owner, `gst_pct` added
  on top of what we pay, `code` = old LR prefix, no longer used) → trucks are `vehicles` rows with `transporter_id` /
  category `transporter` (kept OUT of the fleet list) → `transporter_rates` (trip, from/to, per `ton` or
  `trip`, `client_rate` they pay us, `pay_rate` we pay). A Transporter LR copies the trip's rates onto the
  LR (`t_*` columns) and is numbered `CODE-n` (not the book series). Per-ton trips need goods weight (kg).
  Profit = client − pay (before GST). Users with role `transporter` have `users.transporter_id` (in the JWT).
  LR list/get are scoped to it; `forUser()` in lrs.js strips rates by role. Dashboard shows the month card.
  `transporters.kind`: `local` (own trips) or `line`. Line transporters share the **Line rate list**
  (`transporter_rates` with `transporter_id` NULL): `axle` (single = SXL, multi = MXL, null = any truck — the
  driver only sees trips for his truck), `route_id` = the client's `rate_routes` row (client rate comes from
  Billing's rate card; the LR gets that `route_id`, so Billing bills it; consignor must be that client), optional
  `slab_kg` + `pay_rate_above` + `route_id_above` (heavier loads, e.g. CEVA up to 15 t / above). No route =
  "client rate missing" (summary counts `missing`, later uses the LR's route rate). `tripRates()` in
  src/lib/transporters.js picks the rates. Return trips (Chennai/Kia → Kalyani) are their own LRs and routes.
  A transporter login gets its own phone screen `src/views/TransporterLR.jsx` (company on top, trucks and
  trips as buttons, only the needed fields). LR Creator and transporter tokens last 365 days (Office 12 h).
  Their login list is in git-ignored `data/transporter-logins.txt`.
- **Add Expense from a payment screenshot** (`/expenses/add`, `src/views/AddExpense.jsx`, Office only):
  installed app (manifest `share_target`) appears in Android's share list; `public/sw.js` catches the
  POST to `/share-target`, keeps the photo in Cache Storage "shared" and opens `/expenses/add?shared=1`
  (no SW yet → `src/app/share-target/route.js` just opens the page). Steps: Proof (Gemini reads amount, date,
  time, txn id/UTR, paid to, app, status — `POST /api/expenses/scan`) → Paid to & why (past names as you type,
  reason REQUIRED with suggestions from `GET /api/expenses/suggest`: that name's top reasons + most used,
  category tiles) → Truck & bill (truck, up to 10 bill photos — `BillPhotos.jsx`; shared pictures after the 1st = bills). Paid by = the login's name. Saves `payment_photo`, bills (1st in `photo`, rest JSON in `more_bills`; API sends / takes `bills: []`), `txn_id`,
  `txn_time`, `pay_app`; the same `txn_id` twice is refused (409). iPhone has no share target, so step 1
  has "Paste copied screenshot" (`navigator.clipboard.read`; Ctrl+V works too) → same scan. Guard sends
  logged-out users to `/login?next=…` and back.
- **Voice reason** (Add Expense step 2, `src/components/VoiceReason.jsx`; `src/server/routes/voice.js`): mic → MediaRecorder (≤60 s) →
  `POST /api/expenses/voice` (`{warm}` on mic open, then `{audio}` → words, then `{text}` → picks; words show first) → OpenAI `gpt-transcribe` (languages mr/hi/en, truck digits as keywords) → `gpt-6-luna` (reasoning none, JSON schema
  limited to our categories + truck numbers) → card "You said …" → "Use this" fills reason / category / truck. ~₹0.1 per note. Key: Settings
  (owner only) → `app_meta.openai_key`, else env `OPENAI_API_KEY`; checked with one tiny question (`tryKey`), so a key without credits is refused; never sent back to the browser.
- **AI for scanning** (Settings, owner only): LR photos (`/lrs/scan`) are read by OpenAI or Gemini, `app_meta.scan_ai`; OpenAI once a key exists.
  `scan.js askScan` → `openai.js` (gpt-6.1-terra, fast lane); on any OpenAI error Gemini reads and `notice` is shown to the LR creator; key/credit
  problems are kept in `app_meta.openai_problem` for the owner. Driver and payment photos stay on Gemini. Wrong GST check letter → box left empty (`lib/gstin.js`).
  `gpt-4o-*-transcribe` and `whisper-1` shut down 26 Feb 2027, so do not switch to them.
- **Owner view** (Expenses, first tab; `src/components/OwnerExpenses.jsx`): colourful summary of the period + "Please check these" (`expenseChecks` in `src/lib/expenses.js`,
  check `node src/lib/expenses.js`). A running period is compared with the same number of days before.
- **LR History → Transporter** (Office only): LR type Local / Line Transporter opens a second box with that kind's transporters (`transporterId` in `lrWhere`; the downloads follow it).
- **LR History → Final location** (every login that sees History): by the RATE CARD place (`rate_routes.to_location` of the LR's `route_id`), never the typed
  `to_location` (owner's order); no route = "Not on rate card". `place` in `lrWhere` ("Kia" = that place only, "~chakan" = every place with chakan in
  its name); list + counts from `GET /api/lrs/places` with the other filters. The downloads follow it.
- **LR date is locked** (`src/components/LrDate.jsx`, New LR + Returnable): no `lrDate` in `POST /lrs` = the server puts today (India). A photo never sets it
  (LR 145 was saved as 2025 from a blurry photo, sank to the last page of History and was made again as 146). Only a tap on Change opens it; a date more than
  3 days away is asked. A scanned invoice date more than 30 days away is not used and must be typed. Same invoice on a running LR → 409 with `sameAs`
  (`createLr` asks; "Make one more" sends `sameInvoice`; not for Om / transporter logins). LR History = last made first (`ORDER BY id DESC`).
- **Search by truck number**: `lrWhere` (LR History, menu search; dashes / spaces ignored; up to 3 plain digits = LR number only, so "85" doesn't bring
  truck 0851) and `<Select find="…">` = a search box on top of a truck list (New LR, Returnable, Truck Booking).
- **LR History → Download** (Office only): `GET /api/lrs/pdf` with the History filters → every matching LR in one PDF, Consignor Copy only (the office file; the LR page prints all 3)
  (`lrsPdf` in `src/server/lrPdf.js`), oldest first, cancelled ones stamped; max 750 pages (Vercel 4.5 MB answer limit).
  Excel: `GET /api/lrs/excel`, same filters (`lrsExcel` in `src/server/lrExcel.js`, exceljs loaded only then): sheet LRs (a row per LR; add a column in `GROUPS`) + sheet Goods (a row per goods line), totals follow Excel filters; max 5000 LRs.
- **LR email** (`src/server/routes/lrmail.js`, PDF `src/server/lrPdf.js` with pdf-lib, Gmail via nodemailer): Settings → LR email (owner):
  ON/OFF (OFF = demos safe), Gmail + app password (`app_meta.lr_mail_pass`, checked with Gmail, never sent back), `people`: each has all LRs or
  some clients (consignor first-word match like Billing) and / or `books` (Truck Booking emails). New LR → PDF mailed to its people after the answer (`after()`); an edit of a
  field in `MAIL_FIELDS` → REVISED, Cancelled → CANCELLED, both only if mailed before. Log `lr_emails`; LR page shows it + Send again.
  Local test: `MAIL_SMTP_URL=smtp://127.0.0.1:2525` sends to a fake mailbox instead of Gmail.
- **Change LR / driver** (`/lrs/[id]/change`, `src/views/LRChange.jsx`, server `src/server/routes/lrChange.js`): LR Creator + Office change EVERY box until Delivered or billed: LR type (truck,
  trip and route follow; refused once advance / diesel money of the trip is entered), LR no. (free numbers only), date, truck, driver, both companies, From / To, rate-card route, hired trip (its agreed rates
  stay unless the trip, transporter or side of the weight limit changes), invoice, goods incl. rate / freight, PO, seal, packing, remarks; Freight Terms Office only. A new LR box must be added here too (`toForm`, `row`, `view`).
  Needs a reason; `lr_changes` row + status log; one email BEFORE → AFTER (`view`; changes only in `ownView`, e.g. PO, money, remarks, route, send none)
  with the REVISED PDF (booking people too for a booked LR). `DriverPick.jsx` (New LR, Change LR, Truck Booking) reads `GET /lrs/crew`: a driver out on
  another truck's running LR leaves his own LINE truck "away" = no driver (worked out, never stored). Local trucks and drivers never vanish (`truckFree`):
  many LRs at once, the truck is Available again after its last running LR. Typed driver = `lrs.driver_name/phone`; the truck's own
  driver is paid unless he is away (then `driver_id` is empty and Payroll shows the trip as unassigned).
- **Email footer** (`src/server/mailFooter.js`): thank you + a tiny black truck, kept minimal (`truckGif.js`, inline cid GIF) under every email; add `truckPicture()`
  to the attachments wherever `footerHtml` is used.
- **Truck Booking** (`/bookings`, Office + LR Creator; lists every truck, also ones on a trip now, only already booked ones can't be picked; `src/server/routes/bookings.js`, emails `bookingMail.js`): clients that need our
  LR no., truck and driver BEFORE their invoice / e-way bill. The page shows "Next LR No." ＋/− trucks → each gets the next number of the normal LR
  series (a cancelled booking's number is reused); LRs made meanwhile take the numbers after it. "Scan invoice & make LR" on a booking opens `/lrs/new?booking=<id>` + a free truck + driver (truck's own driver, another driver, or "someone else": replacement name + mobile;
  `driver_id` stays who is paid). There the top asks Local / Line / Returnable (`BookTypes`): a booked truck may make any of them (number, truck, driver stay; routes follow the type). One email to the `books` people of LR email (same ON/OFF). New LR finds an open booking by the truck
  (scanned e-way bill Part B or picked) and takes its number / driver (`lrs.driver_name/phone` override the payee on every print).
  "Change truck / driver" until "Truck left" (or the LR leaves In Transit): moves the LR + truck statuses, logs
  `truck_booking_changes`, emails BEFORE → AFTER (+ revised LR PDF once the LR exists).
- **Logins & Passwords** (`/logins`, Office; `src/server/routes/logins.js`, every password is set in `src/server/passwords.js`): all people of
  `payees` + transporters + the shared logins, new ones appear by themselves ("No login yet"). Owner changes everybody; dispatcher only drivers
  and transporters (also enforced in `employees.setLogin`). Logging in uses bcrypt; `users.password_saved` = AES-GCM copy (key from
  `JWT_SECRET`) only the owner can open, never the owner's own. The same form changes the login ID (log `what` = `id:OLD>NEW`; logs nobody out). New password → `pw_version` + 1 → old tokens get 401 (`sessionOk` in auth.js,
  looked up every 10 s). 8 wrong tries → 5 minutes wait. Log: `login_changes`. The repo is PUBLIC: never write a password in it.
- **Driver spends / "advance"** (`driver_claims`, `src/server/routes/claims.js`): grease, puncture, emergency money a
  driver paid himself. Driver: Maintenance tabs → `LiveCamera.jsx` (in-app photo only, GPS required) → pending. Office:
  Maintenance → Driver payments: approve / cut / reject, pay when the trip is Delivered → one `expenses` row each. Not part of salary.
  Optional video (30 s, in-app camera only): file in Cloudflare R2 (`src/server/r2.js`, env `R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`,
  `R2_BUCKET`; without them the button is hidden), its name in `driver_claims.video`. The spend is saved first; the phone keeps the video (`src/lib/videoQueue.js`)
  and `VideoSender.jsx` uploads it by a signed link. Office plays it by a 1-hour link. Deleted after 183 days once paid / refused.
- **Attendance** (`src/lib/attendance.js` = rules, check `node src/lib/attendance.check.mjs`; `src/server/routes/attendance.js`): office
  staff check in / out with a live selfie (`LiveCamera selfie`) inside an office circle; the server judges place and time. Staff screen
  `/my-attendance`; office `/attendance` (Day, Month, Settings). Role `staff` = attendance-only login (Employees → Login); `dispatcher`
  staff check in too but can't change their own days; only `owner` edits the circle and rules.
  Face check (`src/lib/face.js`, `useFaceCheck.js`, face-api + models in `public/face`): office saves a face in the Faces tab → that person's
  check-in needs it. The phone makes 128 numbers; the server compares (`MATCH`) and logs misses in `attendance_tries`. Only shown: never changes salary.
- **Diesel saving** (`src/lib/diesel.js` = the rules, check `node src/lib/diesel.check.mjs`; `src/server/routes/diesel.js`; office `/diesel`):
  each line LR from 1 Dec 2026 gets litres (own `diesel_trips.litres` → trip sheet → `trip_norms`); all are round trips, return loads add
  nothing. Every Diesel receipt (`driver_fuel_log.lr_id`, set by the server) is taken off; driver sees it on Home (`DieselCard.jsx`).
  Office finishes the trip with a ₹/L rate → saved litres × rate → pay = one `expenses` row. Over-use costs the driver nothing.
  CNG: a truck with `vehicles.fuel_type` CNG gets "CNG Receipt" on the driver's Home (same `/driver/fuel` screen, kg instead of litres, kept in
  `driver_fuel_log.litres`). Office: `/diesel` → CNG tab (month, per truck, receipts). Never on a diesel trip, not in Expenses.
- **Live Map** (`/live-map`, office only; `src/server/gps.js` = WheelsEye reader and rules, check `node src/server/gps.check.mjs`; `routes/gps.js`; `views/LiveMap.jsx`):
  `WHEELSEYE_API_KEY` in env, server only, never in a log (it is in the link). WheelsEye only knows "now", so `gps_points` keeps the trail
  (~5 min, 6 months). `GET /api/gps/save` (open, does nothing twice in 5 min) is called by the database's pg_cron. Over 1 hour old = "GPS not working";
  over 1 day old = never on the map. Trucks match by plate, also with WheelsEye's two letters swapped (`matchGps`, newest device wins). A transporter's truck in our WheelsEye shows purple. Place names: `src/server/towns.js` (GeoNames).
- **Arrivals** (`components/Arrivals.jsx` on `/live-map` and `/in-transit`; `findArrival` / `placeKey` in `gps.js`): a line truck standing 20 min within 1 km
  of the LR's plant (`gps_places`, set by the office) after the LR was made = reached. Unknown plant: a 45 min stop within 25 km of the town is only a question.
  Never marks by itself. `PATCH /lrs/:id/status { on }` keeps the real delivery day (bills: unloading date).
- **Truck alerts** (`components/TruckAlerts.jsx` on `/live-map`; rules `alertsOf` in `gps.js`, made after every save in `routes/gps.js`, kept in `gps_alerts`): own line trucks:
  reached its plant (20 min), standing 4 h (8 h if it went into the night) on an open LR away from the plant and from Chakan, GPS silent 2 h on the road, over 80 km/h in two saves.
  One problem = one alert. The owner picks people, kinds and limits (`app_meta` `gps_alerts`); phones as in `PhoneAlerts.jsx`.
- **Cancel LR** (`components/CancelLR.jsx`, Office, last on the LR page, not in the History list: no tap by mistake): popup + typed reason → status Cancelled through `PATCH /lrs/:id/status` (any LR not paid). Never deleted: the number stays used, prints say CANCELLED.
  Refused while it is on a bill, its advance is given or its diesel is finished (those screens would lose the money). The reason is in the LR's log and History, not in the client's email.
- **Revenue → Trip revenue** (`/revenue`, first tab, office only; `tripRevenue` in `routes/billing.js`, `routeOfLr` + `tripMoney` in `lib/billing.js`, same check; `views/TripRevenue.jsx`): what the LRs of a month earn, worked out
  from Billing's own LRs, routes and rates (rate + mathadi + ¼ return trip), nothing stored: always equal to the bills. Billed trips keep their bill's rates. LRs without a rate are listed in red, never silently left out.
- **Revenue → Payments received** (`?tab=received`; rules and the AI's question `src/lib/revenue.js`, check `revenue.check.mjs`; `routes/revenue.js`; `views/Revenue.jsx`): money companies paid us. Payment paper (PDF, or up to 6 photos
  = pages of one paper) → the AI from Settings reads it, the other one when it fails or the bills don't make the total → added by itself when nothing is doubtful and the company is known (client, or paid before); else the office checks → Add. Upload button on both tabs. Nothing is made for one company. One payment number per company only once
  (`revenue_once`, `companyKey` ignores Pvt / Ltd); doubts (total off, bill paid before, no bill list) need a tick (`sure`). Amounts are what was paid (GST inside, TDS already cut). Papers are in `revenue_files`. Not linked to `bills` yet.
- **Trip Report** (`/trip-report`, office only; rules `src/server/gpsTrips.js`, same check; `routes/gpsTrips.js`; `views/TripReport.jsx`; button on the LR screen): own line trucks' LRs +
  `gps_points` → round trips Chakan → plant → Chakan (LRs of one day or made before it left = one trip; a return LR joins the trip before it; Om trips are left out). Km = straight pieces × 1.07.
  Plant not on the map: "About", the longest stop near the town. Record starting on the road = `part`, no km per litre. Trips that ended are kept in `gps_trips` (`sig` = what they were made from; raise `V` when rules change).
- **Client tracking link** (`routes/track.js`, `components/ShareTracking.jsx` on the LR screen, `views/TrackTruck.jsx` = `/track/<code>`, no login): office shares one LR's truck on WhatsApp.
  Shows LR no., route, truck, place, driver name and phone; never money, papers, speed or other trips. Closes at Stop sharing, 15 days, a newer LR of that truck, or Delivered (then only
  "Delivered"). After the truck reached its plant the page keeps it at the plant. One code per LR in `lr_shares`.
- **Install popup** (`src/components/InstallPrompt.jsx`): first visit in a phone browser shows an install
  sheet once (`localStorage.install_prompt_done`), never in the installed app. Android uses
  `beforeinstallprompt` caught early by the inline script in `layout.jsx`; iPhone shows Share → Add to Home Screen.
- Login (`src/views/Login.jsx`): phone = dark hero + card with 4 role tiles; remembers the last role (`login_mode`).
- Mobile: phone top bar + drawer + dark floating bottom bar (Office: Home, New LR, round ＋ Add Expense,
  History, Expenses); Gate/Delivery/History/goods lines become cards.

## Conventions
- Small, focused changes; keep the existing patterns above. Test API changes with curl/node
  against `localhost:3323`, and clean up any test rows you create in Supabase.
- Never commit secrets: `.env.local` and `data/` are git-ignored. Check diffs for keys before pushing.
- Commit messages: short summary line + bullet body.

## Open items / ideas (not done)
- Rotate the keys that were shared in chat (Gemini key, Supabase DB password, `sbp_` token, secret key).
- Vercel: env vars `DATABASE_URL`, `JWT_SECRET`, `GEMINI_API_KEY`, `GEMINI_MODEL` must be set; confirm the live deployment works.
- Possible: "Handled by" (Pravin Sir / Avinash Sir) field on clients; Kalyani Maxion's GSTIN;
  company GSTIN/phone on the invoice letterhead; real terms & conditions text on the invoice.
