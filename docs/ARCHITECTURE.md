# Navras — Architecture & Execution Blueprint (v0.3)

> **Nav** (9, the largest single digit = every domain of personal life) + **Ras** (essence/juice).
> One private, read-only, local-first command centre for a person's life admin. Information only — no advice, no transactions.

---

## 0. Non-Negotiable Design Axioms

| # | Axiom | Engineering consequence |
|---|-------|-------------------------|
| A1 | **Zero-knowledge server** | Server never holds plaintext user data or decryption keys. Everything is encrypted to a device-held key before it is stored. |
| A2 | **No credentials, ever** | No bank/broker/email passwords, no OTP access, no IMAP app-passwords, no screen scraping. |
| A3 | **Local-first** | Parsing, storage, analytics, and notifications run on the phone. Cloud is a dumb encrypted mailbox + public market-data cache. |
| A4 | **Read-only / information-only** | No buy/sell/pay actions, no recommendations → stays outside SEBI IA/RA regulation; deep-links to the source app for execution. |
| A5 | **< 5 minutes to value** | Anonymous onboarding (no signup form), guided one-time email forwarding, progressive enrichment. |
| A6 | **Free to operate** | Architecture must run at ~₹0 marginal cost per user (serverless, free tiers, no per-user paid APIs). |

---

## 1. The Nine Sections (plain-English names in the app)

| Section | Domain | Primary data sources | Example outputs |
|-----|--------|---------------------|-----------------|
| **Money** | Cards, bank, dues | Statement & alert emails from any issuer (PDF/HTML) | Total outstanding, min due, due date, utilisation per card |
| **Investments** | MF / stocks / gold / NPS | CAMS+KFintech CAS, NSDL/CDSL CAS (emailed, PAN-locked PDF); AMFI NAV file; NSE/BSE bhavcopy | Consolidated holdings, XIRR, monthly/EOD revaluation |
| **Subscriptions** | Subscriptions | Google Play / Apple / Netflix / OTT receipt emails | Active subs, last charge, renewal date, annualised spend |
| **Bills** | Bills & obligations | Utility, insurance premium, loan EMI, rent, tax emails | Due-date timeline, overdue flags |
| **Travel** | Travel | Airline/rail/hotel confirmation emails (schema.org JSON-LD + templates), PNR | Upcoming trips, check-in windows, web check-in deep links |
| **Health** | Health | Manual entry, prescription photo (on-device OCR), Health Connect / HealthKit (optional) | Medicine schedule with local alarms, refill reminders, lab-report vault |
| **People** | Family & people | Device contacts birthdays, `.ics` upload, manual | Birthdays/anniversaries, gift reminders |
| **Notes** | Notes, docs, reminders | In-app notes, share-sheet captures, document vault (PAN, policies) | Searchable encrypted notes; expiry reminders (passport, licence, insurance) |
| **Today** | Daily brief | Aggregation of all above + device calendar | The 7 AM "morning screen": today, this week, money snapshot, anomalies |

---

## 2. System Architecture

```
 ┌──────────────────────────── USER'S PHONE (trust boundary) ───────────────────────────┐
 │                                                                                      │
 │  React UI (PWA / Capacitor) ── Today brief, 9 sections, review tray                   │
 │       │                                                                              │
 │  Domain engine ── normalised entities (Obligation, Holding, Event, Reminder, Doc)    │
 │       │                                                                              │
 │  Parser pipeline (on-device, sender-agnostic)                                        │
 │    0. OTP/auth firewall (destroy unread)  1. schema.org JSON-LD  2. generic extractor│
 │    3. Precision templates for high-volume senders (booster, not gate)               │
 │    4. PDF unlock (identity-profile pattern family, Keychain/Keystore)                │
 │    5. On-device LLM classifier (Gemini Nano / Apple Foundation Models) — never cloud   │
 │       │                                                                              │
 │  Vault: SQLite + SQLCipher (AES-256), key in Secure Enclave / StrongBox, biometric   │
 │  Local notifications scheduler (meds, dues, trips, birthdays)                        │
 └───────────────▲──────────────────────────────────────────────▲───────────────────────┘
                 │ pull ciphertext (TLS)                        │ public prices (no user data)
 ┌───────────────┴──────────────────┐            ┌──────────────┴───────────────────────┐
 │  INBOUND RELAY (one alias / mbx)  │            │  MARKET-DATA CACHE (serverless cron) │
 │  Cloudflare Email Routing →       │            │  AMFI NAVAll.txt (daily)             │
 │  Email Worker:                    │            │  NSE/BSE bhavcopy (EOD)              │
 │   • alias → per-mailbox pubkey    │            │  IBJA gold/silver, RBI ref USD/INR   │
 │   • sealed-box encrypt (X25519)   │            │  Served as static CDN JSON; device   │
 │   • store blob in R2, TTL 30 days │            │  fetches the full file → server never│
 │   • content-free FCM/APNs ping    │            │  learns which ISINs a user holds     │
 └───────────────▲──────────────────┘            └──────────────────────────────────────┘
                 │ auto-forward (intent filter, OTP-excluded) — one alias per mailbox
   Gmail #1 · Gmail #2 · Outlook · iCloud · Zoho · Yahoo(Plus) …  (user keeps full control)
```

**Key property:** a full server breach yields only ciphertext blobs + random aliases. No PAN, no names, no holdings.

---

## 3. The Ingestion Layer — Email Only, Any Sender, Many Mailboxes

**Scope decision (v0.2):** email is the *sole* automated channel. **SMS is out** — the Android build declares no `READ_SMS`/`RECEIVE_SMS` permission at all (publicly verifiable on the Play listing, which is itself a trust signal). A future paid tier may revisit SMS only behind the same OTP firewall described in §3.2 (Layer 2).

### 3.1 Multi-mailbox model: one vault, one relay address per mailbox

```
            Vault (device master key K)
     ┌───────────────┼────────────────┬──────────────────┐
  Mailbox #1      Mailbox #2       Mailbox #3        Mailbox #n
  Gmail personal  Gmail old        Yahoo             Outlook / iCloud / Zoho / Rediff
     │               │                │                  │
  alias a1@…      alias a2@…       alias a3@…         alias an@…
  keypair HKDF(K,"mbx1")  …  (independent X25519 keypair per alias)
```

- Each linked mailbox gets its **own random alias** (`q8m2ta@in.navras.app`, `zr41kd@in.navras.app`, …). Not `+tags` on one alias: some providers reject `+` in forwarding targets, and a shared prefix lets the server link mailboxes.
- Each alias has its **own keypair derived from the device master key** → the relay cannot even tell that two aliases belong to the same person.
- Benefits: **provenance** (every item shows which mailbox it came from), **per-mailbox revoke** (burn one alias without touching the others), **per-mailbox health monitoring**.
- **Cross-mailbox dedup:** the same statement often reaches two inboxes. Primary key = original `Message-ID` header; fallback = hash(sender domain, normalised subject, date, attachment SHA-256).
- **Silent-failure detection:** providers sometimes disable forwarding without notice. If a mailbox that normally delivers N items/week goes silent for 10+ days, the brief shows "Mailbox #2 may have stopped forwarding — re-check".

### 3.2 Open-world capture: filter by *intent*, not by sender

No fixed bank/airline allow-list. The mailbox-side filter captures **any sender** whose mail looks transactional, and explicitly excludes authentication mail. Three-layer funnel:

**Layer 1 — Mailbox filter (broad, sender-agnostic).** Navras generates one provider-specific rule, roughly:

```
(statement OR invoice OR receipt OR "payment due" OR "amount due" OR "due date"
 OR renewal OR subscription OR "auto-debit" OR mandate OR premium OR EMI
 OR booking OR "e-ticket" OR itinerary OR PNR OR reservation OR "boarding pass"
 OR order OR "tax invoice" OR "policy" OR "contract note" OR CAS OR folio OR NAV
 OR appointment OR "lab report" OR prescription)
 -OTP -"one time password" -"verification code" -"security code" -"login code"
 -"sign-in" -"password reset" -"reset your password" -"do not share"
```
plus `has:attachment filename:pdf` as a parallel rule (statements, e-tickets, invoices). Over-capture is acceptable; Layers 2–3 discard noise. Under-capture is fixed by the user forwarding any one-off mail manually to the same alias.

**Layer 2 — On-device OTP / auth firewall (hard gate, runs before anything is stored).** Any decrypted email matching auth patterns (OTP keywords in any of EN/HI + regional variants, standalone 4–8 digit codes near "code/OTP", magic-login links, password-reset flows) is **destroyed unread** — not stored, not indexed, not shown. The relay copy is already gone after device ACK.

**Layer 3 — Universal extraction (sender-agnostic, on-device).** In order of precision:
1. **schema.org JSON-LD / microdata** embedded in HTML mail (`FlightReservation`, `TrainReservation`, `LodgingReservation`, `EventReservation`, `Invoice`, `Order`, `ParcelDelivery`). Most airlines, OTAs, e-commerce and many billers emit this for Gmail — works for senders we have never seen.
2. **Generic financial-document extractor**: amount/currency, due date, min due, statement period, masked account/card numbers, PNR/flight-number regexes, policy/folio numbers — language-independent heuristics.
3. **On-device LLM** (Gemini Nano / Apple Foundation Models) to classify into a Ras and fill the entity schema when 1–2 are inconclusive. Never a cloud model.
4. **Precision templates** for high-volume senders (top card issuers, CAMS/KFintech, NSDL/CDSL CAS) — a *booster*, not a gate.

**Learning loop (local only):** first item from an unknown sender lands in a **"New sources" tray** → user taps *Track / Ignore / Wrong category*. The choice becomes a local sender profile; "Ignore" also adds the sender to an auto-generated exclusion list the user can push back into the mailbox filter (Navras regenerates the rule). The app gets sharper per user without any data leaving the device.

### 3.3 Provider capability matrix (to be verified hands-on in P0)

| Provider | Filtered auto-forward | Notes / fallback |
|---|---|---|
| **Gmail** (incl. Workspace personal) | Yes — filter → "Forward to" (verified address) | Verification mail auto-captured by app. Filter importable via `mailFilters.xml`. |
| **Outlook.com / Hotmail** | Yes — Inbox rule → "Forward to" | Microsoft restricts forwarding on some new/flagged accounts; work (M365) tenants usually block external auto-forward by policy — out of scope (personal only). |
| **Yahoo Mail** | **Weak.** Free tier lost auto-forwarding (2021); filters can only move to folders | Options: (a) Yahoo Mail Plus forwarding (all mail → Layer 2 firewall does the heavy lifting), (b) manual forward of key mails, (c) share-sheet PDF import. No IMAP/app-password route (violates A2). |
| **iCloud Mail** | Rules on iCloud.com support forwarding | Verify rule-level vs account-level forwarding behaviour. |
| **Zoho Mail** | Filter → forward (verified address) | — |
| **Rediffmail** | Unverified | Common among older Indian users; test in P0. |

The onboarding screen is a **"+ Add mailbox"** loop: pick provider → app mints a new alias → shows provider-specific 3-step guide → auto-captures verification code → marks mailbox *Live* on first forwarded item.

### 3.4 Statement passwords for unknown issuers
Open-world senders mean unknown PDF password conventions. The user stores a small **identity profile** once (PAN, DOB, name, mobile last-4, card last-4s) in Keychain/Keystore. On a locked PDF the app tries the common Indian pattern family locally (PAN; PAN+DDMMYYYY; first-4-of-name + DDMM; DOB variants; mobile/card last-4 combos). On failure it asks once for that sender and remembers the *pattern*, not a plaintext copy per document. These are document-open passwords, not credentials to any account.

### 3.5 Backfill (forwarding only covers new mail)
- **Investments:** trigger an on-demand CAS (CAMS/KFintech mailback, NSDL/CDSL) → arrives in minutes → portfolio live.
- **Cards/bills:** next cycle (≤ 30 days), or share last statement PDF to Navras.
- **Travel/subscriptions:** manually forward existing confirmations to the mailbox's alias, or share sheet.

### 3.6 Other (non-email) channels
- **Share sheet** — any PDF/image/.eml → parsed locally.
- **Device calendar & contacts** (read-only) for events and birthdays; **`.ics` upload** for family calendars.
- **Health Connect / HealthKit** (optional).
- **Account Aggregator** — deferred (needs a licensed FIU partner; data would transit a third party, conflicting with A1).

### 3.7 Subscriptions — the honest constraint
No public API exposes a user's Play Store / App Store subscriptions. Source of truth = receipt emails from *any* merchant (Layer 3 handles Google Play, Apple, OTT, SaaS uniformly) + recurrence detection on card-statement line items (same merchant, ~7/30/90/365-day period). Deep-link to the store's subscription page for cancellation.

---

## 4. Market Data (Investments revaluation, no advice)

| Asset | Source (free, public) | Frequency |
|------|----------------------|-----------|
| Mutual funds | AMFI `NAVAll.txt` | Daily (cron 23:30 IST) |
| Equities/ETFs | NSE & BSE bhavcopy | EOD |
| Gold/Silver | IBJA reference rates | Daily |
| USD/INR | RBI reference rate | Daily |

**Privacy trick:** the device downloads the *entire* compressed price file and matches ISINs locally → the server cannot infer holdings from queries. Outputs: current value, absolute & XIRR returns, allocation by AMC/asset class/sector. No signals, no "buy/sell", no ratings.

---

## 5. Data Model (normalised)

```
Mailbox(id, provider, label, alias, pubkey_ref, status[pending|live|silent|revoked], last_item_at)
SenderProfile(id, sender_domain, decision[track|ignore], ras, pdf_pw_pattern)
Source(id, channel[email|share|manual|calendar], mailbox_id, message_id, sender, received_at, hash)
Obligation(id, ras, payee, amount, min_amount, currency, due_date, status, source_id)
Account(id, type[card|bank|demat|folio|nps], institution, masked_no, limit)
Holding(id, account_id, isin, scheme_or_symbol, units, avg_cost, last_price, priced_at)
Txn(id, account_id, date, amount, merchant, category, recurring_group_id)
Subscription(id, merchant, plan, amount, cycle, last_charged, renews_on, cancel_link)
Trip(id, pnr, mode, from, to, depart_at, arrive_at, checkin_opens_at)
Reminder(id, ras, title, rrule, next_fire_at, payload)   // meds, birthdays, docs expiry
Document(id, kind, title, expiry, encrypted_blob_ref)
Note(id, body, tags, linked_entity)
```
All tables live in SQLCipher. `Source.message_id` (fallback `hash`) dedupes the same email arriving via multiple mailboxes.

---

## 6. Security & Compliance

- **Crypto:** libsodium — X25519 sealed boxes for relay; XChaCha20-Poly1305 for local blobs; DB key wrapped by Secure Enclave/StrongBox; biometric unlock; auto-lock.
- **Relay hardening:** relay holds only `{alias → public key}` (per-mailbox keys, unlinkable across aliases); blobs deleted after device ACK or 30 days; no logging of subjects/bodies; content-free push.
- **Backup:** encrypted export to the user's own Google Drive `appDataFolder` / iCloud, with a user-held recovery phrase. Navras cannot restore without it (by design).
- **Alias rotation / kill switch:** one tap burns one mailbox's alias (or all); forwarding then bounces.
- **No SMS permission** in either build; OTP/auth emails destroyed unread on device.
- **India DPDP Act 2023 + DPDP Rules 2025:** as server never processes personal data in plaintext, Navras's role as Data Fiduciary is minimised; still publish a notice, consent screen, grievance contact, and deletion flow.
- **Regulatory positioning:** information aggregation only → no SEBI IA/RA licence; no payments → no RBI PA licence; no AA → no NBFC-AA/FIU licence (until Phase 3).
- **Open-source the parser + crypto modules** — the strongest trust signal for a free privacy app.

---

## 7. Tech Stack (as built — v0.3)

**Decision (v0.3):** React + TypeScript, shipped as an installable phone app (PWA) *and* wrapped with Capacitor for native Android/iOS builds — one codebase. Chosen over Flutter so the whole app is usable from a link on any phone immediately, while native builds still get OS-scheduled notifications.

| Layer | Choice | Rationale |
|------|--------|-----------|
| App | React 19 + TypeScript + Vite, Tailwind v4 | Fast, mobile-first UI; PWA installable from browser |
| Native shell | Capacitor 9 (`@capacitor/local-notifications`) | Real Android/iOS apps; reminders fire with the app closed |
| Vault | WebCrypto: PBKDF2-SHA256 (310k) → AES-256-GCM wrapped data key; IndexedDB | Encrypted at rest; passcode never stored |
| Relay crypto | ECIES: ECDH P-256 → HKDF-SHA256 → AES-256-GCM, per-inbox keypair | Same code runs in browser, WebView and Cloudflare Workers |
| Email parse | `postal-mime` | RFC 822 + forward-as-attachment + inline-forward unwrap |
| PDF | `pdf.js` (lazy-loaded) | Password-protected statements and CAS, on device |
| Relay | Cloudflare Worker: Email Routing + KV + R2 + Cron | ~₹0 at small scale; no servers; no plaintext |
| Market data | AMFI `NAVAll.txt` mirrored nightly by the relay | Phone downloads the whole file → holdings stay private |
| Share sheet | Web Share Target (Android PWA) → service worker | "Share to Navras" from any app |
| Tests | Vitest: 32 unit tests + relay↔app crypto + full relay e2e | Run on every change |

**Next native-only upgrades:** biometric unlock (Keychain/Keystore-wrapped data key), Android Health Connect / HealthKit, on-device LLM fallback (Gemini Nano / Apple Foundation Models) via a Capacitor plugin.

---

## 8. Phased Delivery

| Phase | Scope | Exit criterion |
|------|-------|----------------|
| **P0 — Foundations** (wks 1–3) | Vault, crypto, multi-alias relay, "+ Add mailbox" onboarding, OTP firewall, provider matrix verified hands-on | Mail from 2+ providers decrypts on device; zero OTP mails survive the firewall test corpus |
| **P1 — MVP "Morning Screen"** (wks 4–9) | Universal extractor (JSON-LD + generic + on-device LLM), New-sources tray, Today, Money, Subscriptions, Travel, People, Health, Notes | 20 beta users onboard in < 5 min; daily brief accurate |
| **P2 — Investments** (wks 10–14) | CAMS/KFin/NSDL/CDSL CAS parsers, AMFI/NSE revaluation, XIRR | Portfolio matches CAS to the rupee |
| **P3 — Depth** | Widgets, Wear OS/watchOS, multi-device E2E sync, document-expiry vault, optional AA partner | Public release on Play Store / App Store |

**Universal extraction is the moat.** Sender-agnostic Layer 3 must handle unseen senders; templates only raise precision. Maintain a redacted fixture corpus (incl. an adversarial OTP corpus for the firewall) and run it in CI.

---

## 9. Key Risks

| Risk | Mitigation |
|------|-----------|
| Issuers change statement layouts | Template versioning + on-device LLM fallback + user "report parse error" (sends nothing; logs template id only) |
| Gmail forwarding UX friction | Auto-captured verification code; filter XML import; video walkthrough |
| Open-world filter leaks a sensitive mail | Layer-2 firewall destroys auth mail unread; New-sources tray requires explicit Track; exclusion list fed back to the mailbox rule |
| Yahoo free tier cannot auto-forward | Manual forward + share sheet; document clearly in onboarding |
| Duplicate items across mailboxes | Message-ID + content-hash dedup |
| Relay domain marked as spam/forwarding abuse | SPF/DKIM aligned domain, low-volume per alias, sender allow-list |
| Lost phone = lost data | Encrypted user-owned backup + recovery phrase |
