import { uploadAsset } from '#/api/assets/assets'
import type { DeviceResponse } from '#/api/model'
import { CameraDialog } from '#/components/camera-dialog'
import { Button } from '#/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from '#/components/ui/dialog'
import { toast } from '#/components/ui/toast'
import { formatDeviceName } from '#/lib/devices'
import type { PhotoCodes } from '#/lib/photo-codes'
import { createPhotoReader } from '#/lib/photo-reader'
import type { PhotoReader } from '#/lib/photo-reader'
import { useTextReaderDownload } from '#/lib/photo-text'
import { disposition } from '#/lib/upload'
import { useQueryClient } from '@tanstack/react-query'
import { Link, useNavigate } from '@tanstack/react-router'
import { Camera, ImageUp, LoaderCircle, X } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import type { Dispatch, SetStateAction } from 'react'
import { useTranslation } from 'react-i18next'

/** A photo picked for a device that is not saved yet. */
export type DevicePhoto = {
  id: string
  file: File
  /** An object URL to show it by. */
  url: string
  /** What its codes say; undefined while they are being read. */
  codes?: PhotoCodes
  /** Its printed text, empty when not needed; undefined while being read. */
  text?: string
  /** The text was to be read, but that failed. */
  textFailed?: boolean
}

const PHOTO_TYPES = ['image/jpeg', 'image/png', 'image/webp']
const MAX_PHOTO_BYTES = 25 * 1024 * 1024

/** Photos taken in the device list, on their way to the form. */
let handedOver: { reader: PhotoReader; files: File[] } | undefined

/**
 * The photos of a device being created. Their codes and text are read here in
 * the browser as they are added. The files stay here until the device exists,
 * so an abandoned form leaves nothing behind.
 */
export function DevicePhotos({
  photos,
  recorded,
  onChange,
}: {
  photos: DevicePhoto[]
  /** The devices on record that the photos turned out to show. */
  recorded: DeviceResponse[]
  onChange: Dispatch<SetStateAction<DevicePhoto[]>>
}) {
  const { t } = useTranslation(['devices', 'common'])
  const picker = useRef<HTMLInputElement>(null)
  const urls = useRef(new Set<string>())
  const queryClient = useQueryClient()
  const [reader] = useState(
    () => handedOver?.reader ?? createPhotoReader(queryClient),
  )
  const [cameraOpen, setCameraOpen] = useState(false)
  const [viewing, setViewing] = useState<DevicePhoto>()
  const downloaded = useTextReaderDownload()

  useEffect(() => {
    const created = urls.current

    if (handedOver) add(handedOver.files)
    handedOver = undefined

    return () => {
      created.forEach((url) => URL.revokeObjectURL(url))
      reader.close()
    }
  }, [])

  function update(id: string, changes: Partial<DevicePhoto>) {
    onChange((current) =>
      current.map((photo) =>
        photo.id === id ? { ...photo, ...changes } : photo,
      ),
    )
  }

  function read(id: string, file: File) {
    const { codes, text } = reader.read(file)
    void codes.then((found) => update(id, { codes: found }))
    text.then(
      (found) => update(id, { text: found }),
      () => update(id, { text: '', textFailed: true }),
    )
  }

  function add(files: File[]) {
    for (const file of files) {
      if (!PHOTO_TYPES.includes(file.type) || file.size > MAX_PHOTO_BYTES) {
        toast.add({
          type: 'error',
          title: t('photos.notUsable', { name: file.name }),
          description: t('photos.accepted'),
        })
        continue
      }

      const url = URL.createObjectURL(file)
      urls.current.add(url)
      onChange((current) => [...current, { id: url, file, url }])
      read(url, file)
    }
  }

  function remove(photo: DevicePhoto) {
    URL.revokeObjectURL(photo.url)
    urls.current.delete(photo.url)
    onChange((current) => current.filter(({ id }) => id !== photo.id))
    reader.drop(photo.file)

    // Their text may have been left out only because of the removed photo.
    for (const { id, file, text } of photos) {
      if (id === photo.id || text !== '') continue
      reader.drop(file)
      update(id, { text: undefined, textFailed: false })
      read(id, file)
    }
  }

  const readingCodes = photos.some((photo) => !photo.codes)
  const readingText = photos.some((photo) => photo.text === undefined)
  const textFailed = photos.some((photo) => photo.textFailed)
  const nothingRead =
    photos.length > 0 &&
    recorded.length === 0 &&
    photos.every(
      ({ codes, text }) =>
        !text &&
        codes &&
        codes.serialNumbers.length + codes.others.length === 0,
    )

  return (
    <section className="mx-auto mb-4 grid w-full max-w-4xl gap-2 rounded-lg border bg-card p-3">
      <div className="flex flex-wrap items-center gap-2">
        <div className="min-w-72 flex-1">
          <h3 className="text-sm font-medium">{t('photos.title')}</h3>
          <p role="status" className="text-sm text-muted-foreground">
            {readingCodes
              ? t('photos.reading')
              : readingText
                ? downloaded < 100
                  ? t('photos.preparingText', { percent: downloaded })
                  : t('photos.readingText')
                : textFailed
                  ? t('photos.textFailed')
                  : nothingRead
                    ? t('photos.nothingRead')
                    : t('photos.hint')}
          </p>
        </div>

        <input
          ref={picker}
          type="file"
          accept={PHOTO_TYPES.join(',')}
          multiple
          hidden
          onChange={(event) => {
            const picked = Array.from(event.target.files ?? [])
            event.target.value = ''
            add(picked)
          }}
        />
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="hidden pointer-coarse:inline-flex"
          onClick={() => setCameraOpen(true)}
        >
          <Camera />
          {t('photos.take')}
        </Button>
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => picker.current?.click()}
        >
          <ImageUp />
          {t('photos.upload')}
        </Button>
      </div>

      {recorded.length > 0 && (
        <p
          role="alert"
          className="flex flex-wrap items-center gap-2 text-sm text-amber-700 dark:text-amber-400"
        >
          {t('photos.recorded')}
          {recorded.map((device) => (
            <Button
              key={device.id}
              variant="outline"
              size="sm"
              nativeButton={false}
              render={
                <Link
                  to="/devices/$deviceId"
                  params={{ deviceId: device.id }}
                />
              }
            >
              {formatDeviceName(device)}
            </Button>
          ))}
        </p>
      )}

      {photos.length > 0 && (
        <ul className="flex flex-wrap gap-2">
          {photos.map((photo) => (
            <li key={photo.id} className="relative size-24">
              <button
                type="button"
                aria-label={t('photos.open', { name: photo.file.name })}
                onClick={() => setViewing(photo)}
                className="size-full cursor-pointer overflow-hidden rounded-md border"
              >
                <img
                  src={photo.url}
                  alt=""
                  className="size-full object-cover"
                />
              </button>
              {(!photo.codes || photo.text === undefined) && (
                <span className="pointer-events-none absolute inset-0 flex items-center justify-center rounded-md bg-background/60">
                  <LoaderCircle className="size-5 animate-spin" />
                </span>
              )}
              <Button
                type="button"
                variant="secondary"
                size="icon-sm"
                aria-label={t('photos.remove', { name: photo.file.name })}
                onClick={() => remove(photo)}
                className="absolute top-1 right-1"
              >
                <X />
              </Button>
            </li>
          ))}
        </ul>
      )}

      <CameraDialog
        open={cameraOpen}
        onOpenChange={setCameraOpen}
        reader={reader}
        onDone={add}
      />

      <Dialog
        open={viewing !== undefined}
        onOpenChange={(open) => !open && setViewing(undefined)}
      >
        <DialogContent className="sm:max-w-3xl">
          <DialogHeader>
            <DialogTitle className="truncate pr-8">
              {viewing?.file.name}
            </DialogTitle>
          </DialogHeader>
          {viewing && (
            <img
              src={viewing.url}
              alt={viewing.file.name}
              className="max-h-[75dvh] w-full object-contain"
            />
          )}
        </DialogContent>
      </Dialog>
    </section>
  )
}

/**
 * Takes photos of a device right from the device list. One that is on record
 * already opens; for any other the form for a new device starts with them.
 */
export function TakeDevicePhotoButton() {
  const { t } = useTranslation('devices')
  const queryClient = useQueryClient()
  const navigate = useNavigate()
  const [cameraOpen, setCameraOpen] = useState(false)
  const [reading, setReading] = useState(false)
  const [reader, setReader] = useState(() => createPhotoReader(queryClient))

  async function open(files: File[]) {
    setReading(true)
    files.forEach(reader.read)
    const recorded = await reader.recordedDevices().catch(() => [])
    setReading(false)
    setReader(createPhotoReader(queryClient))

    if (recorded.length === 1) {
      const [device] = recorded
      reader.close()
      toast.add({
        description: t('photos.opened', { name: formatDeviceName(device) }),
      })
      void navigate({
        to: '/devices/$deviceId',
        params: { deviceId: device.id },
      })
      return
    }

    handedOver = { reader, files }
    void navigate({ to: '/devices/new' })
  }

  return (
    <>
      <CameraDialog
        open={cameraOpen}
        onOpenChange={setCameraOpen}
        reader={reader}
        onDone={(files) => void open(files)}
      />
      <Button
        variant="outline"
        size="icon"
        className="hidden pointer-coarse:inline-flex"
        aria-label={t('photos.takeNew')}
        disabled={reading}
        onClick={() => setCameraOpen(true)}
      >
        {reading ? <LoaderCircle className="animate-spin" /> : <Camera />}
      </Button>
    </>
  )
}

/**
 * Attaches the photos to a device that was just created. A failed upload is
 * only reported: the device exists, and its page takes the photo again.
 */
export function useUploadDevicePhotos() {
  const { t } = useTranslation('assets')

  return async (deviceId: string, files: File[]) => {
    for (const file of files) {
      const title = t('couldNotUpload', { name: file.name })

      try {
        const res = await uploadAsset(
          file,
          { resourceType: 'device', resourceId: deviceId },
          { headers: { 'Content-Disposition': disposition(file.name) } },
        )
        if (res.status !== 201) {
          toast.add({
            type: 'error',
            title,
            description: res.data.detail ?? t('notStored'),
          })
        }
      } catch {
        toast.add({ type: 'error', title, description: t('requestFailed') })
      }
    }
  }
}
