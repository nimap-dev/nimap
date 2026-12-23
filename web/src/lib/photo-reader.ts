import { getListDeviceModelsQueryOptions } from '#/api/device-models/device-models'
import { getListDevicesQueryOptions } from '#/api/devices/devices'
import type { DeviceResponse } from '#/api/model'
import { findRecordedDevices, suggestDevice } from '#/lib/device-photo'
import type { PhotoReading } from '#/lib/device-photo'
import { ALL_LIFECYCLE_STATUSES } from '#/lib/lifecycle'
import { readPhotoCodes } from '#/lib/photo-codes'
import type { PhotoCodes } from '#/lib/photo-codes'
import { prepareTextReader, readPhotoText } from '#/lib/photo-text'
import type { QueryClient } from '@tanstack/react-query'

const NO_CODES: PhotoCodes = { deviceIds: [], serialNumbers: [], others: [] }

type Reading = {
  codes: Promise<PhotoCodes>
  text: Promise<string>
  stop: AbortController
}

/** Reads the photos of one device, starting as soon as each is added. */
export type PhotoReader = ReturnType<typeof createPhotoReader>

export function createPhotoReader(queryClient: QueryClient) {
  const readings = new Map<File, Reading>()
  /** What is known so far, from the photos still in use. */
  const known = new Map<File, PhotoReading>()
  // Reading text takes a lot of memory, so the photos take turns.
  let queue: Promise<unknown> = Promise.resolve()

  /** The devices on record that the photos belong to, by their codes. */
  async function recordedDevices(): Promise<DeviceResponse[]> {
    await Promise.all([...readings.values()].map(({ codes }) => codes))
    const res = await queryClient.fetchQuery(
      getListDevicesQueryOptions({ status: ALL_LIFECYCLE_STATUSES }),
    )

    return res.status === 200
      ? findRecordedDevices([...known.values()], res.data)
      : []
  }

  /**
   * Whether more text is worth the wait: not when the photos lead to a device
   * on record already, or give both the model and the serial number.
   */
  async function needsText(): Promise<boolean> {
    if ((await recordedDevices()).length > 0) return false

    const models = await queryClient.ensureQueryData(
      getListDeviceModelsQueryOptions({ status: ALL_LIFECYCLE_STATUSES }),
    )
    const { modelId, serialNumber } = suggestDevice(
      [...known.values()],
      models.status === 200
        ? models.data.filter((model) => model.status !== 'archived')
        : [],
      [],
    )

    return !modelId || !serialNumber
  }

  function read(file: File): Reading {
    const started = readings.get(file)
    if (started) return started

    const stop = new AbortController()
    const codes = readPhotoCodes(file)
      .catch(() => NO_CODES)
      .then((found) => {
        if (!stop.signal.aborted) known.set(file, { codes: found, text: '' })
        return found
      })
    const text = queue.then(async () => {
      await codes
      if (stop.signal.aborted || !(await needsText())) return ''

      const found = await readPhotoText(file, stop.signal)
      known.set(file, { codes: await codes, text: found })
      return found
    })
    queue = text.catch(() => {})

    const reading = { codes, text, stop }
    readings.set(file, reading)
    return reading
  }

  function drop(file: File) {
    readings.get(file)?.stop.abort()
    readings.delete(file)
    known.delete(file)
  }

  return {
    prepare: () => void prepareTextReader().catch(() => {}),
    read,
    drop,
    recordedDevices,
    close: () => [...readings.keys()].forEach(drop),
  }
}
