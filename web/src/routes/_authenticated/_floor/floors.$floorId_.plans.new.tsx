import { uploadAsset } from '#/api/assets/assets'
import {
  getGetAssetDrawingPreviewUrl,
  getGetAssetPageUrl,
  getListFloorPlanVersionsQueryKey,
  useCreateFloorPlanVersion,
  useGetAssetDrawing,
  useGetAssetPages,
} from '#/api/floor-plans/floor-plans'
import { FormActions } from '#/components/form/form-actions'
import { Panel } from '#/components/panel'
import { Button } from '#/components/ui/button'
import { Checkbox } from '#/components/ui/checkbox'
import {
  Field,
  FieldContent,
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
import { toast } from '#/components/ui/toast'
import { can } from '#/lib/auth'
import { disposition } from '#/lib/upload'
import { cn } from '#/lib/utils'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import {
  createFileRoute,
  Link,
  redirect,
  useNavigate,
} from '@tanstack/react-router'
import { FileUp, LoaderCircle } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useFloorPlaceholder } from '#/components/floor/floor-placeholder'

const ACCEPT =
  'application/pdf,image/svg+xml,image/png,image/jpeg,image/webp,application/dxf,.pdf,.svg,.png,.jpg,.jpeg,.webp,.dxf'

const UNITS = { mm: 0.001, cm: 0.01, m: 1, in: 0.0254 }

type Unit = keyof typeof UNITS

export const Route = createFileRoute(
  '/_authenticated/_floor/floors/$floorId_/plans/new',
)({
  beforeLoad: ({ context }) => {
    if (!can(context.queryClient, 'records:write')) {
      throw redirect({ to: '/buildings' })
    }
  },
  component: NewFloorPlan,
})

function NewFloorPlan() {
  const { t } = useTranslation(['floorPlans', 'common'])
  const { floorId } = Route.useParams()
  const floorPlaceholder = useFloorPlaceholder(floorId)
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const picker = useRef<HTMLInputElement>(null)

  const [source, setSource] = useState<{
    id: string
    name: string
    drawing: boolean
  }>()
  const [page, setPage] = useState(1)
  const [description, setDescription] = useState('')
  const [pickedLayers, setPickedLayers] = useState<string[]>()
  const [previewLayers, setPreviewLayers] = useState<string[]>()
  const [loadedPreview, setLoadedPreview] = useState<string>()
  const [failedPreview, setFailedPreview] = useState<string>()
  const [pickedUnit, setPickedUnit] = useState<Unit | ''>()
  const [unitError, setUnitError] = useState<string>()
  const [placeFromCoordinates, setPlaceFromCoordinates] = useState(true)
  const [placeError, setPlaceError] = useState<string>()

  const upload = useMutation({
    mutationFn: (file: File) =>
      uploadAsset(file, undefined, {
        headers: { 'Content-Disposition': disposition(file.name) },
      }),
  })
  const create = useCreateFloorPlanVersion()

  const { data: pagesData } = useGetAssetPages(source?.id ?? '', {
    query: { enabled: source !== undefined && !source.drawing },
  })
  const pagesRes = source && !source.drawing ? pagesData : undefined
  const pageCount = pagesRes?.status === 200 ? pagesRes.data.pageCount : 0

  const { data: drawingData } = useGetAssetDrawing(source?.id ?? '', {
    query: { enabled: source?.drawing === true },
  })
  const drawingRes = source?.drawing ? drawingData : undefined
  const drawing = drawingRes?.status === 200 ? drawingRes.data : undefined
  const sourceError =
    pagesRes && pagesRes.status !== 200
      ? pagesRes.data.detail
      : drawingRes && drawingRes.status !== 200
        ? drawingRes.data.detail
        : undefined

  const visibleLayers =
    drawing?.layers
      .filter((layer) => layer.visible)
      .map((layer) => layer.name) ?? []
  const layers = pickedLayers ?? visibleLayers
  const layersKey = JSON.stringify(layers)
  const drawingUnit =
    drawing?.metresPerUnit === undefined
      ? ''
      : ((Object.keys(UNITS) as Unit[]).find(
          (unit) => Math.abs(UNITS[unit] - (drawing.metresPerUnit ?? 0)) < 1e-9,
        ) ?? '')
  const crsMetresPerUnit = drawing?.crsMetresPerUnit
  const crsUnit =
    crsMetresPerUnit === undefined
      ? ''
      : ((Object.keys(UNITS) as Unit[]).find(
          (unit) => Math.abs(UNITS[unit] - crsMetresPerUnit) < 1e-9,
        ) ?? '')
  const placing = drawing?.crs !== undefined && placeFromCoordinates
  const unit = pickedUnit ?? (placing && crsUnit !== '' ? crsUnit : drawingUnit)
  const unitsKnown = drawing?.metresPerUnit !== undefined
  const unitsFromCrs =
    placing &&
    crsUnit !== '' &&
    unit === crsUnit &&
    crsMetresPerUnit !== drawing.metresPerUnit

  useEffect(() => {
    const timeout = setTimeout(
      () => setPreviewLayers(JSON.parse(layersKey) as string[]),
      400,
    )
    return () => clearTimeout(timeout)
  }, [layersKey])

  const shownLayers = previewLayers?.length ? previewLayers : layers
  const previewUrl =
    source && shownLayers.length > 0
      ? getGetAssetDrawingPreviewUrl(
          source.id,
          JSON.stringify(shownLayers) === JSON.stringify(visibleLayers)
            ? undefined
            : { layers: shownLayers },
        )
      : undefined
  const previewLoading =
    previewUrl !== undefined &&
    (JSON.stringify(shownLayers) !== layersKey ||
      (previewUrl !== loadedPreview && previewUrl !== failedPreview))

  async function handleFile(file: File) {
    try {
      const res = await upload.mutateAsync(file)

      if (res.status !== 201) {
        toast.add({
          type: 'error',
          title: t('new.couldNotUpload', { name: file.name }),
          description: res.data.detail ?? t('new.notUploaded'),
        })
        return
      }

      setSource({
        id: res.data.id,
        name: file.name,
        drawing: res.data.contentType === 'application/dxf',
      })
      setPage(1)
      setPickedLayers(undefined)
      setPreviewLayers(undefined)
      setPickedUnit(undefined)
      setUnitError(undefined)
      setPlaceFromCoordinates(true)
      setPlaceError(undefined)
    } catch {
      toast.add({
        type: 'error',
        title: t('new.couldNotUpload', { name: file.name }),
        description: t('common:errors.requestFailed'),
      })
    }
  }

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault()
    if (!source) return
    if (drawing && !unitsKnown && unit === '') {
      setUnitError(t('new.unitsRequired'))
      return
    }

    try {
      const res = await create.mutateAsync({
        id: floorId,
        data: {
          sourceAssetId: source.id,
          page: pageCount > 1 ? page : undefined,
          description: description.trim() || undefined,
          ...(drawing && {
            layers,
            metresPerUnit: unit === '' ? undefined : UNITS[unit],
            placeFromCoordinates:
              drawing.crs !== undefined ? placeFromCoordinates : undefined,
          }),
        },
      })

      if (
        res.status === 422 &&
        res.data.errors?.some(
          (error) => error.location === 'body.metresPerUnit',
        )
      ) {
        setUnitError(t('new.unitsRequired'))
        return
      }

      if (
        res.status === 422 &&
        res.data.errors?.some(
          (error) => error.location === 'body.placeFromCoordinates',
        )
      ) {
        setPlaceError(t('new.notInCoordinates'))
        return
      }

      if (res.status !== 201) {
        toast.add({
          type: 'error',
          title: t('new.couldNotCreate'),
          description: res.data.detail ?? t('new.notCreated'),
        })
        return
      }

      await queryClient.invalidateQueries({
        queryKey: getListFloorPlanVersionsQueryKey(floorId),
      })
      navigate({
        to: '/floors/$floorId/plans/$versionId',
        params: { floorId, versionId: res.data.id },
        replace: true,
      })
    } catch {
      toast.add({
        type: 'error',
        title: t('new.couldNotCreate'),
        description: t('common:errors.requestFailed'),
      })
    }
  }

  if (floorPlaceholder) return floorPlaceholder

  const backToFloor = (
    <Link to="/floors/$floorId" params={{ floorId }} search={{ tab: 'plan' }} />
  )

  return (
    <Panel
      title={t('new.title')}
      back={backToFloor}
      backLabel={t('backToFloor')}
    >
      <form
        noValidate
        id="new-floor-plan-form"
        onSubmit={handleSubmit}
        className="mx-auto flex min-h-full w-full max-w-4xl flex-col gap-6"
      >
        <FieldGroup>
          <Field>
            <FieldLabel>{t('new.file')}</FieldLabel>
            <div className="flex items-center gap-2">
              <Button
                type="button"
                variant="outline"
                disabled={upload.isPending || create.isPending}
                onClick={() => picker.current?.click()}
              >
                <FileUp />
                {upload.isPending
                  ? t('new.uploading')
                  : source
                    ? t('new.replaceFile')
                    : t('new.chooseFile')}
              </Button>
              {source && (
                <span className="min-w-0 truncate text-sm">{source.name}</span>
              )}
            </div>
            <input
              ref={picker}
              type="file"
              accept={ACCEPT}
              hidden
              onChange={(event) => {
                const file = event.target.files?.[0]
                event.target.value = ''
                if (file) handleFile(file)
              }}
            />
            <FieldDescription>{t('new.fileHint')}</FieldDescription>
            {sourceError && (
              <p className="text-sm text-destructive">{sourceError}</p>
            )}
          </Field>

          {source && pageCount > 1 && (
            <Field>
              <FieldLabel>{t('new.page')}</FieldLabel>
              <FieldDescription>{t('new.pageHint')}</FieldDescription>
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                {Array.from({ length: pageCount }, (_, index) => index + 1).map(
                  (number) => (
                    <button
                      key={number}
                      type="button"
                      aria-pressed={page === number}
                      onClick={() => setPage(number)}
                      className={cn(
                        'grid gap-1 rounded-lg border bg-card p-1.5 text-xs text-muted-foreground hover:bg-accent',
                        page === number &&
                          'border-primary ring-2 ring-primary/40 text-foreground',
                      )}
                    >
                      <img
                        src={getGetAssetPageUrl(source.id, number)}
                        alt=""
                        loading="lazy"
                        className="aspect-square w-full rounded bg-white object-contain"
                      />
                      {t('page', { page: number })}
                    </button>
                  ),
                )}
              </div>
            </Field>
          )}

          {drawing && (
            <>
              <Field data-invalid={layers.length === 0}>
                <FieldLabel>{t('new.layers')}</FieldLabel>
                <FieldDescription>{t('new.layersHint')}</FieldDescription>
                <div className="grid gap-3 md:grid-cols-2">
                  <div className="overflow-hidden rounded-lg border bg-card">
                    <Field
                      orientation="horizontal"
                      className="border-b px-3 py-2"
                    >
                      <Checkbox
                        id="floor-plan-layers-all"
                        checked={
                          layers.length === drawing.layers.length &&
                          layers.length > 0
                        }
                        indeterminate={
                          layers.length > 0 &&
                          layers.length < drawing.layers.length
                        }
                        onCheckedChange={(checked) =>
                          setPickedLayers(
                            checked
                              ? drawing.layers.map((layer) => layer.name)
                              : [],
                          )
                        }
                      />
                      <FieldLabel
                        htmlFor="floor-plan-layers-all"
                        className="font-medium"
                      >
                        {t('new.allLayers')}
                      </FieldLabel>
                    </Field>
                    <ul className="max-h-72 overflow-y-auto py-1">
                      {drawing.layers.map((layer, index) => (
                        <li key={layer.name}>
                          <Field
                            orientation="horizontal"
                            className="px-3 py-1.5"
                          >
                            <Checkbox
                              id={`floor-plan-layer-${index}`}
                              checked={layers.includes(layer.name)}
                              onCheckedChange={(checked) =>
                                setPickedLayers(
                                  drawing.layers
                                    .map((other) => other.name)
                                    .filter((name) =>
                                      name === layer.name
                                        ? checked
                                        : layers.includes(name),
                                    ),
                                )
                              }
                            />
                            <FieldLabel
                              htmlFor={`floor-plan-layer-${index}`}
                              className="min-w-0 flex-1 font-normal"
                            >
                              <span className="truncate">{layer.name}</span>
                              <span className="ml-auto shrink-0 text-xs text-muted-foreground tabular-nums">
                                {t('new.entities', {
                                  count: layer.entityCount,
                                })}
                              </span>
                            </FieldLabel>
                          </Field>
                        </li>
                      ))}
                    </ul>
                  </div>

                  <div className="relative flex aspect-square items-center justify-center overflow-hidden rounded-lg border bg-white">
                    {previewUrl ? (
                      <img
                        src={previewUrl}
                        alt={t('new.preview')}
                        onLoad={() => setLoadedPreview(previewUrl)}
                        onError={() => setFailedPreview(previewUrl)}
                        className="size-full object-contain"
                      />
                    ) : (
                      <p className="p-4 text-center text-sm text-muted-foreground">
                        {t('new.previewEmpty')}
                      </p>
                    )}
                    {previewUrl === failedPreview && !previewLoading && (
                      <p className="absolute inset-x-0 bottom-0 bg-background/90 p-2 text-center text-sm text-destructive">
                        {t('new.previewFailed')}
                      </p>
                    )}
                    {previewLoading && (
                      <LoaderCircle
                        aria-hidden
                        className="absolute top-2 right-2 size-4 animate-spin text-muted-foreground"
                      />
                    )}
                  </div>
                </div>
                {layers.length === 0 && (
                  <FieldError>{t('new.layersRequired')}</FieldError>
                )}
              </Field>

              <Field data-invalid={unitError !== undefined}>
                <FieldLabel htmlFor="floor-plan-units">
                  {t('new.units')}
                </FieldLabel>
                <Select<Unit | ''>
                  items={{
                    '': unitsKnown
                      ? t('new.unitsFromDrawing')
                      : t('new.unitsPlaceholder'),
                    mm: t('new.unit.mm'),
                    cm: t('new.unit.cm'),
                    m: t('new.unit.m'),
                    in: t('new.unit.in'),
                  }}
                  value={unit}
                  onValueChange={(next) => {
                    setPickedUnit(next ?? '')
                    setUnitError(undefined)
                    setPlaceError(undefined)
                  }}
                >
                  <SelectTrigger
                    id="floor-plan-units"
                    className="w-full sm:w-64"
                    aria-invalid={unitError !== undefined}
                  >
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {unitsKnown && drawingUnit === '' && (
                      <SelectItem value="">
                        {t('new.unitsFromDrawing')}
                      </SelectItem>
                    )}
                    {(Object.keys(UNITS) as Unit[]).map((option) => (
                      <SelectItem key={option} value={option}>
                        {t(`new.unit.${option}`)}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <FieldDescription>
                  {unitsFromCrs
                    ? t('new.unitsFromCoordinates')
                    : unitsKnown
                      ? t('new.unitsHint')
                      : t('new.unitsMissing')}
                </FieldDescription>
                {unitError && <FieldError>{unitError}</FieldError>}
              </Field>

              {drawing.crs !== undefined && (
                <Field
                  orientation="horizontal"
                  data-invalid={placeError !== undefined}
                >
                  <Checkbox
                    id="floor-plan-place-from-coordinates"
                    checked={placeFromCoordinates}
                    aria-invalid={placeError !== undefined}
                    onCheckedChange={(checked) => {
                      setPlaceFromCoordinates(checked === true)
                      setPickedUnit(checked === true ? undefined : unit)
                      setUnitError(undefined)
                      setPlaceError(undefined)
                    }}
                  />
                  <FieldContent>
                    <FieldLabel htmlFor="floor-plan-place-from-coordinates">
                      {t('new.placeFromCoordinates')}
                    </FieldLabel>
                    <FieldDescription>
                      {t('new.placeFromCoordinatesHint')}
                    </FieldDescription>
                    {placeError && <FieldError>{placeError}</FieldError>}
                  </FieldContent>
                </Field>
              )}
            </>
          )}

          <Field>
            <FieldLabel htmlFor="floor-plan-description">
              {t('fields.description')}
            </FieldLabel>
            <Input
              id="floor-plan-description"
              value={description}
              onChange={(event) => setDescription(event.target.value)}
              placeholder={t('new.descriptionPlaceholder')}
            />
          </Field>
        </FieldGroup>

        <FormActions
          formId="new-floor-plan-form"
          submit={t('new.submit')}
          submitting={t('new.submitting')}
          isSubmitting={create.isPending}
          disabled={
            !source ||
            upload.isPending ||
            (source.drawing ? !drawing || layers.length === 0 : pageCount === 0)
          }
          cancel={backToFloor}
        />
      </form>
    </Panel>
  )
}
