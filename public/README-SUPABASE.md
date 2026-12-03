# Kala Art Space Kakkur — Supabase-connected build

## Included
- Existing website files and visual design
- Supabase Auth sign-in for the configured administrator
- Supabase-backed students, categories and monthly fee records
- Existing CSV/Excel import helpers
- Backup export and Supabase restore support

## Configuration
The Supabase Project URL and publishable key are configured in `supabase-bridge.js`.
Only the publishable key is included. Never add a Supabase secret/service-role key to browser code.

The bridge authorizes the administrator UID:
`56658920-0678-48ad-a65c-63d474735c43`

The Supabase RLS policies must match this UID for `categories`, `students`, and `monthly_fees`.
The expected tables/columns are the ones created and populated by the SQL migration supplied in this project conversation.

## Local test
1. Extract this ZIP.
2. Serve the folder through a local web server (for example VS Code Live Server).
3. Open the local URL.
4. Sign in using the administrator email and password created in Supabase Authentication.
5. Confirm the dashboard loads 64 students.
6. Test a student update and a fee update only after verifying the displayed data.

Do not test by creating or deleting real records until you have confirmed the existing records display correctly.

## Netlify deployment
1. Replace the deployed site files with the contents of this folder in the GitHub repository.
2. Commit and push to the branch connected to Netlify.
3. Wait for the Netlify deploy to finish.
4. Test sign-in and shared data from a second computer.

## Important notes
- This is a first integration build and has not been authenticated against your live Supabase project from this environment.
- `index.html` loads Supabase JS from jsDelivr, so visitors need network access to that CDN.
- The admin UID is intentionally fixed to the Auth user shown in your Supabase screenshot. If you create a different admin user, update both this value and the RLS policies.
- The imported database is already populated. Do not run the migration SQL again unless intentionally restoring/upserting a backup.
