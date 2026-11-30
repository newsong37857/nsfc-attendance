const { createClient } = require('@supabase/supabase-js');
require('dotenv').config({ path: '../nsfc-crm/.env.local' });
const supabase = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY);

async function run() {
  const { data } = await supabase
    .from('events')
    .select('id, name, event_date, event_type')
    .gte('event_date', '2026-05-01')
    .lte('event_date', '2026-06-30')
    .order('event_date', { ascending: true });
  console.log("May/June events:", data);
}
run();
