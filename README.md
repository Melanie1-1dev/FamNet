# FamNest2

Family management app: React 19 + Vite + Tailwind CSS 3. The UI remains usable browser-only. The appointment notification API is a separate Node service with a development memory repository and a PostgreSQL repository for deployment.

## Run

```
npm install
npm run dev
```

## Static hosting preview

The frontend can be deployed to Vercel as a Vite single-page app. The root `vercel.json` keeps routes such as `/login` and `/reports/monthly` working when opened directly. Use:

- Build command: `npm run build`
- Output directory: `dist`
- Environment variables: `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`, and `VITE_GOOGLE_CLIENT_ID` (only public client values)

After deployment, add the deployed origin to the Google OAuth client's authorized JavaScript origins and to Supabase Auth's allowed site/redirect URLs. Do not add a Supabase secret/service-role key or database connection string to Vercel's `VITE_` variables.

This deployment is currently suitable only for a private preview. Before real families use it, move all family records to Supabase with role-based RLS and invite/join flows, and secure or retire the unauthenticated appointments API. Today most user and family data lives in each browser's localStorage, so hosting alone will not sync it to another person's device. Do not enter sensitive real family data until those items are complete.

With `VITE_SHARED_FAMILY_DATA=true`, calendar appointments are saved as shared `FamilyEvent` records in Supabase and the browser no longer calls the standalone Node appointments endpoint. Appointment email delivery is not yet available in this mode. Keep the Node service off the public internet until it has authentication and family authorization, or retire it after local appointment parity is confirmed.

Appointment API development (no PostgreSQL or Resend credentials required): in a second terminal run `npm run api:dev`. It defaults to an in-memory repository and logs appointment email intent through a mock provider. A mock result explicitly reports `delivered: false`; it never sends or claims a real email. The memory repository resets when the API process stops. Appointments still save to the browser calendar if the API is not running.

## Appointment API and deployment setup

1. Install the optional Node PostgreSQL driver with `npm install pg` (the driver is only needed for database mode).
2. For local PostgreSQL on Windows, open pgAdmin, connect to your local PostgreSQL 18 server, right-click **Databases → Create → Database**, and name it `famnest2`. The password is the one set for the local `postgres` administrator during PostgreSQL setup. Alternatively, create it in PowerShell with `& 'C:\Program Files\PostgreSQL\18\bin\psql.exe' -h localhost -U postgres -d postgres -W -c 'CREATE DATABASE famnest2;'`.
3. Apply the schema from the project root. In pgAdmin, select `famnest2`, open **Query Tool**, and run `supabase/migrations/20261015000000_appointments.sql`. Or use PowerShell: `& 'C:\Program Files\PostgreSQL\18\bin\psql.exe' -h localhost -U postgres -d famnest2 -W -v ON_ERROR_STOP=1 -f supabase/migrations/20261015000000_appointments.sql`. The migration is plain PostgreSQL and does not require Supabase.
4. Set server environment values `APP_DATA_MODE=postgres` and `DATABASE_URL=postgresql://postgres:YOUR_URL_ENCODED_PASSWORD@localhost:5432/famnest2`. If the password has URL-special characters, URL-encode it. Keep this connection string in the ignored local `.env` file only; never commit it. Local PostgreSQL does not need `PGSSLMODE=require`.
5. To enable actual email, verify a sender domain in Resend, create an API key, and set server-only `EMAIL_PROVIDER=resend`, `RESEND_API_KEY`, and `RESEND_FROM_EMAIL`. Never add these as `VITE_` variables or commit them. Without all Resend values, production startup fails closed.
6. Before deployment set `NODE_ENV=production`, `APP_DATA_MODE=postgres`, `DATABASE_URL`, `EMAIL_PROVIDER=resend`, Resend credentials, and `APP_ORIGIN` to the deployed frontend origin. Deploy the API process and frontend; proxy `/api` to the API host or configure an equivalent same-origin gateway. Production refuses the memory repository and mock email provider.

`.env.example` documents the development defaults and later server settings. The existing browser app still uses localStorage for its other family data; this API currently owns appointment records and notification requests only. Add authentication and family-level authorization before exposing appointment API routes to untrusted clients.

## Google sign-in

Set `VITE_GOOGLE_CLIENT_ID` in `.env` to a Google OAuth 2.0 Web client ID, then restart Vite. Add each deployed site origin (and your local development origin) to the client's authorized JavaScript origins in Google Cloud Console. Google sign-in creates or signs into a local account in the current browser; this app has no backend, so accounts and data do not sync across devices.

## How data works

- All data (users, families, tasks, finances, ...) is stored in the browser's `localStorage`, via `src/api/db.js`.
- Data is per browser and per device. Clearing site data erases it. It is not synced between devices.
- The first account created on a browser is the admin. A new family is created with demo data on first sign-in (Settings has a reset option).
- Passwords are hashed (SHA-256) but this is a local demo-grade store, not a secure server. Do not use real sensitive passwords.
- Password reset is done on the same device (no email is sent).
- Document uploads are stored in the browser as data URLs (maximum 2 MB each).

## Structure

- `src/api/db.js` - local data layer (entities, auth, file storage)
- `src/lib/pages/` - all pages (finance pages in `finance/`)
- `src/Components/` - layout, shared components, `ui/` (shadcn-style primitives)
- `src/lib/FamilyContext.jsx` - loads/creates the family and seeds demo data
- `src/lib/useFamilyData.jsx` - loads all family entities
