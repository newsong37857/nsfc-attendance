'use client'

import { useEffect, useState, useMemo, useCallback } from 'react'
import dynamic from 'next/dynamic'
import { apiGet, apiSend } from '@/lib/api'
import type { Person, Event } from '@/lib/supabase'
import NewVisitorSheet from '@/components/NewVisitorSheet'
import type { WelcomeNote } from '@/lib/welcome'

const QRScanner = dynamic(() => import('@/components/QRScanner'), { ssr: false })

type Filter = 'all' | 'not_checked' | 'checked' | 'visitors'
type Mode = 'roster' | 'qr'
type Cue = { name: string; note: WelcomeNote }

const CUE_MS = 6000
const UNDO_MS = 8000
const TOAST_MS = 5000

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
  const [toast, setToast] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const [showEventPicker, setShowEventPicker] = useState(false)
  const [allEvents, setAllEvents] = useState<Event[]>([])
  // Today's date in the church's time zone, from the server (not the device's UTC clock).
  const [today, setToday] = useState<string>('')
  const [mode, setMode] = useState<Mode>('roster')
  // First-timers and people back after time away, for the volunteer to greet.
  const [notes, setNotes] = useState<Record<string, WelcomeNote>>({})
  const [cue, setCue] = useState<Cue | null>(null)
  // After un-checking someone, a big Undo button for a few seconds (shaky taps happen).
  const [undo, setUndo] = useState<{ personId: string; name: string; eventId: string } | null>(null)
  const [confirmLock, setConfirmLock] = useState(false)

  // Load events and select today's
  useEffect(() => {
    loadEvents()
  }, [])

  // Load people when event is ready
  useEffect(() => {
    if (currentEvent) {
      loadPeople()
      loadAttendance()
    }
  }, [currentEvent])

  const loadEvents = async () => {
    try {
      const { events, currentEventId, today, warning } = await apiGet<{
        events: Event[]
        currentEventId: string | null
        today: string
        warning?: string
      }>('/api/events')
      setAllEvents(events)
      setToday(today)
      const current = events.find((e) => e.id === currentEventId) ?? null
      if (current) {
        setCurrentEvent(current)
      } else {
        setLoading(false)
      }
      if (warning) {
        setToast(warning)
        setTimeout(() => setToast(null), 4000)
      }
    } catch (err) {
      console.error('Failed to load events:', err)
      setLoading(false)
    }
  }

  const switchEvent = (event: Event) => {
    setCurrentEvent(event)
    setShowEventPicker(false)
  }

  const loadPeople = async () => {
    try {
      const { people } = await apiGet<{ people: Person[] }>('/api/people')
      setPeople(people)
    } catch (err) {
      console.error('Failed to load people:', err)
    }
    setLoading(false)
  }

  const loadAttendance = async () => {
    if (!currentEvent) return
    try {
      const { personIds, notes } = await apiGet<{ personIds: string[]; notes?: Record<string, WelcomeNote> }>(
        `/api/attendance?eventId=${currentEvent.id}`
      )
      setCheckedIn(new Set(personIds))
      setNotes(notes ?? {})
    } catch (err) {
      console.error('Failed to load attendance:', err)
    }
  }

  const toggleCheckIn = async (personId: string) => {
    if (!currentEvent) return
    const ids = { eventId: currentEvent.id, personId }

    if (checkedIn.has(personId)) {
      try {
        await apiSend('/api/attendance', 'DELETE', ids)
      } catch (err) {
        console.error('Failed to undo check-in:', err)
        showToast("Couldn't undo check-in. Please try again.")
        return
      }
      setCheckedIn((prev) => {
        const next = new Set(prev)
        next.delete(personId)
        return next
      })
      setNotes((prev) => {
        const next = { ...prev }
        delete next[personId]
        return next
      })
      const person = people.find((p) => p.id === personId)
      const offer = { personId, name: person ? `${person.first_name} ${person.last_name}` : 'them', eventId: currentEvent.id }
      setToast(null)
      setCue(null)
      setUndo(offer)
      setTimeout(() => setUndo((u) => (u === offer ? null : u)), UNDO_MS)
    } else {
      // Already checked in elsewhere (e.g. via QR) counts as success.
      let note: WelcomeNote | null = null
      try {
        const res = await apiSend<{ note?: WelcomeNote | null }>('/api/attendance', 'POST', ids)
        note = res.note ?? null
      } catch (err) {
        console.error('Failed to check in:', err)
        showToast("Couldn't check in. Please try again.")
        return
      }
      setCheckedIn((prev) => new Set(prev).add(personId))
      if (note) {
        const person = people.find((p) => p.id === personId)
        setNotes((prev) => ({ ...prev, [personId]: note }))
        if (person) showCue({ name: person.first_name, note })
      }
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
  ) => {
    let result: { person: Person; checkedIn: boolean }
    try {
      result = await apiSend('/api/visitors', 'POST', {
        ...visitor,
        eventId: checkIn && currentEvent ? currentEvent.id : undefined,
      })
    } catch (err) {
      console.error('Failed to add visitor:', err)
      showToast("Couldn't add the visitor. Please try again.")
      return
    }

    const newPerson = result.person
    setPeople((prev) => [...prev, newPerson].sort((a, b) =>
      a.last_name.localeCompare(b.last_name) || a.first_name.localeCompare(b.first_name)
    ))
    if (result.checkedIn) {
      setCheckedIn((prev) => new Set(prev).add(newPerson.id))
      if (currentEvent?.event_date === today) {
        const note: WelcomeNote = { kind: 'first' }
        setNotes((prev) => ({ ...prev, [newPerson.id]: note }))
        showCue({ name: visitor.first_name, note })
        return
      }
    }
    showToast(`${visitor.first_name} ${visitor.last_name} added${result.checkedIn ? ' & checked in' : ''}!`)
  }

  const undoUncheck = async () => {
    if (!undo) return
    const { personId, eventId } = undo
    setUndo(null)
    try {
      const res = await apiSend<{ note?: WelcomeNote | null }>('/api/attendance', 'POST', { eventId, personId })
      if (currentEvent?.id === eventId) {
        setCheckedIn((prev) => new Set(prev).add(personId))
        if (res.note) setNotes((prev) => ({ ...prev, [personId]: res.note as WelcomeNote }))
      }
    } catch (err) {
      console.error('Failed to redo check-in:', err)
      showToast("Couldn't check them back in. Tap their name to check in.")
    }
  }

  const showToast = (message: string) => {
    setCue(null)
    setUndo(null)
    setToast(message)
    setTimeout(() => setToast((t) => (t === message ? null : t)), TOAST_MS)
  }

  const showCue = (next: Cue) => {
    setToast(null)
    setUndo(null)
    setCue(next)
    setTimeout(() => setCue((c) => (c === next ? null : c)), CUE_MS)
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
      const q = search.toLowerCase()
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

  const checkedInCount = checkedIn.size
  const memberCount = people.filter((p) => p.membership_status !== 'visitor').length
  const visitorCount = people.filter(
    (p) => p.membership_status === 'visitor' && checkedIn.has(p.id)
  ).length

  const getInitials = useCallback((p: Person) => {
    return `${p.first_name[0]}${p.last_name[0]}`.toUpperCase()
  }, [])

  if (loading) {
    return (
      <div className="min-h-screen bg-[#fffff0] flex items-center justify-center">
        <div className="text-center">
          <div className="w-12 h-12 border-4 border-[#3a9ca1] border-t-transparent rounded-full animate-spin mx-auto mb-4" />
          <p className="text-[#1f6d73] font-medium">Loading...</p>
        </div>
      </div>
    )
  }

  return (
    <div className="min-h-screen bg-[#fffff0] flex flex-col">
      {/* Header */}
      <header className="bg-[#10454f] text-white px-4 pt-12 pb-5 rounded-b-3xl">
        <div className="flex items-center justify-between mb-4">
          <div className="relative">
            <h1 className="text-xl font-bold">Attendance</h1>
            <button
              onClick={() => setShowEventPicker(!showEventPicker)}
              className="mt-2 flex items-center gap-3 rounded-xl border-2 border-white/40 bg-white/10 px-4 py-2 text-left hover:bg-white/20 transition-colors"
              aria-label="Change which service you are checking people in to"
            >
              <span className="block">
                <span className="block text-sm text-white/80">Checking in to</span>
                <span className="block text-lg font-semibold text-white">
                {currentEvent?.name || 'Service'} &middot;{' '}
                {currentEvent
                  ? new Date(currentEvent.event_date + 'T12:00:00').toLocaleDateString('en-US', {
                      weekday: 'short',
                      month: 'short',
                      day: 'numeric',
                    })
                  : new Date().toLocaleDateString('en-US', {
                      weekday: 'short',
                      month: 'short',
                      day: 'numeric',
                    })}
                </span>
              </span>
              <svg className={`w-6 h-6 shrink-0 transition-transform ${showEventPicker ? 'rotate-180' : ''}`} fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" />
              </svg>
            </button>

            {/* Event Dropdown */}
            {showEventPicker && (
              <>
                <div className="fixed inset-0 z-40" onClick={() => setShowEventPicker(false)} />
                <div className="absolute top-full left-0 mt-2 w-72 bg-white rounded-2xl shadow-xl z-50 overflow-hidden fade-in">
                  <div className="max-h-64 overflow-y-auto">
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
                            <p className={`text-sm font-semibold truncate ${isSelected ? 'text-[#1f6d73]' : 'text-[#10454f]'}`}>
                              {event.name}
                            </p>
                            <p className="text-xs text-gray-500">
                              {eventDate.toLocaleDateString('en-US', {
                                weekday: 'short',
                                month: 'short',
                                day: 'numeric',
                                year: eventDate.getFullYear() !== new Date().getFullYear() ? 'numeric' : undefined,
                              })}
                              {isToday && (
                                <span className="ml-1 text-[#3a9ca1] font-medium">Today</span>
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
          <div className="flex items-center gap-2">
            <button
              onClick={() => setMode(mode === 'roster' ? 'qr' : 'roster')}
              className={`h-12 px-4 rounded-full flex items-center gap-2 text-base font-medium transition-colors ${
                mode === 'qr' ? 'bg-[#3a9ca1] text-white' : 'bg-white/10'
              }`}
            >
              {mode === 'qr' ? (
                <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 6h16M4 10h16M4 14h16M4 18h16" />
                </svg>
              ) : (
                <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 4v1m6 11h2m-6 0h-2v4m0-11v3m0 0h.01M12 12h4.01M16 20h4M4 12h4m12 0h.01M5 8h2a1 1 0 001-1V5a1 1 0 00-1-1H5a1 1 0 00-1 1v2a1 1 0 001 1zm12 0h2a1 1 0 001-1V5a1 1 0 00-1-1h-2a1 1 0 00-1 1v2a1 1 0 001 1zM5 20h2a1 1 0 001-1v-2a1 1 0 00-1-1H5a1 1 0 00-1 1v2a1 1 0 001 1z" />
                </svg>
              )}
              <span>{mode === 'qr' ? 'Name list' : 'Scan QR'}</span>
            </button>
            <button
              onClick={() => setConfirmLock(true)}
              className="ml-6 h-12 px-4 rounded-full bg-white/10 flex items-center gap-2 text-base font-medium"
            >
              <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 15v2m-6 4h12a2 2 0 002-2v-6a2 2 0 00-2-2H6a2 2 0 00-2 2v6a2 2 0 002 2zm10-10V7a4 4 0 00-8 0v4h8z" />
              </svg>
              <span>Lock</span>
            </button>
          </div>
        </div>

        {/* Stats */}
        <div className="grid grid-cols-3 gap-3">
          <div className="bg-white/10 rounded-2xl p-3 text-center">
            <p className="text-2xl font-bold">{checkedInCount}</p>
            <p className="text-xs text-[#3a9ca1]">Checked In</p>
          </div>
          <div className="bg-white/10 rounded-2xl p-3 text-center">
            <p className="text-2xl font-bold">{memberCount}</p>
            <p className="text-xs text-[#3a9ca1]">Members</p>
          </div>
          <div className="bg-white/10 rounded-2xl p-3 text-center">
            <p className="text-2xl font-bold">{visitorCount}</p>
            <p className="text-xs text-[#3a9ca1]">Visitors</p>
          </div>
        </div>
        {currentEvent && today && currentEvent.event_date !== today && (
          <div className="mt-3 mb-3 rounded-2xl bg-amber-100 border-2 border-amber-400 px-4 py-3 text-amber-900" role="alert">
            <p className="text-base font-semibold">This isn&apos;t today&apos;s service.</p>
            <p className="text-sm">
              You&apos;re checking people in to{' '}
              {new Date(currentEvent.event_date + 'T12:00:00').toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' })}.
              Tap &ldquo;Checking in to&rdquo; above to change it.
            </p>
          </div>
        )}
      </header>

      {/* QR Scanner Mode */}
      {mode === 'qr' && currentEvent && (
        <div className="px-4 mt-4 pb-24">
          <QRScanner eventId={currentEvent.id} />
          <p className="text-center text-xs text-gray-400 mt-4">
            Tap &ldquo;Name list&rdquo; above to go back to the list of names
          </p>
        </div>
      )}

      {/* Search (roster mode only) */}
      {mode === 'roster' && <div className="sticky top-0 z-30 px-4 -mt-5 pb-1 bg-[#fffff0]">
        <div className="bg-white rounded-2xl shadow-lg px-4 py-3 flex items-center gap-3">
          <svg className="w-5 h-5 text-gray-400 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z" />
          </svg>
          <input
            type="text"
            placeholder="Search by name..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="flex-1 text-[#10454f] placeholder-gray-400 bg-transparent focus:outline-none"
          />
          {search && (
            <button onClick={() => setSearch('')} className="text-gray-400">
              <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
              </svg>
            </button>
          )}
        </div>
      </div>}

      {/* Filter Tabs (roster mode only) */}
      {mode === 'roster' && <div className="flex gap-2 px-4 mt-4 overflow-x-auto">
        {([
          { key: 'all', label: 'All' },
          { key: 'not_checked', label: 'Not Checked In' },
          { key: 'checked', label: 'Checked In' },
          { key: 'visitors', label: 'Visitors' },
        ] as const).map((tab) => (
          <button
            key={tab.key}
            onClick={() => setFilter(tab.key)}
            className={`px-4 py-2 rounded-full text-sm font-medium whitespace-nowrap transition-all ${
              filter === tab.key
                ? 'bg-[#10454f] text-white'
                : 'bg-white text-gray-600 shadow-sm'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>}

      {/* Look out for: who to greet this service */}
      {mode === 'roster' && lookOutFor.length > 0 && (
        <section aria-label="Look out for" className="mx-4 mt-4 rounded-2xl bg-white shadow-sm p-3">
          <p className="text-xs font-semibold text-[#10454f] mb-2">Look out for</p>
          <div className="flex flex-wrap gap-1.5">
            {lookOutFor.map((p) => {
              const note = notes[p.id]
              return (
                <button
                  key={p.id}
                  onClick={() => {
                    setFilter('all')
                    setSearch(`${p.first_name} ${p.last_name}`)
                  }}
                  className={`px-2.5 py-1 rounded-full text-xs font-medium ${
                    note.kind === 'first' ? 'bg-amber-50 text-amber-800' : 'bg-[#3a9ca1]/10 text-[#1f6d73]'
                  }`}
                >
                  {p.first_name} {p.last_name}
                  <span className="font-normal opacity-75"> · {noteLabel(note)}</span>
                </button>
              )
            })}
          </div>
        </section>
      )}

      {/* People List */}
      {mode === 'roster' && <div className="flex-1 px-4 mt-4 pb-24 space-y-2">
        {filteredPeople.length === 0 ? (
          <div className="text-center py-12 text-gray-400">
            <svg className="w-12 h-12 mx-auto mb-3 opacity-50" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M17 20h5v-2a3 3 0 00-5.356-1.857M17 20H7m10 0v-2c0-.656-.126-1.283-.356-1.857M7 20H2v-2a3 3 0 015.356-1.857M7 20v-2c0-.656.126-1.283.356-1.857m0 0a5.002 5.002 0 019.288 0M15 7a3 3 0 11-6 0 3 3 0 016 0z" />
            </svg>
            <p className="font-medium">No people found</p>
            <p className="text-sm mt-1">Try a different search or filter</p>
          </div>
        ) : (
          filteredPeople.map((person) => {
            const isChecked = checkedIn.has(person.id)
            const isVisitor = person.membership_status === 'visitor'
            return (
              <button
                key={person.id}
                onClick={() => toggleCheckIn(person.id)}
                className={`w-full flex items-center gap-2.5 p-2.5 rounded-xl transition-all active:scale-[0.98] ${
                  isChecked
                    ? 'bg-[#3a9ca1]/10 border-2 border-[#3a9ca1]/30'
                    : 'bg-white shadow-sm border-2 border-transparent'
                }`}
              >
                {/* Avatar */}
                <div
                  className={`w-10 h-10 rounded-full flex items-center justify-center text-xs font-bold shrink-0 ${
                    isChecked
                      ? 'bg-[#3a9ca1] text-white'
                      : isVisitor
                        ? 'bg-amber-100 text-amber-700'
                        : 'bg-[#10454f]/10 text-[#10454f]'
                  }`}
                >
                  {isChecked ? (
                    <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M5 13l4 4L19 7" />
                    </svg>
                  ) : (
                    getInitials(person)
                  )}
                </div>

                {/* Name & Status */}
                <div className="flex-1 text-left min-w-0">
                  <p className={`text-sm font-semibold truncate ${isChecked ? 'text-[#1f6d73]' : 'text-[#10454f]'}`}>
                    {person.first_name} {person.last_name}
                  </p>
                  {isChecked && notes[person.id] ? (
                    <span
                      className={`text-xs px-2 py-0.5 rounded-full ${
                        notes[person.id].kind === 'first'
                          ? 'text-amber-700 bg-amber-50'
                          : 'text-[#1f6d73] bg-[#3a9ca1]/15'
                      }`}
                    >
                      {noteLabel(notes[person.id])}
                    </span>
                  ) : (
                    isVisitor && (
                      <span className="text-xs text-amber-600 bg-amber-50 px-2 py-0.5 rounded-full">
                        Visitor
                      </span>
                    )
                  )}
                </div>

                {/* Check-in indicator */}
                <div
                  className={`w-7 h-7 rounded-full border-2 flex items-center justify-center shrink-0 transition-all ${
                    isChecked
                      ? 'border-[#3a9ca1] bg-[#3a9ca1]'
                      : 'border-gray-300'
                  }`}
                >
                  {isChecked && (
                    <svg className="w-3.5 h-3.5 text-white" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={3} d="M5 13l4 4L19 7" />
                    </svg>
                  )}
                </div>
              </button>
            )
          })
        )}
      </div>}

      {/* FAB - Add Visitor (roster mode only) */}
      {mode === 'roster' && <button
        onClick={() => setShowVisitorSheet(true)}
        className="fixed bottom-6 right-6 w-16 h-16 bg-[#3a9ca1] text-white rounded-full shadow-lg flex items-center justify-center active:scale-90 transition-transform z-40"
      >
        <svg className="w-8 h-8" fill="none" viewBox="0 0 24 24" stroke="currentColor">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M18 9v3m0 0v3m0-3h3m-3 0h-3m-2-5a4 4 0 11-8 0 4 4 0 018 0zM3 20a6 6 0 0112 0v1H3v-1z" />
        </svg>
      </button>}

      {/* New Visitor Sheet */}
      <NewVisitorSheet
        open={showVisitorSheet}
        onClose={() => setShowVisitorSheet(false)}
        onSave={handleNewVisitor}
      />

      {/* Greeting cue: someone to greet just checked in */}
      {cue && (
        <div className="fixed bottom-24 left-4 right-4 z-50" role="status">
          <button
            onClick={() => setCue(null)}
            className={`w-full text-left px-5 py-4 rounded-2xl shadow-xl toast-in border-l-8 ${
              cue.note.kind === 'first' ? 'bg-white border-amber-400' : 'bg-white border-[#3a9ca1]'
            }`}
          >
            <p className="text-lg font-bold text-[#10454f]">
              {cue.note.kind === 'first' ? `${cue.name} is here for the first time` : `Welcome back, ${cue.name}`}
            </p>
            <p className="text-sm text-gray-600 mt-0.5">
              {cue.note.kind === 'first'
                ? 'Introduce yourself and help them find their way around.'
                : cue.note.weeks >= 52
                  ? "It's been over a year since they were here."
                  : `First time back in ${cue.note.weeks} weeks. A warm hello goes a long way.`}
            </p>
          </button>
        </div>
      )}

      {/* Undo after un-checking someone */}
      {undo && (
        <div className="fixed bottom-24 left-4 right-4 z-50" role="status">
          <div className="bg-[#10454f] text-white pl-6 pr-3 py-3 rounded-2xl shadow-xl toast-in flex items-center gap-4">
            <p className="flex-1 text-lg font-medium">{undo.name} is no longer checked in.</p>
            <button
              onClick={undoUncheck}
              className="h-14 px-7 rounded-xl bg-white text-[#10454f] text-lg font-bold active:scale-95 transition-transform"
            >
              Undo
            </button>
          </div>
        </div>
      )}

      {/* Lock: ask first, because opening it again needs the PIN */}
      {confirmLock && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/50 px-6" role="dialog" aria-modal="true" aria-labelledby="lock-title">
          <div className="w-full max-w-sm rounded-3xl bg-white p-6 shadow-2xl">
            <h2 id="lock-title" className="text-xl font-bold text-[#10454f]">Lock check-in?</h2>
            <p className="mt-2 text-base text-gray-700">You&apos;ll need the PIN to open it again.</p>
            <div className="mt-6 flex gap-3">
              <button
                onClick={() => setConfirmLock(false)}
                className="flex-1 h-14 rounded-2xl border-2 border-[#10454f] text-lg font-semibold text-[#10454f]"
              >
                Keep it open
              </button>
              <button
                onClick={async () => {
                  await fetch('/api/auth', { method: 'DELETE' })
                  window.location.href = '/login'
                }}
                className="flex-1 h-14 rounded-2xl bg-[#10454f] text-lg font-semibold text-white"
              >
                Lock
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Toast */}
      {toast && (
        <div className="fixed bottom-24 left-4 right-4 z-50">
          <div className="bg-[#10454f] text-white px-6 py-4 rounded-2xl shadow-xl toast-in flex items-center gap-3">
            <svg className="w-6 h-6 text-[#3a9ca1] shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z" />
            </svg>
            <p className="font-medium">{toast}</p>
          </div>
        </div>
      )}
    </div>
  )
}
