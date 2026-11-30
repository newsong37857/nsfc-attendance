const { createClient } = require('@supabase/supabase-js');
require('dotenv').config({ path: './.env.local' });

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
const supabase = createClient(supabaseUrl, supabaseAnonKey);

async function loadEvents() {
  console.log("Starting loadEvents...");
  const today = new Date().toLocaleDateString('en-CA', { timeZone: 'America/New_York' });
  console.log("Today:", today);

  const { data: events, error: eventsError } = await supabase
    .from('events')
    .select('*')
    .lte('event_date', today)
    .order('event_date', { ascending: false })
    .order('created_at', { ascending: false })
    .limit(30);

  console.log("Events count:", events?.length, "Error:", eventsError);

  const todayEvent = events?.find((e) => e.event_date === today);
  if (todayEvent) {
    console.log("Found todayEvent:", todayEvent.id);
    return;
  }

  const { data: existingToday, error: existingError } = await supabase
    .from('events')
    .select('*')
    .eq('event_date', today)
    .limit(1)
    .single();

  console.log("Existing today:", existingToday?.id, "Error:", existingError?.code);

  if (existingToday) {
    console.log("Returned existingToday:", existingToday.id);
    return;
  }

  const [y, m, d] = today.split('-').map(Number);
  const dayOfWeek = new Date(y, m - 1, d).getDay();
  const eventName = dayOfWeek === 0 ? 'Sunday Service' : 'Midweek Service';
  const eventType = dayOfWeek === 0 ? 'sunday_service' : 'midweek';

  console.log("Attempting to insert new event...");
  const { data: newEvent, error: insertError } = await supabase
    .from('events')
    .insert({
      name: eventName,
      event_type: eventType,
      event_date: today,
      start_time: dayOfWeek === 0 ? '10:00' : '19:00',
    })
    .select()
    .single();

  if (newEvent) {
    console.log("Inserted newEvent:", newEvent.id);
  } else {
    console.error("Failed to auto-create today's event:", insertError.code);
    if (events && events.length > 0) {
      console.log("Fallback to events[0]:", events[0].id);
    } else {
      console.log("Fallback to loading=false (no events)");
    }
  }
}

loadEvents();
