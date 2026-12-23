import * as ort from 'onnxruntime-web/wasm'
import wasmUrl from 'onnxruntime-web/ort-wasm-simd-threaded.wasm?url'
import {
  normalizeInputToRgb,
  PaddleOcrService,
  parseRecognitionDictionary,
} from 'paddleocr'
import type { Box, Image } from 'paddleocr'
import characters from './characters.txt?raw'
import detectionUrl from './detection.onnx?url'
import recognitionUrl from './recognition.onnx?url'

/** A photo's RGBA pixels. */
export type Pixels = { width: number; height: number; data: Uint8Array }

export type WorkerMessage =
  /** Bytes that were downloaded since the last such message. */
  { loaded: number } | { ready: true } | { text: string } | { error: string }

/** Below this a line was most likely read upside down. */
const MIN_CONFIDENCE = 0.7

/** How many lines tell which way up a photo is. */
const SAMPLE_LINES = 4

/** The height the recognition model takes a line at. */
const LINE_HEIGHT = 48

type PaddleOptions = NonNullable<
  Parameters<typeof PaddleOcrService.createInstance>[0]
>
type Line = { text: string; confidence: number; box: Box }

// NIMAP serves its own copy of the runtime, so this works without internet
// access. More threads would need headers that break other parts of the app.
ort.env.wasm.numThreads = 1

const starting = start()
starting.then(
  () => self.postMessage({ ready: true } satisfies WorkerMessage),
  report,
)

self.onmessage = async ({ data }: MessageEvent<Pixels>) => {
  try {
    const text = await readText(await starting, data)
    self.postMessage({ text } satisfies WorkerMessage)
  } catch (error) {
    report(error)
  }
}

function report(error: unknown) {
  self.postMessage({ error: String(error) } satisfies WorkerMessage)
}

async function start() {
  const [runtime, detection, recognition] = await Promise.all(
    [wasmUrl, detectionUrl, recognitionUrl].map(load),
  )
  ort.env.wasm.wasmBinary = runtime

  const { detectionService, recognitionService } =
    await PaddleOcrService.createInstance({
      ort: {
        ...ort,
        InferenceSession: {
          // Level 3 is errors only; the models cause a screenful of warnings.
          create: (model: ArrayBuffer) =>
            ort.InferenceSession.create(model, { logSeverityLevel: 3 }),
        },
      } as unknown as PaddleOptions['ort'],
      modelPreset: 'PP-OCRv5_mobile',
      detection: { modelBuffer: detection },
      recognition: {
        modelBuffer: recognition,
        charactersDictionary: parseRecognitionDictionary(characters),
      },
    })
  if (!detectionService || !recognitionService) {
    throw new Error('the text recognition did not start')
  }

  return { detectionService, recognitionService }
}

async function load(url: string): Promise<ArrayBuffer> {
  const res = await fetch(url)
  if (!res.ok) throw new Error(`${url} answered ${res.status}`)

  const chunks: Uint8Array<ArrayBuffer>[] = []
  const body = res.body?.getReader()
  for (let part = await body?.read(); part?.value; part = await body?.read()) {
    chunks.push(part.value)
    self.postMessage({ loaded: part.value.length } satisfies WorkerMessage)
  }

  return new Blob(chunks).arrayBuffer()
}

async function readText(
  { detectionService, recognitionService }: Awaited<ReturnType<typeof start>>,
  pixels: Pixels,
): Promise<string> {
  /**
   * Reads the lines one by one. Together they would all be stretched to the
   * longest one, which is slower and loses characters.
   */
  async function read(image: Image, boxes: Box[]): Promise<Line[]> {
    const lines: Line[] = []
    for (const box of boxes) {
      const imageWidth = Math.ceil(LINE_HEIGHT * lengthOf(box)) + 40
      lines.push(
        ...(await recognitionService.run(image, [box], {
          recognition: { imageWidth },
        })),
      )
    }
    return lines
  }

  /** How well the largest print can be read, 0 to 1. */
  async function legibility(image: Image, boxes: Box[]): Promise<number> {
    const sample = await read(
      image,
      boxes
        .filter((box) => lengthOf(box) >= 3)
        .sort((a, b) => heightOf(b) - heightOf(a))
        .slice(0, SAMPLE_LINES),
    )
    return (
      sample.reduce((sum, line) => sum + line.confidence, 0) /
      Math.max(1, sample.length)
    )
  }

  async function turn(turns: number) {
    const image = normalizeInputToRgb(
      turns === 0 ? pixels : rotate(pixels, turns),
    )
    return { image, boxes: await detectionService.run(image) }
  }

  let { image, boxes } = await turn(0)
  if (boxes.length === 0) return ''

  // Lines that run down the photo are read as if it had been turned clockwise,
  // so how well that goes tells which way to turn it back.
  const sideways =
    boxes.filter((box) => box.height > box.width * 1.5).length >
    boxes.length / 2
  const asIs = await legibility(image, boxes)
  let upright = asIs >= MIN_CONFIDENCE

  if (!upright) {
    const turned = await turn(sideways ? 1 : 2)
    if ((await legibility(turned.image, turned.boxes)) > asIs) {
      ;({ image, boxes } = turned)
    } else {
      upright = true
    }
  }
  if (upright && sideways) ({ image, boxes } = await turn(3))

  return layOut(await read(image, boxes))
}

/** The height of a line of text, whichever way it runs. */
function heightOf({ width, height }: Box): number {
  return Math.max(1, Math.min(width, height))
}

/** How many times longer than high it is. */
function lengthOf(box: Box): number {
  return Math.max(box.width, box.height) / heightOf(box)
}

/**
 * Puts the pieces of text into lines, as they are laid out in the photo. How
 * much it is tilted is taken off first, or a label would part from its value.
 */
function layOut(pieces: Line[]): string {
  const read = pieces.filter(({ confidence }) => confidence >= 0.5)
  const tilts = read.map(({ box }) => tiltOf(box)).sort((a, b) => a - b)
  const tilt = tilts.length > 0 ? tilts[Math.floor(tilts.length / 2)] : 0

  const placed = read
    .map(({ text, box }) => {
      const { x, y } = box.points?.[0] ?? box
      return {
        text,
        x: x * Math.cos(tilt) + y * Math.sin(tilt),
        y: y * Math.cos(tilt) - x * Math.sin(tilt),
        height: thicknessOf(box),
      }
    })
    .sort((a, b) => a.y - b.y)

  const rows: Array<typeof placed> = []
  for (const piece of placed) {
    const row = rows.at(-1)
    if (row && piece.y - row[0].y <= row[0].height / 2) row.push(piece)
    else rows.push([piece])
  }

  return rows
    .map((row) =>
      row
        .sort((a, b) => a.x - b.x)
        .map(({ text }) => text)
        .join(' '),
    )
    .join('\n')
}

/** The angle a line of text runs at, in radians. */
function tiltOf({ points }: Box): number {
  if (!points) return 0
  const [left, right] = points
  return Math.atan2(right.y - left.y, right.x - left.x)
}

/** The height of a line of text along its own tilt. */
function thicknessOf({ points, height }: Box): number {
  if (!points) return height
  const [top, , , bottom] = points
  return Math.hypot(bottom.x - top.x, bottom.y - top.y)
}

/** Turns RGBA pixels clockwise by a number of quarter turns. */
function rotate(image: Pixels, turns: number): Pixels {
  const { width, height } = image
  const source = new Uint32Array(image.data.buffer)
  const target = new Uint32Array(source.length)
  const swapped = turns % 2 === 1
  const targetWidth = swapped ? height : width

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const [column, row] =
        turns === 1
          ? [height - 1 - y, x]
          : turns === 2
            ? [width - 1 - x, height - 1 - y]
            : [y, width - 1 - x]
      target[row * targetWidth + column] = source[y * width + x]
    }
  }

  return {
    width: targetWidth,
    height: swapped ? width : height,
    data: new Uint8Array(target.buffer),
  }
}
