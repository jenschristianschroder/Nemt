import { useEffect, useRef, useState } from 'react'
import { Mic, Square } from 'lucide-react'
import { post } from './session'

export function dataURL(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result))
    reader.onerror = () => reject(Error('Filen kunne ikke åbnes.'))
    reader.readAsDataURL(blob)
  })
}
export function Voice({
  onText,
  shopping = false,
}: {
  onText: (text: string) => void | Promise<void>
  shopping?: boolean
}) {
  const recorder = useRef<MediaRecorder | null>(null)
  const mounted = useRef(true)
  const [clip, set] = useState(''),
    [status, show] = useState(''),
    [busy, wait] = useState(false),
    [recording, record] = useState(false)
  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
      recorder.current?.stream.getTracks().forEach((t) => t.stop())
    }
  }, [])
  async function start() {
    let stream: MediaStream | undefined
    try {
      wait(true)
      show('')
      set('')
      stream = await navigator.mediaDevices.getUserMedia({ audio: true })
      if (!mounted.current) {
        stream.getTracks().forEach((t) => t.stop())
        return
      }
      const type = ['audio/mp4', 'audio/webm', 'audio/ogg'].find((t) =>
        MediaRecorder.isTypeSupported(t),
      )
      if (!type) throw Error()
      const r = new MediaRecorder(stream, { mimeType: type, audioBitsPerSecond: 48000 })
      recorder.current = r
      const parts: Blob[] = []
      r.ondataavailable = (e) => parts.push(e.data)
      r.onstop = async () => {
        r.stream.getTracks().forEach((t) => t.stop())
        if (!mounted.current) return
        record(false)
        const audio = new Blob(parts, { type })
        if (audio.size > 2800000 || !audio.size) show('Prøv en kortere optagelse.')
        else set(await dataURL(audio))
      }
      r.start()
      record(true)
      setTimeout(() => {
        if (r.state === 'recording') r.stop()
      }, 60000)
    } catch {
      stream?.getTracks().forEach((t) => t.stop())
      show('Giv adgang til mikrofonen, eller brug diktering på tastaturet.')
    } finally {
      wait(false)
    }
  }
  return (
    <>
      <button
        className="outline"
        disabled={busy}
        onClick={() => (recording ? recorder.current?.stop() : void start())}
      >
        {recording ? (
          <>
            <Square />
            Stop optagelsen
          </>
        ) : (
          <>
            <Mic />
            {clip ? 'Optag igen' : 'Start optagelse'}
          </>
        )}
      </button>
      {clip && (
        <>
          <audio controls src={clip} />
          <button
            className="outline"
            disabled={busy}
            onClick={async () => {
              wait(true)
              show('')
              try {
                const { text } = await post({ action: 'transcribe', audio: clip }, 'calendar')
                if (!text) throw Error()
                if (mounted.current) await onText(text)
              } catch {
                show(
                  shopping
                    ? 'Kunne ikke finde varer. Prøv igen eller skriv dem.'
                    : 'Kunne ikke høre en plan. Prøv igen.',
                )
              } finally {
                wait(false)
              }
            }}
          >
            {busy
              ? 'Lytter …'
              : shopping
                ? 'Send lyd til OpenAI og vis varer'
                : 'Send lyd til OpenAI og vis tekst'}
          </button>
        </>
      )}
      <small role="status">
        {status ||
          (shopping
            ? 'Op til ét minut på dansk. Du kan rette varerne inden du gemmer.'
            : 'Op til ét minut på dansk. Du kan lytte og rette teksten først.')}
      </small>
    </>
  )
}
