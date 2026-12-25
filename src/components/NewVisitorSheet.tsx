'use client'

import { useState } from 'react'

type Props = {
  /** What the greeter searched for, to save typing it twice. */
  initialName?: string
  open: boolean
  onClose: () => void
  onSave: (visitor: {
    first_name: string
    last_name: string
    phone?: string
    email?: string
    sms_consent?: boolean
    family_guest?: boolean
    visitor_type: string
    referral_source?: string
  }, checkIn: boolean) => Promise<boolean>
}

export default function NewVisitorSheet({ initialName = '', open, onClose, onSave }: Props) {
  const [firstName, setFirstName] = useState(() => initialName.split(/\s+/)[0])
  const [lastName, setLastName] = useState(() => initialName.split(/\s+/).slice(1).join(' '))
  const [phone, setPhone] = useState('')
  const [email, setEmail] = useState('')
  const [smsConsent, setSmsConsent] = useState(false)
  const [familyGuest, setFamilyGuest] = useState(false)
  const [visitorType, setVisitorType] = useState('first_time')
  const [referralSource, setReferralSource] = useState('')
  const [saving, setSaving] = useState(false)
  const [failed, setFailed] = useState(false)

  const reset = () => {
    setFirstName('')
    setLastName('')
    setPhone('')
    setEmail('')
    setSmsConsent(false)
    setFamilyGuest(false)
    setVisitorType('first_time')
    setReferralSource('')
  }

  const handleSave = async (checkIn: boolean) => {
    if (!firstName.trim() || !lastName.trim()) return
    setSaving(true)
    setFailed(false)
    try {
      const saved = await onSave({
        first_name: firstName.trim(),
        last_name: lastName.trim(),
        phone: phone.trim() || undefined,
        email: email.trim() || undefined,
        sms_consent: smsConsent && !!phone.trim(),
        family_guest: familyGuest,
        visitor_type: visitorType,
        referral_source: referralSource || undefined,
      }, checkIn)
      // Keep what was typed when it didn't save.
      if (!saved) {
        setFailed(true)
        return
      }
      reset()
      onClose()
    } finally {
      setSaving(false)
    }
  }

  if (!open) return null

  return (
    <div className="fixed inset-0 z-50">
      {/* Backdrop */}
      <div className="absolute inset-0 bg-black/50 fade-in" onClick={onClose} />

      {/* Sheet */}
      <div className="absolute bottom-0 left-0 right-0 bg-white rounded-t-3xl slide-up max-h-[92vh] overflow-y-auto mx-auto max-w-2xl">
        {/* Handle */}
        <div className="flex justify-center pt-3 pb-2">
          <div className="w-10 h-1 bg-gray-300 rounded-full" />
        </div>

        <div className="px-6 pb-8">
          <h2 className="text-2xl font-bold text-[#10454f]">New visitor</h2>
          <p className="text-lg text-[#1f6d73] mb-4">Add someone new to the directory</p>

          {/* Visitor Type */}
          <div className="flex gap-2 mb-5">
            {[
              { value: 'first_time', label: 'First Time' },
              { value: 'returning', label: 'Returning' },
            ].map((type) => (
              <button
                key={type.value}
                type="button"
                aria-pressed={visitorType === type.value}
                onClick={() => setVisitorType(type.value)}
                className={`checkin-focus min-h-12 px-5 rounded-xl border-2 text-lg font-semibold ${
                  visitorType === type.value
                    ? 'border-[#10454f] bg-[#10454f] text-white'
                    : 'border-[#cfe3e1] bg-white text-[#10454f]'
                }`}
              >
                {type.label}
              </button>
            ))}
          </div>

          {/* Family guest: no follow-up from the church */}
          <label className="flex items-start gap-3 mb-5 px-4 py-3 bg-[#eef6f5] rounded-xl text-lg text-[#10454f]">
            <input
              type="checkbox"
              checked={familyGuest}
              onChange={(e) => setFamilyGuest(e.target.checked)}
              className="h-7 w-7 shrink-0 accent-[#1f6d73]"
            />
            <span>
              <span className="font-medium text-[#10454f]">Visiting with family, no follow-up</span>
              <span className="block text-base text-[#1f6d73]">
                For relatives visiting with someone who comes here. They won&apos;t get a follow-up or a thank-you text.
              </span>
            </span>
          </label>

          {/* Name Fields */}
          <div className="grid grid-cols-2 gap-3 mb-3">
            <div>
              <label htmlFor="nv-first" className="text-lg font-medium text-[#10454f] mb-1 block">First name</label>
              <input
                type="text"
                id="nv-first"
                value={firstName}
                onChange={(e) => setFirstName(e.target.value)}
                className="w-full min-h-14 px-4 bg-white border-2 border-[#9fbfbc] rounded-xl text-xl text-[#10454f] placeholder-[#5b7a78] checkin-focus"
                autoCapitalize="words"
              />
            </div>
            <div>
              <label htmlFor="nv-last" className="text-lg font-medium text-[#10454f] mb-1 block">Last name</label>
              <input
                type="text"
                id="nv-last"
                value={lastName}
                onChange={(e) => setLastName(e.target.value)}
                className="w-full min-h-14 px-4 bg-white border-2 border-[#9fbfbc] rounded-xl text-xl text-[#10454f] placeholder-[#5b7a78] checkin-focus"
                autoCapitalize="words"
              />
            </div>
          </div>

          {/* Phone */}
          <div className="mb-3">
            <label htmlFor="nv-phone" className="text-lg font-medium text-[#10454f] mb-1 block">Phone</label>
            <input
              type="tel"
              id="nv-phone"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              placeholder="(555) 123-4567"
              className="w-full min-h-14 px-4 bg-white border-2 border-[#9fbfbc] rounded-xl text-xl text-[#10454f] placeholder-[#5b7a78] checkin-focus"
            />
            {phone.trim() && (
              <label className="flex min-h-12 items-center gap-3 mt-1 text-lg text-[#10454f]">
                <input
                  type="checkbox"
                  checked={smsConsent}
                  onChange={(e) => setSmsConsent(e.target.checked)}
                  className="h-7 w-7 shrink-0 accent-[#1f6d73]"
                />
                They said it&apos;s OK to text them updates
              </label>
            )}
          </div>

          {/* Email */}
          <div className="mb-3">
            <label htmlFor="nv-email" className="text-lg font-medium text-[#10454f] mb-1 block">Email</label>
            <input
              type="email"
              id="nv-email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="email@example.com"
              className="w-full min-h-14 px-4 bg-white border-2 border-[#9fbfbc] rounded-xl text-xl text-[#10454f] placeholder-[#5b7a78] checkin-focus"
            />
          </div>

          {/* How did you hear about us */}
          <div className="mb-6">
            <label htmlFor="nv-source" className="text-lg font-medium text-[#10454f] mb-1 block">How did you hear about us?</label>
            <select
              id="nv-source"
              value={referralSource}
              onChange={(e) => setReferralSource(e.target.value)}
              className="w-full min-h-14 px-4 bg-white border-2 border-[#9fbfbc] rounded-xl text-xl text-[#10454f] checkin-focus appearance-none"
            >
              <option value="">Select...</option>
              <option value="friend">Friend / Family</option>
              <option value="online">Online Search</option>
              <option value="social_media">Social Media</option>
              <option value="drive_by">Drove By</option>
              <option value="event">Community Event</option>
              <option value="other">Other</option>
            </select>
          </div>

          {failed && (
            <p role="alert" className="mb-4 rounded-xl bg-[#9b1c1c] px-4 py-3 text-lg font-semibold text-white">
              That didn&apos;t save. Nothing you typed is lost, so please try again.
            </p>
          )}

          {/* Action Buttons */}
          <div className="flex gap-3">
            <button
              onClick={() => handleSave(false)}
              disabled={!firstName.trim() || !lastName.trim() || saving}
              className="checkin-focus flex-1 min-h-16 border-2 border-[#1f6d73] text-[#10454f] rounded-2xl text-lg font-semibold disabled:opacity-50"
            >
              Save for later
            </button>
            <button
              onClick={() => handleSave(true)}
              disabled={!firstName.trim() || !lastName.trim() || saving}
              className="checkin-focus flex-1 min-h-16 bg-[#1f6d73] text-white rounded-2xl text-lg font-semibold disabled:bg-[#5f8f8c]"
            >
              {saving ? 'Saving…' : 'Save and check in'}
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}
