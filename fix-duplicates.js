const { createClient } = require('@supabase/supabase-js');
require('dotenv').config({ path: '../nsfc-crm/.env.local' });

const supabase = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY);

async function run() {
  console.log("Fetching recent events...");
  const oneHourAgo = new Date(Date.now() - 60 * 60 * 1000).toISOString();
  
  const { data, error } = await supabase
    .from('events')
    .select('*')
    .gte('created_at', oneHourAgo)
    .order('created_at', { ascending: false });
    
  console.log("Found recent events:", data?.length, "Error:", error);
  
  if (data && data.length > 0) {
    console.log("Deleting them to restore the database state...");
    const idsToDelete = data.map(e => e.id);
    const { error: deleteError } = await supabase
      .from('events')
      .delete()
      .in('id', idsToDelete);
      
    console.log("Delete error:", deleteError);
  }
}
run();
