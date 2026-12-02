# Navras — Architecture & Execution Blueprint (v0.1)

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

## 1. The Nine Ras (Domain Modules)

| Ras | Domain | Primary data sources | Example outputs |
|-----|--------|---------------------|-----------------|
| **Dhan** | Cards, bank, dues | Credit-card statement emails (PDF), bank alert emails, Android bank SMS (OTP-filtered) | Total outstanding, min due, due date, utilisation per card |
| **Nivesh** | MF / stocks / gold / NPS | CAMS+KFintech CAS, NSDL/CDSL CAS (emailed, PAN-locked PDF); AMFI NAV file; NSE/BSE bhavcopy | Consolidated holdings, XIRR, monthly/EOD revaluation |
| **Sadasyata** | Subscriptions | Google Play / Apple / Netflix / OTT receipt emails | Active subs, last charge, renewal date, annualised spend |
| **Kartavya** | Bills & obligations | Utility, insurance premium, loan EMI, rent, tax emails | Due-date timeline, overdue flags |
| **Yatra** | Travel | Airline/rail/hotel confirmation emails (schema.org JSON-LD + templates), PNR | Upcoming trips, check-in windows, web check-in deep links |
| **Swasthya** | Health | Manual entry, prescription photo (on-device OCR), Health Connect / HealthKit (optional) | Medicine schedule with local alarms, refill reminders, lab-report vault |
| **Kutumb** | Family & people | Device contacts birthdays, `.ics` upload, manual | Birthdays/anniversaries, gift reminders |
| **Smriti** | Notes, docs, reminders | In-app notes, share-sheet captures, document vault (PAN, policies) | Searchable encrypted notes; expiry reminders (passport, licence, insurance) |
| **Dinacharya** | Daily brief | Aggregation of all above + device calendar | The 7 AM "morning screen": today, this week, money snapshot, anomalies |

---

## 2. System Architecture

```
 ┌──────────────────────────── USER'S PHONE (trust boundary) ───────────────────────────┐
 │                                                                                      │
 │  Flutter UI ── Dinacharya brief, 9 Ras tabs, widgets                                  │
 │       │                                                                              │
 │  Domain engine ── normalised entities (Obligation, Holding, Event, Reminder, Doc)    │
 │       │                                                                              │
 │  Parser pipeline (on-device)                                                         │
 │    1. Sender allow-list router  2. Deterministic templates (per bank/AMC/airline)    │
 │    3. PDF unlock (passwords from Keychain/Keystore)  4. JSON-LD extractor            │
 │    5. On-device LLM fallback (Gemini Nano / Apple Foundation Models) — never cloud   │
 │       │                                                                              │
 │  Vault: SQLite + SQLCipher (AES-256), key in Secure Enclave / StrongBox, biometric   │
 │  Local notifications scheduler (meds, dues, trips, birthdays)                        │
 │  Android only: SMS reader → OTP firewall → on-device parse → raw SMS discarded       │
 └───────────────▲──────────────────────────────────────────────▲───────────────────────┘
                 │ pull ciphertext (TLS)                        │ public prices (no user data)
 ┌───────────────┴──────────────────┐            ┌──────────────┴───────────────────────┐
 │  INBOUND RELAY (serverless)       │            │  MARKET-DATA CACHE (serverless cron) │
 │  Cloudflare Email Routing →       │            │  AMFI NAVAll.txt (daily)             │
 │  Email Worker:                    │            │  NSE/BSE bhavcopy (EOD)              │
 │   • look up alias → device pubkey │            │  IBJA gold/silver, RBI ref USD/INR   │
 │   • sealed-box encrypt (X25519)   │            │  Served as static CDN JSON; device   │
 │   • store blob in R2, TTL 30 days │            │  fetches the full file → server never│
 │   • content-free FCM/APNs ping    │            │  learns which ISINs a user holds     │
 └───────────────▲──────────────────┘            └──────────────────────────────────────┘
                 │ auto-forward (user-created filter)
        User's Gmail / Outlook (unchanged, user keeps full control)
```

**Key property:** a full server breach yields only ciphertext blobs + random aliases. No PAN, no names, no holdings.

---

## 3. The Ingestion Layer — Solving "minimal setup + no passwords"

### 3.1 Email: the *Navras Relay Address* (recommended primary channel)

Each install generates an anonymous alias, e.g. `k7f3x9qp@in.navras.app`, bound only to the device's public key. The user's own mailbox **forwards** only matching financial/travel senders to it.

**Why forwarding beats "Sign in with Google" (Gmail API):**
- `gmail.readonly` / `gmail.metadata` are **restricted scopes**. Shipping them beyond 100 test users requires Google's annual **CASA security assessment** (third-party audited, recurring cost) — incompatible with a free app.
- OAuth read access = access to the *entire* mailbox, including OTP emails. Forwarding = user-defined, least-privilege, revocable in one click.
- IMAP + app password violates Axiom A2. Rejected.

**Onboarding flow (≈ 3 minutes):**
1. App shows the alias + a "Set up Gmail" button (opens Gmail web settings).
2. User adds the alias as a forwarding address → Gmail sends a verification email to the alias → relay encrypts it → app decrypts locally, extracts the code and shows it with a copy button.
3. User imports a **Navras-generated `mailFilters.xml`** (Gmail → Settings → Filters → Import) containing the curated sender allow-list with forward action. One file, ~150 senders (banks, card issuers, CAMS, KFintech, NSDL, CDSL, airlines, IRCTC, Google Play, Apple, OTT, utilities, insurers). If the import does not carry the forward action in a given Gmail build, fallback is a single manual filter with an `OR`-joined `from:` query that the app copies to clipboard.
4. Outlook/Yahoo: equivalent rule instructions.

**Backfill problem (forwarding only applies to new mail) — solutions:**
- **MF/Stocks:** trigger an on-demand CAS (CAMS/KFintech "mailback" and NSDL/CDSL CAS request) — it lands in the inbox, gets forwarded, portfolio is live in minutes.
- **Cards/bills:** next statement cycle (≤ 30 days), or user shares last statement PDF via the phone share sheet → Navras (parsed locally, never uploaded).
- **Travel/subscriptions:** user forwards existing confirmations manually, or share sheet.

### 3.2 Statement passwords (the only "secrets" we touch)
Indian statements use **derivable, low-sensitivity** passwords (PAN; PAN+DOB; first-4-of-name+DDMM; etc.). User enters PAN, DOB, name once → stored in Keychain/Keystore only → app derives per-issuer password patterns locally. These are not authentication credentials to any account.

### 3.3 SMS (Android only — iOS gives no third-party SMS access)
- Google Play restricts `READ_SMS`; the **"SMS-based money management"** exception exists but needs a Permissions Declaration Form approval. Ship v1 without SMS; add in Phase 2.
- **OTP firewall** (runs before anything is stored): only DLT sender IDs on the allow-list (e.g. `*-HDFCBK`); drop any message matching OTP/`one time`/`do not share`/`verification code`/4–8-digit standalone-code patterns; parse to a structured transaction; raw text discarded.

### 3.4 Other channels
- **Share sheet** (any PDF/image/email → Navras, parsed locally).
- **Device calendar & contacts** (read-only, for birthdays and events).
- **`.ics` upload** for family calendars.
- **Health Connect / HealthKit** (optional).
- **Account Aggregator (RBI AA framework)** — Phase 3 only. Becoming an FIU requires being a regulated entity; a free app must partner with a licensed FIU/TSP (Setu, Finvu, OneMoney, etc.). Doing so routes data through a third party → evaluate against Axiom A1 before adopting.

### 3.5 Subscriptions — the honest constraint
There is **no public API** to read a user's Google Play / App Store subscriptions. Source of truth = receipt emails (`googleplay-noreply@google.com`, Apple `no_reply@email.apple.com`, merchant emails) + card-statement line-item recurrence detection (same merchant, ~30/365-day period). Deep-link to the Play/App Store subscription page for cancellation.

---

## 4. Market Data (Nivesh revaluation, no advice)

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
Source(id, channel[email|sms|share|manual|calendar], sender, received_at, hash)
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
All tables live in SQLCipher. `Source.hash` dedupes re-forwarded emails.

---

## 6. Security & Compliance

- **Crypto:** libsodium — X25519 sealed boxes for relay; XChaCha20-Poly1305 for local blobs; DB key wrapped by Secure Enclave/StrongBox; biometric unlock; auto-lock.
- **Relay hardening:** relay holds only `{alias → public key}`; blobs deleted after device ACK or 30 days; no logging of subjects/bodies; content-free push.
- **Backup:** encrypted export to the user's own Google Drive `appDataFolder` / iCloud, with a user-held recovery phrase. Navras cannot restore without it (by design).
- **Alias rotation / kill switch:** one tap burns the alias; forwarding then bounces.
- **India DPDP Act 2023 + DPDP Rules 2025:** as server never processes personal data in plaintext, Navras's role as Data Fiduciary is minimised; still publish a notice, consent screen, grievance contact, and deletion flow.
- **Regulatory positioning:** information aggregation only → no SEBI IA/RA licence; no payments → no RBI PA licence; no AA → no NBFC-AA/FIU licence (until Phase 3).
- **Open-source the parser + crypto modules** — the strongest trust signal for a free privacy app.

---

## 7. Tech Stack

| Layer | Choice | Rationale |
|------|--------|-----------|
| App | **Flutter** (Dart) | One codebase iOS/Android, strong local-DB & background story |
| Local DB | Drift + SQLCipher | Typed queries, encrypted at rest |
| PDF | pdfium (`pdfrx`) | Handles password-protected statements on device |
| OCR | Google ML Kit / Apple Vision | On-device prescriptions & receipts |
| On-device LLM | Gemini Nano (AICore) / Apple Foundation Models | Unknown-template fallback, no cloud |
| Notifications | `flutter_local_notifications` + exact alarms | Meds & dues fire even offline |
| Relay | Cloudflare Email Routing + Workers + R2 + KV | Free tier covers early scale; no servers |
| Market cache | Cloudflare Cron Worker → R2 static JSON | ~₹0 |
| Push | FCM / APNs (content-free) | Wake-up only |

---

## 8. Phased Delivery

| Phase | Scope | Exit criterion |
|------|-------|----------------|
| **P0 — Foundations** (wks 1–3) | Vault, crypto, alias + relay, Gmail forwarding onboarding, parser framework | Forwarded email decrypts & renders on device; server holds only ciphertext |
| **P1 — MVP "Morning Screen"** (wks 4–9) | Dinacharya, Dhan (top 10 card issuers), Sadasyata, Yatra, Kutumb, Swasthya meds, Smriti notes | 20 beta users onboard in < 5 min; daily brief accurate |
| **P2 — Nivesh** (wks 10–14) | CAMS/KFin/NSDL/CDSL CAS parsers, AMFI/NSE revaluation, XIRR; Android SMS (post Play approval) | Portfolio matches CAS to the rupee |
| **P3 — Depth** | Widgets, Wear OS/watchOS, multi-device E2E sync, document-expiry vault, optional AA partner | Public release on Play Store / App Store |

**Parser coverage is the moat.** Each new bank/AMC/airline template is a small, testable unit; build a fixture corpus of redacted real emails and run it in CI.

---

## 9. Key Risks

| Risk | Mitigation |
|------|-----------|
| Issuers change statement layouts | Template versioning + on-device LLM fallback + user "report parse error" (sends nothing; logs template id only) |
| Gmail forwarding UX friction | Auto-captured verification code; filter XML import; video walkthrough |
| Play SMS policy rejection | SMS is additive, not core; email covers ~80% of signal |
| Relay domain marked as spam/forwarding abuse | SPF/DKIM aligned domain, low-volume per alias, sender allow-list |
| Lost phone = lost data | Encrypted user-owned backup + recovery phrase |
