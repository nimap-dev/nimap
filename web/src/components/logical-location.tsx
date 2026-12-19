import {
  useMoveDeviceToLogicalLocation,
  useMoveDevicesToLogicalLocation,
  useRemoveDevicePlacement,
} from '#/api/devices/devices'
import { useListLogicalLocations } from '#/api/logical-locations/logical-locations'
import type { DeviceResponse, LogicalLocationRef } from '#/api/model'
import { Button } from '#/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '#/components/ui/dropdown-menu'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '#/components/ui/dialog'
import { Label } from '#/components/ui/label'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '#/components/ui/select'
import { toast } from '#/components/ui/toast'
import { formatDeviceName } from '#/lib/devices'
import { cn } from '#/lib/utils'
import { useQueryClient } from '@tanstack/react-query'
import {
  ArrowRightLeft,
  CircleHelp,
  MapPin,
  Package,
  PackageCheck,
  Repeat,
  Truck,
  Warehouse,
  Wrench,
} from 'lucide-react'
import type { LucideIcon } from 'lucide-react'
import { useCallback, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'

const icons: Partial<Record<string, LucideIcon>> = {
  storage: Warehouse,
  unknown: CircleHelp,
  service: Wrench,
  transit: Truck,
  ready_to_install: PackageCheck,
  spare: Repeat,
}

/** Stands for "no known place" in a select whose other values are ids. */
const NOWHERE = 'none'

type MovedDevice = Pick<DeviceResponse, 'id' | 'code' | 'name'>

/**
 * A logical location's name in the interface language. The places nimap
 * starts with are translated by code until someone renames them; a renamed or
 * added one shows its name as written.
 */
export function useLogicalLocationName() {
  const { t } = useTranslation('logicalLocations')

  return useCallback(
    (location: Pick<LogicalLocationRef, 'code' | 'name'>) =>
      location.code
        ? t(`codes.${location.code}` as 'codes.storage', {
            defaultValue: location.name,
          })
        : location.name,
    [t],
  )
}

export function LogicalLocationIcon({
  location,
  className,
}: {
  location: Pick<LogicalLocationRef, 'code'>
  className?: string
}) {
  const Icon = icons[location.code ?? ''] ?? Package

  return <Icon aria-hidden className={cn('size-4 shrink-0', className)} />
}

/** The logical location with its icon, as a list cell or a detail value. */
export function LogicalLocationLabel({
  location,
  className,
}: {
  location: Pick<LogicalLocationRef, 'code' | 'name'>
  className?: string
}) {
  const name = useLogicalLocationName()

  return (
    <span className={cn('flex min-w-0 items-center gap-1.5', className)}>
      <LogicalLocationIcon
        location={location}
        className="size-3.5 text-muted-foreground"
      />
      <span className="truncate">{name(location)}</span>
    </span>
  )
}

/**
 * Every logical location, the default first and the rest by the name shown,
 * which for the places nimap starts with is a translation and so cannot be
 * sorted by the server.
 */
export function useLogicalLocations() {
  const { i18n } = useTranslation()
  const name = useLogicalLocationName()
  const { data, isPending } = useListLogicalLocations()
  const locations = useMemo(
    () =>
      data?.status === 200
        ? data.data.toSorted(
            (a, b) =>
              Number(b.isDefault) - Number(a.isDefault) ||
              name(a).localeCompare(name(b), i18n.language),
          )
        : undefined,
    [data, name, i18n.language],
  )

  return { locations, isPending }
}

/** The places devices can move to now: the active ones, the default first. */
export function useActiveLogicalLocations() {
  const { locations = [] } = useLogicalLocations()

  return locations.filter((location) => location.status === 'active')
}

/**
 * Moves devices to a logical location, or takes one off the map with no
 * known place, and reads everything again: where a device is shows on its
 * detail, the lists, the floor and the logical locations' counts.
 */
export function useMoveDevices() {
  const { t } = useTranslation(['logicalLocations', 'common'])
  const queryClient = useQueryClient()
  const moveOne = useMoveDeviceToLogicalLocation()
  const moveMany = useMoveDevicesToLogicalLocation()
  const removePlacement = useRemoveDevicePlacement()

  const run = useCallback(
    async (request: () => Promise<{ status: number; data: unknown }>) => {
      try {
        const res = await request()
        if (res.status >= 300) {
          const detail = (res.data as { detail?: string } | undefined)?.detail
          toast.add({
            type: 'error',
            title: t('move.couldNotMove'),
            description: detail,
          })
          return false
        }
      } catch {
        toast.add({
          type: 'error',
          title: t('move.couldNotMove'),
          description: t('common:errors.requestFailed'),
        })
        return false
      }

      await queryClient.invalidateQueries()
      return true
    },
    [queryClient, t],
  )

  const move = useCallback(
    (devices: MovedDevice[], logicalLocationId: string) =>
      run(() =>
        devices.length === 1
          ? moveOne.mutateAsync({
              id: devices[0].id,
              data: { logicalLocationId },
            })
          : moveMany.mutateAsync({
              data: {
                deviceIds: devices.map((device) => device.id),
                logicalLocationId,
              },
            }),
      ),
    [run, moveOne, moveMany],
  )

  const unplace = useCallback(
    (device: MovedDevice) =>
      run(() => removePlacement.mutateAsync({ id: device.id })),
    [run, removePlacement],
  )

  return {
    move,
    unplace,
    pending:
      moveOne.isPending || moveMany.isPending || removePlacement.isPending,
  }
}

/**
 * Asks which logical location devices go to, the default one chosen already.
 * With `offMap` it takes one device off the floor; it and `allowNowhere` also
 * offer leaving a single device with no known place.
 */
export function MoveDevicesDialog({
  devices,
  offMap = false,
  allowNowhere = offMap,
  onClose,
  onMoved,
}: {
  devices: MovedDevice[]
  offMap?: boolean
  allowNowhere?: boolean
  onClose: () => void
  onMoved?: () => void
}) {
  const { t } = useTranslation(['logicalLocations', 'common'])
  const locations = useActiveLogicalLocations()
  const name = useLogicalLocationName()
  const { move, unplace, pending } = useMoveDevices()
  const [chosen, setChosen] = useState<string | null>(null)
  const target =
    chosen ??
    (locations.find((location) => location.isDefault) ?? locations.at(0))?.id ??
    null

  const single = devices.length === 1 ? devices[0] : undefined
  const nowhere = allowNowhere && single !== undefined
  const items = Object.fromEntries([
    ...locations.map((location) => [location.id, name(location)]),
    ...(nowhere ? [[NOWHERE, t('move.nowhere')]] : []),
  ])

  const title = offMap
    ? t('move.offMapTitle', { name: single ? formatDeviceName(single) : '' })
    : single
      ? t('move.title', { name: formatDeviceName(single) })
      : t('move.titleMany', { count: devices.length })

  async function confirm() {
    if (!target) return

    if (target === NOWHERE) {
      if (single && (await unplace(single))) {
        toast.add({
          type: 'success',
          description: t('move.moved', {
            name: formatDeviceName(single),
            place: t('move.nowhere'),
          }),
        })
        onMoved?.()
        onClose()
      }
      return
    }

    if (!(await move(devices, target))) return

    const place = items[target]
    toast.add({
      type: 'success',
      description: single
        ? t('move.moved', { name: formatDeviceName(single), place })
        : t('move.movedMany', { count: devices.length, place }),
    })
    onMoved?.()
    onClose()
  }

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-sm">
        <DialogHeader>
          <DialogTitle className="wrap-anywhere">{title}</DialogTitle>
          <DialogDescription>
            {offMap ? t('move.offMapDescription') : t('move.description')}
          </DialogDescription>
        </DialogHeader>

        <div className="grid gap-1.5">
          <Label>{t('move.target')}</Label>
          <Select
            items={items}
            value={target}
            onValueChange={(value) => setChosen(value)}
          >
            <SelectTrigger className="w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {locations.map((location) => (
                <SelectItem key={location.id} value={location.id}>
                  <LogicalLocationLabel location={location} />
                </SelectItem>
              ))}
              {nowhere && (
                <SelectItem value={NOWHERE}>{t('move.nowhere')}</SelectItem>
              )}
            </SelectContent>
          </Select>
          {target === NOWHERE && (
            <p className="text-xs text-muted-foreground">
              {t('move.nowhereHint')}
            </p>
          )}
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={onClose} disabled={pending}>
            {t('common:actions.cancel')}
          </Button>
          <Button onClick={confirm} disabled={pending || !target}>
            {offMap ? t('move.takeOff') : t('move.confirm')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

/** "Move to…" for the devices selected in a list. */
export function MoveDevicesButton({ devices }: { devices: MovedDevice[] }) {
  const { t } = useTranslation('logicalLocations')
  const [open, setOpen] = useState(false)

  return (
    <>
      <Button size="sm" variant="outline" onClick={() => setOpen(true)}>
        <ArrowRightLeft />
        {t('move.action')}
      </Button>
      {open && (
        <MoveDevicesDialog devices={devices} onClose={() => setOpen(false)} />
      )}
    </>
  )
}

type PlacementKind = 'floor' | 'logical' | 'none'

/**
 * Which placements a device list shows: on a floor, in a given logical
 * location, or with no known place. Nothing ticked shows every device.
 */
export function PlacementFilter({
  placement = [],
  logicalLocationId = [],
  onChange,
}: {
  placement?: PlacementKind[]
  logicalLocationId?: string[]
  onChange: (value: {
    placement?: PlacementKind[]
    logicalLocationId?: string[]
  }) => void
}) {
  const { t } = useTranslation('logicalLocations')
  const { locations = [] } = useLogicalLocations()
  const count = placement.length + logicalLocationId.length

  function toggleKind(kind: PlacementKind, checked: boolean) {
    const next = checked
      ? [...placement, kind]
      : placement.filter((item) => item !== kind)
    onChange({
      placement: next.length > 0 ? next : undefined,
      logicalLocationId:
        logicalLocationId.length > 0 ? logicalLocationId : undefined,
    })
  }

  function toggleLocation(id: string, checked: boolean) {
    const next = checked
      ? [...logicalLocationId, id]
      : logicalLocationId.filter((item) => item !== id)
    onChange({
      placement: placement.length > 0 ? placement : undefined,
      logicalLocationId: next.length > 0 ? next : undefined,
    })
  }

  return (
    <DropdownMenu>
      <DropdownMenuTrigger render={<Button variant="outline" />}>
        <MapPin />
        {t('placement.label')}
        {count > 0 && <span className="text-muted-foreground">{count}</span>}
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-auto">
        <DropdownMenuCheckboxItem
          checked={placement.includes('floor')}
          onCheckedChange={(checked) => toggleKind('floor', checked)}
        >
          {t('placement.onFloor')}
        </DropdownMenuCheckboxItem>
        <DropdownMenuSeparator />
        {locations.map((location) => (
          <DropdownMenuCheckboxItem
            key={location.id}
            checked={
              placement.includes('logical') ||
              logicalLocationId.includes(location.id)
            }
            disabled={placement.includes('logical')}
            onCheckedChange={(checked) => toggleLocation(location.id, checked)}
          >
            <LogicalLocationLabel location={location} />
          </DropdownMenuCheckboxItem>
        ))}
        <DropdownMenuSeparator />
        <DropdownMenuCheckboxItem
          checked={placement.includes('none')}
          onCheckedChange={(checked) => toggleKind('none', checked)}
        >
          {t('placement.none')}
        </DropdownMenuCheckboxItem>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
