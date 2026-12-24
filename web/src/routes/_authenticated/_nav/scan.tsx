import { listDevices } from '#/api/devices/devices'
import { ListDevicesStatusItem } from '#/api/model'
import { Panel } from '#/components/panel'
import { Button } from '#/components/ui/button'
import { Field, FieldError, FieldLabel } from '#/components/ui/field'
import { Input } from '#/components/ui/input'
import { deviceIdFromLabel } from '#/lib/device-label'
import { createFileRoute, useNavigate } from '@tanstack/react-router'
import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'

export const Route = createFileRoute('/_authenticated/_nav/scan')({
  component: ScanLabel,
})

function ScanLabel() {
  const { t } = useTranslation('labels')
  const navigate = useNavigate()

  function openDevice(deviceId: string) {
    void navigate({ to: '/devices/$deviceId', params: { deviceId } })
  }

  return (
    <Panel title={t('scan.title')}>
      <div className="mx-auto flex w-full max-w-md flex-col gap-4">
        <CameraScanner onDevice={openDevice} />
        <CodeForm onDevice={openDevice} />
      </div>
    </Panel>
  )
}

type CameraState = 'starting' | 'scanning' | 'insecure' | 'noCamera' | 'blocked'

/** Milliseconds between two looks at the camera. */
const SCAN_INTERVAL = 120

/** The longest edge of the picture a code is looked for in. */
const SCAN_SIZE = 720

function CameraScanner({ onDevice }: { onDevice: (deviceId: string) => void }) {
  const { t } = useTranslation('labels')
  const videoRef = useRef<HTMLVideoElement>(null)
  const onDeviceRef = useRef(onDevice)
  const [state, setState] = useState<CameraState>(
    window.isSecureContext ? 'starting' : 'insecure',
  )
  const [notLabel, setNotLabel] = useState(false)
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    onDeviceRef.current = onDevice
  })

  useEffect(() => {
    const video = videoRef.current
    if (!video || !window.isSecureContext) return

    const stop = new AbortController()
    const left = () => stop.signal.aborted
    let stream: MediaStream | undefined
    let timer: number | undefined

    function report(next: CameraState) {
      if (!left()) setState(next)
    }

    function stopCamera() {
      stop.abort()
      window.clearTimeout(timer)
      stream?.getTracks().forEach((track) => track.stop())
      if (video) video.srcObject = null
    }

    async function start(camera: HTMLVideoElement) {
      const devices = await navigator.mediaDevices.enumerateDevices()
      if (!devices.some((device) => device.kind === 'videoinput')) {
        report('noCamera')
        return
      }
      if (left()) return

      const opened = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'environment', width: { ideal: 1280 } },
      })
      stream = opened
      if (left()) {
        stopCamera()
        return
      }

      camera.srcObject = opened
      const [{ readBarcodes }] = await Promise.all([
        import('#/lib/barcode-reader'),
        camera.play(),
      ])
      report('scanning')

      const canvas = document.createElement('canvas')
      const context = canvas.getContext('2d', { willReadFrequently: true })

      async function scan() {
        if (context && !document.hidden && camera.videoWidth > 0) {
          const results = await readBarcodes(
            scanRegion(camera, canvas, context),
            { formats: ['QRCode'], maxNumberOfSymbols: 1 },
          )
          if (left()) return

          if (results.length > 0) {
            const deviceId = deviceIdFromLabel(results[0].text)
            setNotLabel(!deviceId)
            if (deviceId) {
              stopCamera()
              onDeviceRef.current(deviceId)
              return
            }
          }
        }

        timer = window.setTimeout(() => void scan().catch(fail), SCAN_INTERVAL)
      }
      await scan()
    }

    function fail() {
      report('blocked')
      stopCamera()
    }
    void start(video).catch(fail)

    return stopCamera
  }, [attempt])

  const running = state === 'starting' || state === 'scanning'

  return (
    <div className="flex flex-col gap-2">
      <div
        hidden={!running}
        className="relative aspect-square overflow-hidden rounded-lg border bg-black"
      >
        <video
          ref={videoRef}
          muted
          playsInline
          className="size-full object-cover"
        />
        {state === 'scanning' && (
          <div
            aria-hidden
            className="pointer-events-none absolute inset-1/6 rounded-xl border-2 border-white/80"
          />
        )}
      </div>
      <p
        role="status"
        className={
          notLabel && running
            ? 'text-sm text-destructive'
            : 'text-sm text-muted-foreground'
        }
      >
        {state === 'scanning'
          ? t(notLabel ? 'scan.notLabel' : 'scan.hint')
          : t(`scan.${state}`)}
      </p>
      {state === 'blocked' && (
        <Button
          variant="outline"
          size="sm"
          className="self-start"
          onClick={() => {
            setState('starting')
            setAttempt(attempt + 1)
          }}
        >
          {t('scan.retry')}
        </Button>
      )}
    </div>
  )
}

/** The middle square of the frame, which is what the page shows of it. */
function scanRegion(
  video: HTMLVideoElement,
  canvas: HTMLCanvasElement,
  context: CanvasRenderingContext2D,
): ImageData {
  const side = Math.min(video.videoWidth, video.videoHeight)
  const size = Math.min(side, SCAN_SIZE)
  canvas.width = size
  canvas.height = size

  context.drawImage(
    video,
    (video.videoWidth - side) / 2,
    (video.videoHeight - side) / 2,
    side,
    side,
    0,
    0,
    size,
    size,
  )

  return context.getImageData(0, 0, size, size)
}

/**
 * The way in when the QR code cannot be read. It takes the label's address
 * too, which is what a handheld scanner types.
 */
function CodeForm({ onDevice }: { onDevice: (deviceId: string) => void }) {
  const { t } = useTranslation('labels')
  const [code, setCode] = useState('')
  const [error, setError] = useState<string>()
  const [searching, setSearching] = useState(false)

  async function handleSubmit() {
    const text = code.trim()
    if (!text) return

    const labelled = deviceIdFromLabel(text)
    if (labelled) {
      onDevice(labelled)
      return
    }

    setError(undefined)
    setSearching(true)
    try {
      const status = Object.values(ListDevicesStatusItem)
      let res = await listDevices({ code: text, status })
      if (res.status === 200 && res.data.length === 0) {
        res = await listDevices({ inventoryNumber: text, status })
      }

      if (res.status !== 200) setError(t('scan.failed'))
      else if (res.data.length === 0)
        setError(t('scan.notFound', { code: text }))
      else onDevice(res.data[0].id)
    } catch {
      setError(t('scan.failed'))
    } finally {
      setSearching(false)
    }
  }

  return (
    <form
      onSubmit={(event) => {
        event.preventDefault()
        void handleSubmit()
      }}
    >
      <Field data-invalid={!!error}>
        <FieldLabel htmlFor="label-code">{t('scan.code')}</FieldLabel>
        <div className="flex gap-2">
          <Input
            id="label-code"
            value={code}
            onChange={(event) => {
              setCode(event.target.value)
              setError(undefined)
            }}
            placeholder={t('scan.codePlaceholder')}
            autoCapitalize="characters"
            autoComplete="off"
            autoCorrect="off"
            spellCheck={false}
            enterKeyHint="go"
            aria-invalid={!!error}
            aria-describedby={error ? 'label-code-error' : undefined}
            className="font-mono"
          />
          <Button type="submit" disabled={searching || !code.trim()}>
            {t('scan.open')}
          </Button>
        </div>
        {error && <FieldError id="label-code-error">{error}</FieldError>}
      </Field>
    </form>
  )
}
