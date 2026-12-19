import { useListBuildings } from '#/api/buildings/buildings'
import { useListDevicePlacements } from '#/api/devices/devices'
import { useListFloors } from '#/api/floors/floors'
import type { DeviceResponse } from '#/api/model'
import { Detail, DetailEmpty, DetailList } from '#/components/detail-list'
import { roomLabel } from '#/components/floor/device-placement'
import {
  LogicalLocationLabel,
  MoveDevicesDialog,
} from '#/components/logical-location'
import { Button } from '#/components/ui/button'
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
import { useCan } from '#/lib/auth'
import { formatAbsoluteDate, useDateTimePreferences } from '#/lib/format-date'
import { Link, useNavigate } from '@tanstack/react-router'
import { ArrowRightLeft, History, MapPin } from 'lucide-react'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'

const linkClass = 'truncate hover:text-foreground hover:underline'

/**
 * Where the device is, with the ways to put it somewhere or take it off the
 * map. Choosing a floor opens that floor ready for the click that says where,
 * so moving to another building is always a step of its own.
 */
export function DevicePlacementSection({ device }: { device: DeviceResponse }) {
  const { t } = useTranslation(['devices', 'logicalLocations', 'common'])
  const canWrite = useCan('records:write')
  const [choosing, setChoosing] = useState(false)
  const [moving, setMoving] = useState<'offMap' | 'logical' | null>(null)
  const placement = device.placement
  const logicalLocation = device.logicalLocation

  return (
    <>
      <DetailList
        title={t('placement.title')}
        action={
          canWrite && (
            <div className="flex gap-1">
              <Button
                variant="ghost"
                size="xs"
                onClick={() => setChoosing(true)}
              >
                <MapPin />
                {placement ? t('placement.moveFloor') : t('placement.place')}
              </Button>
              <Button
                variant="ghost"
                size="xs"
                onClick={() => setMoving('logical')}
              >
                <ArrowRightLeft />
                {t('logicalLocations:move.action')}
              </Button>
              {placement && (
                <Button
                  variant="ghost"
                  size="xs"
                  className="text-destructive hover:bg-destructive/10 hover:text-destructive"
                  onClick={() => setMoving('offMap')}
                >
                  {t('placement.remove')}
                </Button>
              )}
            </div>
          )
        }
      >
        {placement ? (
          <>
            <Detail label={t('placement.building')}>
              <Link
                to="/buildings/$buildingId"
                params={{ buildingId: placement.building.id }}
                className={linkClass}
              >
                {placement.building.name}
              </Link>
            </Detail>
            <Detail label={t('placement.floor')}>
              <Link
                to="/floors/$floorId"
                params={{ floorId: placement.floor.id }}
                search={{ tab: 'devices' }}
                className={linkClass}
              >
                {placement.floor.name}
              </Link>
            </Detail>
            <Detail label={t('placement.room')}>
              {placement.room ? (
                <Link
                  to="/rooms/$roomId"
                  params={{ roomId: placement.room.id }}
                  className={linkClass}
                >
                  {roomLabel(placement.room)}
                </Link>
              ) : (
                <DetailEmpty>{t('placement.noRoom')}</DetailEmpty>
              )}
            </Detail>
            {!placement.position && (
              <Detail label={t('placement.onMap')}>
                <DetailEmpty>{t('placement.noPosition')}</DetailEmpty>
              </Detail>
            )}
          </>
        ) : logicalLocation ? (
          <Detail label={t('placement.logicalLocation')}>
            <LogicalLocationLabel location={logicalLocation} />
          </Detail>
        ) : (
          <Detail label={t('placement.floor')}>
            <DetailEmpty>{t('placement.notPlacedAnywhere')}</DetailEmpty>
          </Detail>
        )}
      </DetailList>

      <PlacementHistory deviceId={device.id} />

      {choosing && (
        <FloorPicker device={device} onClose={() => setChoosing(false)} />
      )}

      {moving && (
        <MoveDevicesDialog
          devices={[device]}
          offMap={moving === 'offMap'}
          allowNowhere={moving === 'offMap' || logicalLocation !== undefined}
          onClose={() => setMoving(null)}
        />
      )}
    </>
  )
}

function FloorPicker({
  device,
  onClose,
}: {
  device: DeviceResponse
  onClose: () => void
}) {
  const { t } = useTranslation(['devices', 'common'])
  const navigate = useNavigate()
  const [buildingId, setBuildingId] = useState(
    device.placement?.building.id ?? '',
  )
  const [floorId, setFloorId] = useState(device.placement?.floor.id ?? '')

  const { data: buildingsData } = useListBuildings()
  const buildings = buildingsData?.status === 200 ? buildingsData.data : []
  const { data: floorsData } = useListFloors(
    { buildingId },
    { query: { enabled: buildingId !== '' } },
  )
  const floors = buildingId && floorsData?.status === 200 ? floorsData.data : []

  const buildingItems = Object.fromEntries(
    buildings.map((building) => [building.id, building.name]),
  )
  const floorItems = Object.fromEntries(
    floors.map((floor) => [floor.id, floor.name]),
  )

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-sm">
        <DialogHeader>
          <DialogTitle>{t('placement.pickTitle')}</DialogTitle>
          <DialogDescription>
            {t('placement.pickDescription')}
          </DialogDescription>
        </DialogHeader>

        <div className="grid gap-3">
          <div className="grid gap-1.5">
            <Label>{t('placement.building')}</Label>
            <Select
              items={buildingItems}
              value={buildingId || null}
              onValueChange={(value) => {
                setBuildingId(value ?? '')
                setFloorId('')
              }}
            >
              <SelectTrigger className="w-full">
                <SelectValue placeholder={t('placement.pickBuilding')} />
              </SelectTrigger>
              <SelectContent>
                {buildings.map((building) => (
                  <SelectItem key={building.id} value={building.id}>
                    {building.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className="grid gap-1.5">
            <Label>{t('placement.floor')}</Label>
            <Select
              items={floorItems}
              value={floorId || null}
              onValueChange={(value) => setFloorId(value ?? '')}
              disabled={!buildingId || floors.length === 0}
            >
              <SelectTrigger className="w-full">
                <SelectValue
                  placeholder={
                    buildingId && floorsData && floors.length === 0
                      ? t('placement.noFloors')
                      : t('placement.pickFloor')
                  }
                />
              </SelectTrigger>
              <SelectContent>
                {floors.map((floor) => (
                  <SelectItem key={floor.id} value={floor.id}>
                    {floor.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            {t('common:actions.cancel')}
          </Button>
          <Button
            disabled={!floorId}
            onClick={() =>
              navigate({
                to: '/floors/$floorId',
                params: { floorId },
                search: { place: device.id },
              })
            }
          >
            {t('placement.goToFloor')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

/**
 * Every floor and room the device has been on, newest first. A move within
 * one room only shifts its spot, so it is not a stay of its own.
 */
function PlacementHistory({ deviceId }: { deviceId: string }) {
  const { t } = useTranslation('devices')
  useDateTimePreferences()
  const { data } = useListDevicePlacements(deviceId)
  const stays = data?.status === 200 ? data.data : []

  if (stays.length === 0) return null

  return (
    <section className="grid content-start gap-1.5">
      <h3 className="flex items-center gap-1.5 px-1 text-xs font-medium text-muted-foreground">
        <History className="size-3.5" />
        {t('placement.history')}
      </h3>
      <ol className="divide-y overflow-hidden rounded-lg border bg-card">
        {stays.map((stay) => (
          <li key={stay.id} className="grid gap-0.5 px-3 py-2 text-sm">
            <span className="flex min-w-0 flex-wrap items-center gap-x-1.5">
              {stay.floor && stay.building && (
                <Link
                  to="/floors/$floorId"
                  params={{ floorId: stay.floor.id }}
                  search={{ tab: 'devices' }}
                  className="hover:underline"
                >
                  {`${stay.building.name} › ${stay.floor.name}`}
                </Link>
              )}
              {stay.logicalLocation && (
                <LogicalLocationLabel location={stay.logicalLocation} />
              )}
              {stay.room && (
                <>
                  <span className="text-muted-foreground">›</span>
                  <Link
                    to="/rooms/$roomId"
                    params={{ roomId: stay.room.id }}
                    className="hover:underline"
                  >
                    {roomLabel(stay.room)}
                  </Link>
                </>
              )}
              {!stay.removedAt && (
                <span className="rounded bg-primary/10 px-1.5 text-xs text-primary">
                  {t('placement.current')}
                </span>
              )}
            </span>
            <span className="text-xs text-muted-foreground tabular-nums">
              {`${formatAbsoluteDate(stay.placedAt)} – ${
                stay.removedAt
                  ? formatAbsoluteDate(stay.removedAt)
                  : t('placement.untilNow')
              }`}
            </span>
          </li>
        ))}
      </ol>
    </section>
  )
}
