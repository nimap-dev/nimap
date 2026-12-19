import { useGetSpaceImpact } from '#/api/lifecycle/lifecycle'
import type { DecommissionDevices, GetSpaceImpactKind } from '#/api/model'
import {
  useActiveLogicalLocations,
  useLogicalLocationName,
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
  SelectSeparator,
  SelectTrigger,
  SelectValue,
} from '#/components/ui/select'
import { useLifecycleStatusLabels } from '#/lib/lifecycle'
import type { LifecycleStatus } from '#/lib/lifecycle'
import { useQueryClient } from '@tanstack/react-query'
import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'

const RETIRING: LifecycleStatus[] = ['decommissioned', 'archived']

/** Stands for "give the devices the same status" among logical location ids. */
const RETIRE_TOO = 'retire'

/** Whether changing to this status takes what is inside along with it. */
export function isRetiring(status: LifecycleStatus) {
  return RETIRING.includes(status)
}

/**
 * Decommissioning or archiving a location, building, floor or room. It first
 * asks the server what is inside: with nothing there the status just changes;
 * otherwise it shows the nested spaces that go along and asks where the
 * devices placed inside go, a logical location or the same status.
 */
export function RetireSpaceDialog({
  kind,
  id,
  name,
  status,
  onConfirm,
  onClose,
}: {
  kind: GetSpaceImpactKind
  id: string
  name: string
  status: LifecycleStatus
  onConfirm: (devices?: DecommissionDevices) => Promise<void>
  onClose: () => void
}) {
  const { t } = useTranslation('common')
  const statusLabels = useLifecycleStatusLabels()
  const statusLabel = statusLabels[status].toLowerCase()
  const queryClient = useQueryClient()
  const locations = useActiveLogicalLocations()
  const locationName = useLogicalLocationName()
  const [chosen, setChosen] = useState<string | null>(null)
  const [pending, setPending] = useState(false)
  const applied = useRef(false)

  const { data } = useGetSpaceImpact(
    { kind, id },
    { query: { gcTime: 0, staleTime: 0 } },
  )
  const impact = data?.status === 200 ? data.data : undefined
  const nested = impact
    ? (['locations', 'buildings', 'floors', 'rooms'] as const).filter(
        (key) => impact[key] > 0,
      )
    : []
  const empty = impact !== undefined && nested.length === 0 && !impact.devices

  const target =
    chosen ??
    (locations.find((location) => location.isDefault) ?? locations.at(0))?.id ??
    RETIRE_TOO

  async function apply(devices?: DecommissionDevices) {
    setPending(true)
    await onConfirm(devices)
    await queryClient.invalidateQueries()
    setPending(false)
    onClose()
  }

  useEffect(() => {
    if (!empty || applied.current) return
    applied.current = true
    void apply()
  })

  if (empty) return null

  const items = Object.fromEntries([
    ...locations.map((location) => [
      location.id,
      t('retire.moveTo', { place: locationName(location) }),
    ]),
    [RETIRE_TOO, t('retire.retireToo', { status: statusLabel })],
  ])

  return (
    <Dialog open onOpenChange={(open) => !open && !pending && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="wrap-anywhere">
            {t('retire.title', { name, status: statusLabel })}
          </DialogTitle>
          <DialogDescription>
            {impact ? t('retire.reversible') : t('retire.checking')}
          </DialogDescription>
        </DialogHeader>

        {impact && (
          <div className="grid gap-4 text-sm">
            {nested.length > 0 && (
              <p>
                {t('retire.nested')}{' '}
                {nested
                  .map((key) => t(`retire.${key}`, { count: impact[key] }))
                  .join(', ')}
              </p>
            )}

            {impact.devices > 0 && (
              <div className="grid gap-1.5">
                <Label>{t('retire.devices', { count: impact.devices })}</Label>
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
                        {items[location.id]}
                      </SelectItem>
                    ))}
                    <SelectSeparator />
                    <SelectItem value={RETIRE_TOO}>
                      {items[RETIRE_TOO]}
                    </SelectItem>
                  </SelectContent>
                </Select>
              </div>
            )}
          </div>
        )}

        <DialogFooter>
          <Button variant="outline" onClick={onClose} disabled={pending}>
            {t('actions.cancel')}
          </Button>
          <Button
            disabled={!impact || pending}
            onClick={() =>
              apply(
                impact && impact.devices > 0
                  ? target === RETIRE_TOO
                    ? { action: 'decommission' }
                    : { action: 'move', logicalLocationId: target }
                  : undefined,
              )
            }
          >
            {t('retire.confirm')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
