const { createClient } = require('@supabase/supabase-js');
require('dotenv').config({ path: './.env.local' });
const supabase = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY);
async function run() {
  const { data, error } = await supabase.from('events').insert({
    name: 'Test Event',
    event_type: 'midweek',
    event_date: '2026-05-16',
    start_time: '19:00'
  }).select().single();
  console.log("Error:", error);
  console.log("Data:", data);
}
run();
