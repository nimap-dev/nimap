import { listDevices } from '#/api/devices/devices'
import { ListDevicesStatusItem } from '#/api/model'
import { Panel } from '#/components/panel'
import { Button } from '#/components/ui/button'
import { Field, FieldError, FieldLabel } from '#/components/ui/field'
import { Input } from '#/components/ui/input'
import { deviceIdFromLabel } from '#/lib/device-label'
import { createFileRoute, useNavigate } from '@tanstack/react-router'
import QrScanner from 'qr-scanner'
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
    const scanner = new QrScanner(
      video,
      ({ data }) => {
        if (stop.signal.aborted) return

        const deviceId = deviceIdFromLabel(data)
        setNotLabel(!deviceId)
        if (!deviceId) return

        stop.abort()
        scanner.stop()
        onDeviceRef.current(deviceId)
      },
      {
        preferredCamera: 'environment',
        highlightScanRegion: true,
        returnDetailedScanResult: true,
        onDecodeError: () => undefined,
      },
    )

    function report(next: CameraState) {
      if (!stop.signal.aborted) setState(next)
    }

    async function start() {
      if (!(await QrScanner.hasCamera())) {
        report('noCamera')
        return
      }
      if (stop.signal.aborted) return

      try {
        await scanner.start()
        report('scanning')
      } catch {
        report('blocked')
      }
    }
    void start()

    return () => {
      stop.abort()
      scanner.destroy()
    }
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
      const res = await listDevices({
        code: text,
        status: Object.values(ListDevicesStatusItem),
      })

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
