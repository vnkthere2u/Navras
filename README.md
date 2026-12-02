# Navras

A private, local-first daily dashboard for personal life admin: card dues, bills, subscriptions, investments, travel, medicines, birthdays and notes, in one morning screen. It shows information only: no advice, no payments, no passwords, no SMS.

```
app/    Phone app (React + TypeScript PWA, wraps to Android/iOS with Capacitor)
relay/  Cloudflare Worker: private forwarding addresses, encrypted mail relay, public NAV mirror
docs/   Architecture blueprint
```

## Try it in 1 minute

```bash
cd app
npm install
npm run dev            # open the printed Network URL on your phone (same Wi-Fi)
```

Tap **Explore with sample data** and choose any 6-digit passcode. To install it as an app, use your phone browser's **Add to Home screen**.

To test with real emails before deploying the relay, open **All → Test lab**. You can run the built-in sample emails, or import your own `.eml`, statement/CAS `.pdf` or `.ics` files.

## Tests

```bash
cd app && npm test                 # parsing, OTP firewall, dedup, filters, XIRR, crypto
cd relay && npm test               # relay ↔ app crypto compatibility
# full end-to-end against a local relay:
cd relay && npx wrangler dev &     # then:
RELAY_URL=http://127.0.0.1:8787 npx vitest run
```

## Deploy the relay (Cloudflare, free tier)

1. Buy or choose a domain (e.g. `navras.app`) and add it to Cloudflare.
2. `cd relay && npx wrangler kv namespace create ALIASES`, then paste the id into `wrangler.toml`.
3. `npx wrangler r2 bucket create navras-blobs`
4. Set `MAIL_DOMAIN` in `wrangler.toml` (e.g. `in.navras.app`), then run `npx wrangler deploy`.
5. In Cloudflare: **Email → Email Routing** on the mail domain → **Catch-all → Send to Worker → navras-relay**.
6. In the app: **Settings → Relay server**, enter the worker URL and mail domain. Or build the app with `VITE_RELAY_URL=https://… npm run build`.

## Native Android / iOS builds

```bash
cd app
npm run build
npx cap add android        # needs Android Studio
npx cap add ios            # needs Xcode on a Mac
npx cap sync && npx cap open android
```

Native builds schedule reminders through the OS, so medicines, dues and birthdays fire even when the app is closed.

See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) for the security model, provider matrix and roadmap.
