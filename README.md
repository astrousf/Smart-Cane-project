# Smart Cane — IoT assistive technology project

A complete, dependency-free website for the Smart Cane ESP32 prototype, including real telemetry, a clearly separated simulation mode, distance history, sensor diagnostics, hardware commands, notifications, authenticated dashboard and a prepared Raspberry Pi camera section.

## Quick start (Windows)

1. Extract the ZIP. Open PowerShell inside the Smart-Cane-project folder.
2. Install Node.js 22 LTS if needed, then run:
   ```powershell
   npm run dev
   ```
3. Visit http://localhost:3000 and select Demo mode to preview the dashboard without a database. Live mode requires the configuration below. Run `npm test` and `npm run build` for local checks.

## GitHub and Vercel

1. Open https://github.com/astrousf/Smart-Cane-project.
2. Upload the **contents** of the extracted Smart-Cane-project folder to the repository root: package.json, vercel.json, api/, lib/, public/, src/, supabase/, tests/, examples/, README.md, .env.example and .gitignore. Do not upload the ZIP itself, dist/, .env, or secrets. Existing ESP32 firmware can remain separate, but remove any real Wi-Fi credentials from the public repository and rotate exposed passwords.
3. If Git is installed, you can clone the repository locally, copy the files into it, then commit and push. Check that package.json and vercel.json are at the root.
4. Open the Vercel project linked to this GitHub repository. In Settings > Build and Deployment set Framework Preset to Other, root directory to repository root, build command to npm run build, output directory to dist, Node.js version 22.x. vercel.json already declares the build and output directory.
5. Add the environment variables below (Production; also Preview if testing). Redeploy the latest commit. Your homepage should be https://smart-cane-project-pi.vercel.app/ and API https://smart-cane-project-pi.vercel.app/api/telemetry. If these return 404 verify the production deployment, domain assignment, and Git root directory.

## Supabase setup

1. Create a Supabase project at https://supabase.com/dashboard.
2. Open SQL Editor > New query; paste and run the full supabase/schema.sql file.
3. Open Authentication > Users > Add user. Create an account for the dashboard administrator, confirm the user, and copy its User ID (UUID). Do not use device credentials as dashboard credentials. Disable public signup if not needed.
4. Under Project Settings / API Keys, obtain the project URL, legacy anon JWT key, and legacy service_role JWT key. This code intentionally uses the legacy JWT keys. Never reveal the service_role key publicly. The telemetry table has RLS enabled and browser roles have no table access.

## Vercel environment variables

| Name | Value |
|---|---|
| SUPABASE_URL | https://YOUR_PROJECT.supabase.co |
| SUPABASE_ANON_KEY | legacy anon key |
| SUPABASE_SERVICE_ROLE_KEY | legacy service_role key (server only) |
| DEVICE_API_KEY | random secret (server & local ESP32 only) |
| DEVICE_ID | smart-cane-01 |
| DASHBOARD_USER_IDS | Supabase Auth user UUID(s), comma-separated |

Generate the device secret locally:

```powershell
node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"
```

For local real telemetry, copy .env.example to .env and fill values, then restart npm run dev. Do not commit .env. Vercel needs its own environment variables and a new deployment.

## Connect the ESP32

The existing Arduino firmware is compatible with the API payload. Set the local sketch's API_URL to https://smart-cane-project-pi.vercel.app/api/telemetry and API_KEY to the same DEVICE_API_KEY environment value. DEVICE_ID stays smart-cane-01. Configure your Wi-Fi credentials locally and the actual trusted HTTPS root CA for the deployed website's certificate chain; do not disable certificate verification. Upload the sketch. Open Serial Monitor at 115200 baud and expect [Website] DATA SENT: 200 once configuration and connectivity succeed. Dashboard motor/buzzer flags are commands, not proof of physical operation.

## API tests

Run from the extracted project folder. Use a test/preview database when sending the sample (a POST with device credentials is deliberately treated as live provenance, including a manual test).

```powershell
$base = 'https://smart-cane-project-pi.vercel.app'
curl.exe -i "$base/api/telemetry"
$key = Read-Host 'Device API key'
curl.exe -i -X POST "$base/api/telemetry" -H "Authorization: Bearer $key" -H "Content-Type: application/json" --data-binary "@examples/telemetry.json"
```

Expected unauthenticated GET: 401. Successful POST: 200 with stored row ID and received_at.
For authenticated GET: use the Supabase dashboard email and password:

```powershell
$cred = Get-Credential -Message 'Dashboard email and password'
$login = @{email=$cred.UserName;password=$cred.GetNetworkCredential().Password} | ConvertTo-Json
$session = Invoke-RestMethod -Method Post -Uri "$base/api/session" -ContentType 'application/json' -Body $login
Invoke-RestMethod -Uri "$base/api/telemetry?limit=10" -Headers @{Authorization="Bearer $($session.access_token)"}
```

The GET route checks a Supabase Auth bearer token and an allowlist of approved users, and returns latest, history, source, status and age_ms. 401 means unauthorized, 403 means not allowlisted, 422 means invalid telemetry, 503 means backend configuration/storage unavailable. Demo data never enters the live database. Null sensor values are displayed as unavailable; no echo does not imply absence of hazards.

## Dashboard

- Overview: nearest obstacle, connection status, ultrasonic history, live alerts and hardware statuses.
- Sensors: three ultrasonic readings, acceleration, tilt, water sensor, buzzers and vibration commands.
- Activity & alerts: current warnings and persisted telemetry history (not a separate notification event database).
- Camera: optional HTTPS JPEG snapshot or MJPEG source. Keep the camera private; use an authorized, accessible HTTPS URL. The browser requests camera images directly, and the source must be accessible from the viewing device. No Raspberry Pi camera or object detection service is included; detection remains explicitly marked Planned.
- Settings: wiring, account and API endpoint.

The dashboard polls every three seconds and marks last received readings older than 15 seconds offline. Auth uses a short-lived Supabase access token kept in browser session storage; users sign in again when it expires; sign out clears local session storage. For a production service, consider server-side cookie sessions, revocation, rate limits and database retention. With one POST per second the database will accumulate about 86,400 records/day, so configure a retention policy, monitor quotas, and consider a slower interval after presentation. No credentials are embedded in the repository.

Twelve local tests exercise validation, authentication, failure and empty/offline behavior with mocked Supabase calls. Live database and Vercel deployment require your own configuration and are not verified by those tests. This student prototype is not a certified mobility aid; retain independent local cane alerts and standard mobility practices.

References: https://vercel.com/docs/functions/runtimes/node-js · https://vercel.com/docs/project-configuration/vercel-json · https://supabase.com/docs/guides/auth/users
