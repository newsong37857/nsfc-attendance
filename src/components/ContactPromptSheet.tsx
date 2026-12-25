'use client'

import { useEffect, useState } from 'react'
import { apiSend } from '@/lib/api'
import type { ContactPrompt } from '@/lib/contact-prompt'

const INPUT =
  'checkin-focus w-full min-h-16 px-4 bg-white border-2 border-[#9fbfbc] rounded-xl text-[#10454f] text-2xl placeholder-[#5b7a78]'

// On a shared lobby device, close by itself if the person walks away.
const IDLE_CLOSE_MS = 90_000

/**
 * Shown after a self check-in when we're missing a phone, an email, or
 * consent to text. Asks only for what's missing. "Not now" means we won't ask
 * again for 8 weeks.
 */
export default function ContactPromptSheet({
  personId,
  firstName,
  prompt,
  onClose,
}: {
  personId: string
  firstName: string
  prompt: ContactPrompt
  onClose: () => void
}) {
  const [phone, setPhone] = useState('')
  const [email, setEmail] = useState('')
  const [smsConsent, setSmsConsent] = useState(false)
  const [emailConsent, setEmailConsent] = useState(false)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [saved, setSaved] = useState(false)

  useEffect(() => {
    const timer = setTimeout(onClose, IDLE_CLOSE_MS)
    return () => clearTimeout(timer)
  }, [phone, email, smsConsent, emailConsent, onClose])

  useEffect(() => {
    if (!saved) return
    const timer = setTimeout(onClose, 2500)
    return () => clearTimeout(timer)
  }, [saved, onClose])

  const hasPhone = !prompt.needsPhone || phone.trim().length > 0
  const hasEmail = !prompt.needsEmail || email.trim().length > 0
  const canSave =
    phone.trim() || email.trim() || (smsConsent && hasPhone) || (emailConsent && hasEmail)

  const dismiss = async () => {
    onClose()
    try {
      await apiSend('/api/contact', 'POST', { personId, dismissed: true })
    } catch {
      // Worst case we ask again next week
    }
  }

  const save = async () => {
    setSaving(true)
    setError(null)
    try {
      await apiSend('/api/contact', 'POST', {
        personId,
        phone: phone.trim() || undefined,
        email: email.trim() || undefined,
        smsConsent: smsConsent && hasPhone,
        emailConsent: emailConsent && hasEmail,
      })
      setSaved(true)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save')
    }
    setSaving(false)
  }

  return (
    <div className="fixed inset-0 z-50">
      <div className="absolute inset-0 bg-black/50 fade-in" onClick={dismiss} />
      <div className="absolute bottom-0 left-0 right-0 bg-white rounded-t-3xl slide-up max-h-[92vh] overflow-y-auto mx-auto max-w-2xl">
        <div className="flex justify-center pt-3 pb-2">
          <div className="w-10 h-1 bg-gray-300 rounded-full" />
        </div>

        {saved ? (
          <div className="px-6 pt-4 pb-12 text-center">
            <div className="w-16 h-16 rounded-full bg-[#3a9ca1]/15 flex items-center justify-center mx-auto mb-4">
              <svg className="w-8 h-8 text-[#3a9ca1]" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M5 13l4 4L19 7" />
              </svg>
            </div>
            <h2 className="text-3xl font-bold text-[#10454f]">Thanks, {firstName}!</h2>
            <p className="text-xl text-[#1f6d73] mt-1">You&apos;re all set.</p>
          </div>
        ) : (
          <div className="px-6 pb-8">
            <h2 className="text-3xl font-bold text-[#10454f] mb-1">Welcome, {firstName}. You&apos;re checked in!</h2>
            <p className="text-xl text-[#1f6d73] mb-5">
              Want event reminders and church updates? It only takes a second.
            </p>

            {prompt.needsPhone && (
              <div className="mb-3">
                <label htmlFor="cp-phone" className="text-lg font-medium text-[#10454f] mb-1 block">
                  Mobile number
                </label>
                <input
                  id="cp-phone"
                  type="tel"
                  inputMode="tel"
                  autoComplete="off"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  placeholder="(423) 555-1234"
                  className={INPUT}
                />
              </div>
            )}

            {prompt.needsEmail && (
              <div className="mb-4">
                <label htmlFor="cp-email" className="text-lg font-medium text-[#10454f] mb-1 block">
                  Email
                </label>
                <input
                  id="cp-email"
                  type="email"
                  inputMode="email"
                  autoComplete="off"
                  autoCapitalize="none"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="you@example.com"
                  className={INPUT}
                />
              </div>
            )}

            <div className="space-y-4 rounded-2xl bg-[#fffff0] border border-[#3a9ca1]/20 p-4 mb-5">
              {prompt.askSmsConsent && hasPhone && (
                <label className="flex items-start gap-3">
                  <input
                    type="checkbox"
                    checked={smsConsent}
                    onChange={(e) => setSmsConsent(e.target.checked)}
                    className="h-8 w-8 shrink-0 accent-[#1f6d73]"
                  />
                  <span className="text-lg text-[#10454f] leading-snug">
                    Text me updates
                    {prompt.phoneLast4 && !phone.trim() && ` at my number ending in ${prompt.phoneLast4}`}
                    . I agree to receive text messages from New Song Fellowship Church. Up to 4
                    msgs/month. Msg &amp; data rates may apply. Reply STOP to cancel, HELP for help.
                    Consent is not a condition of membership or participation. Privacy policy:
                    newsongtn.cc/privacy-policy
                  </span>
                </label>
              )}
              {prompt.askEmailConsent && hasEmail && (
                <label className="flex items-start gap-3">
                  <input
                    type="checkbox"
                    checked={emailConsent}
                    onChange={(e) => setEmailConsent(e.target.checked)}
                    className="h-8 w-8 shrink-0 accent-[#1f6d73]"
                  />
                  <span className="text-lg text-[#10454f] leading-snug">
                    Email me the monthly newsletter and announcements. Unsubscribe anytime.
                  </span>
                </label>
              )}
              {!(prompt.askSmsConsent && hasPhone) && !(prompt.askEmailConsent && hasEmail) && (
                <p className="text-lg text-[#10454f]">
                  Enter a number or email above to choose how we keep in touch.
                </p>
              )}
            </div>

            {error && <p role="alert" className="text-lg font-semibold text-[#9b1c1c] mb-3">{error}</p>}

            <div className="flex gap-3">
              <button
                onClick={dismiss}
                className="checkin-focus flex-1 min-h-16 border-2 border-[#1f6d73] text-[#10454f] rounded-2xl text-xl font-semibold"
              >
                Not now
              </button>
              <button
                onClick={save}
                disabled={!canSave || saving}
                className="checkin-focus flex-1 min-h-16 bg-[#1f6d73] text-white rounded-2xl text-xl font-semibold disabled:bg-[#5f8f8c]"
              >
                {saving ? 'Saving...' : 'Save'}
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  )
}
