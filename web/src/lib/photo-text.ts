import type { WorkerMessage } from '#/lib/ocr/worker'
import { drawPhoto } from '#/lib/photo-canvas'
import { useSyncExternalStore } from 'react'

/** Enough for the small print of a label when the photo shows more than it. */
const MAX_EDGE = 1600

const SERIAL =
  /(?:^|[^a-z0-9])(?:s\s?\/\s?n|sn|serial(?:\s*(?:number|no|nr))?)\b[\s.:=#]+([a-z0-9][a-z0-9-]{4,})/gi

const MODEL =
  /(?:^|[^a-z0-9])(?:model(?:\s*(?:number|name|no|nr))?|p\/n|part\s*(?:number|no)|pid(?:\s*vid)?)\b[\s.:=#]+([a-z0-9][a-z0-9+._/-]{3,})|(?<!fcc\s?)\bid\s*:?\s*([a-z0-9][a-z0-9+._/-]{3,})/gim

/** How long the reader stays ready for another photo, in milliseconds. */
const IDLE_TIME = 60_000

/** How long the reader may be silent before it counts as stuck. */
const STUCK_TIME = 90_000

/** About what the reader downloads, unpacked. It only drives the progress. */
const DOWNLOAD_BYTES = 27_500_000

let reader: { worker: Worker; ready: Promise<void> } | undefined
let idle: number | undefined
let reading = false

/** How much of the reader is downloaded, 0 to 1; 1 once it is ready. */
let downloaded = 0
const listeners = new Set<() => void>()

function setDownloaded(value: number) {
  downloaded = value
  listeners.forEach((listener) => listener())
}

/** How many percent of the text reader are downloaded, 100 once it is ready. */
export function useTextReaderDownload(): number {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    () => Math.floor(downloaded * 100),
  )
}

/**
 * Gets reading text ready, which takes a download the first time. It ends by
 * itself when unused, since a phone is short of the memory it holds.
 */
export function prepareTextReader(): Promise<void> {
  if (!reader) {
    const worker = new Worker(new URL('./ocr/worker.ts', import.meta.url), {
      type: 'module',
    })
    setDownloaded(0)
    const ready = nextMessage(worker).then(() => setDownloaded(1))
    ready.catch(() => endTextReader(worker))
    reader = { worker, ready }
  }

  const { worker, ready } = reader
  void ready.then(
    () => startIdling(worker),
    () => {},
  )

  return ready
}

function startIdling(worker: Worker) {
  window.clearTimeout(idle)
  if (reading) return

  idle = window.setTimeout(() => endTextReader(worker), IDLE_TIME)
}

function endTextReader(worker: Worker) {
  worker.terminate()
  if (reader?.worker !== worker) return

  window.clearTimeout(idle)
  reader = undefined
}

/**
 * Reads the printed text in a photo, here in the browser. Throws when it
 * cannot be read. Only one photo may be read at a time.
 */
export async function readPhotoText(
  photo: Blob,
  signal: AbortSignal,
): Promise<string> {
  await prepareTextReader()
  const { canvas, context } = await drawPhoto(photo, MAX_EDGE)
  const { width, height } = canvas
  const pixels = context.getImageData(0, 0, width, height).data.buffer

  await prepareTextReader()
  signal.throwIfAborted()
  if (!reader) throw new Error('the text reader has ended')
  const { worker } = reader

  window.clearTimeout(idle)
  reading = true
  try {
    const answer = nextMessage(worker, signal)
    worker.postMessage({ width, height, data: new Uint8Array(pixels) }, [
      pixels,
    ])
    const message = await answer

    return 'text' in message ? message.text : ''
  } catch (error) {
    endTextReader(worker)
    throw error
  } finally {
    reading = false
    startIdling(worker)
  }
}

/** Waits for the worker to finish what it is doing. */
function nextMessage(
  worker: Worker,
  signal?: AbortSignal,
): Promise<WorkerMessage> {
  return new Promise((resolve, reject) => {
    let stuck: number | undefined
    function expectMessage() {
      window.clearTimeout(stuck)
      stuck = window.setTimeout(
        () => reject(new Error('the text reader is stuck')),
        STUCK_TIME,
      )
    }

    expectMessage()
    signal?.addEventListener('abort', () => reject(signal.reason))
    worker.onerror = (event) => {
      window.clearTimeout(stuck)
      reject(new Error(event.message))
    }
    worker.onmessage = ({ data }: MessageEvent<WorkerMessage>) => {
      if ('loaded' in data) {
        setDownloaded(Math.min(0.99, downloaded + data.loaded / DOWNLOAD_BYTES))
        expectMessage()
        return
      }

      window.clearTimeout(stuck)
      if ('error' in data) reject(new Error(data.error))
      else resolve(data)
    }
  })
}

/** The values the text itself calls a serial number. */
export function serialNumbersIn(text: string): string[] {
  return [...text.matchAll(SERIAL)].map((match) => match[1]).filter(hasDigit)
}

/** The first value the text itself calls a model or a part number. */
export function modelNameIn(text: string): string | undefined {
  return [...text.matchAll(MODEL)]
    .map((match) => match[1] || match[2])
    .find(hasDigit)
}

function hasDigit(value: string): boolean {
  return /\d/.test(value)
}
