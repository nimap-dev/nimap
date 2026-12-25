import {
  getGetFloorPlanVersionQueryKey,
  getListFloorPlanVersionsQueryKey,
  useActivateFloorPlanVersion,
  useDeleteFloorPlanVersion,
  useGetFloorPlanVersion,
  useListFloorPlanVersions,
  useUpdateFloorPlanGeoreference,
} from '#/api/floor-plans/floor-plans'
import { useListFloors } from '#/api/floors/floors'
import type { FloorPlanVersionResponse } from '#/api/model'
import { getListRoomsQueryKey } from '#/api/rooms/rooms'
import { Detail, DetailGrid, DetailList } from '#/components/detail-list'
import { FloorPlanStatusBadge } from '#/components/floor-plan-versions'
import { RelativeDate } from '#/components/formatted-date'
import { Panel, PanelNotFound, PanelPending } from '#/components/panel'
import { ConfirmDialog } from '#/components/confirm-dialog'
import { AlertDialog, AlertDialogTrigger } from '#/components/ui/alert-dialog'
import { Button } from '#/components/ui/button'
import { Checkbox } from '#/components/ui/checkbox'
import {
  Field,
  FieldDescription,
  FieldError,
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
import { useCan } from '#/lib/auth'
import {
  corners,
  fromTwoPairs,
  normalizeRotation,
  pixelDistance,
  placementOf,
  planImageUrl,
  project,
  unproject,
} from '#/lib/floor-plan'
import type { LngLat, Pixel, Placement } from '#/lib/floor-plan'
import { useGoBack } from '#/lib/go-back'
import { useFloorView } from '#/components/floor/floor-view'
import { useViewedFloor } from '#/components/floor/floor-source'
import { useSetPlanEditor } from '#/lib/plan-editor'
import type { PlanEditor } from '#/lib/plan-editor'
import { useQueryClient } from '@tanstack/react-query'
import { createFileRoute, Link, useNavigate } from '@tanstack/react-router'
import { Crosshair, DoorOpen, Ruler, Spline, Trash2 } from 'lucide-react'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'

export const Route = createFileRoute(
  '/_authenticated/_floor/floors/$floorId_/plans/$versionId',
)({
  component: PlaceFloorPlan,
})

function PlaceFloorPlan() {
  const { t } = useTranslation(['floorPlans', 'common'])
  const { floorId, versionId } = Route.useParams()
  const { data, isPending } = useGetFloorPlanVersion(versionId)
  // A version of another floor would be edited under this floor's address.
  const version =
    data?.status === 200 && data.data.floorId === floorId
      ? data.data
      : undefined
  const canWrite = useCan('records:write')
  const editable =
    canWrite && version !== undefined && version.status !== 'archived'
  const { basemap, setBasemap } = useFloorView()
  const basemapRef = useRef(basemap)
  // Kept here so the picked floor stays after a save starts the editor over.
  const [referenceFloorId, setReferenceFloorId] = useState('')

  // A plan is placed against the street map, so it shows while this page is
  // open and goes back to how it was after. It lives here rather than in the
  // editor, which starts over after every save.
  useEffect(() => {
    if (!editable) return
    const before = basemapRef.current
    setBasemap(true)
    return () => setBasemap(before)
  }, [editable, setBasemap])

  const backToFloor = (
    <Link to="/floors/$floorId" params={{ floorId }} search={{ tab: 'plan' }} />
  )

  if (isPending) {
    return <PanelPending back={backToFloor} />
  }

  if (!version) {
    return (
      <PanelNotFound description={t('placement.notFound')} back={backToFloor} />
    )
  }

  return (
    <Placing
      key={`${version.id}-${version.updatedAt}`}
      version={version}
      backToFloor={backToFloor}
      referenceFloorId={referenceFloorId}
      onReferenceFloorChange={setReferenceFloorId}
    />
  )
}

/** What the next click on the map is for, while a tool is in use. */
type Tool =
  | { kind: 'idle' }
  | { kind: 'pairs'; plan: Pixel[]; map: LngLat[] }
  | { kind: 'distance'; plan: Pixel[] }

function Placing({
  version,
  backToFloor,
  referenceFloorId,
  onReferenceFloorChange,
}: {
  version: FloorPlanVersionResponse
  backToFloor: React.ReactElement
  referenceFloorId: string
  onReferenceFloorChange: (floorId: string) => void
}) {
  const { t } = useTranslation(['floorPlans', 'common'])
  const canWrite = useCan('records:write')
  const editable = canWrite && version.status !== 'archived'
  const setEditor = useSetPlanEditor()
  const { frame } = useFloorView()
  const queryClient = useQueryClient()
  const navigate = useNavigate()
  const goBack = useGoBack()
  const floorId = version.floorId

  const { width, height } = version.raster
  const size = useMemo(() => ({ width, height }), [width, height])
  const saved = placementOf(version)

  const [placement, setPlacement] = useState<Placement>(saved)
  const [opacity, setOpacity] = useState(0.7)
  const [tool, setTool] = useState<Tool>({ kind: 'idle' })
  const [knownMetres, setKnownMetres] = useState('')
  const [distanceError, setDistanceError] = useState<string>()
  const [moveObjects, setMoveObjects] = useState(true)
  const [confirmingDelete, setConfirmingDelete] = useState(false)

  const { buildingId } = useViewedFloor()
  const { data: floorsData } = useListFloors(
    { buildingId: buildingId ?? '' },
    { query: { enabled: buildingId !== undefined } },
  )
  const otherFloors =
    buildingId && floorsData?.status === 200
      ? floorsData.data.filter((floor) => floor.id !== floorId)
      : []
  const { data: referenceData, isPending: referencePending } =
    useListFloorPlanVersions(referenceFloorId, {
      query: { enabled: referenceFloorId !== '' },
    })
  const referenceVersion =
    referenceFloorId && referenceData?.status === 200
      ? referenceData.data.find((other) => other.status === 'active')
      : undefined
  const reference = useMemo(
    () =>
      referenceVersion && {
        url: planImageUrl(referenceVersion.raster.assetId, true),
        corners: corners(
          placementOf(referenceVersion),
          referenceVersion.raster,
        ),
      },
    [referenceVersion],
  )

  const georeference = useUpdateFloorPlanGeoreference()
  const activate = useActivateFloorPlanVersion()
  const remove = useDeleteFloorPlanVersion()
  const busy = georeference.isPending || activate.isPending || remove.isPending

  const changed =
    placement.lon !== saved.lon ||
    placement.lat !== saved.lat ||
    placement.rotation !== saved.rotation ||
    placement.pixelSize !== saved.pixelSize

  const handleMapClick = useCallback(
    (point: LngLat) => {
      // A point meant to be on the plan only counts where the plan is.
      const pixel = unproject(placement, size, point)
      const onPlan =
        pixel[0] >= 0 &&
        pixel[0] <= size.width &&
        pixel[1] >= 0 &&
        pixel[1] <= size.height

      if (tool.kind === 'pairs') {
        if (tool.plan.length === tool.map.length) {
          if (onPlan) setTool({ ...tool, plan: [...tool.plan, pixel] })
          return
        }

        const map = [...tool.map, point]
        if (map.length < 2) {
          setTool({ ...tool, map })
          return
        }

        const next = fromTwoPairs(
          size,
          [tool.plan[0], tool.plan[1]],
          [map[0], map[1]],
        )
        if (next) setPlacement(next)
        setTool({ kind: 'idle' })
        return
      }

      if (tool.kind === 'distance' && tool.plan.length < 2 && onPlan) {
        setTool({ ...tool, plan: [...tool.plan, pixel] })
      }
    },
    [placement, size, tool],
  )

  const marks = useMemo((): PlanEditor['marks'] => {
    if (tool.kind === 'pairs') {
      return [
        ...tool.plan.map((pixel, index) => ({
          point: project(placement, size, pixel),
          label: String(index + 1),
          onPlan: true,
        })),
        ...tool.map.map((point, index) => ({
          point,
          label: String(index + 1),
          onPlan: false,
        })),
      ]
    }
    if (tool.kind === 'distance') {
      return tool.plan.map((pixel, index) => ({
        point: project(placement, size, pixel),
        label: index === 0 ? 'A' : 'B',
        onPlan: true,
      }))
    }
    return []
  }, [placement, size, tool])

  const picking =
    tool.kind === 'pairs' || (tool.kind === 'distance' && tool.plan.length < 2)
  const url = planImageUrl(version.raster.assetId, true)

  const editor = useMemo<PlanEditor>(
    () => ({
      versionId: version.id,
      url,
      size,
      placement,
      opacity,
      readOnly: !editable,
      onChange: setPlacement,
      onMapClick: picking ? handleMapClick : undefined,
      marks,
      reference,
    }),
    [
      version.id,
      url,
      size,
      placement,
      opacity,
      editable,
      picking,
      handleMapClick,
      marks,
      reference,
    ],
  )

  useEffect(() => setEditor(editor), [setEditor, editor])

  useEffect(() => () => setEditor(undefined), [setEditor])

  function applyKnownDistance() {
    if (tool.kind !== 'distance' || tool.plan.length < 2) return

    const metres = Number(knownMetres.trim().replace(',', '.'))
    const pixels = pixelDistance(tool.plan[0], tool.plan[1])
    if (pixels === 0) {
      toast.add({
        type: 'error',
        description: t('placement.distanceSamePoint'),
      })
      setTool({ kind: 'distance', plan: [] })
      return
    }
    if (!knownMetres.trim() || !(metres > 0) || !Number.isFinite(metres)) {
      setDistanceError(t('placement.distanceInvalid'))
      return
    }

    setPlacement({ ...placement, pixelSize: metres / pixels })
    setTool({ kind: 'idle' })
    setKnownMetres('')
    setDistanceError(undefined)
  }

  async function save() {
    const res = await georeference.mutateAsync({
      id: version.id,
      data: {
        anchor: { lon: placement.lon, lat: placement.lat },
        rotation: placement.rotation,
        pixelSize: placement.pixelSize,
        moveObjects: version.status === 'active' && moveObjects,
      },
    })

    if (res.status !== 200) {
      toast.add({
        type: 'error',
        title: t('placement.couldNotSave'),
        description: res.data.detail ?? t('placement.notSaved'),
      })
      return false
    }

    return true
  }

  async function refresh() {
    await Promise.all([
      queryClient.invalidateQueries({
        queryKey: getListFloorPlanVersionsQueryKey(floorId),
      }),
      queryClient.invalidateQueries({
        queryKey: getGetFloorPlanVersionQueryKey(version.id),
      }),
      queryClient.invalidateQueries({ queryKey: getListRoomsQueryKey() }),
    ])
  }

  async function handleSave() {
    try {
      if (!(await save())) return
      await refresh()
      frame()
      toast.add({ type: 'success', description: t('placement.saved') })
    } catch {
      toast.add({
        type: 'error',
        title: t('placement.couldNotSave'),
        description: t('common:errors.requestFailed'),
      })
    }
  }

  async function handleActivate() {
    try {
      if (changed && !(await save())) return

      const res = await activate.mutateAsync({ id: version.id })
      if (res.status !== 200) {
        toast.add({
          type: 'error',
          title: t('placement.couldNotActivate'),
          description: res.data.detail ?? t('placement.notActivated'),
        })
        return
      }

      await refresh()
      toast.add({ type: 'success', description: t('placement.activated') })
      goBack(() =>
        navigate({
          to: '/floors/$floorId',
          params: { floorId },
          search: { tab: 'plan' },
        }),
      )
    } catch {
      toast.add({
        type: 'error',
        title: t('placement.couldNotActivate'),
        description: t('common:errors.requestFailed'),
      })
    }
  }

  async function handleDelete() {
    try {
      const res = await remove.mutateAsync({ id: version.id })
      if (res.status !== 204) {
        setConfirmingDelete(false)
        toast.add({
          type: 'error',
          title: t('common:errors.couldNotDelete'),
          description: res.data.detail ?? t('delete.stillThere'),
        })
        return
      }

      setConfirmingDelete(false)
      queryClient.removeQueries({
        queryKey: getGetFloorPlanVersionQueryKey(version.id),
      })
      await queryClient.invalidateQueries({
        queryKey: getListFloorPlanVersionsQueryKey(floorId),
      })
      toast.add({ type: 'success', description: t('delete.deleted') })
      goBack(() =>
        navigate({
          to: '/floors/$floorId',
          params: { floorId },
          search: { tab: 'plan' },
          replace: true,
        }),
      )
    } catch {
      toast.add({
        type: 'error',
        title: t('common:errors.couldNotDelete'),
        description: t('common:errors.requestFailed'),
      })
    }
  }

  const realWidth = size.width * placement.pixelSize
  const realHeight = size.height * placement.pixelSize

  return (
    <AlertDialog open={confirmingDelete} onOpenChange={setConfirmingDelete}>
      <Panel
        title={version.description ?? version.source.filename}
        back={backToFloor}
        summary={
          <>
            <FloorPlanStatusBadge status={version.status} />
            <RelativeDate value={version.createdAt} />
          </>
        }
        action={
          canWrite && (
            <AlertDialogTrigger
              aria-label={t('delete.label')}
              render={<Button variant="ghost" size="icon" />}
              className="text-destructive hover:bg-destructive/10 hover:text-destructive"
            >
              <Trash2 />
            </AlertDialogTrigger>
          )
        }
      >
        <div className="mx-auto flex min-h-full w-full max-w-4xl flex-col gap-4">
          {editable && (
            <p className="text-sm text-muted-foreground">
              {t('placement.howTo')}
            </p>
          )}

          <DetailGrid>
            <DetailList title={t('placement.title')}>
              <Detail label={t('fields.source')}>
                <span className="truncate">
                  {version.source.filename}
                  {version.source.page !== undefined &&
                    ` · ${t('page', { page: version.source.page })}`}
                </span>
              </Detail>
              <Detail label={t('fields.size')}>
                <span className="tabular-nums">
                  {`${formatMetres(realWidth)} × ${formatMetres(realHeight)}`}
                </span>
              </Detail>
              <Detail label={t('fields.rotation')}>
                {editable ? (
                  <Input
                    type="number"
                    step="0.1"
                    className="h-7 w-28 tabular-nums"
                    value={Number(placement.rotation.toFixed(2))}
                    onChange={(event) => {
                      const value = Number(event.target.value)
                      if (Number.isFinite(value)) {
                        setPlacement({
                          ...placement,
                          rotation: normalizeRotation(value),
                        })
                      }
                    }}
                  />
                ) : (
                  <span className="tabular-nums">{`${placement.rotation.toFixed(1)}°`}</span>
                )}
              </Detail>
            </DetailList>
          </DetailGrid>

          {canWrite && version.drawing && (
            <Button
              variant="outline"
              size="sm"
              className="self-start"
              render={
                <Link
                  to="/floors/$floorId/plans/$versionId/rooms"
                  params={{ floorId, versionId: version.id }}
                />
              }
              nativeButton={false}
            >
              <DoorOpen />
              {t('placement.importRooms')}
            </Button>
          )}

          <Field>
            <FieldLabel htmlFor="floor-plan-opacity">
              {t('placement.opacity')}
            </FieldLabel>
            <input
              id="floor-plan-opacity"
              type="range"
              min={0.1}
              max={1}
              step={0.05}
              value={opacity}
              onChange={(event) => setOpacity(Number(event.target.value))}
              className="w-full accent-primary"
            />
          </Field>

          {otherFloors.length > 0 && (
            <Field>
              <FieldLabel htmlFor="floor-plan-reference">
                {t('placement.reference')}
              </FieldLabel>
              <Select
                items={{
                  '': t('placement.referenceNone'),
                  ...Object.fromEntries(
                    otherFloors.map((floor) => [
                      floor.id,
                      `${floor.number} · ${floor.name}`,
                    ]),
                  ),
                }}
                value={referenceFloorId}
                onValueChange={(next) => onReferenceFloorChange(next ?? '')}
              >
                <SelectTrigger id="floor-plan-reference" className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="">
                    <span className="text-muted-foreground">
                      {t('placement.referenceNone')}
                    </span>
                  </SelectItem>
                  {otherFloors.map((floor) => (
                    <SelectItem key={floor.id} value={floor.id}>
                      <span className="tabular-nums">{floor.number}</span>
                      <span className="truncate">{floor.name}</span>
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <FieldDescription>
                {referenceFloorId &&
                !referencePending &&
                referenceVersion === undefined
                  ? t('placement.referenceMissing')
                  : t('placement.referenceHint')}
              </FieldDescription>
            </Field>
          )}

          {editable && (
            <div className="grid gap-3">
              <div className="flex flex-wrap gap-2">
                <Button
                  type="button"
                  variant={tool.kind === 'pairs' ? 'default' : 'outline'}
                  size="sm"
                  onClick={() =>
                    setTool(
                      tool.kind === 'pairs'
                        ? { kind: 'idle' }
                        : { kind: 'pairs', plan: [], map: [] },
                    )
                  }
                >
                  <Spline />
                  {t('placement.pairs')}
                </Button>
                <Button
                  type="button"
                  variant={tool.kind === 'distance' ? 'default' : 'outline'}
                  size="sm"
                  onClick={() =>
                    setTool(
                      tool.kind === 'distance'
                        ? { kind: 'idle' }
                        : { kind: 'distance', plan: [] },
                    )
                  }
                >
                  <Ruler />
                  {t('placement.distance')}
                </Button>
              </div>

              {tool.kind === 'pairs' && (
                <p className="flex items-start gap-2 rounded-lg border bg-card px-3 py-2 text-sm">
                  <Crosshair className="mt-0.5 size-4 shrink-0" />
                  {t(
                    tool.plan.length === tool.map.length
                      ? 'placement.pairsOnPlan'
                      : 'placement.pairsOnMap',
                    { number: tool.map.length + 1 },
                  )}
                </p>
              )}

              {tool.kind === 'distance' && tool.plan.length < 2 && (
                <p className="flex items-start gap-2 rounded-lg border bg-card px-3 py-2 text-sm">
                  <Crosshair className="mt-0.5 size-4 shrink-0" />
                  {t(
                    tool.plan.length === 0
                      ? 'placement.distanceFirst'
                      : 'placement.distanceSecond',
                  )}
                </p>
              )}

              {tool.kind === 'distance' && tool.plan.length === 2 && (
                <Field data-invalid={distanceError !== undefined}>
                  <FieldLabel htmlFor="floor-plan-known-distance">
                    {t('placement.distanceMetres')}
                  </FieldLabel>
                  <div className="flex gap-2">
                    <Input
                      id="floor-plan-known-distance"
                      inputMode="decimal"
                      autoFocus
                      value={knownMetres}
                      aria-invalid={distanceError !== undefined}
                      onChange={(event) => {
                        setKnownMetres(event.target.value)
                        setDistanceError(undefined)
                      }}
                      onKeyDown={(event) => {
                        if (event.key === 'Enter') {
                          event.preventDefault()
                          applyKnownDistance()
                        }
                      }}
                      className="w-32"
                    />
                    <Button type="button" onClick={applyKnownDistance}>
                      {t('placement.applyDistance')}
                    </Button>
                  </div>
                  <FieldDescription>
                    {t('placement.distanceHint')}
                  </FieldDescription>
                  {distanceError && <FieldError>{distanceError}</FieldError>}
                </Field>
              )}
            </div>
          )}

          {editable && version.status === 'active' && (
            <Field orientation="horizontal">
              <Checkbox
                id="floor-plan-move-objects"
                checked={moveObjects}
                onCheckedChange={(checked) => setMoveObjects(checked === true)}
              />
              <FieldLabel htmlFor="floor-plan-move-objects">
                {t('placement.moveObjects')}
              </FieldLabel>
            </Field>
          )}

          {editable && (
            <div className="sticky -bottom-3 -mx-3 -mb-3 mt-auto border-t bg-(--panel-bg,var(--color-background)) px-3 py-2">
              <div className="flex flex-wrap items-center gap-2">
                {version.status === 'draft' && (
                  <Button disabled={busy} onClick={handleActivate}>
                    {activate.isPending
                      ? t('placement.activating')
                      : t('placement.activate')}
                  </Button>
                )}
                <Button
                  variant={version.status === 'draft' ? 'outline' : 'default'}
                  disabled={busy || !changed}
                  onClick={handleSave}
                >
                  {georeference.isPending
                    ? t('placement.saving')
                    : t('placement.save')}
                </Button>
                <Button
                  variant="ghost"
                  disabled={busy || !changed}
                  onClick={() => {
                    setPlacement(saved)
                    setTool({ kind: 'idle' })
                  }}
                >
                  {t('placement.reset')}
                </Button>
              </div>
            </div>
          )}
        </div>
      </Panel>

      <ConfirmDialog
        icon={<Trash2 />}
        title={t('delete.title')}
        description={t(`delete.description.${version.status}`)}
        confirm={
          remove.isPending ? t('common:actions.deleting') : t('delete.label')
        }
        pending={remove.isPending}
        onConfirm={handleDelete}
      />
    </AlertDialog>
  )
}

function formatMetres(value: number) {
  return `${value.toLocaleString(undefined, { maximumFractionDigits: 1 })} m`
}
