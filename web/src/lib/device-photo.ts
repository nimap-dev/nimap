import type {
  DeviceModelResponse,
  DeviceResponse,
  ManufacturerResponse,
} from '#/api/model'
import { isMacAddress } from '#/lib/photo-codes'
import type { PhotoCodes } from '#/lib/photo-codes'
import { modelNameIn, serialNumbersIn } from '#/lib/photo-text'

/** What was read from one photo. */
export type PhotoReading = {
  codes: PhotoCodes
  /** The printed text; empty when there is none or it was not read. */
  text: string
}

/**
 * What the photos say about a device. A single value is sure enough to fill
 * in; the candidates are for the user to pick from.
 */
export type DeviceSuggestion = {
  modelId?: string
  modelCandidates: DeviceModelResponse[]
  /** A model the label names but the catalogue does not have. */
  unlistedModel?: { name: string; manufacturerId?: string }
  serialNumber?: string
  serialCandidates: string[]
}

/** The shortest code taken for a serial number without asking. */
const MIN_SERIAL_LENGTH = 6

/** The most words of a line that are tried together as a model's name. */
const MAX_NAME_WORDS = 6

export function suggestDevice(
  readings: PhotoReading[],
  models: DeviceModelResponse[],
  manufacturers: ManufacturerResponse[],
): DeviceSuggestion {
  const labelled = unique(readings.flatMap(({ codes }) => codes.serialNumbers))
  const others = unique(readings.flatMap(({ codes }) => codes.others))
  const texts = readings.map(({ text }) => text).filter(Boolean)

  const coded = new Map<string, DeviceModelResponse>()
  const unmatched: string[] = []
  for (const value of others) {
    const named = models.filter((model) =>
      namesOf(model).some((name) => comparable(name) === comparable(value)),
    )
    if (named.length === 0) unmatched.push(value)
    for (const model of named) coded.set(model.id, model)
  }

  const printed = texts.map((text) => findModels(text, models))
  // A code is read exactly, so the text only decides when no code names one.
  const likelyModels =
    coded.size > 0
      ? [...coded.values()]
      : unique(printed.flatMap(({ likely }) => likely))
  const modelCandidates = unique([
    ...coded.values(),
    ...printed.flatMap(({ likely, possible }) => [...likely, ...possible]),
  ])

  const serialNumbers = unique([
    ...labelled,
    ...texts
      .flatMap(serialNumbersIn)
      .map((serial) => asCoded(serial, [...labelled, ...unmatched])),
  ])
  const likelySerials =
    serialNumbers.length > 0
      ? serialNumbers
      : unmatched.filter(
          (value) => value.length >= MIN_SERIAL_LENGTH && !isMacAddress(value),
        )

  const unlistedName =
    likelyModels.length === 0 ? texts.map(modelNameIn).find(Boolean) : undefined

  return {
    modelId: likelyModels.length === 1 ? likelyModels[0].id : undefined,
    modelCandidates,
    unlistedModel: unlistedName
      ? {
          name: unlistedName,
          manufacturerId: manufacturers.find(({ name }) =>
            texts.some((text) => mentions(text, name)),
          )?.id,
        }
      : undefined,
    serialNumber: likelySerials.length === 1 ? likelySerials[0] : undefined,
    serialCandidates: unique([...serialNumbers, ...unmatched]),
  }
}

/**
 * The devices on record that the photos show: by their nimap label, or by a
 * serial number in a code or in the text.
 */
export function findRecordedDevices(
  readings: PhotoReading[],
  devices: DeviceResponse[],
): DeviceResponse[] {
  const labels = new Set<string>()
  const serials = new Set<string>()
  for (const { codes, text } of readings) {
    for (const id of codes.deviceIds) labels.add(id.toLowerCase())

    const coded = [...codes.serialNumbers, ...codes.others]
    const printed = serialNumbersIn(text).map((serial) =>
      asCoded(serial, coded),
    )
    for (const value of [...coded, ...printed]) {
      serials.add(comparable(value))
      // Some makers put an S before the serial number in the barcode.
      if (/^s/i.test(value)) serials.add(comparable(value.slice(1)))
    }
  }

  return devices.filter(
    ({ id, serialNumber }) =>
      labels.has(id.toLowerCase()) ||
      (serialNumber && serials.has(comparable(serialNumber))),
  )
}

/**
 * The models of the catalogue whose name is printed in the text. The likely
 * ones have the longest name found, since a label often carries the short name
 * of a whole family beside the exact one.
 */
function findModels(
  text: string,
  models: DeviceModelResponse[],
): { likely: DeviceModelResponse[]; possible: DeviceModelResponse[] } {
  const phrases = new Set<string>()
  const wholeLines = new Set<string>()
  for (const line of text.split('\n')) {
    // The space after a label is easily missed, as in IDRB951Ui-2nD.
    const words = line
      .replace(/\b(ID|PID|P\/N|PN|MODEL)(?=[A-Z]*\d)/gi, '$1 ')
      .split(/[\s:;,()|=]+/)
      .filter(Boolean)
    wholeLines.add(comparable(words.join('')))
    for (let start = 0; start < words.length; start++) {
      const last = Math.min(words.length, start + MAX_NAME_WORDS)
      for (let end = start + 1; end <= last; end++) {
        phrases.add(comparable(words.slice(start, end).join('')))
      }
    }
  }
  const statesModel = modelNameIn(text) !== undefined
  const lookalikes = new Set([...phrases].map(lookalike))

  const found: Array<{ model: DeviceModelResponse; score: number }> = []
  const possible: DeviceModelResponse[] = []
  for (const model of models) {
    let score = 0
    let mentioned = false
    for (const name of namesOf(model).map(comparable)) {
      if (name.length < 3) continue

      const exact = phrases.has(name)
      // Only a name like RB951Ui-2nD is telling enough to forgive a misread
      // character. A word such as hAP counts when it has a line to itself and
      // the label does not state the exact model elsewhere.
      const distinct = name.length >= 5 && /\d/.test(name)
      if (!exact && !(distinct && lookalikes.has(lookalike(name)))) continue

      mentioned = true
      if (distinct || (!statesModel && wholeLines.has(name))) {
        score = Math.max(score, name.length + (exact ? 0.5 : 0))
      }
    }
    if (score > 0) found.push({ model, score })
    else if (mentioned) possible.push(model)
  }

  const best = Math.max(...found.map(({ score }) => score))
  const top = found.filter(({ score }) => score === best)
  const ofMaker = top.filter(({ model }) =>
    mentions(text, model.manufacturer.name),
  )
  const likely = (ofMaker.length > 0 ? ofMaker : top).map(({ model }) => model)

  return {
    likely,
    possible: [
      ...found.map(({ model }) => model).filter((m) => !likely.includes(m)),
      ...possible,
    ],
  }
}

/**
 * The value of the code that carries the same serial number, if there is one:
 * the text may have a character misread, the code never does.
 */
function asCoded(serial: string, codes: string[]): string {
  const printed = lookalike(comparable(serial))

  for (const code of codes) {
    // Some makers put an S before the serial number in the barcode.
    for (const value of /^s/i.test(code) ? [code, code.slice(1)] : [code]) {
      const coded = lookalike(comparable(value))
      if (coded.length !== printed.length) continue

      const misread = [...coded].filter((char, i) => char !== printed[i])
      if (misread.length <= (coded.length >= 8 ? 1 : 0)) return value
    }
  }

  return serial
}

function namesOf(model: DeviceModelResponse): string[] {
  return [
    model.partNumber,
    model.name,
    model.displayName,
    model.variant && model.name + model.variant,
  ].filter((name): name is string => Boolean(name))
}

function mentions(text: string, name: string): boolean {
  const query = comparable(name)
  return query.length >= 2 && comparable(text).includes(query)
}

function comparable(text: string): string {
  return text
    .normalize('NFKC')
    .toUpperCase()
    .replace(/[\s_-]+|[.]+$/g, '')
}

/** Folds the characters that are easily taken for one another in print. */
function lookalike(text: string): string {
  return text
    .replace(/[OQ]/g, '0')
    .replace(/[IL|]/g, '1')
    .replace(/S/g, '5')
    .replace(/B/g, '8')
    .replace(/Z/g, '2')
}

function unique<T>(values: T[]): T[] {
  return [...new Set(values)]
}
