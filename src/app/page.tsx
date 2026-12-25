'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import dynamic from 'next/dynamic'
import { apiGet, apiSend } from '@/lib/api'
import type { Person, Event } from '@/lib/supabase'
import NewVisitorSheet from '@/components/NewVisitorSheet'
import ConfirmUndoDialog from '@/components/ConfirmUndoDialog'
import type { WelcomeNote } from '@/lib/welcome'

const QRScanner = dynamic(() => import('@/components/QRScanner'), { ssr: false })

type Filter = 'all' | 'not_checked' | 'checked' | 'visitors'
type Mode = 'roster' | 'qr'
type Cue = { name: string; note: WelcomeNote }
type Toast = { message: string; error?: boolean; undo?: Person }

// QR codes aren't in use right now (Mike, 2026-12-25). Set to true to bring the Scan button back.
const SHOW_SCAN = false

const CUE_MS = 6000
const TOAST_MS = 5000

const FILTERS: { key: Filter; label: string }[] = [
  { key: 'all', label: 'All' },
  { key: 'not_checked', label: 'Not here' },
  { key: 'checked', label: 'Here' },
  { key: 'visitors', label: 'Visitors' },
]

function shortDate(isoDate: string) {
  return new Date(isoDate + 'T12:00:00').toLocaleDateString('en-US', {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
  })
}

function byName(a: Person, b: Person) {
  return a.last_name.localeCompare(b.last_name) || a.first_name.localeCompare(b.first_name)
}

function noteLabel(note: WelcomeNote) {
  return note.kind === 'first' ? 'First time' : note.weeks >= 52 ? 'Back after a year+' : `Back after ${note.weeks} weeks`
}

export default function AttendancePage() {
  const [people, setPeople] = useState<Person[]>([])
  const [checkedIn, setCheckedIn] = useState<Set<string>>(new Set())
  const [currentEvent, setCurrentEvent] = useState<Event | null>(null)
  const [search, setSearch] = useState('')
  const [filter, setFilter] = useState<Filter>('all')
  const [showVisitorSheet, setShowVisitorSheet] = useState(false)
  const [toast, setToast] = useState<Toast | null>(null)
  const [loading, setLoading] = useState(true)
  const [showEventPicker, setShowEventPicker] = useState(false)
  const [allEvents, setAllEvents] = useState<Event[]>([])
  // Today's date in the church's time zone, from the server (not the device's UTC clock).
  const [today, setToday] = useState<string>('')
  const [mode, setMode] = useState<Mode>('roster')
  // First-timers and people back after time away, for the volunteer to greet.
  const [notes, setNotes] = useState<Record<string, WelcomeNote>>({})
  const [cue, setCue] = useState<Cue | null>(null)
  const [loadError, setLoadError] = useState(false)
  // Check-ins on their way to the server, so a second tap does nothing.
  const [pending, setPending] = useState<Set<string>>(new Set())
  const pendingRef = useRef<Set<string>>(new Set())
  const [confirmUndo, setConfirmUndo] = useState<Person | null>(null)
  // Matches who aren't on the active list (someone back after a long time away).
  const [others, setOthers] = useState<Person[]>([])
  // The search the "Add as a visitor" button was pressed on; pre-fills the form.
  const [visitorName, setVisitorName] = useState('')
  const messageTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  // The service on screen now, so a slow answer for another one is ignored.
  const eventIdRef = useRef<string | null>(null)

  const showToast = useCallback((message: string, extra: Omit<Toast, 'message'> = {}) => {
    if (messageTimer.current) clearTimeout(messageTimer.current)
    setCue(null)
    setToast({ message, ...extra })
    messageTimer.current = setTimeout(() => setToast(null), TOAST_MS)
  }, [])

  const showCue = (next: Cue) => {
    if (messageTimer.current) clearTimeout(messageTimer.current)
    setToast(null)
    setCue(next)
    messageTimer.current = setTimeout(() => setCue(null), CUE_MS)
  }

  const loadAttendance = useCallback(async (eventId: string) => {
    const { personIds, notes } = await apiGet<{ personIds: string[]; notes?: Record<string, WelcomeNote> }>(
      `/api/attendance?eventId=${eventId}`
    )
    if (eventIdRef.current !== eventId) return
    setCheckedIn(new Set(personIds))
    setNotes(notes ?? {})
  }, [])

  const openEvent = useCallback(
    async (event: Event) => {
      eventIdRef.current = event.id
      setCurrentEvent(event)
      setLoading(true)
      setLoadError(false)
      try {
        const [{ people }] = await Promise.all([
          apiGet<{ people: Person[] }>('/api/people'),
          loadAttendance(event.id),
        ])
        if (eventIdRef.current !== event.id) return
        setPeople(people)
      } catch (err) {
        console.error('Failed to load the list:', err)
        if (eventIdRef.current !== event.id) return
        setLoadError(true)
      }
      setLoading(false)
    },
    [loadAttendance]
  )

  const loadEvents = useCallback(async () => {
    try {
      const { events, currentEventId, today, warning } = await apiGet<{
        events: Event[]
        currentEventId: string | null
        today: string
        warning?: string
      }>('/api/events')
      setAllEvents(events)
      setToday(today)
      if (warning) showToast(warning, { error: true })
      const current = events.find((e) => e.id === currentEventId)
      if (current) await openEvent(current)
      else setLoading(false)
    } catch (err) {
      console.error('Failed to load events:', err)
      setLoadError(true)
      setLoading(false)
    }
  }, [openEvent, showToast])

  // Load events and open today's
  useEffect(() => {
    loadEvents()
  }, [loadEvents])

  const retryLoad = () => {
    setLoading(true)
    setLoadError(false)
    if (currentEvent) openEvent(currentEvent)
    else loadEvents()
  }

  const switchEvent = (event: Event) => {
    setShowEventPicker(false)
    if (event.id === currentEvent?.id) return
    setToast(null) // its Undo belongs to the other service
    setCue(null)
    openEvent(event)
  }

  const switchMode = () => {
    // People scanned in are missing from the list until it's read again.
    if (mode === 'qr' && currentEvent) {
      loadAttendance(currentEvent.id).catch(() =>
        showToast("Couldn't refresh the list. Check the internet connection.", { error: true })
      )
    }
    setMode(mode === 'roster' ? 'qr' : 'roster')
  }

  const setPersonPending = (personId: string, on: boolean) => {
    if (on) pendingRef.current.add(personId)
    else pendingRef.current.delete(personId)
    setPending(new Set(pendingRef.current))
  }

  const checkIn = async (person: Person) => {
    if (!currentEvent || pendingRef.current.has(person.id)) return
    const eventId = currentEvent.id
    setPersonPending(person.id, true)
    try {
      // Already checked in elsewhere (e.g. via QR) counts as success.
      const { note } = await apiSend<{ note?: WelcomeNote | null }>('/api/attendance', 'POST', {
        eventId,
        personId: person.id,
      })
      if (eventIdRef.current !== eventId) return
      setPeople((prev) => (prev.some((p) => p.id === person.id) ? prev : [...prev, person].sort(byName)))
      setCheckedIn((prev) => new Set(prev).add(person.id))
      if (note) {
        setNotes((prev) => ({ ...prev, [person.id]: note }))
        showCue({ name: person.first_name, note })
      } else {
        showToast(`${person.first_name} ${person.last_name} is checked in`, { undo: person })
      }
    } catch (err) {
      console.error('Failed to check in:', err)
      showToast(`${person.first_name} is NOT checked in. Please try again.`, { error: true })
    } finally {
      setPersonPending(person.id, false)
    }
  }

  const undoCheckIn = async (person: Person) => {
    if (!currentEvent || pendingRef.current.has(person.id)) return
    const eventId = currentEvent.id
    setPersonPending(person.id, true)
    try {
      await apiSend('/api/attendance', 'DELETE', { eventId, personId: person.id })
      if (eventIdRef.current !== eventId) return
      setCheckedIn((prev) => {
        const next = new Set(prev)
        next.delete(person.id)
        return next
      })
      setNotes((prev) => {
        const next = { ...prev }
        delete next[person.id]
        return next
      })
      showToast(`${person.first_name} ${person.last_name} is no longer checked in`)
    } catch (err) {
      console.error('Failed to undo check-in:', err)
      showToast(`Couldn't undo. ${person.first_name} is still checked in.`, { error: true })
    } finally {
      setPersonPending(person.id, false)
    }
  }

  const handleNewVisitor = async (
    visitor: {
      first_name: string
      last_name: string
      phone?: string
      email?: string
      sms_consent?: boolean
      family_guest?: boolean
      visitor_type: string
      referral_source?: string
    },
    checkIn: boolean
  ): Promise<boolean> => {
    let result: { person: Person; checkedIn: boolean }
    try {
      result = await apiSend('/api/visitors', 'POST', {
        ...visitor,
        eventId: checkIn && currentEvent ? currentEvent.id : undefined,
      })
    } catch (err) {
      console.error('Failed to add visitor:', err)
      return false
    }

    const newPerson = result.person
    setPeople((prev) => [...prev, newPerson].sort(byName))
    setSearch('')
    if (result.checkedIn) {
      setCheckedIn((prev) => new Set(prev).add(newPerson.id))
      if (currentEvent?.event_date === today) {
        const note: WelcomeNote = { kind: 'first' }
        setNotes((prev) => ({ ...prev, [newPerson.id]: note }))
        showCue({ name: visitor.first_name, note })
        return true
      }
    }
    // Asked to check them in, but only the first half worked.
    if (checkIn && !result.checkedIn) {
      showToast(`${visitor.first_name} was added but is NOT checked in. Tap their name to check in.`, { error: true })
      setSearch(`${visitor.first_name} ${visitor.last_name}`)
      return true
    }
    showToast(`${visitor.first_name} ${visitor.last_name} added${result.checkedIn ? ' and checked in' : ''}`)
    return true
  }

  // Checked-in people to greet, first-timers first, then the longest away.
  const lookOutFor = useMemo(
    () =>
      people
        .filter((p) => checkedIn.has(p.id) && notes[p.id])
        .sort((a, b) => {
          const na = notes[a.id], nb = notes[b.id]
          if (na.kind !== nb.kind) return na.kind === 'first' ? -1 : 1
          return (nb.kind === 'back' ? nb.weeks : 0) - (na.kind === 'back' ? na.weeks : 0)
        }),
    [people, checkedIn, notes]
  )

  const filteredPeople = useMemo(() => {
    let result = people

    // Search filter
    if (search) {
      const q = search.trim().toLowerCase()
      result = result.filter(
        (p) =>
          p.first_name.toLowerCase().includes(q) ||
          p.last_name.toLowerCase().includes(q) ||
          `${p.first_name} ${p.last_name}`.toLowerCase().includes(q)
      )
    }

    // Tab filter
    switch (filter) {
      case 'not_checked':
        result = result.filter((p) => !checkedIn.has(p.id))
        break
      case 'checked':
        result = result.filter((p) => checkedIn.has(p.id))
        break
      case 'visitors':
        result = result.filter((p) => p.membership_status === 'visitor')
        break
    }

    return result
  }, [people, search, filter, checkedIn])

  // Nobody on the active list matches: look through everyone, so a returning
  // person isn't added a second time as a new visitor.
  const lookFurther = search.trim().length >= 2 && filteredPeople.length === 0
  useEffect(() => {
    if (!lookFurther) return
    let cancelled = false
    const timer = setTimeout(async () => {
      try {
        const { people } = await apiGet<{ people: Person[] }>(`/api/people?q=${encodeURIComponent(search.trim())}`)
        if (!cancelled) setOthers(people)
      } catch (err) {
        console.error('Search failed:', err)
      }
    }, 250)
    return () => {
      cancelled = true
      clearTimeout(timer)
      setOthers([])
    }
  }, [lookFurther, search])

  const visitorCount = people.filter((p) => p.membership_status === 'visitor' && checkedIn.has(p.id)).length
  const notToday = !!currentEvent && currentEvent.event_date !== today

  const addVisitor = (name = '') => {
    if (name) setVisitorName(name)
    setToast(null)
    setShowVisitorSheet(true)
  }

  if (loading) {
    return (
      <div className="min-h-screen bg-[#fffff0] flex items-center justify-center">
        <div className="text-center">
          <div className="w-12 h-12 border-4 border-[#3a9ca1] border-t-transparent rounded-full animate-spin mx-auto mb-4" />
          <p className="text-xl text-[#1f6d73] font-medium">Loading the list…</p>
        </div>
      </div>
    )
  }

  if (loadError || !currentEvent) {
    return (
      <main className="min-h-screen bg-[#fffff0] flex flex-col items-center justify-center gap-6 p-6 text-center">
        <div>
          <h1 className="text-3xl font-bold text-[#10454f]">
            {loadError ? "The list didn't load" : 'No service on the calendar'}
          </h1>
          <p className="mt-2 text-xl text-[#1f6d73]">
            {loadError
              ? 'Check the internet connection, then try again.'
              : 'A staff member can add one in the office dashboard.'}
          </p>
        </div>
        <button onClick={retryLoad} className="checkin-focus min-h-16 rounded-2xl bg-[#1f6d73] px-10 text-xl font-semibold text-white">
          Try again
        </button>
      </main>
    )
  }

  const headerButton =
    'checkin-focus min-h-14 min-w-16 rounded-2xl bg-white/15 px-3 flex flex-col items-center justify-center text-sm font-semibold'

  const personRow = (person: Person) => {
    const isChecked = checkedIn.has(person.id)
    const isPending = pending.has(person.id)
    const note = isChecked ? notes[person.id] : undefined
    const tag = note
      ? noteLabel(note)
      : person.membership_status === 'visitor'
        ? 'Visitor'
        : person.membership_status === 'inactive'
          ? 'Not here in a while'
          : null
    return (
      <li key={person.id}>
        <button
          onClick={() => (isChecked ? setConfirmUndo(person) : checkIn(person))}
          aria-busy={isPending}
          className={`checkin-focus w-full h-full min-h-[72px] flex items-center gap-3 px-4 py-3 rounded-2xl border-2 text-left ${
            isChecked ? 'bg-[#dcefee] border-[#1f6d73]' : 'bg-white border-[#cfe3e1] active:bg-[#e8f2f1]'
          }`}
        >
          <span className="flex-1 min-w-0">
            <span className="block text-xl leading-tight text-[#10454f] break-words">
              {person.first_name} <span className="font-bold">{person.last_name}</span>
            </span>
            {tag && (
              <span
                className={`mt-1 inline-block rounded-lg px-2 py-0.5 text-base font-medium ${
                  note?.kind === 'back' ? 'bg-white text-[#1f6d73]' : 'bg-[#fbf3e4] text-[#7a4f0e]'
                }`}
              >
                {tag}
              </span>
            )}
          </span>
          {isChecked ? (
            <span className="flex shrink-0 items-center gap-1.5 text-lg font-bold text-[#10454f]">
              <svg className="w-7 h-7" fill="none" viewBox="0 0 24 24" stroke="currentColor" aria-hidden="true">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={3} d="M5 13l4 4L19 7" />
              </svg>
              {isPending ? 'Wait…' : 'Here'}
            </span>
          ) : (
            <span className="shrink-0 rounded-xl bg-[#1f6d73] px-4 py-2.5 text-lg font-semibold text-white">
              {isPending ? 'Wait…' : 'Check in'}
            </span>
          )}
        </button>
      </li>
    )
  }

  return (
    <main className="min-h-screen bg-[#fffff0] flex flex-col">
      {/* Header */}
      <header className="bg-[#10454f] text-white px-4 pt-[max(1rem,env(safe-area-inset-top))] pb-4">
        <div className="mx-auto max-w-5xl">
        <div className="flex items-start justify-between gap-3">
          <div className="relative min-w-0">
            <h1 className="sr-only">Check-in</h1>
            <button
              onClick={() => setShowEventPicker(!showEventPicker)}
              aria-expanded={showEventPicker}
              aria-label={`${currentEvent.name}, ${shortDate(currentEvent.event_date)}. Change service`}
              className="checkin-focus flex min-h-14 items-center gap-2 text-left rounded-xl"
            >
              <span>
                <span className="block text-xl font-bold leading-tight">{currentEvent.name}</span>
                <span className="block text-lg text-[#c5e6e4]">
                  {shortDate(currentEvent.event_date)}
                  {!notToday && ' (today)'}
                </span>
              </span>
              <svg className={`w-6 h-6 shrink-0 ${showEventPicker ? 'rotate-180' : ''}`} fill="none" viewBox="0 0 24 24" stroke="currentColor" aria-hidden="true">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M19 9l-7 7-7-7" />
              </svg>
            </button>

            {/* Event Dropdown */}
            {showEventPicker && (
              <>
                <div className="fixed inset-0 z-40" onClick={() => setShowEventPicker(false)} />
                <div className="absolute top-full left-0 mt-2 w-80 max-w-[calc(100vw-2rem)] bg-white rounded-2xl shadow-xl z-50 overflow-hidden fade-in">
                  <div className="max-h-[60vh] overflow-y-auto">
                    {allEvents.map((event) => {
                      const isSelected = currentEvent?.id === event.id
                      const eventDate = new Date(event.event_date + 'T12:00:00')
                      const isToday = event.event_date === today
                      return (
                        <button
                          key={event.id}
                          onClick={() => switchEvent(event)}
                          className={`w-full px-4 py-3 flex items-center gap-3 text-left transition-colors ${
                            isSelected ? 'bg-[#3a9ca1]/10' : 'hover:bg-gray-50'
                          }`}
                        >
                          <div className={`w-2 h-2 rounded-full shrink-0 ${isSelected ? 'bg-[#3a9ca1]' : 'bg-transparent'}`} />
                          <div className="flex-1 min-w-0">
                            <p className={`text-lg font-semibold leading-tight ${isSelected ? 'text-[#1f6d73]' : 'text-[#10454f]'}`}>
                              {event.name}
                            </p>
                            <p className="text-base text-gray-600">
                              {eventDate.toLocaleDateString('en-US', {
                                weekday: 'short',
                                month: 'short',
                                day: 'numeric',
                                year: eventDate.getFullYear() !== new Date().getFullYear() ? 'numeric' : undefined,
                              })}
                              {isToday && (
                                <span className="ml-1 text-[#1f6d73] font-bold">Today</span>
                              )}
                            </p>
                          </div>
                        </button>
                      )
                    })}
                  </div>
                </div>
              </>
            )}
          </div>
          <div className="flex shrink-0 items-center gap-2">
            {SHOW_SCAN && (
              <button
                onClick={switchMode}
                className={headerButton}
              >
                {mode === 'qr' ? (
                  <svg className="w-6 h-6" aria-hidden="true" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 6h16M4 10h16M4 14h16M4 18h16" />
                  </svg>
                ) : (
                  <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 4v1m6 11h2m-6 0h-2v4m0-11v3m0 0h.01M12 12h4.01M16 20h4M4 12h4m12 0h.01M5 8h2a1 1 0 001-1V5a1 1 0 00-1-1H5a1 1 0 00-1 1v2a1 1 0 001 1zm12 0h2a1 1 0 001-1V5a1 1 0 00-1-1h-2a1 1 0 00-1 1v2a1 1 0 001 1zM5 20h2a1 1 0 001-1v-2a1 1 0 00-1-1H5a1 1 0 00-1 1v2a1 1 0 001 1z" />
                  </svg>
                )}
                {mode === 'qr' ? 'List' : 'Scan'}
              </button>
            )}
            <button
              onClick={async () => {
                await fetch('/api/auth', { method: 'DELETE' })
                window.location.href = '/login'
              }}
              className={headerButton}
            >
              <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 15v2m-6 4h12a2 2 0 002-2v-6a2 2 0 00-2-2H6a2 2 0 00-2 2v6a2 2 0 002 2zm10-10V7a4 4 0 00-8 0v4h8z" />
              </svg>
              Lock
            </button>
          </div>
        </div>

        <p className="mt-3 text-lg text-[#c5e6e4]">
          <span className="text-3xl font-bold text-white tabular-nums">{checkedIn.size}</span> checked in
          {visitorCount > 0 && `, ${visitorCount} ${visitorCount === 1 ? 'visitor' : 'visitors'}`}
        </p>
        </div>
      </header>

      {notToday && (
        <p role="status" className="bg-[#fbe3b5] px-4 py-3 text-lg font-semibold text-[#5c3a06]">
          <span className="mx-auto block max-w-5xl">
            This list is for {shortDate(currentEvent.event_date)}, not today.
          </span>
        </p>
      )}

      {/* QR Scanner Mode */}
      {mode === 'qr' && currentEvent && (
        <div className="px-4 mt-4 pb-24">
          <QRScanner eventId={currentEvent.id} />
        </div>
      )}

      {/* Search and filters stay in reach while the list scrolls */}
      {mode === 'roster' && (
        <div className="sticky top-0 z-30 bg-[#fffff0] border-b-2 border-[#cfe3e1] px-4 py-3">
          <div className="mx-auto max-w-5xl">
            <div className="flex items-center gap-3 rounded-2xl border-2 border-[#1f6d73] bg-white pl-4 focus-within:outline-4 focus-within:outline-[#3a9ca1]">
              <svg className="w-7 h-7 text-[#1f6d73] shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" aria-hidden="true">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z" />
              </svg>
              <input
                type="text"
                aria-label="Search by name"
                placeholder="Search by name"
                autoComplete="off"
                autoCorrect="off"
                spellCheck={false}
                value={search}
                onFocus={(e) => e.target.select()}
                onChange={(e) => setSearch(e.target.value)}
                className="min-w-0 flex-1 min-h-14 text-xl text-[#10454f] placeholder-[#5b7a78] bg-transparent focus:outline-none"
              />
              {search && (
                <button onClick={() => setSearch('')} className="checkin-focus min-h-14 rounded-xl px-4 text-lg font-semibold text-[#1f6d73]">
                  Clear
                </button>
              )}
            </div>
            <div className="mt-3 grid grid-cols-4 gap-2">
              {FILTERS.map((tab) => (
                <button
                  key={tab.key}
                  onClick={() => setFilter(tab.key)}
                  aria-pressed={filter === tab.key}
                  className={`checkin-focus min-h-12 rounded-xl border-2 text-base font-semibold ${
                    filter === tab.key
                      ? 'border-[#10454f] bg-[#10454f] text-white'
                      : 'border-[#cfe3e1] bg-white text-[#10454f]'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Look out for: who to greet this service */}
      {mode === 'roster' && lookOutFor.length > 0 && !search && (
        <section aria-label="Look out for" className="w-full max-w-5xl mx-auto px-4 pt-4">
          <h2 className="text-lg font-bold text-[#10454f] mb-2">Look out for</h2>
          <div className="flex flex-wrap gap-2">
            {lookOutFor.map((p) => {
              const note = notes[p.id]
              return (
                <button
                  key={p.id}
                  onClick={() => {
                    setFilter('all')
                    setSearch(`${p.first_name} ${p.last_name}`)
                  }}
                  className={`checkin-focus min-h-12 px-4 rounded-xl text-lg font-semibold ${
                    note.kind === 'first' ? 'bg-[#fbe3b5] text-[#5c3a06]' : 'bg-[#dcefee] text-[#10454f]'
                  }`}
                >
                  {p.first_name} {p.last_name}
                  <span className="font-normal">, {noteLabel(note).toLowerCase()}</span>
                </button>
              )
            })}
          </div>
        </section>
      )}

      {/* People List */}
      {mode === 'roster' && (
        <div className="w-full max-w-5xl mx-auto flex-1 px-4 pt-4 pb-32">
          {filteredPeople.length > 0 ? (
            <ul className="grid gap-2.5 md:grid-cols-2">{filteredPeople.map(personRow)}</ul>
          ) : search.trim() ? (
            <>
              {others.length > 0 && (
                <>
                  <h2 className="mb-2 text-lg font-bold text-[#10454f]">Also in the directory</h2>
                  <ul className="mb-8 grid gap-2.5 md:grid-cols-2">{others.map(personRow)}</ul>
                </>
              )}
              <div className="py-4 text-center">
                <p className="text-xl text-[#10454f]">
                  {others.length > 0 ? 'Not who you need?' : `No one found for “${search.trim()}”.`}
                </p>
                <button
                  onClick={() => addVisitor(search.trim())}
                  className="checkin-focus mt-4 min-h-16 rounded-2xl border-2 border-[#1f6d73] bg-white px-6 text-xl font-semibold text-[#10454f]"
                >
                  Add as a visitor
                </button>
              </div>
            </>
          ) : (
            <p className="py-10 text-center text-xl text-[#10454f]">
              {filter === 'checked'
                ? 'No one is checked in yet.'
                : filter === 'visitors'
                  ? 'No visitors on the list.'
                  : filter === 'not_checked'
                    ? 'Everyone on the list is here.'
                    : 'The list is empty.'}
            </p>
          )}
        </div>
      )}

      {mode === 'roster' && (
        <button
          onClick={() => addVisitor()}
          className="checkin-focus fixed bottom-[max(1.25rem,env(safe-area-inset-bottom))] right-4 z-40 flex min-h-16 items-center gap-2 rounded-2xl bg-[#10454f] px-6 text-xl font-semibold text-white shadow-lg"
        >
          <svg className="w-7 h-7" fill="none" viewBox="0 0 24 24" stroke="currentColor" aria-hidden="true">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M12 5v14M5 12h14" />
          </svg>
          Add visitor
        </button>
      )}

      {/* New Visitor Sheet */}
      <NewVisitorSheet
        key={visitorName}
        initialName={visitorName}
        open={showVisitorSheet}
        onClose={() => setShowVisitorSheet(false)}
        onSave={handleNewVisitor}
      />

      {confirmUndo && (
        <ConfirmUndoDialog
          name={`${confirmUndo.first_name} ${confirmUndo.last_name}`}
          onClose={(undo) => {
            setConfirmUndo(null)
            if (undo) undoCheckIn(confirmUndo)
          }}
        />
      )}

      {/* Greeting cue: someone to greet just checked in */}
      {cue && (
        <div className="fixed bottom-28 left-4 right-4 z-50 mx-auto max-w-xl" role="status">
          <button
            onClick={() => setCue(null)}
            className={`w-full text-left px-5 py-4 rounded-2xl shadow-xl toast-in border-l-8 ${
              cue.note.kind === 'first' ? 'bg-white border-amber-400' : 'bg-white border-[#3a9ca1]'
            }`}
          >
            <p className="text-2xl font-bold text-[#10454f]">
              {cue.note.kind === 'first' ? `${cue.name} is here for the first time` : `Welcome back, ${cue.name}`}
            </p>
            <p className="text-lg text-[#10454f] mt-1">
              {cue.note.kind === 'first'
                ? 'Introduce yourself and help them find their way around.'
                : cue.note.weeks >= 52
                  ? "It's been over a year since they were here."
                  : `First time back in ${cue.note.weeks} weeks. A warm hello goes a long way.`}
            </p>
          </button>
        </div>
      )}

      {/* Toast */}
      {toast && (
        <div className="fixed bottom-28 left-4 right-4 z-50 mx-auto max-w-xl" role={toast.error ? 'alert' : 'status'}>
          <div
            className={`flex min-h-16 items-center gap-3 rounded-2xl py-2 pl-5 pr-3 text-white shadow-xl toast-in ${
              toast.error ? 'bg-[#9b1c1c]' : 'bg-[#10454f]'
            }`}
          >
            <p className="flex-1 text-xl font-semibold leading-tight">{toast.message}</p>
            {toast.undo && (
              <button
                onClick={() => undoCheckIn(toast.undo!)}
                className="checkin-focus min-h-12 rounded-xl bg-white px-5 text-lg font-bold text-[#10454f]"
              >
                Undo
              </button>
            )}
          </div>
        </div>
      )}
    </main>
  )
}
