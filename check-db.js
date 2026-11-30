const { createClient } = require('@supabase/supabase-js');
require('dotenv').config({ path: '../nsfc-crm/.env.local' });

const supabase = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY);

async function run() {
  const { data, error } = await supabase
    .from('events')
    .select('*')
    .order('event_date', { ascending: false })
    .limit(5);
  console.log("Latest events:", data?.map(e => e.event_date));
}
run();
