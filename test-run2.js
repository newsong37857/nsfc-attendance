const { createClient } = require('@supabase/supabase-js');
require('dotenv').config({ path: './.env.local' });

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
const supabase = createClient(supabaseUrl, supabaseAnonKey);

async function loadPeople() {
  console.log("Starting loadPeople...");
  const { data, error } = await supabase
    .from('people')
    .select('id, first_name, last_name, email, phone, membership_status, created_at')
    .is('deleted_at', null)
    .neq('membership_status', 'inactive')
    .order('last_name')
    .order('first_name');

  console.log("People count:", data?.length, "Error:", error);
}

async function loadAttendance() {
  console.log("Starting loadAttendance...");
  const { data, error } = await supabase
    .from('attendance')
    .select('id, person_id')
    .eq('event_id', '70eaf209-d9fe-4e47-9c01-32a44a2af606');

  console.log("Attendance count:", data?.length, "Error:", error);
}

loadPeople().then(() => loadAttendance());
