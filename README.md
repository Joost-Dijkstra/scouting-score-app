# Scouting Score App

Mobielvriendelijke webapp voor scouting-spellen met teams, tijdscores, klassementen, per-spel-overzichten, PDF-export en gedeelde online opslag via Supabase.

## Bestanden

- `index.html`
- `style.css`
- `app.js`
- `config.js`
- `supabase-setup.sql`
- `config.example.js`

## Lokaal starten

Open `index.html` in een browser.

## Supabase instellen

1. Kopieer `config.example.js` naar `config.local.js`.
2. Vul in `config.local.js` je eigen:
   - `supabaseUrl`
   - `supabaseAnonKey`
3. Voer `supabase-setup.sql` uit in de SQL editor van Supabase.
4. Zet in Supabase Authentication:
   - `Enable email provider` aan
   - `Confirm email` uit

`config.local.js` staat in `.gitignore` en hoort niet in een publieke repo.

## GitHub Pages

De repo bevat een automatische GitHub Pages workflow. Na pushen naar `main` wordt de site gepubliceerd via GitHub Actions.
