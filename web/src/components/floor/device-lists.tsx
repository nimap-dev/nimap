import { useFloorLayers } from '#/components/floor/floor-view'
import { useListDevices } from '#/api/devices/devices'
import type { DeviceResponse, RoomResponse } from '#/api/model'
import { DeviceTypeIcon } from '#/components/device-type-icon'
import { LogicalLocationLabel } from '#/components/logical-location'
import {
  RelatedButton,
  RelatedLink,
  RelatedList,
} from '#/components/related-list'
import { Button } from '#/components/ui/button'
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from '#/components/ui/collapsible'
import {
  Command,
  CommandEmpty,
  CommandInput,
  CommandItem,
  CommandList,
} from '#/components/ui/command'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '#/components/ui/dialog'
import { toast } from '#/components/ui/toast'
import { useCan } from '#/lib/auth'
import { formatDeviceName } from '#/lib/devices'
import { ALL_LIFECYCLE_STATUSES, isRetired } from '#/lib/lifecycle'
import { containsFilter } from '#/lib/utils'
import { Link, useNavigate } from '@tanstack/react-router'
import { ChevronRight, Crosshair, Plus } from 'lucide-react'
import { useState } from 'react'
import type { ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import {
  roomLabel,
  useDevicePlacement,
  usePlaceDevice,
} from './device-placement'

/** What sets a device apart below its name: its code, then where it is. */
function deviceDescription(device: DeviceResponse, where?: ReactNode) {
  return (
    <>
      <span className="font-mono">{device.code}</span>
      {where && <> · {where}</>}
    </>
  )
}

/** A device not placed anywhere yet, found by its code, name or serial number. */
export function UnplacedDeviceItem({
  device,
  disabled,
  onSelect,
}: {
  device: DeviceResponse
  disabled: boolean
  onSelect: () => void
}) {
  return (
    <CommandItem
      value={device.id}
      keywords={[device.code, device.name, device.serialNumber ?? '']}
      disabled={disabled}
      onSelect={onSelect}
    >
      <DeviceTypeIcon type={device.deviceType} />
      <span className="font-mono">{device.code}</span>
      <span className="truncate text-muted-foreground">{device.name}</span>
      {device.logicalLocation && (
        <LogicalLocationLabel
          location={device.logicalLocation}
          className="ml-auto shrink-0 text-xs text-muted-foreground"
        />
      )}
    </CommandItem>
  )
}

/**
 * The floor's devices. A row opens the device's card on the map, or, for a
 * device known only by its room, starts placing it there. Below them the
 * devices placed nowhere yet, each a click away from the floor.
 */
export function FloorDeviceList({ floorId }: { floorId: string }) {
  const { t } = useTranslation('devices')
  const canWrite = useCan('records:write')
  const { setMode } = useDevicePlacement()

  const { filters, filterCount, setFilters } = useFloorLayers()
  const navigate = useNavigate()
  const { data } = useListDevices({
    floorId,
    placement: ['floor'],
    status: ALL_LIFECYCLE_STATUSES,
    ...filters,
  })
  const devices = data?.status === 200 ? data.data : []

  const { data: unplacedData } = useListDevices(
    { placement: ['none', 'logical'] },
    { query: { enabled: canWrite } },
  )
  const unplaced = unplacedData?.status === 200 ? unplacedData.data : []

  return (
    <>
      {filterCount > 0 && (
        <p className="flex items-center justify-between gap-2 rounded-lg border border-dashed px-3 py-1.5 text-xs text-muted-foreground">
          {t('placement.filtered', { count: filterCount })}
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
            {t('placement.clearFilters')}
          </Button>
        </p>
      )}
      <RelatedList
        count={devices.length}
        title={t('list.title')}
        empty={
          filterCount > 0
            ? t('placement.noneMatching')
            : t('placement.noneOnFloor')
        }
        action={
          canWrite && (
            <div className="flex gap-1">
              <Button
                variant="ghost"
                size="sm"
                onClick={() => setMode({ kind: 'picking' })}
              >
                <Crosshair />
                {t('placement.place')}
              </Button>
              <Button
                variant="ghost"
                size="sm"
                render={
                  <Link
                    to="/floors/$floorId/devices/new"
                    params={{ floorId }}
                  />
                }
                nativeButton={false}
              >
                <Plus />
                {t('list.new')}
              </Button>
            </div>
          )
        }
      >
        {devices.map((device) => {
          const room = device.placement?.room
          const located = !!device.placement?.position
          const where = [
            room && roomLabel(room),
            !located && t('placement.noPosition'),
          ]
            .filter(Boolean)
            .join(' · ')

          return (
            <li key={device.id}>
              <RelatedButton
                icon={<DeviceTypeIcon type={device.deviceType} />}
                description={deviceDescription(device, where)}
                status={device.status}
                onClick={() => {
                  // A retired device is off the plan, so its page is where
                  // it can be looked at.
                  if (isRetired(device.status)) {
                    void navigate({
                      to: '/devices/$deviceId',
                      params: { deviceId: device.id },
                    })
                    return
                  }
                  setMode(
                    located || !canWrite
                      ? { kind: 'idle', selectedId: device.id, focus: true }
                      : { kind: 'picking', device },
                  )
                }}
              >
                {device.name}
              </RelatedButton>
            </li>
          )
        })}
      </RelatedList>

      {canWrite && unplaced.length > 0 && (
        <Collapsible className="min-w-0">
          <CollapsibleTrigger className="group flex w-full items-center gap-1 px-1 text-xs font-medium text-muted-foreground hover:text-foreground">
            <ChevronRight className="size-3.5 transition-transform group-data-panel-open:rotate-90" />
            {t('placement.unplaced')}
            <span className="tabular-nums">{unplaced.length}</span>
          </CollapsibleTrigger>
          <CollapsibleContent>
            <ul className="mt-1.5 max-h-80 divide-y overflow-y-auto rounded-lg border bg-card">
              {unplaced.map((device) => (
                <li key={device.id}>
                  <RelatedButton
                    icon={<DeviceTypeIcon type={device.deviceType} />}
                    description={deviceDescription(
                      device,
                      device.logicalLocation ? (
                        <LogicalLocationLabel
                          location={device.logicalLocation}
                        />
                      ) : (
                        t('placement.placeOnMap')
                      ),
                    )}
                    onClick={() => setMode({ kind: 'picking', device })}
                  >
                    {device.name}
                  </RelatedButton>
                </li>
              ))}
            </ul>
          </CollapsibleContent>
        </Collapsible>
      )}
    </>
  )
}

/**
 * The devices in a room, and a way to add one without saying exactly where:
 * a room is a full placement of its own.
 */
export function RoomDeviceList({ room }: { room: RoomResponse }) {
  const { t } = useTranslation('devices')
  const canWrite = useCan('records:write')
  const { place, pending } = usePlaceDevice()
  const [adding, setAdding] = useState(false)

  const { data } = useListDevices({
    roomId: [room.id],
    status: ALL_LIFECYCLE_STATUSES,
  })
  const devices = data?.status === 200 ? data.data : []

  const { data: unplacedData } = useListDevices(
    { placement: ['none', 'logical'] },
    { query: { enabled: adding } },
  )
  const unplaced = unplacedData?.status === 200 ? unplacedData.data : []
  const roomName = roomLabel(room)

  async function add(device: DeviceResponse) {
    const placed = await place(device, {
      floorId: room.floor.id,
      roomId: room.id,
    })
    if (!placed) return

    setAdding(false)
    toast.add({
      type: 'success',
      description: t('placement.placedInRoom', {
        name: formatDeviceName(device),
        room: roomName,
      }),
    })
  }

  return (
    <>
      <RelatedList
        count={devices.length}
        title={t('list.title')}
        empty={t('placement.noneInRoom')}
        action={
          canWrite && (
            <Button variant="ghost" size="sm" onClick={() => setAdding(true)}>
              <Plus />
              {t('placement.placeInRoom')}
            </Button>
          )
        }
      >
        {devices.map((device) => (
          <li key={device.id}>
            <RelatedLink
              to="/devices/$deviceId"
              params={{ deviceId: device.id }}
              icon={<DeviceTypeIcon type={device.deviceType} />}
              description={deviceDescription(
                device,
                !device.placement?.position && t('placement.noPosition'),
              )}
              status={device.status}
            >
              {device.name}
            </RelatedLink>
          </li>
        ))}
      </RelatedList>

      <Dialog open={adding} onOpenChange={setAdding}>
        <DialogContent className="gap-3 p-0 sm:max-w-md">
          <DialogHeader className="px-4 pt-4">
            <DialogTitle>
              {t('placement.placeInRoomTitle', { room: roomName })}
            </DialogTitle>
            <DialogDescription>
              {t('placement.placeInRoomDescription')}
            </DialogDescription>
          </DialogHeader>
          <Command
            filter={containsFilter}
            className="rounded-none! border-t bg-transparent"
          >
            <CommandInput autoFocus placeholder={t('placement.search')} />
            <CommandList className="max-h-72">
              <CommandEmpty>{t('placement.noneUnplaced')}</CommandEmpty>
              {unplaced.map((device) => (
                <UnplacedDeviceItem
                  key={device.id}
                  device={device}
                  disabled={pending}
                  onSelect={() => add(device)}
                />
              ))}
            </CommandList>
          </Command>
        </DialogContent>
      </Dialog>
    </>
  )
}
