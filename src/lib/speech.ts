import { useCallback, useEffect, useRef, useState } from 'react'

interface DictationOptions {
  lang: string
  transcribe?: (blob: Blob) => Promise<string>
  forceCloud?: boolean
  /** The user dictates through Hex/Superwhisper instead of the mic. */
  keyboard?: boolean
}

type RecognitionCtor = new () => SpeechRecognitionLike

function getRecognition(): RecognitionCtor | null {
  if (typeof window === 'undefined') return null
  return window.SpeechRecognition || window.webkitSpeechRecognition || null
}

/** Bridge exposed by the native macOS app (Apple on-device speech recognition). */
interface NativeSpeechBridge {
  speechStart: (lang: string) => void
  speechStop: () => void
  scheduleNotifications?: (json: string) => void
  startLiveActivity?: (json: string) => void
  updateLiveActivity?: (json: string) => void
  endLiveActivity?: () => void
  version?: string
  platform?: string
}

interface NativeSpeechEvent {
  type: 'ready' | 'partial' | 'final' | 'error' | 'end'
  text?: string
  message?: string
}

declare global {
  interface Window {
    noctaNative?: NativeSpeechBridge
    __noctaSpeechEvent?: (event: NativeSpeechEvent) => void
  }
}

function getNativeBridge(): NativeSpeechBridge | null {
  if (typeof window === 'undefined') return null
  const bridge = window.noctaNative
  return bridge && typeof bridge.speechStart === 'function' ? bridge : null
}

export function useDictation({ lang, transcribe, forceCloud = false, keyboard = false }: DictationOptions) {
  const [listening, setListening] = useState(false)
  const [interim, setInterim] = useState('')
  const [transcript, setTranscript] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [mode, setMode] = useState<'native' | 'recorder' | null>(null)
  const recognitionRef = useRef<SpeechRecognitionLike | null>(null)
  const recorderRef = useRef<MediaRecorder | null>(null)
  const streamRef = useRef<MediaStream | null>(null)
  const chunksRef = useRef<Blob[]>([])
  const activeRef = useRef(false)
  const finalRef = useRef('')
  const transcribeRef = useRef(transcribe)
  transcribeRef.current = transcribe
  const langRef = useRef(lang)
  langRef.current = lang
  const keyboardRef = useRef(keyboard)
  keyboardRef.current = keyboard
  const usingNativeRef = useRef(false)
  const nativeWatchdogRef = useRef<number | null>(null)

  const clearNativeWatchdog = () => {
    if (nativeWatchdogRef.current) {
      window.clearTimeout(nativeWatchdogRef.current)
      nativeWatchdogRef.current = null
    }
  }

  const stop = useCallback(() => {
    activeRef.current = false
    setListening(false)
    setInterim('')
    clearNativeWatchdog()
    if (usingNativeRef.current) {
      usingNativeRef.current = false
      try {
        getNativeBridge()?.speechStop()
      } catch {
        // bridge already closed
      }
    }
    try {
      recognitionRef.current?.stop()
    } catch {
      // already stopped
    }
    recognitionRef.current = null
    if (recorderRef.current && recorderRef.current.state !== 'inactive') {
      recorderRef.current.stop()
    }
  }, [])

  /**
   * Uses the macOS app's native recognizer. WKWebView has no Web Speech API,
   * so this is the only way to get instant dictation inside the app.
   */
  const startNativeApp = useCallback(() => {
    const bridge = getNativeBridge()
    if (!bridge) return false
    try {
      finalRef.current = ''
      setTranscript('')
      setInterim('')
      setError(null)
      setMode('native')
      usingNativeRef.current = true
      activeRef.current = true
      window.__noctaSpeechEvent = (event) => {
        if (event.type === 'ready') {
          clearNativeWatchdog()
          return
        }
        if (event.type === 'partial') {
          const text = (event.text || '').trim()
          if (text) {
            setInterim(text)
            setTranscript(text)
          }
        } else if (event.type === 'final') {
          clearNativeWatchdog()
          const text = (event.text || '').trim()
          if (text) {
            finalRef.current = text
            setTranscript(text)
          }
          setInterim('')
        } else if (event.type === 'error') {
          clearNativeWatchdog()
          setError(event.message || 'Speech recognition failed.')
          setInterim('')
        } else if (event.type === 'end') {
          clearNativeWatchdog()
          usingNativeRef.current = false
          activeRef.current = false
          setListening(false)
          setInterim('')
        }
      }
      bridge.speechStart(langRef.current)
      setListening(true)
      clearNativeWatchdog()
      // If the native side never confirms, recover instead of staying stuck.
      nativeWatchdogRef.current = window.setTimeout(() => {
        nativeWatchdogRef.current = null
        if (!activeRef.current) return
        try {
          getNativeBridge()?.speechStop()
        } catch {
          // ignore
        }
        usingNativeRef.current = false
        activeRef.current = false
        setListening(false)
        setInterim('')
        setError('Dictation did not start. Try again.')
      }, 8000)
      return true
    } catch {
      usingNativeRef.current = false
      setError('Could not start on-device speech recognition.')
      return false
    }
  }, [])

  const startNative = useCallback(() => {
    const Ctor = getRecognition()
    if (!Ctor) return false
    try {
      const recognition = new Ctor()
      recognition.lang = langRef.current
      recognition.continuous = true
      recognition.interimResults = true
      finalRef.current = ''
      setTranscript('')
      setInterim('')
      setError(null)
      setMode('native')
      activeRef.current = true
      recognition.onresult = (event) => {
        let finalText = ''
        let interimText = ''
        for (let i = event.resultIndex; i < event.results.length; i++) {
          const result = event.results[i]
          const text = result[0]?.transcript || ''
          if (result.isFinal) finalText += text
          else interimText += text
        }
        if (finalText) finalRef.current = `${finalRef.current}${finalText} `
        setInterim(interimText.trim())
        setTranscript(`${finalRef.current}${interimText}`.replace(/\s+/g, ' ').trim())
      }
      recognition.onerror = (event) => {
        if (event.error === 'not-allowed' || event.error === 'service-not-allowed') {
          setError('Microphone access was blocked. Allow it in your browser settings.')
          activeRef.current = false
          setListening(false)
        } else if (event.error === 'no-speech') {
          setError('No speech detected. Try again a little closer to the mic.')
        } else if (event.error === 'network') {
          setError('Speech recognition needs a network connection in this browser.')
        } else if (event.error !== 'aborted') {
          setError('Speech recognition stopped unexpectedly.')
        }
      }
      recognition.onend = () => {
        if (activeRef.current) {
          try {
            recognition.start()
          } catch {
            activeRef.current = false
            setListening(false)
          }
        } else {
          setListening(false)
          setInterim('')
        }
      }
      recognition.start()
      recognitionRef.current = recognition
      setListening(true)
      return true
    } catch {
      setError('Could not start speech recognition.')
      return false
    }
  }, [])

  const startRecorder = useCallback(async () => {
    if (!transcribeRef.current) {
      setError('Voice input is not supported in this browser, and no transcription fallback is available.')
      return
    }
    if (!navigator.mediaDevices?.getUserMedia) {
      setError('This browser cannot access the microphone.')
      return
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true })
      streamRef.current = stream
      const recorder = new MediaRecorder(stream)
      recorderRef.current = recorder
      chunksRef.current = []
      setTranscript('')
      setInterim('')
      setError(null)
      setMode('recorder')
      recorder.ondataavailable = (event) => {
        if (event.data.size > 0) chunksRef.current.push(event.data)
      }
      recorder.onstop = async () => {
        stream.getTracks().forEach((track) => track.stop())
        streamRef.current = null
        const blob = new Blob(chunksRef.current, { type: recorder.mimeType || 'audio/webm' })
        setListening(false)
        activeRef.current = false
        if (!blob.size || !transcribeRef.current) return
        setInterim('Transcribing…')
        try {
          const text = await transcribeRef.current(blob)
          setTranscript(text)
          setInterim('')
        } catch (err) {
          setError((err as Error).message || 'Transcription failed.')
          setInterim('')
        }
      }
      recorder.start()
      setListening(true)
    } catch {
      setError('Microphone access was denied. Allow it in your browser settings.')
      setListening(false)
    }
  }, [])

  const start = useCallback(async () => {
    if (activeRef.current) return
    if (keyboardRef.current) {
      setError('Keyboard dictation is on — dictate with Hex or Superwhisper.')
      return
    }
    const started = forceCloud ? false : startNativeApp() || startNative()
    if (!started) await startRecorder()
  }, [forceCloud, startNative, startNativeApp, startRecorder])

  const toggle = useCallback(() => {
    if (activeRef.current || listening) stop()
    else void start()
  }, [listening, start, stop])

  useEffect(() => {
    return () => {
      activeRef.current = false
      clearNativeWatchdog()
      if (usingNativeRef.current) {
        usingNativeRef.current = false
        try {
          getNativeBridge()?.speechStop()
        } catch {
          // ignore
        }
      }
      try {
        recognitionRef.current?.abort()
      } catch {
        // ignore
      }
      if (recorderRef.current && recorderRef.current.state !== 'inactive') {
        try {
          recorderRef.current.stop()
        } catch {
          // ignore
        }
      }
      streamRef.current?.getTracks().forEach((track) => track.stop())
    }
  }, [])

  return {
    listening,
    interim,
    transcript,
    error,
    mode,
    available: forceCloud
      ? Boolean(transcribe)
      : Boolean(getNativeBridge()) || Boolean(getRecognition()) || Boolean(transcribe),
    nativeSupported: !forceCloud && (Boolean(getNativeBridge()) || Boolean(getRecognition())),
    start,
    stop,
    toggle,
    reset: () => {
      setTranscript('')
      setInterim('')
      setError(null)
      finalRef.current = ''
    },
    setError,
  }
}
