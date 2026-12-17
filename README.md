# Toolzify Business OS

Private, admin-only ERP for Toolzify PK. Runs entirely on the Cloudflare free tier:
Pages (site), Pages Functions (API), D1 (database), Access (login).

## What's in Release 1

- Setup: business and personal money accounts, expense and income categories, opening balances on the go-live date (1 Jan 2027), business settings.
- Customers (IDs continue from SH203), products, sales with full or partial payments, digital receipts (PNG, print, WhatsApp).
- Subscriptions and the renewal board (overdue, today, 3 days, 7 days). Nothing is ever marked renewed or paid automatically.
- Money: transfers and exchanges (with charges), expenses (personal ones can be tagged with a fund), other income, owner withdrawals and owner capital.
- Own email + password login with lockout and secure sessions.
- Every change is in the activity log. Nothing is deleted; mistakes are voided with a reversing entry.
- Nightly encrypted database backup.

## How the books work

Every money movement is a balanced double-entry journal entry, kept in two books: **business** and **personal**.
They are only connected by an owner withdrawal (business → personal) or owner capital (personal → business).
A sale creates a receivable; a payment turns it into money. A transfer moves money between your own accounts and is never income or expense.
Amounts are stored as whole paisa/cents. USD lines also store their PKR value at the rate you entered.

## One-time setup (Cloudflare + GitHub)

1. **API token.** Cloudflare dashboard → My Profile → API Tokens → Create Token → Custom token with
   *Account · Cloudflare Pages · Edit* and *Account · D1 · Edit*. Copy it.
2. **GitHub secrets.** In this repo: Settings → Secrets and variables → Actions → New repository secret:
   - `CLOUDFLARE_API_TOKEN`: the token from step 1
   - `CLOUDFLARE_ACCOUNT_ID`: from the Cloudflare dashboard (Account home → Account ID)
   - `BACKUP_PASSPHRASE`: a long password you keep safe. Backups cannot be opened without it.
3. **First deploy.** Actions → Deploy → Run workflow. It creates the `toolzify-erp` D1 database and Pages project, sets up the tables, and publishes the site.
4. **Domain.** Workers & Pages → toolzify-erp → Custom domains → add `erp.toolzify.co`.
5. **Login.** Add a repository secret `SETUP_CODE` (at least 12 characters, keep it private) and run Deploy.
   Open erp.toolzify.co: the first screen asks for the setup code, the owner email and a new password.
   The same screen resets a forgotten password later.
6. **Account passwords (Inventory).** Add a repository secret `CREDENTIALS_KEY` (40+ random characters) and run Deploy.
   Stored account passwords are encrypted with AES-256-GCM using this key; the database and backups only ever hold
   ciphertext. Keep a copy in your password manager: if the key is lost or changed, saved passwords can't be read.

Security: passwords are stored as PBKDF2-SHA256 hashes; 5 wrong tries lock that email for 15 minutes;
sessions are random tokens (only their hash is stored) in an HttpOnly, Secure, SameSite=Strict cookie for 7 days;
writes from other sites are refused. Cloudflare Access can still be added in front as an extra layer by setting
`ACCESS_TEAM_DOMAIN` and `ACCESS_AUD` in wrangler.toml.

## Restoring a backup

Download the artifact from Actions → Nightly backup, then:

```sh
gpg -d toolzify-erp-YYYY-MM-DD.sql.gz.gpg | gunzip > restore.sql
npx wrangler d1 execute toolzify-erp --remote --file restore.sql   # into an EMPTY database
```

D1 Time Travel can also roll the live database back to any minute in the last 7 days.

## Local development

```sh
npm install
echo "DEV_USER=toolzifypk@gmail.com" > .dev.vars   # local only, never in production
npm run db:migrate:local
npm run build && npx wrangler pages dev dist      # http://localhost:8788
npm test
```
