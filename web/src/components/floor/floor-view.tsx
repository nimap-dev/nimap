import {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useState,
} from 'react'
import type { ReactNode } from 'react'
import { useNavigate, useSearch } from '@tanstack/react-router'
import * as zod from 'zod'

export const FLOOR_LAYERS = ['plan', 'rooms', 'devices'] as const
export type FloorLayer = (typeof FLOOR_LAYERS)[number]

/**
 * What the floor map shows, kept in the address so a view can be sent as a
 * link: the layers switched off and the devices it narrows to. It belongs to
 * the floor layout, so it holds while stepping between floors and rooms.
 */
export const floorViewSearchSchema = zod.object({
  hide: zod.array(zod.enum(FLOOR_LAYERS)).min(1).optional().catch(undefined),
  deviceTypeId: zod.array(zod.uuid()).min(1).optional().catch(undefined),
  deviceModelId: zod.array(zod.uuid()).min(1).optional().catch(undefined),
  manufacturerId: zod.array(zod.uuid()).min(1).optional().catch(undefined),
  tagId: zod.array(zod.uuid()).min(1).optional().catch(undefined),
  roomId: zod.array(zod.uuid()).min(1).optional().catch(undefined),
})

export type FloorViewSearch = zod.infer<typeof floorViewSearchSchema>

/** The search parameters a floor keeps when another floor or room opens. */
export const RETAINED_FLOOR_VIEW_PARAMS = [
  'hide',
  'deviceTypeId',
  'deviceModelId',
  'manufacturerId',
  'tagId',
] as const satisfies ReadonlyArray<keyof FloorViewSearch>

export function useFloorLayers() {
  const search = useSearch({ from: '/_authenticated/_floor' })
  const navigate = useNavigate()
  const hidden = search.hide ?? []
  const filters = {
    deviceTypeId: search.deviceTypeId,
    deviceModelId: search.deviceModelId,
    manufacturerId: search.manufacturerId,
    tagId: search.tagId,
    roomId: search.roomId,
  }

  const update = useCallback(
    (patch: Partial<FloorViewSearch>) =>
      navigate({
        to: '.',
        search: (previous) => ({ ...previous, ...patch }),
        replace: true,
      }),
    [navigate],
  )

  return {
    isShown: (layer: FloorLayer) => !hidden.includes(layer),
    setShown: (layer: FloorLayer, shown: boolean) => {
      const next = shown
        ? hidden.filter((other) => other !== layer)
        : [...hidden, layer]
      void update({ hide: next.length > 0 ? next : undefined })
    },
    filters,
    filterCount: Object.values(filters).filter((value) => value !== undefined)
      .length,
    setFilters: (patch: Partial<typeof filters>) => void update(patch),
  }
}

type FloorViewValue = {
  /** Whether the street map shows under the floor; hidden unless asked for. */
  basemap: boolean
  setBasemap: (shown: boolean) => void
  /** Bumped to ask the floor map to frame the floor again. */
  frameKey: number
  frame: () => void
}

const FloorViewContext = createContext<FloorViewValue | null>(null)

export function FloorViewProvider({ children }: { children: ReactNode }) {
  const [basemap, setBasemap] = useState(false)
  const [frameKey, setFrameKey] = useState(0)
  const frame = useCallback(() => setFrameKey((key) => key + 1), [])

  const value = useMemo(
    () => ({ basemap, setBasemap, frameKey, frame }),
    [basemap, frameKey, frame],
  )

  return (
    <FloorViewContext.Provider value={value}>
      {children}
    </FloorViewContext.Provider>
  )
}

export function useFloorView() {
  const context = useContext(FloorViewContext)

  if (!context) {
    throw new Error('useFloorView must be used inside FloorViewProvider')
  }

  return context
}
