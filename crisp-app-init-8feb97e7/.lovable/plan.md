
# Pixmagic — Foundation step (real backend, no payments yet)

This step keeps every screen and pixel exactly as-is and swaps mock data for real data. Payments and payouts come in the very next step.

## What this step delivers

1. **Lovable Cloud + Google auth** for studio owners (no email/password, no OTP, no phone — Google only as you confirmed in the studio brief).
2. **Full database schema** for studios, events, photos, guests, matches, purchases, R2 credentials, and audit log — all with strict RLS so studios only see their own data and guests only see their own matched photos.
3. **On-device face matching pipeline** using pgvector cosine similarity. No external face service, no Inngest, no paid API.
4. **Single-account R2 storage** with credentials encrypted at rest using pgcrypto, never exposed to the client. Settings page with a working "Test connection" button. Uploads go directly to the studio's R2 via signed URLs from a server function.
5. **Guest re-entry by device cookie** (no phone collected), as you chose.
6. **Real analytics** computed from the database, replacing mock sparklines.
7. **Every loading / empty / error state** from the polish phase now reflects real backend states.

Payments (Cashfree orders + webhooks + signature verification) and payouts (manual UPI flow) are explicitly out of scope for this step.

## Architecture at a glance

```text
Studio owner (web)            Guest (web / Flutter WebView)
        │                              │
        ▼                              ▼
  TanStack Start  ──────  Server Functions (createServerFn)
        │                              │
        ▼                              ▼
   Lovable Cloud (Postgres + Auth + Storage + pgvector + pgcrypto)
        │
        └─►  Studio's own Cloudflare R2 bucket (signed PUT/GET URLs)
```

Face descriptors are computed **on-device** (Flutter ML Kit on the cameraman side, face-api.js / MediaPipe on the guest web side) and sent to the backend as plain `float[]` vectors. The backend stores them in `pgvector` and does cosine-similarity math only.

## 1. Authentication

- Enable Lovable Cloud, then enable **Google** as the only auth provider.
- Studio sign-in page: a single "Continue with Google" button. Email/password and phone/OTP UIs removed.
- Auth flow uses `supabase.auth.signInWithOAuth({ provider: 'google', options: { redirectTo: window.location.origin + '/studio' } })` and `onAuthStateChange` set up before `getSession()` (per Lovable Cloud auth rules).
- Roles live in a separate `user_roles` table with `app_role` enum (`owner`, `admin`). Never on profiles. A `has_role(uuid, app_role)` SECURITY DEFINER function is used inside RLS policies to avoid recursion.
- A `profiles` row is auto-created on signup via trigger (id, email, full_name, avatar_url) — no role column.
- `studios` row is auto-created on first sign-in with the user as owner (one studio per owner for v1).

## 2. Database schema

Tables (all with RLS enabled):

- `profiles` — id (FK auth.users), email, full_name, avatar_url
- `user_roles` — user_id, role (`owner` | `admin`), unique(user_id, role)
- `studios` — id, owner_id (FK auth.users), name, brand_color, logo_url, default_pricing jsonb, created_at
- `studio_r2_credentials` — studio_id (PK, FK), account_id, access_key_id (text), secret_access_key_encrypted (bytea via pgcrypto), bucket, region, public_base_url, last_tested_at, last_test_ok
- `events` — id, studio_id, name, client_name, event_date, venue, city, status (`upcoming` | `live` | `processing` | `completed`), cover_url, pricing jsonb, created_at
- `event_photos` — id, event_id, studio_id, r2_key, thumb_r2_key, width, height, ratio, uploaded_at, hidden bool, featured bool
- `photo_face_descriptors` — id, photo_id (FK), event_id, descriptor `vector(128)`, bbox jsonb (x, y, w, h), face_index int. **One row per detected face per photo** — a group photo with 8 faces creates 8 rows.
- `guest_sessions` — id, event_id, device_cookie text (unique per event), display_name, created_at, last_seen_at
- `guest_face_matches` — id, guest_session_id, event_id, photo_id, similarity float, matched_at — populated by the match function
- `purchases` — id, guest_session_id, event_id, photo_ids text[], plan (`single` | `bundle` | `all`), amount_inr int, status (`pending` | `paid` | `failed`), created_at  *(table exists; payment fields wired in next step)*
- `audit_log` — id, studio_id, actor, action, payload jsonb, created_at

Indexes:
- `event_photos(event_id)`, `event_photos(studio_id, uploaded_at desc)`
- `photo_face_descriptors USING ivfflat (descriptor vector_cosine_ops) WITH (lists = 100)`
- `guest_sessions(event_id, device_cookie)` unique
- `guest_face_matches(guest_session_id)`, `guest_face_matches(event_id, photo_id)`

Extensions enabled: `pgcrypto`, `vector`.

## 3. Row-Level Security (the core of the security model)

Helper function: `is_studio_owner(_studio_id uuid) returns boolean` (SECURITY DEFINER, set search_path = public) — returns true if `auth.uid()` owns the studio. Used everywhere to avoid recursive RLS.

Policies (summary — full SQL written during implementation):

- **studios**: owner can `select/update` their studio. Insert handled by trigger only.
- **events / event_photos / photo_face_descriptors / audit_log**: full CRUD restricted to `is_studio_owner(studio_id)`.
- **studio_r2_credentials**: `select/insert/update` only by owner. The encrypted column is never selected directly by the client — a server function returns only `{ configured, last_tested_at, last_test_ok, bucket, region, public_base_url }`.
- **guest_sessions**: insert allowed for anyone (anon role) on a public event; select/update only when `device_cookie` matches the request's cookie (validated in server function, not client).
- **guest_face_matches**: select only via server function; no direct client read.
- **purchases**: select/insert by the matching guest_session_id (validated server-side); studio owner can read purchases for events they own.

Anon access is intentional for guest flows but always mediated by a server function that validates the device cookie before returning data.

## 4. R2 storage with encrypted credentials

Settings page (`/studio/settings`):
- Form to enter R2 account id, access key id, secret access key, bucket, region, public base URL.
- "Save" calls a server function that:
  1. Validates input with Zod.
  2. Encrypts the secret with `pgp_sym_encrypt(secret, current_setting('app.r2_key'))` using a Lovable secret `R2_ENCRYPTION_KEY`.
  3. Upserts into `studio_r2_credentials`.
- "Test connection" button calls a server function that:
  1. Decrypts the secret server-side.
  2. Signs a tiny `HEAD` request to the bucket using AWS SigV4 (S3-compatible).
  3. Updates `last_tested_at` and `last_test_ok`, returns `{ ok, message }`.
- Client never receives the secret — only `configured: true/false` and the test result.

The S3 SigV4 signing is implemented as a small dependency-free helper (Web Crypto API) that runs in the server function — works in the Cloudflare Worker runtime without `aws-sdk`.

## 5. Photo upload via signed URLs

Studio photos page (`/studio/events/$eventId/photos`):
- Drag-and-drop or "Upload photos" button (already exists in the UI).
- For each file, the client calls `getR2UploadUrl({ eventId, contentType, size })` which:
  1. Checks owner via `is_studio_owner`.
  2. Generates a unique `r2_key` (e.g. `events/{eventId}/{uuid}.jpg`) and a signed PUT URL (15 min expiry).
  3. Returns `{ uploadUrl, r2Key, publicUrl }`.
- Client PUTs the file directly to R2.
- Client computes face descriptors **on-device** with face-api.js (loaded lazily on the photos page only — not on guest pages).
- Client calls `registerUploadedPhoto({ eventId, r2Key, width, height, descriptors: [{ vector, bbox }] })` which inserts the `event_photos` row and one `photo_face_descriptors` row per face inside a single transaction.
- Upload progress, success, retry, and per-file error states are all wired to the existing UI states.

Future Flutter FTP path: same `registerUploadedPhoto` server function, descriptors computed by ML Kit on the phone. No code changes needed on the backend.

## 6. Face matching (on-device + server math)

Guest scan flow (`/e/$eventId/scan` → `/e/$eventId/finding` → `/e/$eventId/gallery`):

1. Guest grants camera permission, scan UI captures a selfie.
2. **In the browser**, face-api.js (tiny model, ~200KB, loaded lazily) detects the face and computes a 128-dim descriptor.
3. Client calls `findMyPhotos({ eventId, descriptor, deviceCookie, displayName })` which:
   1. Upserts a `guest_sessions` row keyed by `(event_id, device_cookie)`.
   2. Runs a single SQL query against `photo_face_descriptors` for that event using cosine similarity:
      ```sql
      SELECT photo_id, 1 - (descriptor <=> $1) AS similarity
      FROM photo_face_descriptors
      WHERE event_id = $2
        AND 1 - (descriptor <=> $1) > 0.62
      ORDER BY similarity DESC
      LIMIT 200;
      ```
   3. Inserts/updates `guest_face_matches` rows.
   4. Returns the matched photo list with signed GET URLs (low-res thumbs only until purchase).
4. Gallery page subscribes to a Postgres Changes channel on `guest_face_matches` filtered by `guest_session_id`, so new matches appearing within 5–10 seconds of a fresh upload show up live without polling.

Throttled queue: not needed since matching is O(N) over an indexed pgvector table and runs synchronously on demand. Every new photo upload fires a lightweight `match_new_photo(photo_id)` server function that compares the new photo's descriptors against active `guest_sessions` for that event and inserts new matches — this is what powers the realtime "5–10 second" experience for guests already in the gallery.

## 7. Guest re-entry (device cookie, no phone)

- On first visit to `/e/$eventId`, generate a random `device_cookie` UUID and store in `localStorage` under `pixmagic.device.{eventId}` and as a `pixmagic_device` httpOnly cookie via a small server function.
- On return, the gallery page calls `resumeGuestSession({ eventId, deviceCookie })`. If a session exists, skip the face scan and go straight to the gallery.
- "Find me in another event" (already in `ProfileSheet`) calls `findMyEvents({ deviceCookie })` which returns events where this device has a session.

## 8. Real analytics

`/studio/events/$eventId/analytics` and `/studio/index` overview pull from a single `studio_overview(studio_id)` and `event_analytics(event_id)` SECURITY DEFINER SQL function each, returning:
- photos uploaded, guests scanned, guests matched, unlocks, revenue (revenue=0 until payments ship)
- 24-point hourly sparkline of uploads/matches over the last 24 h
- top-converting photos

Sparklines, KPI cards, and the live view all bind to these real values. Empty states from the polish phase remain in place — they now correctly fire when the queries return zero rows.

## 9. Wiring polish states to real backend

- Loading skeletons → fired by TanStack Router pending states + Suspense boundaries on each route loader.
- Empty states (no events, no photos, no matches, no guests) → fired when queries return `[]`.
- Error states → fired by `errorComponent` on each route, with the warm copy already designed.
- "Re-scan" confirmation → calls `clearGuestMatches({ eventId, deviceCookie })` then re-runs the scan.

## 10. Mock data migration

- `src/lib/mock-event.ts` and `src/lib/mock-studio.ts` are deleted.
- `src/lib/guest-session.tsx` is rewritten to talk to server functions instead of `localStorage` (cart still in localStorage; session + matches + unlocks in DB).
- `src/lib/studio-session.tsx` becomes a thin wrapper around the Supabase auth listener.
- A single seed server function `seedDemoEvent()` (owner-only, behind a "Load demo data" button in an empty dashboard) populates one realistic event with sample photos so the UI never feels barren during testing.

## Technical details

**Server function file layout** (per TanStack rules):

```text
src/server/
├── auth.functions.ts           # ensureStudio, getMe
├── events.functions.ts         # listEvents, getEvent, createEvent, updateEvent
├── photos.functions.ts         # getR2UploadUrl, registerUploadedPhoto, listPhotos, hidePhoto
├── photos.server.ts            # SigV4 signer, R2 client helpers
├── guest.functions.ts          # resumeGuestSession, findMyPhotos, listMyMatches, findMyEvents
├── matching.functions.ts       # matchNewPhoto (called after each upload)
├── r2.functions.ts             # saveR2Credentials, testR2Connection, getR2Status
├── r2.server.ts                # encrypt/decrypt + SigV4 helpers
└── analytics.functions.ts      # studioOverview, eventAnalytics
```

`*.server.ts` files are blocked from the client bundle by Vite's import protection. Components import only `*.functions.ts`.

**Lovable secrets used this step**:
- `R2_ENCRYPTION_KEY` — symmetric key for `pgp_sym_encrypt` of R2 secret access keys.

**Migrations**: a single migration creates extensions, all tables, indexes, RLS policies, the `has_role` and `is_studio_owner` functions, the `studio_overview` / `event_analytics` functions, and the profile/studio bootstrap trigger.

**Realtime**: enable Postgres Changes replication on `guest_face_matches` and `event_photos`.

**Deletion of files**: `src/lib/mock-event.ts`, `src/lib/mock-studio.ts`. Routes that import them are updated to use server functions.

**face-api.js loading**: dynamic `import()` only inside the scan and photos pages, with a small loading state. Models are served from `/public/models/` (tiny face detector + 128-d descriptor, ~700 KB total).

## What's explicitly NOT in this step

- Cashfree orders / checkout / webhooks / signature verification.
- Cashfree Payouts or manual UPI payout flow.
- WhatsApp delivery of unlocked galleries.
- Phone number collection (per your decision — device cookie only).
- Server-side face embedding services (none, ever, per your architecture).

These ship in the very next step on top of the foundation built here.

## Risks and how the plan addresses them

- **R2 secret leakage** → secret column is `bytea`, encrypted with pgcrypto + a Lovable secret, never selected by client policies, only decrypted inside server functions.
- **face-api.js bundle weight on guest flow** → loaded only on `/e/$eventId/scan`, never on the landing or gallery pages, with a tiny skeleton while loading.
- **pgvector cold start on small datasets** → `ivfflat` index with `lists=100` is fine for up to ~100 K descriptors; we'll switch to `hnsw` when an event crosses that threshold.
- **Match latency under load** → `match_new_photo` is fire-and-forget after upload; the gallery uses Realtime to receive matches as they're inserted, so the user never waits on a long query.
- **RLS recursion** → all role/ownership checks go through SECURITY DEFINER functions, never inline `select` against the same table.
