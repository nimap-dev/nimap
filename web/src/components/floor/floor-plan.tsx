import { useFloorLayers } from '#/components/floor/floor-view'
import { useListFloorPlanVersions } from '#/api/floor-plans/floor-plans'
import { useMapColors } from '#/components/map/colors'
import {
  corners,
  moveTo,
  placementOf,
  planImageUrl,
  project,
  rotateScaleTo,
} from '#/lib/floor-plan'
import type { Pixel, Placement } from '#/lib/floor-plan'
import { usePlanEditor } from '#/lib/plan-editor'
import type { PlanEditor } from '#/lib/plan-editor'
import type {
  ExpressionSpecification,
  ImageSource,
  Marker as MapLibreMarker,
} from 'maplibre-gl'
import { useMemo, useRef } from 'react'
import { Move, RotateCw } from 'lucide-react'
import { Layer, Marker, Source, useMap } from 'react-map-gl/maplibre'
import { FLOOR_OVERLAY_LAYER, useViewedFloor } from './floor-source'

const EDITED_LAYER = 'floor-plan-edited'

export const DRAWING_ROOMS_LAYER = 'floor-drawing-rooms'

const SELECTED: ExpressionSpecification = ['==', ['get', 'selected'], true]
const CHECKED: ExpressionSpecification = ['==', ['get', 'checked'], true]

/**
 * The floor's active plan under its rooms, and the plan being placed on top of
 * it. While the active plan itself is being placed it shows only once, as the
 * edited one; while a new version is placed the active one fades to compare.
 * Another floor's plan picked to align against goes over both, faded, since
 * plans are opaque and one underneath would barely show.
 */
export function FloorPlanSource() {
  const { floorId } = useViewedFloor()
  const editor = usePlanEditor()
  const { isShown } = useFloorLayers()

  const { data } = useListFloorPlanVersions(floorId ?? '', {
    query: { enabled: floorId !== undefined },
  })
  const active =
    floorId && data?.status === 200
      ? data.data.find((version) => version.status === 'active')
      : undefined
  const showActive = active && active.id !== editor?.versionId
  const editedPlacement = editor?.placement
  const editedSize = editor?.size
  const editedCorners = useMemo(
    () =>
      editedPlacement && editedSize
        ? corners(editedPlacement, editedSize)
        : undefined,
    [editedPlacement, editedSize],
  )
  const activeCorners = useMemo(
    () => (active ? corners(placementOf(active), active.raster) : undefined),
    [active],
  )
  const reference = editor?.reference

  return (
    <>
      {/* The edited plan goes first: the active one is put under it, which
          needs it on the map already. */}
      {editor && editedCorners && (
        <Source
          id={EDITED_LAYER}
          type="image"
          url={editor.url}
          coordinates={editedCorners}
        >
          <Layer
            id={EDITED_LAYER}
            type="raster"
            beforeId={FLOOR_OVERLAY_LAYER}
            paint={{
              'raster-opacity': editor.opacity,
              'raster-fade-duration': 0,
            }}
          />
        </Source>
      )}
      {showActive && activeCorners && (
        <Source
          id="floor-plan-active"
          type="image"
          url={planImageUrl(active.raster.assetId, editor !== undefined)}
          coordinates={activeCorners}
        >
          <Layer
            id="floor-plan-active"
            type="raster"
            layout={{
              visibility: editor || isShown('plan') ? 'visible' : 'none',
            }}
            beforeId={editedCorners ? EDITED_LAYER : FLOOR_OVERLAY_LAYER}
            paint={{
              'raster-opacity': editor ? 0.35 : 1,
              'raster-fade-duration': 0,
            }}
          />
        </Source>
      )}
      {reference && (
        <Source
          id="floor-plan-reference"
          type="image"
          url={reference.url}
          coordinates={reference.corners}
        >
          <Layer
            id="floor-plan-reference"
            type="raster"
            beforeId={FLOOR_OVERLAY_LAYER}
            paint={{ 'raster-opacity': 0.5, 'raster-fade-duration': 0 }}
          />
        </Source>
      )}
    </>
  )
}

/**
 * The rooms found in the drawing of the plan, over everything else of the
 * floor. Those that cover a room already there stand out in another colour,
 * and those left out of the import fade.
 */
export function DrawingRoomsSource() {
  const colors = useMapColors()
  const candidates = usePlanEditor()?.candidates

  const data = useMemo(
    () => ({
      type: 'FeatureCollection' as const,
      features: (candidates?.rooms ?? []).map((room, index) => ({
        type: 'Feature' as const,
        properties: {
          index,
          label: room.label,
          checked: room.checked,
          overlaps: room.overlaps,
          selected: index === candidates?.selected,
        },
        geometry: room.outline,
      })),
    }),
    [candidates],
  )

  if (!candidates) return null

  const color: ExpressionSpecification = [
    'case',
    ['==', ['get', 'overlaps'], true],
    colors.overlap,
    colors.candidate,
  ]

  return (
    <Source id={DRAWING_ROOMS_LAYER} type="geojson" data={data}>
      <Layer
        id={DRAWING_ROOMS_LAYER}
        type="fill"
        paint={{
          'fill-color': color,
          'fill-opacity': ['case', SELECTED, 0.5, CHECKED, 0.25, 0.06],
        }}
      />
      <Layer
        id={`${DRAWING_ROOMS_LAYER}-outline`}
        type="line"
        paint={{
          'line-color': color,
          'line-width': ['case', SELECTED, 3, 1.5],
          'line-opacity': ['case', CHECKED, 1, 0.5],
        }}
      />
      <Layer
        id={`${DRAWING_ROOMS_LAYER}-label`}
        type="symbol"
        minzoom={17}
        layout={{
          'text-field': ['get', 'label'],
          'text-font': ['Noto Sans Bold'],
          'text-size': 11,
          'text-max-width': 8,
          'text-padding': 2,
        }}
        paint={{
          'text-color': colors.label,
          'text-halo-color': colors.halo,
          'text-halo-width': 1.5,
        }}
      />
    </Source>
  )
}

/**
 * The handles of the plan being placed: the centre moves it, the top right
 * corner turns and scales it about the centre.
 */
export function PlanEditorHandles() {
  const editor = usePlanEditor()

  if (!editor || editor.readOnly) return <Marks editor={editor} />

  return (
    <>
      <Handles editor={editor} />
      <Marks editor={editor} />
    </>
  )
}

/**
 * A drag moves the plan and the other handle straight through MapLibre, once
 * a frame, and hands the placement to the page only when the handle is let
 * go. Going through React on every mouse move redrew the panel and the map
 * each time, which is what made placing a plan crawl.
 */
function Handles({ editor }: { editor: PlanEditor }) {
  const { current: map } = useMap()
  const { placement, size, onChange } = editor
  const centre: Pixel = [size.width / 2, size.height / 2]
  const corner: Pixel = [size.width, 0]

  // The placement as dragged so far. A render in the middle of a drag (the
  // map re-renders on hover) must not put the old placement back.
  const live = useRef(placement)
  const dragging = useRef(false)
  if (!dragging.current) live.current = placement
  const centreMarker = useRef<MapLibreMarker>(null)
  const cornerMarker = useRef<MapLibreMarker>(null)
  const frame = useRef(0)

  function preview(next: Placement) {
    dragging.current = true
    live.current = next
    if (frame.current) return

    frame.current = requestAnimationFrame(() => {
      frame.current = 0
      const shown = live.current
      const source = map?.getSource<ImageSource>(EDITED_LAYER)
      source?.setCoordinates(corners(shown, size))
      centreMarker.current?.setLngLat(project(shown, size, centre))
      cornerMarker.current?.setLngLat(project(shown, size, corner))
    })
  }

  function commit() {
    cancelAnimationFrame(frame.current)
    frame.current = 0
    dragging.current = false
    onChange(live.current)
  }

  const [centreLon, centreLat] = project(live.current, size, centre)
  const [cornerLon, cornerLat] = project(live.current, size, corner)

  return (
    <>
      <Marker
        ref={centreMarker}
        longitude={centreLon}
        latitude={centreLat}
        draggable
        onDrag={(event) =>
          preview(
            moveTo(live.current, size, centre, [
              event.lngLat.lng,
              event.lngLat.lat,
            ]),
          )
        }
        onDragEnd={commit}
      >
        <span className="flex size-8 cursor-move items-center justify-center rounded-full border-2 border-background bg-primary text-primary-foreground shadow-md">
          <Move className="size-4" />
        </span>
      </Marker>
      <Marker
        ref={cornerMarker}
        longitude={cornerLon}
        latitude={cornerLat}
        draggable
        onDrag={(event) =>
          preview(
            rotateScaleTo(live.current, size, corner, [
              event.lngLat.lng,
              event.lngLat.lat,
            ]),
          )
        }
        onDragEnd={commit}
      >
        <span className="flex size-7 cursor-grab items-center justify-center rounded-full border-2 border-background bg-primary text-primary-foreground shadow-md">
          <RotateCw className="size-3.5" />
        </span>
      </Marker>
    </>
  )
}

function Marks({ editor }: { editor: PlanEditor | undefined }) {
  if (!editor) return null

  return editor.marks.map((mark, index) => (
    <Marker
      key={index}
      longitude={mark.point[0]}
      latitude={mark.point[1]}
      style={{ pointerEvents: 'none' }}
    >
      <span
        className={
          mark.onPlan
            ? 'flex size-5 items-center justify-center rounded-full border-2 border-background bg-amber-500 text-[10px] font-semibold text-white shadow'
            : 'flex size-5 items-center justify-center rounded-full border-2 border-background bg-teal-600 text-[10px] font-semibold text-white shadow'
        }
      >
        {mark.label}
      </span>
    </Marker>
  ))
}
