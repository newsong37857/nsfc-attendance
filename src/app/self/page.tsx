'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { apiGet, apiSend } from '@/lib/api'
import type { Person, Event } from '@/lib/supabase'
import type { ContactPrompt } from '@/lib/contact-prompt'
import ContactPromptSheet from '@/components/ContactPromptSheet'

/** The welcome screen clears itself, ready for the next person in line. */
const CONFIRM_MS = 6000

export default function SelfCheckIn() {
  const [currentEvent, setCurrentEvent] = useState<Event | null>(null)
  const [search, setSearch] = useState('')
  const [filtered, setFiltered] = useState<Person[]>([])
  const [loading, setLoading] = useState(true)
  const [checkedIn, setCheckedIn] = useState<Set<string>>(new Set())
  const [checking, setChecking] = useState<string | null>(null)
  const [confirmed, setConfirmed] = useState<{ firstName: string; already: boolean } | null>(null)
  const [loadError, setLoadError] = useState(false)
  const [searchState, setSearchState] = useState<'searching' | 'done' | 'failed'>('done')
  const [checkInFailed, setCheckInFailed] = useState<string | null>(null)
  const input = useRef<HTMLInputElement>(null)
  const [contactAsk, setContactAsk] = useState<{
    personId: string
    firstName: string
    prompt: ContactPrompt
  } | null>(null)
  const closeContactAsk = useCallback(() => setContactAsk(null), [])

  useEffect(() => {
    if (!confirmed) return
    const timer = setTimeout(() => setConfirmed(null), CONFIRM_MS)
    return () => clearTimeout(timer)
  }, [confirmed])

  // Names are looked up on the server as the person types (2+ letters), so the
  // directory never has to be downloaded to this device.
  useEffect(() => {
    const q = search.trim()
    if (q.length < 2) return
    let cancelled = false
    const timer = setTimeout(async () => {
      try {
        const { people } = await apiGet<{ people: Person[] }>(
          `/api/people?q=${encodeURIComponent(q)}`
        )
        if (cancelled) return
        setFiltered(people)
        setSearchState('done')
      } catch (err) {
        console.error('Search failed:', err)
        if (!cancelled) setSearchState('failed')
      }
    }, 200)
    return () => {
      cancelled = true
      clearTimeout(timer)
    }
  }, [search])

  const changeSearch = (value: string) => {
    setSearch(value)
    setCheckInFailed(null)
    setSearchState('searching')
    if (value.trim().length < 2) setFiltered([])
  }

  const loadData = async () => {
    try {
      // Today's event (in the church's time zone)
      const { events } = await apiGet<{ events: Event[] }>('/api/events?scope=today')
      const event = events[0] ?? null
      setCurrentEvent(event)

      if (event) {
        const { personIds } = await apiGet<{ personIds: string[] }>(
          `/api/attendance?eventId=${event.id}`
        )
        setCheckedIn(new Set(personIds))
      }
    } catch (err) {
      console.error('Failed to load check-in:', err)
      setLoadError(true)
    }
    setLoading(false)
  }

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- state is set after the fetch
    loadData()
  }, [])

  const handleCheckIn = async (person: Person) => {
    if (!currentEvent || checking) return
    setCheckInFailed(null)
    input.current?.blur() // puts the on-screen keyboard away

    if (checkedIn.has(person.id)) {
      changeSearch('')
      setConfirmed({ firstName: person.first_name, already: true })
      return
    }

    setChecking(person.id)
    try {
      const { alreadyCheckedIn, contactPrompt } = await apiSend<{
        alreadyCheckedIn: boolean
        contactPrompt: ContactPrompt | null
      }>('/api/attendance', 'POST', { eventId: currentEvent.id, personId: person.id, self: true })
      setCheckedIn((prev) => new Set(prev).add(person.id))
      changeSearch('')
      if (contactPrompt && !alreadyCheckedIn) {
        // The prompt's own "Welcome" header stands in for the toast.
        setContactAsk({ personId: person.id, firstName: person.first_name, prompt: contactPrompt })
        setChecking(null)
        return
      }
      setConfirmed({ firstName: person.first_name, already: alreadyCheckedIn })
    } catch (err) {
      console.error('Check-in failed:', err)
      setCheckInFailed(person.first_name)
    }
    setChecking(null)
  }

  if (loading) {
    return (
      <div className="min-h-screen bg-[#fffff0] flex items-center justify-center">
        <div className="text-center">
          <div className="w-12 h-12 border-4 border-[#3a9ca1] border-t-transparent rounded-full animate-spin mx-auto mb-4" />
          <p className="text-[#1f6d73] font-medium">Loading…</p>
        </div>
      </div>
    )
  }

  if (loadError) {
    return (
      <main className="min-h-screen bg-[#fffff0] flex flex-col items-center justify-center gap-6 p-6 text-center">
        <div>
          <h1 className="text-3xl font-bold text-[#10454f]">Check-in didn&apos;t load</h1>
          <p className="mt-2 text-xl text-[#1f6d73]">Please try again, or see a greeter.</p>
        </div>
        <button
          onClick={() => {
            setLoadError(false)
            setLoading(true)
            loadData()
          }}
          className="checkin-focus min-h-16 rounded-2xl bg-[#1f6d73] px-10 text-xl font-semibold text-white"
        >
          Try again
        </button>
      </main>
    )
  }

  if (!currentEvent) {
    return (
      <div className="min-h-screen bg-[#fffff0] flex items-center justify-center p-6">
        <div className="text-center max-w-sm">
          <div className="w-16 h-16 bg-[#10454f]/10 rounded-full flex items-center justify-center mx-auto mb-4">
            <svg className="w-8 h-8 text-[#10454f]" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M8 7V3m8 4V3m-9 8h10M5 21h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v12a2 2 0 002 2z" />
            </svg>
          </div>
          <h1 className="text-3xl font-bold text-[#10454f] mb-2">No service today</h1>
          <p className="text-xl text-[#1f6d73]">Check-in opens on service days.</p>
        </div>
      </div>
    )
  }

  const eventDate = new Date(currentEvent.event_date + 'T12:00:00')

  const query = search.trim()

  return (
    <main className="min-h-screen bg-[#fffff0] text-[#10454f] flex flex-col">
      <header className="bg-[#10454f] text-white px-5 pt-[max(1.5rem,env(safe-area-inset-top))] pb-6">
        <div className="mx-auto max-w-2xl">
          <h1 className="text-3xl sm:text-4xl font-bold">Welcome to New Song!</h1>
          <p className="mt-1 text-lg sm:text-xl text-[#c5e6e4]">
            {currentEvent.name},{' '}
            {eventDate.toLocaleDateString('en-US', {
              weekday: 'long',
              month: 'long',
              day: 'numeric',
            })}
          </p>
        </div>
      </header>

      <div className="w-full max-w-2xl mx-auto px-5 py-6">
        <label htmlFor="self-name" className="block text-2xl font-bold">
          Type your name to check in
        </label>
        <div className="mt-3 flex items-center rounded-2xl border-[3px] border-[#1f6d73] bg-white focus-within:outline-4 focus-within:outline-[#3a9ca1]">
          <input
            ref={input}
            id="self-name"
            type="text"
            placeholder="First or last name"
            value={search}
            onChange={(e) => changeSearch(e.target.value)}
            className="min-w-0 flex-1 min-h-[72px] px-5 text-2xl placeholder-[#5b7a78] bg-transparent focus:outline-none"
            autoFocus
            autoComplete="off"
            autoCorrect="off"
            spellCheck={false}
          />
          {search && (
            <button
              onClick={() => {
                changeSearch('')
                input.current?.focus()
              }}
              className="checkin-focus min-h-[72px] rounded-xl px-5 text-xl font-semibold text-[#1f6d73]"
            >
              Clear
            </button>
          )}
        </div>

        {checkInFailed && (
          <p role="alert" className="mt-4 rounded-2xl bg-[#9b1c1c] px-5 py-4 text-xl font-semibold text-white">
            {checkInFailed}, you&apos;re not checked in yet. Please tap your name again, or see a greeter.
          </p>
        )}

        <ul className="mt-5 space-y-3">
          {filtered.map((person) => {
            const isChecked = checkedIn.has(person.id)
            return (
              <li key={person.id}>
                <button
                  onClick={() => handleCheckIn(person)}
                  disabled={checking === person.id}
                  className={`checkin-focus w-full min-h-[88px] flex items-center gap-4 px-5 py-3 rounded-2xl border-2 text-left ${
                    isChecked ? 'bg-[#dcefee] border-[#1f6d73]' : 'bg-white border-[#cfe3e1] active:bg-[#e8f2f1]'
                  }`}
                >
                  <span className="flex-1 min-w-0 break-words text-2xl font-semibold leading-tight">
                    {person.first_name} {person.last_name}
                  </span>
                  <span
                    className={`shrink-0 text-xl font-semibold ${
                      isChecked ? '' : 'rounded-xl bg-[#1f6d73] px-5 py-3 text-white'
                    }`}
                  >
                    {isChecked ? 'Checked in' : checking === person.id ? 'Wait…' : 'Check in'}
                  </span>
                </button>
              </li>
            )
          })}
        </ul>

        <div role="status" className="mt-6 text-xl">
          {searchState === 'failed' && query.length >= 2 ? (
            <p className="font-semibold text-[#9b1c1c]">The search isn&apos;t working just now. Please see a greeter.</p>
          ) : query.length >= 2 && searchState === 'done' && filtered.length === 0 ? (
            <p>
              <span className="font-bold">We couldn&apos;t find &ldquo;{query}&rdquo;.</span> Try just your last name. If
              it&apos;s your first time here, a greeter will be glad to add you.
            </p>
          ) : query.length < 2 ? (
            <p className="text-[#1f6d73]">First time here? A greeter will be glad to add you.</p>
          ) : null}
        </div>
      </div>

      {contactAsk && (
        <ContactPromptSheet
          key={contactAsk.personId}
          personId={contactAsk.personId}
          firstName={contactAsk.firstName}
          prompt={contactAsk.prompt}
          onClose={closeContactAsk}
        />
      )}

      {/* Fills the screen so it can be read at arm's length. */}
      {confirmed && (
        <div
          role="status"
          className="fixed inset-0 z-50 flex flex-col items-center justify-center gap-6 bg-[#10454f] p-6 text-center text-white fade-in"
        >
          <svg className="w-32 h-32" viewBox="0 0 24 24" fill="none" aria-hidden="true">
            <circle cx="12" cy="12" r="11" fill="#fffff0" />
            <path d="M7 12.5l3.2 3.2L17 9" stroke="#10454f" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
          <div>
            <p className="text-5xl font-bold break-words">Welcome, {confirmed.firstName}!</p>
            <p className="mt-3 text-2xl text-[#c5e6e4]">
              {confirmed.already ? "You're already checked in." : "You're checked in."}
            </p>
          </div>
          <button
            onClick={() => setConfirmed(null)}
            className="checkin-focus min-h-[72px] rounded-2xl bg-white px-8 text-2xl font-semibold text-[#10454f]"
          >
            Check in someone else
          </button>
        </div>
      )}
    </main>
  )
}
