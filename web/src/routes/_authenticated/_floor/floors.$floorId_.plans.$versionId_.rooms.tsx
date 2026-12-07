import {
  getListFloorPlanDrawingRoomsQueryKey,
  useGetAssetDrawing,
  useGetFloorPlanVersion,
  useListFloorPlanDrawingRooms,
} from '#/api/floor-plans/floor-plans'
import { getGetFloorQueryKey } from '#/api/floors/floors'
import type {
  AssetDrawingResponse,
  DrawingRoom,
  FloorPlanVersionResponse,
} from '#/api/model'
import { useListRoomTypes } from '#/api/room-types/room-types'
import { getListRoomsQueryKey, useImportRooms } from '#/api/rooms/rooms'
import { ChoiceField } from '#/components/form/choice-field'
import { FormActions } from '#/components/form/form-actions'
import { Panel, PanelNotFound, PanelPending } from '#/components/panel'
import { RoomTypeIcon, useRoomTypeLabel } from '#/components/room-type-icon'
import { Checkbox } from '#/components/ui/checkbox'
import {
  Combobox,
  ComboboxChip,
  ComboboxChips,
  ComboboxChipsInput,
  ComboboxContent,
  ComboboxEmpty,
  ComboboxItem,
  ComboboxList,
  ComboboxValue,
  useComboboxAnchor,
} from '#/components/ui/combobox'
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
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '#/components/ui/table'
import { toast } from '#/components/ui/toast'
import { can } from '#/lib/auth'
import { frameRotated, placementOf, planImageUrl } from '#/lib/floor-plan'
import type { LngLat } from '#/lib/floor-plan'
import { useWorldMap } from '#/lib/map'
import { useSetPlanEditor } from '#/lib/plan-editor'
import type { PlanEditor } from '#/lib/plan-editor'
import { normalizeForSearch, optional } from '#/lib/utils'
import { useForm, useStore } from '@tanstack/react-form'
import { keepPreviousData, useQueryClient } from '@tanstack/react-query'
import {
  createFileRoute,
  Link,
  redirect,
  useNavigate,
} from '@tanstack/react-router'
import { LoaderCircle } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'

const OUTLINE_LAYER = /room|mistnost|plochy/
const LABEL_LAYER = /popis|text|label|cislo/
const WALL_LAYER = /zd[ie]|zed|sten|pricky|wall|otvor|dver|okn|door|window/
const STATED_AREA_TOLERANCE = 0.05

type Mode = 'outlines' | 'walls'

export const Route = createFileRoute(
  '/_authenticated/_floor/floors/$floorId_/plans/$versionId_/rooms',
)({
  beforeLoad: ({ context }) => {
    if (!can(context.queryClient, 'records:write')) {
      throw redirect({ to: '/buildings' })
    }
  },
  component: ImportDrawingRooms,
})

function ImportDrawingRooms() {
  const { t } = useTranslation('floorPlans')
  const { floorId, versionId } = Route.useParams()
  const { data, isPending } = useGetFloorPlanVersion(versionId)
  const version =
    data?.status === 200 &&
    data.data.floorId === floorId &&
    data.data.drawing !== undefined
      ? data.data
      : undefined
  const { data: drawingData, isPending: drawingPending } = useGetAssetDrawing(
    version?.source.assetId ?? '',
    { query: { enabled: version !== undefined } },
  )
  const drawing = drawingData?.status === 200 ? drawingData.data : undefined

  const backToVersion = (
    <Link
      to="/floors/$floorId/plans/$versionId"
      params={{ floorId, versionId }}
    />
  )

  if (isPending || (version && drawingPending)) {
    return (
      <PanelPending back={backToVersion} backLabel={t('importRooms.back')} />
    )
  }

  if (!version || !drawing) {
    return (
      <PanelNotFound
        description={
          drawingData && drawingData.status !== 200
            ? (drawingData.data.detail ?? t('importRooms.notFound'))
            : t('importRooms.notFound')
        }
        back={backToVersion}
        backLabel={t('importRooms.back')}
      />
    )
  }

  return (
    <Importing
      key={version.id}
      version={version}
      drawing={drawing}
      back={backToVersion}
    />
  )
}

type CandidateRow = {
  checked: boolean
  number: string
  name: string
  /** "" for a room without a type. */
  roomTypeId: string
}

function Importing({
  version,
  drawing,
  back,
}: {
  version: FloorPlanVersionResponse
  drawing: AssetDrawingResponse
  back: React.ReactElement
}) {
  const { t, i18n } = useTranslation(['floorPlans', 'rooms', 'common'])
  const setEditor = useSetPlanEditor()
  const { mapRef } = useWorldMap()
  const queryClient = useQueryClient()
  const navigate = useNavigate()
  const roomTypeLabel = useRoomTypeLabel()
  const floorId = version.floorId
  const layerNames = drawing.layers.map((layer) => layer.name)

  const [outlineLayers, setOutlineLayers] = useState(() =>
    drawing.layers
      .filter((layer) => {
        const normalized = normalizeForSearch(layer.name)
        return (
          layer.shapes > 0 &&
          OUTLINE_LAYER.test(normalized) &&
          !LABEL_LAYER.test(normalized)
        )
      })
      .map((layer) => layer.name),
  )
  const [wallLayers, setWallLayers] = useState(() =>
    drawing.layers
      .filter(
        (layer) =>
          layer.entityCount > 0 &&
          WALL_LAYER.test(normalizeForSearch(layer.name)),
      )
      .map((layer) => layer.name),
  )
  const labelsFor = (mode: Mode) => {
    const named = (pattern: RegExp) =>
      drawing.layers
        .filter(
          (layer) =>
            layer.texts > 0 && pattern.test(normalizeForSearch(layer.name)),
        )
        .map((layer) => layer.name)
    if (mode === 'outlines') return named(LABEL_LAYER)
    const rooms = named(OUTLINE_LAYER)
    return rooms.length > 0 ? rooms : named(LABEL_LAYER)
  }
  const [mode, setMode] = useState<Mode>(() =>
    outlineLayers.length > 0 ? 'outlines' : 'walls',
  )
  const [labelLayers, setLabelLayers] = useState(() => labelsFor(mode))
  const chosen =
    mode === 'outlines'
      ? outlineLayers.length > 0
      : wallLayers.length > 0 && labelLayers.length > 0
  const [selectedRoom, setSelectedRoom] = useState<DrawingRoom>()
  const [rowErrors, setRowErrors] = useState(new Map<DrawingRoom, string>())

  const { data: roomTypesData } = useListRoomTypes()
  const roomTypes = roomTypesData?.status === 200 ? roomTypesData.data : []

  const { data: roomsData, isFetching } = useListFloorPlanDrawingRooms(
    version.id,
    mode === 'outlines'
      ? { outlineLayers, labelLayers }
      : { wallLayers, labelLayers },
    {
      query: {
        enabled: chosen,
        placeholderData: keepPreviousData,
      },
    },
  )
  const candidates =
    chosen && roomsData?.status === 200 ? roomsData.data : undefined
  const roomsError =
    chosen && roomsData && roomsData.status !== 200
      ? (roomsData.data.detail ?? t('importRooms.couldNotFind'))
      : undefined

  const importRooms = useImportRooms()

  const defaults = useMemo(
    () =>
      (candidates ?? []).map((room): CandidateRow => ({
        checked: room.overlapsRoomId === undefined,
        number: room.number ?? '',
        name: room.name,
        roomTypeId: '',
      })),
    [candidates],
  )
  const defaultValues = useMemo(() => ({ rooms: defaults }), [defaults])

  const form = useForm({
    defaultValues,
    onSubmit: async ({ value }) => {
      if (!candidates) return

      const submitted = candidates.filter(
        (_, index) => value.rooms[index]?.checked,
      )
      setRowErrors(new Map())

      try {
        const res = await importRooms.mutateAsync({
          id: floorId,
          data: {
            rooms: value.rooms.flatMap((row, index) =>
              row.checked
                ? [
                    {
                      name: row.name.trim(),
                      number: optional(row.number),
                      roomTypeId: optional(row.roomTypeId),
                      outline: candidates[index].outline,
                    },
                  ]
                : [],
            ),
          },
        })

        if (res.status === 422) {
          const errors = new Map<DrawingRoom, string>()
          for (const error of res.data.errors ?? []) {
            const match = /^body\.rooms\[(\d+)\]/.exec(error.location ?? '')
            const room = match ? submitted[Number(match[1])] : undefined
            if (room && !errors.has(room)) {
              errors.set(
                room,
                error.message ??
                  res.data.detail ??
                  t('importRooms.notImported'),
              )
            }
          }
          if (errors.size > 0) {
            setRowErrors(errors)
            return
          }
        }

        if (res.status !== 201) {
          toast.add({
            type: 'error',
            title: t('importRooms.couldNotImport'),
            description: res.data.detail ?? t('importRooms.notImported'),
          })
          return
        }

        await Promise.all([
          queryClient.invalidateQueries({ queryKey: getListRoomsQueryKey() }),
          queryClient.invalidateQueries({
            queryKey: getGetFloorQueryKey(floorId),
          }),
          queryClient.invalidateQueries({
            queryKey: getListFloorPlanDrawingRoomsQueryKey(version.id),
          }),
        ])
        toast.add({
          type: 'success',
          description: t('importRooms.imported', {
            count: res.data.ids.length,
          }),
        })
        navigate({ to: '/floors/$floorId', params: { floorId } })
      } catch {
        toast.add({
          type: 'error',
          title: t('importRooms.couldNotImport'),
          description: t('common:errors.requestFailed'),
        })
      }
    },
  })

  const previous = useRef<{
    candidates: DrawingRoom[]
    defaults: CandidateRow[]
  }>({ candidates: [], defaults: [] })

  useEffect(() => {
    if (!candidates) return

    const keyOf = (room: DrawingRoom) => {
      const [x = 0, y = 0] = room.outline.coordinates[0]?.[0]?.[0] ?? []
      return [
        x.toFixed(7),
        y.toFixed(7),
        room.outline.coordinates.flat(2).length,
        room.area.toFixed(1),
      ].join(':')
    }
    const before = previous.current
    const current = form.state.values.rooms
    const indexByKey = new Map(
      before.candidates.map((room, index) => [keyOf(room), index]),
    )
    const rooms = defaults.map((row, index) => {
      const match = indexByKey.get(keyOf(candidates[index]))
      const old = match === undefined ? undefined : before.defaults[match]
      const value = match === undefined ? undefined : current[match]
      if (!old || !value) return row

      return {
        checked: value.checked === old.checked ? row.checked : value.checked,
        number: value.number === old.number ? row.number : value.number,
        name: value.name === old.name ? row.name : value.name,
        roomTypeId:
          value.roomTypeId === old.roomTypeId
            ? row.roomTypeId
            : value.roomTypeId,
      }
    })

    previous.current = { candidates, defaults }
    form.reset(defaultValues)
    if (JSON.stringify(rooms) !== JSON.stringify(defaults)) {
      form.setFieldValue('rooms', rooms)
    }
  }, [form, candidates, defaults, defaultValues])

  const checkedKey = useStore(form.store, (state) =>
    state.values.rooms.map((row) => (row.checked ? '1' : '0')).join(''),
  )
  const checkedCount = candidates ? checkedKey.replaceAll('0', '').length : 0

  const { width, height } = version.raster
  const size = useMemo(() => ({ width, height }), [width, height])
  const placement = useMemo(() => placementOf(version), [version])
  const url = planImageUrl(version.raster.assetId, true)
  const selectedIndex =
    selectedRoom && candidates ? candidates.indexOf(selectedRoom) : -1

  const editor = useMemo<PlanEditor>(
    () => ({
      versionId: version.id,
      url,
      size,
      placement,
      opacity: 1,
      readOnly: true,
      onChange: () => undefined,
      marks: [],
      candidates: candidates && {
        rooms: candidates.map((room, index) => ({
          outline: room.outline,
          label: [room.number, room.name].filter(Boolean).join(' '),
          checked: checkedKey[index] === '1',
          overlaps: room.overlapsRoomId !== undefined,
        })),
        selected: selectedIndex === -1 ? undefined : selectedIndex,
        onSelect: (index) => {
          setSelectedRoom(candidates[index])
          document
            .getElementById(`drawing-room-${index}`)
            ?.scrollIntoView({ block: 'nearest' })
        },
      },
    }),
    [version.id, url, size, placement, candidates, checkedKey, selectedIndex],
  )

  useEffect(() => setEditor(editor), [setEditor, editor])

  useEffect(() => () => setEditor(undefined), [setEditor])

  return (
    <Panel
      title={t('importRooms.title')}
      back={back}
      backLabel={t('importRooms.back')}
      summary={
        <span className="truncate">
          {version.description ?? version.source.filename}
        </span>
      }
    >
      <form
        noValidate
        id="import-drawing-rooms-form"
        onSubmit={(event) => {
          event.preventDefault()
          form.handleSubmit()
        }}
        className="flex min-h-full w-full flex-col gap-4"
      >
        <p className="text-sm text-muted-foreground">
          {t('importRooms.howTo')}
        </p>

        <ChoiceField<Mode>
          field={{
            name: 'drawing-room-mode',
            state: { value: mode },
            handleChange: (next) => {
              setMode(next)
              setLabelLayers(labelsFor(next))
            },
          }}
          label={t('importRooms.mode')}
          options={[
            {
              value: 'outlines',
              label: t('importRooms.modeOutlines'),
              hint: t('importRooms.modeOutlinesHint'),
            },
            {
              value: 'walls',
              label: t('importRooms.modeWalls'),
              hint: t('importRooms.modeWallsHint'),
            },
          ]}
        />

        <FieldGroup className="sm:grid sm:grid-cols-2">
          {mode === 'outlines' ? (
            <LayersField
              key="outlines"
              id="drawing-room-outline-layers"
              label={t('importRooms.outlineLayers')}
              description={t('importRooms.outlineLayersHint')}
              layers={layerNames}
              value={outlineLayers}
              onChange={setOutlineLayers}
            />
          ) : (
            <LayersField
              key="walls"
              id="drawing-room-wall-layers"
              label={t('importRooms.wallLayers')}
              description={t('importRooms.wallLayersHint')}
              layers={layerNames}
              value={wallLayers}
              onChange={setWallLayers}
            />
          )}
          <LayersField
            id="drawing-room-label-layers"
            label={t('importRooms.labelLayers')}
            description={t(
              mode === 'outlines'
                ? 'importRooms.labelLayersHint'
                : 'importRooms.labelLayersWallsHint',
            )}
            layers={layerNames}
            value={labelLayers}
            onChange={setLabelLayers}
          />
        </FieldGroup>

        <div className="flex min-h-5 items-center gap-2 text-sm text-muted-foreground">
          {isFetching && (
            <LoaderCircle aria-hidden className="size-4 animate-spin" />
          )}
          {!chosen
            ? t(
                mode === 'outlines'
                  ? 'importRooms.pickOutlines'
                  : 'importRooms.pickWalls',
              )
            : roomsError
              ? null
              : candidates
                ? candidates.length === 0
                  ? t(
                      mode === 'outlines'
                        ? 'importRooms.noRooms'
                        : 'importRooms.noRoomsBetweenWalls',
                    )
                  : [
                      `${t('importRooms.found', { count: candidates.length })}.`,
                      t('importRooms.overlapsHint'),
                      candidates.some((room) => areaDiffers(room)) &&
                        t('importRooms.areaDiffersHint'),
                    ]
                      .filter(Boolean)
                      .join(' ')
                : t('importRooms.searching')}
        </div>
        {roomsError && <p className="text-sm text-destructive">{roomsError}</p>}

        {candidates && candidates.length > 0 && (
          <Table className="min-w-xl">
            <TableHeader>
              <TableRow>
                <TableHead className="w-8">
                  <Checkbox
                    aria-label={t('importRooms.selectAll')}
                    checked={!checkedKey.includes('0')}
                    indeterminate={
                      checkedKey.includes('0') && checkedKey.includes('1')
                    }
                    onCheckedChange={(checked) => {
                      form.setFieldValue('rooms', (current) =>
                        current.map((row) => ({ ...row, checked })),
                      )
                      void form.validateAllFields('change')
                    }}
                  />
                </TableHead>
                <TableHead className="w-24">
                  {t('rooms:fields.number')}
                </TableHead>
                <TableHead>{t('rooms:fields.name')}</TableHead>
                <TableHead className="w-44">{t('rooms:fields.type')}</TableHead>
                <TableHead className="w-24 text-right">
                  {t('importRooms.area')}
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {candidates.slice(0, checkedKey.length).map((room, index) => (
                <TableRow
                  key={index}
                  id={`drawing-room-${index}`}
                  data-state={index === selectedIndex ? 'selected' : undefined}
                  onClick={() => {
                    setSelectedRoom(room)
                    const map = mapRef.current?.getMap()
                    if (!map) return

                    const container = map.getContainer()
                    const bearing = map.getBearing()
                    const camera = frameRotated(
                      room.outline.coordinates.flatMap(
                        ([ring]) => ring as LngLat[],
                      ),
                      bearing,
                      {
                        width: container.clientWidth,
                        height: container.clientHeight,
                      },
                      96,
                    )
                    if (camera) {
                      map.easeTo({
                        center: camera.center,
                        zoom: Math.min(camera.zoom, 21),
                        bearing,
                        duration: 600,
                      })
                    }
                  }}
                  className="cursor-pointer align-top"
                >
                  <TableCell>
                    <form.Field
                      name={`rooms[${index}].checked`}
                      children={(field) => (
                        <Checkbox
                          className="mt-2"
                          aria-label={t('importRooms.select', {
                            index: index + 1,
                          })}
                          checked={field.state.value}
                          onCheckedChange={(checked) =>
                            field.handleChange(checked)
                          }
                        />
                      )}
                    />
                  </TableCell>
                  <TableCell>
                    <form.Field
                      name={`rooms[${index}].number`}
                      children={(field) => (
                        <Input
                          aria-label={t('rooms:fields.number')}
                          value={field.state.value}
                          onBlur={field.handleBlur}
                          onChange={(event) =>
                            field.handleChange(event.target.value)
                          }
                          autoComplete="off"
                          className="tabular-nums"
                        />
                      )}
                    />
                  </TableCell>
                  <TableCell className="whitespace-normal">
                    <form.Field
                      name={`rooms[${index}].name`}
                      validators={{
                        onChangeListenTo: [`rooms[${index}].checked`],
                        onChange: ({ value, fieldApi }) =>
                          fieldApi.form.getFieldValue(
                            `rooms[${index}].checked`,
                          ) && value.trim() === ''
                            ? { message: t('importRooms.nameRequired') }
                            : undefined,
                      }}
                      children={(field) => (
                        <Field
                          data-invalid={
                            !field.state.meta.isValid || rowErrors.has(room)
                          }
                        >
                          <Input
                            aria-label={t('rooms:fields.name')}
                            value={field.state.value}
                            onBlur={field.handleBlur}
                            onChange={(event) =>
                              field.handleChange(event.target.value)
                            }
                            aria-invalid={!field.state.meta.isValid}
                            autoComplete="off"
                            className="min-w-40"
                          />
                          {!field.state.meta.isValid && (
                            <FieldError errors={field.state.meta.errors} />
                          )}
                          {rowErrors.has(room) && (
                            <FieldError>{rowErrors.get(room)}</FieldError>
                          )}
                          {room.overlapsRoomId !== undefined && (
                            <p className="text-xs text-red-600 dark:text-red-400">
                              {t('importRooms.overlaps')}
                            </p>
                          )}
                        </Field>
                      )}
                    />
                  </TableCell>
                  <TableCell>
                    <form.Field
                      name={`rooms[${index}].roomTypeId`}
                      children={(field) => (
                        <Select
                          items={{
                            '': t('rooms:form.noType'),
                            ...Object.fromEntries(
                              roomTypes.map((type) => [
                                type.id,
                                roomTypeLabel(type),
                              ]),
                            ),
                          }}
                          value={field.state.value}
                          onValueChange={(next) =>
                            field.handleChange(next ?? '')
                          }
                        >
                          <SelectTrigger
                            aria-label={t('rooms:fields.type')}
                            className="w-full"
                          >
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            <SelectItem value="">
                              <span className="text-muted-foreground">
                                {t('rooms:form.noType')}
                              </span>
                            </SelectItem>
                            {roomTypes.map((type) => (
                              <SelectItem key={type.id} value={type.id}>
                                <RoomTypeIcon type={type} />
                                <span className="truncate">
                                  {roomTypeLabel(type)}
                                </span>
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      )}
                    />
                  </TableCell>
                  <TableCell className="pt-3.5 text-right tabular-nums">
                    {`${room.area.toLocaleString(i18n.language, { maximumFractionDigits: 1 })} m²`}
                    {room.statedArea !== undefined && areaDiffers(room) && (
                      <p className="text-xs text-amber-700 dark:text-amber-400">
                        {t('importRooms.statedArea', {
                          area: room.statedArea.toLocaleString(i18n.language, {
                            maximumFractionDigits: 2,
                          }),
                        })}
                      </p>
                    )}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}

        <form.Subscribe
          selector={(state) =>
            [
              state.canSubmit,
              state.isSubmitting,
              !state.isDefaultValue,
            ] as const
          }
          children={([canSubmit, isSubmitting, dirty]) => (
            <FormActions
              formId="import-drawing-rooms-form"
              submit={t('importRooms.submit', { count: checkedCount })}
              submitting={t('importRooms.submitting')}
              isSubmitting={isSubmitting}
              disabled={
                !canSubmit || checkedCount === 0 || !candidates || isFetching
              }
              dirty={dirty}
              cancel={back}
            />
          )}
        />
      </form>
    </Panel>
  )
}

function areaDiffers(room: DrawingRoom) {
  return (
    room.statedArea !== undefined &&
    Math.abs(room.area - room.statedArea) >
      room.statedArea * STATED_AREA_TOLERANCE
  )
}

function LayersField({
  id,
  label,
  description,
  layers,
  value,
  onChange,
}: {
  id: string
  label: string
  description: string
  layers: string[]
  value: string[]
  onChange: (value: string[]) => void
}) {
  const { t } = useTranslation('floorPlans')
  const anchor = useComboboxAnchor()

  return (
    <Field className="relative">
      <FieldLabel htmlFor={id}>{label}</FieldLabel>
      <Combobox<string, true>
        multiple
        autoHighlight
        items={layers}
        value={value}
        onValueChange={onChange}
      >
        <ComboboxChips ref={anchor} className="w-full">
          <ComboboxValue>
            {(chosen: string[]) => (
              <>
                {chosen.map((name) => (
                  <ComboboxChip
                    key={name}
                    aria-label={name}
                    className="max-w-full"
                  >
                    <span className="truncate">{name}</span>
                  </ComboboxChip>
                ))}
                <ComboboxChipsInput
                  id={id}
                  placeholder={
                    chosen.length > 0 ? '' : t('importRooms.layersPlaceholder')
                  }
                  onKeyDown={(event) => {
                    if (event.key === 'Enter') event.preventDefault()
                  }}
                />
              </>
            )}
          </ComboboxValue>
        </ComboboxChips>
        <ComboboxContent anchor={anchor}>
          <ComboboxEmpty>{t('importRooms.layersEmpty')}</ComboboxEmpty>
          <ComboboxList>
            {(name: string) => (
              <ComboboxItem key={name} value={name}>
                {name}
              </ComboboxItem>
            )}
          </ComboboxList>
        </ComboboxContent>
      </Combobox>
      <FieldDescription>{description}</FieldDescription>
    </Field>
  )
}
