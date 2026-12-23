import { Button } from '#/components/ui/button'
import { Dialog, DialogContent, DialogTitle } from '#/components/ui/dialog'
import type { PhotoReader } from '#/lib/photo-reader'
import { Camera } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'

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
  reader: PhotoReader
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
  reader: PhotoReader
  onCancel: () => void
  onDone: (photos: File[]) => void
}) {
  const { t } = useTranslation(['devices', 'common'])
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

  useEffect(() => reader.prepare(), [reader])

  useEffect(() => {
    const created = urls.current
    return () => created.forEach((url) => URL.revokeObjectURL(url))
  }, [])

  useEffect(() => () => unused.current.forEach(reader.drop), [reader])

  function done(more: File[] = []) {
    unused.current = []
    onDone([...shots.map(({ file }) => file), ...more])
  }

  async function take() {
    const view = video.current
    if (!view) return

    setTaking(true)
    const canvas = document.createElement('canvas')
    canvas.width = view.videoWidth
    canvas.height = view.videoHeight
    canvas.getContext('2d')?.drawImage(view, 0, 0)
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
    reader.read(file)
  }

  return (
    <>
      <DialogTitle className="sr-only">{t('camera.title')}</DialogTitle>

      <div className="relative min-h-0 flex-1">
        <video
          ref={video}
          muted
          playsInline
          hidden={state === 'failed'}
          className="size-full object-contain"
        />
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
