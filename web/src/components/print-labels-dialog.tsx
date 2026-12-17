import { usePrintDeviceLabels } from '#/api/devices/devices'
import { LabelSheetFormat } from '#/api/model'
import type { ErrorModel } from '#/api/model'
import { Button } from '#/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '#/components/ui/dialog'
import {
  Field,
  FieldDescription,
  FieldError,
  FieldGroup,
  FieldLabel,
} from '#/components/ui/field'
import { Input } from '#/components/ui/input'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '#/components/ui/select'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '#/components/ui/tabs'
import { cn } from '#/lib/utils'
import { useState } from 'react'
import type { ReactElement } from 'react'
import { useTranslation } from 'react-i18next'
import * as zod from 'zod'

const MAX_LABELS = 500
const SIZE_LIMITS = {
  minWidth: 20,
  maxWidth: 150,
  minHeight: 12,
  maxHeight: 100,
}
const SIZES = ['62x29', '90x29', '89x36', '57x32', '50x30'] as const
const CUSTOM_SIZE = 'custom'

const STORAGE_KEY = 'nimap.labels'

const settingsSchema = zod.object({
  target: zod.enum(['roll', 'sheet']).catch('roll'),
  size: zod.enum([...SIZES, CUSTOM_SIZE]).catch('62x29'),
  width: zod.string().catch('50'),
  height: zod.string().catch('25'),
  sheet: zod.enum(LabelSheetFormat).catch('3x8-70x37'),
})

type Settings = zod.infer<typeof settingsSchema>

function savedSettings(): Settings {
  try {
    return settingsSchema.parse(
      JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '{}'),
    )
  } catch {
    return settingsSchema.parse({})
  }
}

/** Reads "3x8-70x37": columns x rows, then one label's width x height in mm. */
function parseSheet(format: LabelSheetFormat) {
  const [grid, label] = format.split('-')
  const [columns, rows] = grid.split('x').map(Number)
  const [width, height] = label.split('x').map(Number)
  return { columns, rows, width, height }
}

/**
 * Asks what to print QR labels on and opens them as a PDF. The last choice is
 * kept in this browser, as the printer usually stays the same.
 */
export function PrintLabelsDialog({
  deviceIds,
  trigger,
}: {
  /** Printed in this order. */
  deviceIds: string[]
  trigger: ReactElement
}) {
  const { t } = useTranslation('labels')
  const [open, setOpen] = useState(false)

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger render={trigger} />
      <DialogContent className="max-h-[calc(100svh-2rem)] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{t('print.title')}</DialogTitle>
          <DialogDescription>
            {t('print.description', { count: deviceIds.length })}
          </DialogDescription>
        </DialogHeader>
        <PrintLabelsForm deviceIds={deviceIds} onDone={() => setOpen(false)} />
      </DialogContent>
    </Dialog>
  )
}

function PrintLabelsForm({
  deviceIds,
  onDone,
}: {
  deviceIds: string[]
  onDone: () => void
}) {
  const { t, i18n } = useTranslation(['labels', 'common'])
  const print = usePrintDeviceLabels()
  const [settings, setSettings] = useState(savedSettings)
  const [startAt, setStartAt] = useState(1)
  const [error, setError] = useState<string>()

  function change(patch: Partial<Settings>) {
    const next = { ...settings, ...patch }
    setSettings(next)
    setError(undefined)
    localStorage.setItem(STORAGE_KEY, JSON.stringify(next))
  }

  const [width, height] =
    settings.size === CUSTOM_SIZE
      ? [Number(settings.width), Number(settings.height)]
      : settings.size.split('x').map(Number)
  const sizeValid =
    width >= SIZE_LIMITS.minWidth &&
    width <= SIZE_LIMITS.maxWidth &&
    height >= SIZE_LIMITS.minHeight &&
    height <= SIZE_LIMITS.maxHeight
  const tooMany = deviceIds.length > MAX_LABELS

  const sizeLabels: Record<string, string> = {
    ...Object.fromEntries(
      SIZES.map((size) => {
        const [sizeWidth, sizeHeight] = size.split('x')
        return [
          size,
          t('print.sizeOption', { width: sizeWidth, height: sizeHeight }),
        ]
      }),
    ),
    [CUSTOM_SIZE]: t('print.customSize'),
  }
  const sheetLabels = Object.fromEntries(
    Object.values(LabelSheetFormat).map((format) => {
      const sheet = parseSheet(format)
      return [
        format,
        t('print.sheetOption', {
          columns: sheet.columns,
          rows: sheet.rows,
          width: sheet.width.toLocaleString(i18n.language),
          height: sheet.height.toLocaleString(i18n.language),
        }),
      ]
    }),
  )

  async function handlePrint() {
    setError(undefined)
    const tab = window.open('', '_blank')

    try {
      const res = await print.mutateAsync({
        data: {
          deviceIds,
          ...(settings.target === 'roll'
            ? { label: { width, height } }
            : { sheet: { format: settings.sheet, startAt } }),
        },
      })

      if (res.status !== 200) {
        tab?.close()
        setError(await errorText(res.status, res.data))
        return
      }

      const url = URL.createObjectURL(res.data)
      if (tab) {
        tab.location.href = url
      } else {
        const link = document.createElement('a')
        link.href = url
        link.download = 'nimap-labels.pdf'
        link.click()
      }
      setTimeout(() => URL.revokeObjectURL(url), 60_000)
      onDone()
    } catch {
      tab?.close()
      setError(t('common:errors.requestFailed'))
    }
  }

  async function errorText(status: number, data: unknown) {
    if (status === 409) return t('print.noAddress')

    // The client reads every answer of this operation as a file, errors too.
    const problem =
      data instanceof Blob
        ? (JSON.parse(await data.text()) as ErrorModel)
        : undefined
    if (problem?.errors?.some((detail) => detail.location === 'body.label'))
      return t('print.tooSmall')

    return problem?.detail ?? t('print.failed')
  }

  return (
    <form
      className="contents"
      onSubmit={(event) => {
        event.preventDefault()
        event.stopPropagation()
        void handlePrint()
      }}
    >
      <Tabs
        value={settings.target}
        onValueChange={(target) =>
          change({ target: target as Settings['target'] })
        }
      >
        <TabsList aria-label={t('print.target')} className="w-full">
          <TabsTrigger value="roll">{t('print.roll')}</TabsTrigger>
          <TabsTrigger value="sheet">{t('print.sheet')}</TabsTrigger>
        </TabsList>

        <TabsContent value="roll" className="pt-2">
          <FieldGroup className="gap-4">
            <Field>
              <FieldLabel htmlFor="label-size">{t('print.size')}</FieldLabel>
              <Select
                items={sizeLabels}
                value={settings.size}
                onValueChange={(size) => size && change({ size })}
              >
                <SelectTrigger id="label-size">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {[...SIZES, CUSTOM_SIZE].map((size) => (
                    <SelectItem key={size} value={size}>
                      {sizeLabels[size]}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>
            {settings.size === CUSTOM_SIZE && (
              <>
                <div className="grid grid-cols-2 gap-3">
                  <Field>
                    <FieldLabel htmlFor="label-width">
                      {t('print.width')}
                    </FieldLabel>
                    <Input
                      id="label-width"
                      type="number"
                      inputMode="decimal"
                      step="any"
                      value={settings.width}
                      onChange={(event) =>
                        change({ width: event.target.value })
                      }
                      aria-invalid={!sizeValid}
                    />
                  </Field>
                  <Field>
                    <FieldLabel htmlFor="label-height">
                      {t('print.height')}
                    </FieldLabel>
                    <Input
                      id="label-height"
                      type="number"
                      inputMode="decimal"
                      step="any"
                      value={settings.height}
                      onChange={(event) =>
                        change({ height: event.target.value })
                      }
                      aria-invalid={!sizeValid}
                    />
                  </Field>
                </div>
                {!sizeValid && (
                  <FieldError>{t('print.sizeRange', SIZE_LIMITS)}</FieldError>
                )}
              </>
            )}
          </FieldGroup>
        </TabsContent>

        <TabsContent value="sheet" className="pt-2">
          <FieldGroup className="gap-4">
            <Field>
              <FieldLabel htmlFor="label-sheet">
                {t('print.sheetFormat')}
              </FieldLabel>
              <Select
                items={sheetLabels}
                value={settings.sheet}
                onValueChange={(sheet) => {
                  if (!sheet) return
                  change({ sheet })
                  setStartAt(1)
                }}
              >
                <SelectTrigger id="label-sheet">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {Object.values(LabelSheetFormat).map((format) => (
                    <SelectItem key={format} value={format}>
                      {sheetLabels[format]}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>
            <StartPicker
              format={settings.sheet}
              count={deviceIds.length}
              value={startAt}
              onChange={setStartAt}
            />
          </FieldGroup>
        </TabsContent>
      </Tabs>

      <p className="text-muted-foreground">{t('print.scaleHint')}</p>
      {(error || tooMany) && (
        <FieldError>
          {tooMany ? t('print.tooMany', { max: MAX_LABELS }) : error}
        </FieldError>
      )}

      <DialogFooter>
        <Button
          type="submit"
          disabled={
            print.isPending ||
            tooMany ||
            (settings.target === 'roll' && !sizeValid)
          }
        >
          {print.isPending ? t('print.submitting') : t('print.submit')}
        </Button>
      </DialogFooter>
    </form>
  )
}

/** A small picture of the sheet: click the label to start from. */
function StartPicker({
  format,
  count,
  value,
  onChange,
}: {
  format: LabelSheetFormat
  count: number
  value: number
  onChange: (position: number) => void
}) {
  const { t } = useTranslation('labels')
  const { columns, rows } = parseSheet(format)

  return (
    <Field>
      <span id="label-start" className="text-sm leading-snug font-medium">
        {t('print.startAt')}
      </span>
      <div
        role="group"
        aria-labelledby="label-start"
        className="mx-auto grid aspect-210/297 max-w-44 gap-0.5 rounded border bg-background p-1.5"
        style={{
          gridTemplateColumns: `repeat(${columns}, 1fr)`,
          gridTemplateRows: `repeat(${rows}, 1fr)`,
        }}
      >
        {Array.from({ length: columns * rows }, (_, index) => {
          const position = index + 1
          return (
            <button
              key={position}
              type="button"
              aria-label={t('print.position', { position })}
              aria-pressed={position === value}
              onClick={() => onChange(position)}
              className={cn(
                'rounded-xs border outline-none hover:border-primary focus-visible:ring-2 focus-visible:ring-ring',
                position >= value && position < value + count
                  ? 'border-primary bg-primary/30'
                  : 'bg-muted',
                position === value && 'bg-primary',
              )}
            />
          )
        })}
      </div>
      <FieldDescription>{t('print.startAtHint')}</FieldDescription>
    </Field>
  )
}
