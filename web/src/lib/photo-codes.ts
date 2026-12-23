import { deviceIdFromLabel } from '#/lib/device-label'
import { drawPhoto } from '#/lib/photo-canvas'

/** What the codes in one photo say. */
export type PhotoCodes = {
  /** The devices whose nimap label is in the photo. */
  deviceIds: string[]
  /** Values a code itself calls a serial number. */
  serialNumbers: string[]
  /** Values that may be anything: a serial, a part number, a MAC address. */
  others: string[]
}

/** Enough to resolve a small code, within what a phone's canvas can hold. */
const MAX_EDGE = 3000

const RETAIL_FORMATS = ['EAN13', 'EAN8', 'EAN5', 'EAN2', 'UPCA', 'UPCE', 'ISBN']

const LABELLED_SERIAL =
  /^(?:s\/?n|serial(?: ?(?:no\.?|number))?)\s*[:=]\s*(.+)$/i
const LABELLED_OTHER = /^[a-z][a-z /.-]{0,20}\s*[:=]\s*(.+)$/i

export function isMacAddress(text: string): boolean {
  return /^[0-9a-f]{2}([:-]?)(?:[0-9a-f]{2}\1){4}[0-9a-f]{2}$/i.test(text)
}

/** Reads every barcode and QR code in a photo that could describe a device. */
export async function readPhotoCodes(photo: Blob): Promise<PhotoCodes> {
  const { readBarcodes } = await import('#/lib/barcode-reader')
  const { canvas, context } = await drawPhoto(photo, MAX_EDGE)
  const results = await readBarcodes(
    context.getImageData(0, 0, canvas.width, canvas.height),
  )

  const deviceIds = new Set<string>()
  const serialNumbers = new Set<string>()
  const others = new Set<string>()

  for (const { isValid, format, text } of results) {
    if (!isValid || RETAIL_FORMATS.includes(format)) continue
    const deviceId = deviceIdFromLabel(text)
    if (deviceId) deviceIds.add(deviceId)
    if (/^(?:https?:|wifi:)/i.test(text)) continue

    // One code may carry several values, each on its own line or separated.
    for (const part of text.split(/[\p{Cc};,|]+/u)) {
      const value = part.trim()
      const serial = LABELLED_SERIAL.exec(value)?.[1]
      if (serial) {
        serialNumbers.add(serial)
        continue
      }

      const other = isMacAddress(value)
        ? value
        : (LABELLED_OTHER.exec(value)?.[1] ?? value)
      if (other.length >= 4 && other.length <= 64) others.add(other)
    }
  }

  return {
    deviceIds: [...deviceIds],
    serialNumbers: [...serialNumbers],
    others: [...others].filter((value) => !serialNumbers.has(value)),
  }
}
