import { Button } from '#/components/ui/button'
import { Dialog, DialogContent, DialogTitle } from '#/components/ui/dialog'
import type { PhotoReader } from '#/lib/photo-reader'
import { Camera } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import type { PointerEvent } from 'react'
import { useTranslation } from 'react-i18next'

const ZOOM_LEVELS = [1, 2, 3, 5]
const MAX_ZOOM = 5

/**
 * A camera within the app, for taking several photos in a row. Where it cannot
 * be opened, it offers the phone's own camera instead.
 */
export function CameraDialog({
  open,
  onOpenChange,
  reader,
  onDone,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  /** Reads the photos while more are being taken. */
  reader?: PhotoReader
  onDone: (photos: File[]) => void
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        showCloseButton={false}
        className="top-0 left-0 flex h-dvh max-w-none translate-x-0 translate-y-0 flex-col gap-0 rounded-none bg-black p-0 text-white ring-0 sm:max-w-none"
      >
        <Viewfinder
          reader={reader}
          onCancel={() => onOpenChange(false)}
          onDone={(photos) => {
            onOpenChange(false)
            onDone(photos)
          }}
        />
      </DialogContent>
    </Dialog>
  )
}

function Viewfinder({
  reader,
  onCancel,
  onDone,
}: {
  reader?: PhotoReader
  onCancel: () => void
  onDone: (photos: File[]) => void
}) {
  const { t, i18n } = useTranslation(['devices', 'common'])
  const { zoom, cropped, setZoom, setCamera } = useZoom()
  const pinch = usePinch(zoom, setZoom)
  const video = useRef<HTMLVideoElement>(null)
  const phoneCamera = useRef<HTMLInputElement>(null)
  const urls = useRef<string[]>([])
  /** Shots to stop reading when the camera is closed without using them. */
  const unused = useRef<File[]>([])
  const [state, setState] = useState<'starting' | 'ready' | 'failed'>(
    'starting',
  )
  const [taking, setTaking] = useState(false)
  const [shots, setShots] = useState<Array<{ file: File; url: string }>>([])

  useEffect(() => {
    const view = video.current
    const closed = new AbortController()
    const left = () => closed.signal.aborted
    let stream: MediaStream | undefined

    async function start() {
      // Small print needs all the detail the camera can give.
      const opened = await navigator.mediaDevices.getUserMedia({
        video: {
          facingMode: 'environment',
          width: { ideal: 3840 },
          height: { ideal: 2160 },
        },
      })
      stream = opened
      if (left() || !view) {
        stop()
        return
      }

      opened.getVideoTracks()[0].onended = () => setState('failed')
      setCamera(opened.getVideoTracks()[0])
      view.srcObject = opened
      await view.play()
      if (!left()) setState('ready')
    }

    function stop() {
      closed.abort()
      stream?.getTracks().forEach((track) => track.stop())
      if (view) view.srcObject = null
    }

    void start().catch(() => {
      if (!left()) setState('failed')
      stop()
    })

    return stop
  }, [])

  useEffect(() => reader?.prepare(), [reader])

  useEffect(() => {
    const created = urls.current
    return () => created.forEach((url) => URL.revokeObjectURL(url))
  }, [])

  useEffect(
    () => () => unused.current.forEach((file) => reader?.drop(file)),
    [reader],
  )

  function done(more: File[] = []) {
    unused.current = []
    onDone([...shots.map(({ file }) => file), ...more])
  }

  async function take() {
    const view = video.current
    if (!view) return

    setTaking(true)
    const canvas = document.createElement('canvas')
    // Only what is seen on the screen, which is less than the camera's picture
    // when that is enlarged.
    const scale =
      cropped *
      Math.min(
        view.clientWidth / view.videoWidth,
        view.clientHeight / view.videoHeight,
      )
    const width = Math.min(view.videoWidth, view.clientWidth / scale)
    const height = Math.min(view.videoHeight, view.clientHeight / scale)
    canvas.width = Math.round(width)
    canvas.height = Math.round(height)
    canvas
      .getContext('2d')
      ?.drawImage(
        view,
        (view.videoWidth - width) / 2,
        (view.videoHeight - height) / 2,
        width,
        height,
        0,
        0,
        canvas.width,
        canvas.height,
      )
    const photo = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob(resolve, 'image/jpeg', 0.92),
    )
    setTaking(false)
    if (!photo) {
      setState('failed')
      return
    }

    const url = URL.createObjectURL(photo)
    urls.current.push(url)
    const time = new Date().toISOString().slice(0, 19).replace(/[T:]/g, '-')
    const file = new File([photo], `photo-${time}-${urls.current.length}.jpg`, {
      type: photo.type,
    })
    setShots((current) => [...current, { file, url }])
    unused.current.push(file)
    reader?.read(file)
  }

  return (
    <>
      <DialogTitle className="sr-only">{t('camera.title')}</DialogTitle>

      <div
        className="relative min-h-0 flex-1 touch-none overflow-hidden"
        {...pinch}
      >
        <video
          ref={video}
          muted
          playsInline
          hidden={state === 'failed'}
          className="size-full object-contain"
          style={{ transform: `scale(${cropped})` }}
        />
        {state === 'ready' && (
          <div className="absolute inset-x-0 bottom-3 mx-auto flex w-fit gap-1 rounded-full bg-black/50 p-1">
            {ZOOM_LEVELS.map((level, index) => {
              const next = ZOOM_LEVELS.at(index + 1) ?? Infinity
              const current = zoom >= level && zoom < next
              const shown = (current ? zoom : level).toLocaleString(
                i18n.language,
                { maximumFractionDigits: 1 },
              )

              return (
                <button
                  key={level}
                  type="button"
                  aria-label={t('camera.zoom', { level: shown })}
                  aria-pressed={current}
                  onClick={() => setZoom(level)}
                  className="size-11 cursor-pointer rounded-full text-sm tabular-nums outline-none focus-visible:ring-2 focus-visible:ring-white aria-pressed:bg-white aria-pressed:font-medium aria-pressed:text-black"
                >
                  {shown}×
                </button>
              )
            })}
          </div>
        )}
        {state !== 'ready' && (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-4 p-6 text-center">
            <p role="status">{t(`camera.${state}`)}</p>
            {state === 'failed' && (
              <>
                <input
                  ref={phoneCamera}
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  capture="environment"
                  hidden
                  onChange={(event) => {
                    const photo = event.target.files?.[0]
                    if (photo) done([photo])
                  }}
                />
                <Button
                  type="button"
                  variant="secondary"
                  onClick={() => phoneCamera.current?.click()}
                >
                  <Camera />
                  {t('camera.usePhone')}
                </Button>
              </>
            )}
          </div>
        )}
      </div>

      {shots.length > 0 && (
        <ul className="flex shrink-0 gap-2 overflow-x-auto px-4 pt-3">
          {shots.map(({ url }, index) => (
            <li key={url} className="shrink-0">
              <img
                src={url}
                alt={t('camera.shot', { number: index + 1 })}
                className="size-14 rounded-md object-cover"
              />
            </li>
          ))}
        </ul>
      )}

      <div className="grid shrink-0 grid-cols-3 items-center px-4 pt-4 pb-[max(1rem,env(safe-area-inset-bottom))]">
        <Button
          type="button"
          variant="ghost"
          size="lg"
          className="justify-self-start text-white hover:bg-white/15 hover:text-white"
          onClick={onCancel}
        >
          {t('common:actions.cancel')}
        </Button>
        <button
          type="button"
          aria-label={t('photos.take')}
          disabled={state !== 'ready' || taking}
          onClick={() => void take()}
          className="size-18 cursor-pointer justify-self-center rounded-full border-4 border-black bg-white ring-3 ring-white outline-none focus-visible:ring-primary active:scale-95 disabled:opacity-40"
        />
        {shots.length > 0 && (
          <Button
            type="button"
            size="lg"
            className="justify-self-end"
            disabled={taking}
            onClick={() => done()}
          >
            {t('camera.done', { number: shots.length })}
          </Button>
        )}
      </div>
    </>
  )
}

/**
 * Zooms with the camera itself as far as it can, which keeps the detail, and
 * leaves the rest to be cropped from its picture.
 */
function useZoom() {
  const camera = useRef<{
    track: MediaStreamTrack
    normal: number
    min: number
    max: number
  }>(undefined)
  const wanted = useRef(1)
  const applying = useRef(false)
  const [zoom, showZoom] = useState(1)
  const [byCamera, setByCamera] = useState(1)

  /** Not every browser can zoom the camera, and the types leave it out. */
  function setCamera(track: MediaStreamTrack) {
    const { zoom: range } = ((
      track as Partial<MediaStreamTrack>
    ).getCapabilities?.() ?? {}) as { zoom?: { min: number; max: number } }
    const { zoom: normal } = track.getSettings() as { zoom?: number }
    camera.current = range && normal ? { track, normal, ...range } : undefined
  }

  async function apply() {
    if (!camera.current || applying.current) return

    const { track, normal, min, max } = camera.current
    applying.current = true
    try {
      let applied: number | undefined
      while (applied !== wanted.current) {
        applied = wanted.current
        const value = Math.min(max, Math.max(min, normal * applied))
        await track.applyConstraints({
          advanced: [{ zoom: value } as MediaTrackConstraintSet],
        })
        setByCamera(value / normal)
      }
    } catch {
      camera.current = undefined
    } finally {
      applying.current = false
    }
  }

  function setZoom(value: number) {
    wanted.current = Math.min(MAX_ZOOM, Math.max(1, value))
    showZoom(wanted.current)
    void apply()
  }

  return { zoom, cropped: Math.max(1, zoom / byCamera), setZoom, setCamera }
}

/** Two fingers moving apart or together change the zoom. */
function usePinch(zoom: number, setZoom: (zoom: number) => void) {
  const fingers = useRef(new Map<number, { x: number; y: number }>())
  const start = useRef({ distance: 1, zoom: 1 })

  function distance() {
    const [a, b] = [...fingers.current.values()]
    return Math.max(1, Math.hypot(a.x - b.x, a.y - b.y))
  }

  function release(event: PointerEvent) {
    fingers.current.delete(event.pointerId)
  }

  return {
    onPointerDown(event: PointerEvent) {
      fingers.current.set(event.pointerId, {
        x: event.clientX,
        y: event.clientY,
      })
      if (fingers.current.size === 2) {
        start.current = { distance: distance(), zoom }
      }
    },
    onPointerMove(event: PointerEvent) {
      if (!fingers.current.has(event.pointerId)) return

      fingers.current.set(event.pointerId, {
        x: event.clientX,
        y: event.clientY,
      })
      if (fingers.current.size === 2) {
        setZoom((start.current.zoom * distance()) / start.current.distance)
      }
    },
    onPointerUp: release,
    onPointerCancel: release,
    onPointerLeave: release,
  }
}
