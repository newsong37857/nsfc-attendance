const { createClient } = require('@supabase/supabase-js');
require('dotenv').config({ path: '../nsfc-crm/.env.local' });
const supabase = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY);

async function run() {
  const { data } = await supabase
    .from('events')
    .select('id, name, event_date')
    .order('event_date', { ascending: false })
    .limit(10);
  console.log("Current recent events:", data);
}
run();
