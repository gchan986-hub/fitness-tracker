import { useState } from 'react'
import { buildFeedback, currentInfo } from '../lib/feedback'

interface Props {
  logStyle: string
}

/** Lets testers write a note and send it through their phone's share sheet (or copy it if sharing isn't available). */
export function FeedbackCard({ logStyle }: Props) {
  const [message, setMessage] = useState('')
  const [includeInfo, setIncludeInfo] = useState(true)
  const [status, setStatus] = useState('')

  const send = async () => {
    const text = buildFeedback(message, includeInfo ? currentInfo(logStyle) : undefined)
    setStatus('')
    if (navigator.share) {
      try {
        await navigator.share({ title: 'Workout app feedback', text })
        setStatus('Thanks for the feedback!')
        setMessage('')
        return
      } catch (err) {
        if ((err as Error).name === 'AbortError') return // closed the share sheet
      }
    }
    try {
      await navigator.clipboard.writeText(text)
      setStatus('Copied. Paste it into a message to the person who shared the app with you.')
    } catch {
      setStatus('Could not share or copy. Please send a screenshot of this note instead.')
    }
  }

  return (
    <div className="card feedback">
      <h3>Send feedback</h3>
      <p className="muted">Something confusing, broken or missing? Write it here, then send it to whoever shared the app with you.</p>
      <label className="field">
        Your feedback
        <textarea rows={3} value={message} onChange={(e) => setMessage(e.target.value)} placeholder="e.g. I couldn't find…" />
      </label>
      <label className="radio">
        <input type="checkbox" checked={includeInfo} onChange={(e) => setIncludeInfo(e.target.checked)} /> Include app
        version and phone type
      </label>
      <div className="actions">
        <button type="button" className="primary" disabled={!message.trim()} onClick={() => void send()}>
          Send feedback
        </button>
      </div>
      {status && <p role="status">{status}</p>}
    </div>
  )
}
