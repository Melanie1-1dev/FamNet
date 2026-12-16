import pg from "pg";
import { createClient } from "@supabase/supabase-js";

const { Pool } = pg;
const apply = process.argv.includes("--apply");
const timezone = process.env.APPOINTMENTS_TIME_ZONE || "Africa/Cairo";

for (const key of ["DATABASE_URL", "VITE_SUPABASE_URL", "SUPABASE_SERVICE_ROLE_KEY"]) {
  if (!process.env[key]) throw new Error(`${key} is required. Keep Supabase service credentials in the ignored local .env file; never use a VITE_ variable for a secret.`);
}

const pool = new Pool({ connectionString: process.env.DATABASE_URL });
const supabase = createClient(process.env.VITE_SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY, {
  auth: { persistSession: false, autoRefreshToken: false },
});

function dateAndTimeInZone(value) {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: timezone,
    year: "numeric", month: "2-digit", day: "2-digit",
    hour: "2-digit", minute: "2-digit", hourCycle: "h23",
  }).formatToParts(new Date(value));
  const fields = Object.fromEntries(parts.map(({ type, value: part }) => [type, part]));
  return { date: `${fields.year}-${fields.month}-${fields.day}`, time: `${fields.hour}:${fields.minute}` };
}

async function chunks(items, size, callback) {
  for (let start = 0; start < items.length; start += size) await callback(items.slice(start, start + size));
}

try {
  const { rows } = await pool.query(`
    SELECT id, family_id, title, description, scheduled_at, recipient_email, created_by, email_status, created_at
    FROM appointments ORDER BY created_at, id
  `);
  const familyIds = [...new Set(rows.map((row) => row.family_id).filter(Boolean))];
  const families = new Map();
  await chunks(familyIds, 100, async (ids) => {
    const { data, error } = await supabase.from("families").select("id,created_by").in("id", ids);
    if (error) throw error;
    for (const family of data || []) families.set(family.id, family);
  });

  const unmatched = rows.filter((row) => !families.has(row.family_id));
  console.log(`Found ${rows.length} legacy appointment(s); ${rows.length - unmatched.length} map to an existing Supabase family; ${unmatched.length} have no matching family.`);
  if (unmatched.length) {
    console.error("No changes made. Create/join the matching family first or resolve these source family IDs:", [...new Set(unmatched.map((row) => row.family_id))].join(", "));
    process.exitCode = 2;
  } else if (!apply) {
    console.log("Dry run only: Supabase was not changed. Review the mapping, then rerun with --apply to copy the appointments.");
  } else if (rows.length) {
    let inserted = 0;
    await chunks(rows, 100, async (batch) => {
      const records = batch.map((row) => {
        const family = families.get(row.family_id);
        const { date, time } = dateAndTimeInZone(row.scheduled_at);
        return {
          id: row.id,
          family_id: row.family_id,
          entity_type: "FamilyEvent",
          created_by: family.created_by,
          data: {
            id: row.id,
            family_id: row.family_id,
            title: row.title,
            description: row.description,
            date,
            time,
            recipient_email: row.recipient_email,
            type: "appointment",
            legacy_appointment: true,
            legacy_email_status: row.email_status,
            created_date: row.created_at?.toISOString?.() || row.created_at,
          },
        };
      });
      const { error } = await supabase.from("family_records").upsert(records, { onConflict: "id", ignoreDuplicates: true });
      if (error) throw error;
      inserted += batch.length;
    });
    console.log(`Copied ${inserted} appointment row(s). Source PostgreSQL rows were preserved. Re-running is safe and will not overwrite existing family events.`);
  } else {
    console.log("No legacy appointments to copy.");
  }
} finally {
  await pool.end();
}
