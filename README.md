# HCS Invoice Desk

A small Express app for the HCS invoice UI, backed by Neon Postgres. It stores invoice history, party details, and the reusable product catalog in the database. Existing invoices in this browser's local storage are imported automatically after the first successful connection; the original browser copy is left untouched.

## Run locally

1. Create a Neon project and copy its pooled or direct Postgres connection string.
2. Copy `.env.example` to `.env`; set `DATABASE_URL` and a long random `APP_API_KEY` value. Never put either value in browser JavaScript or commit `.env`.
3. Install dependencies with `npm install`.
4. Start the app with `npm start`, then open `http://localhost:3000`.
5. Enter the same `APP_API_KEY` in the app's connection dialog.

The server creates its tables and indexes on startup. The first access requires the database to be reachable. GitHub Pages serves only the static files and does not run `server.js`; deploy this Node app to Render, Railway, Fly.io, or another Node host, set `DATABASE_URL`, `APP_API_KEY`, and optionally `PORT`, then enter that public server URL in the app's **Server URL** field. Do not deploy `.env` or a Neon connection string to GitHub Pages.

## Features

- Invoices are saved to and loaded from Neon; invoice-number saves update the existing invoice.
- The Parties dashboard supports add, edit, and delete. Choosing a party fills its contact/address/DL-GST fields.
- The Products dashboard supports add, edit, and delete. Product search suggestions fill the invoice line's HSN, size, price, discount, and tax fields.
- Products used on invoice lines and parties used on invoices are upserted into the catalogs.
- Invoice JSON keeps a snapshot of party/item details, so later catalog edits do not rewrite past invoices.
- Access to `/api` requires the server-side `APP_API_KEY`. The key entered in the browser is stored in local storage for this origin, so a trusted browser remembers it after reopening the app. Clearing browser data or changing the app key requires reconnecting once again. This is a simple single-workspace access gate, not per-user accounts or role-based access control; only distribute it to trusted staff and use HTTPS when remotely deployed. Always open the app through the server URL, such as `http://localhost:3000`, because direct `file://` pages use separate browser storage.

## Local migration

On first successful connection, the app posts this browser's legacy `localStorage` invoices to the database. Import is idempotent by invoice number; if the same invoice number already exists remotely, the imported browser copy updates that invoice. The local data is not deleted. Repeat migration from another browser by clearing its `invoicesMigratedToCloud` session marker in local storage before connecting.

If the old app was opened directly as a file (`file://`) and the new app is opened at `http://localhost:3000`, the browser treats them as different storage origins. Automatic migration cannot see the old file's local storage. To transfer it, open the old invoice page in the same browser/profile, open Developer Tools (F12) → Console, run `copy(localStorage.getItem('invoices'))`, paste the copied text into a new file named `invoices.json`, and save it. In the new app, open **Invoices** → **Import old invoices** and select that JSON file. The import also creates the party and product catalog entries from those invoices. Do not share the exported file; it contains customer/invoice data.
