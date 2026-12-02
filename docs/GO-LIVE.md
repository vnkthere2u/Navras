# Making Navras live: your steps

> **Status: LIVE.** App at https://navras.org (also https://app.navras.org). Relay at https://relay.navras.org. Mail arrives at `<random>@navras.org`.
> To redeploy after code changes: `CLOUDFLARE_API_TOKEN=… NAVRAS_DOMAIN=navras.org node deploy/deploy.mjs`

Everything else is automated (`deploy/deploy.mjs`). You only need to do the things that need your identity, money or card. Total time is about 20 minutes.

## 1. Create a free Cloudflare account (3 min)
1. Go to **dash.cloudflare.com/sign-up** and sign up with your email.
2. Verify your email from the message Cloudflare sends.

## 2. Buy a new domain just for Navras (5 min, about ₹800–1,000 a year)
This domain receives the forwarded mail (e.g. `x7k2m9q4@navrasmail.com`).
**Use a brand-new domain**, not one you already use for email. Turning on Navras mail would stop your existing email on that domain.

1. In the Cloudflare dashboard, open **Domain Registration → Register Domains**.
2. Search for a name (e.g. `navrasmail.com`, `mynavras.in`) and buy it. Cloudflare charges cost price, with no markup.
3. Write the domain down exactly. You'll give it to Claude.

*(If you'd rather buy from GoDaddy or Hostinger: buy it there, then in Cloudflare click **Add a domain**, choose the Free plan, and replace the "nameservers" at GoDaddy with the two Cloudflare shows you. This takes up to a few hours to start working.)*

## 3. Turn on R2 storage (2 min, free up to 10 GB)
1. In the left menu click **R2 Object Storage**.
2. Click **Enable / Purchase R2** and add a card. Nothing is charged within the free tier, but Cloudflare requires a card on file.

## 4. Create an API token for Claude (5 min)
1. Top right: **profile icon → My Profile → API Tokens → Create Token**.
2. Next to **Create Custom Token**, click **Get started**.
3. Token name: `Navras deploy`.
4. Under **Permissions**, add these rows (use **+ Add more** for each):

| First box | Second box | Third box |
|---|---|---|
| Account | Workers Scripts | Edit |
| Account | Workers KV Storage | Edit |
| Account | Workers R2 Storage | Edit |
| Account | Cloudflare Pages | Edit |
| Account | Account Settings | Read |
| Zone | Email Routing Rules | Edit |
| Zone | Zone Settings | Edit |
| Zone | DNS | Edit |
| Zone | Zone | Read |

5. **Account Resources**: Include → your account.
6. **Zone Resources**: Include → Specific zone → your new domain.
7. Click **Continue to summary → Create Token**, then copy the long token it shows (it's shown only once).

## 5. Give the token to Claude safely
- Claude shows a secure form for `api.cloudflare.com`. Paste the token **into that form only**, never into the chat.
- Tell Claude your domain name in the chat.

Claude then runs the deployment and sends you two links: **the app** and **the relay**.

## 6. Use it (on your phone)
1. Open the app link in Chrome (Android) or Safari (iPhone).
2. **Add to Home screen**: Chrome menu ⋮ → *Add to Home screen* / *Install app*, or Safari Share → *Add to Home Screen*.
3. Open Navras from the home screen, create your passcode, then **+ → Add inbox** for each email account and follow the on-screen steps.
4. In **Settings → Statement passwords**, enter PAN, date of birth and name so locked statements can be opened.

## Optional, later
- **Play Store app:** Google Play developer account (one-time $25) plus a computer with Android Studio to build the native app (`npx cap add android`).
- **App Store app:** Apple Developer account ($99 a year) plus a Mac with Xcode.
- The web app from step 6 works fully without either.
