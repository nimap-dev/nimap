import { useListRooms } from '#/api/rooms/rooms'
import { DeviceFilters } from '#/components/device-filters'
import { FilterSelect } from '#/components/filter-select'
import { RoomTypeIcon } from '#/components/room-type-icon'
import { Button } from '#/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from '#/components/ui/dropdown-menu'
import { cn } from '#/lib/utils'
import { Layers, ListFilter, X } from 'lucide-react'
import { useTranslation } from 'react-i18next'

import { useViewedFloor } from './floor-source'
import { FLOOR_LAYERS, useFloorLayers } from './floor-view'

/** Which of the floor's layers show: the plan, the rooms and the devices. */
export function FloorLayersMenu() {
  const { t } = useTranslation('floors')
  const { isShown, setShown } = useFloorLayers()
  const hiddenCount = FLOOR_LAYERS.filter((layer) => !isShown(layer)).length

  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={
          <Button
            variant="outline"
            size="sm"
            className="bg-background shadow-sm dark:bg-background"
          />
        }
      >
        <Layers />
        {t('map.layers')}
        {hiddenCount > 0 && (
          <span className="text-muted-foreground tabular-nums">
            {`${FLOOR_LAYERS.length - hiddenCount}/${FLOOR_LAYERS.length}`}
          </span>
        )}
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-auto min-w-44">
        <DropdownMenuGroup>
          <DropdownMenuLabel>{t('map.layers')}</DropdownMenuLabel>
          {FLOOR_LAYERS.map((layer) => (
            <DropdownMenuCheckboxItem
              key={layer}
              checked={isShown(layer)}
              onCheckedChange={(checked) => setShown(layer, checked)}
            >
              {t(`map.layer.${layer}`)}
            </DropdownMenuCheckboxItem>
          ))}
        </DropdownMenuGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

/** Opens and closes the bar of device filters, and says how many are set. */
export function FloorFilterToggle({
  open,
  onOpenChange,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
}) {
  const { t } = useTranslation('floors')
  const { filterCount } = useFloorLayers()

  return (
    <Button
      variant={open || filterCount > 0 ? 'default' : 'outline'}
      size="sm"
      aria-pressed={open}
      onClick={() => onOpenChange(!open)}
      className={cn(
        'shadow-sm',
        !open && filterCount === 0 && 'bg-background dark:bg-background',
      )}
    >
      <ListFilter />
      {t('map.filter')}
      {filterCount > 0 && <span className="tabular-nums">{filterCount}</span>}
    </Button>
  )
}

/**
 * The devices the floor map narrows to: by type, manufacturer, model, tag
 * and room. The panel's list of the floor's devices follows the same filters.
 */
export function FloorFilterBar() {
  const { t } = useTranslation('floors')
  const { filters, filterCount, setFilters } = useFloorLayers()
  const { floorId, statuses } = useViewedFloor()

  const { data: roomsData } = useListRooms(
    { floorId: floorId ?? '', status: statuses },
    { query: { enabled: floorId !== undefined } },
  )
  const roomOptions =
    floorId && roomsData?.status === 200
      ? roomsData.data.map((room) => ({
          value: room.id,
          label: room.number ? `${room.number} ${room.name}` : room.name,
          icon: <RoomTypeIcon type={room.roomType} />,
        }))
      : []

  return (
    <div className="flex flex-wrap items-center gap-1.5 rounded-lg border bg-background/95 p-1.5 shadow-sm">
      <DeviceFilters value={filters} onChange={setFilters} />
      <FilterSelect
        label={t('map.filterRoom')}
        anyLabel={t('map.anyRoom')}
        value={filters.roomId}
        onChange={(roomId) => setFilters({ roomId })}
        options={roomOptions}
      />
      {filterCount > 0 && (
        <Button
          variant="ghost"
          size="sm"
          onClick={() =>
            setFilters({
              deviceTypeId: undefined,
              deviceModelId: undefined,
              manufacturerId: undefined,
              tagId: undefined,
              roomId: undefined,
            })
          }
        >
          <X />
          {t('map.clearFilters')}
        </Button>
      )}
    </div>
  )
}
