import {
  useCreateLogicalLocation,
  useDeleteLogicalLocation,
  useSetDefaultLogicalLocation,
  useUpdateLogicalLocation,
  useUpdateLogicalLocationStatus,
} from '#/api/logical-locations/logical-locations'
import type { LogicalLocationResponse } from '#/api/model'
import { ConfirmDialog } from '#/components/confirm-dialog'
import { DataTable } from '#/components/data-table/data-table'
import { DataTableColumnHeader } from '#/components/data-table/data-table-column-header'
import type { DataTableFeatures } from '#/components/data-table/data-table-features'
import { MutedCell } from '#/components/data-table/muted-cell'
import { TableSkeleton } from '#/components/data-table/table-skeleton'
import { LifecycleBadge } from '#/components/lifecycle-badge'
import { LifecycleStatusSelect } from '#/components/lifecycle-status-select'
import {
  LogicalLocationLabel,
  useLogicalLocationName,
  useLogicalLocations,
} from '#/components/logical-location'
import { Panel } from '#/components/panel'
import { AlertDialog } from '#/components/ui/alert-dialog'
import { Button } from '#/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '#/components/ui/dialog'
import { Input } from '#/components/ui/input'
import { Label } from '#/components/ui/label'
import { toast } from '#/components/ui/toast'
import { useCan } from '#/lib/auth'
import { ALL_LIFECYCLE_STATUSES } from '#/lib/lifecycle'
import type { LifecycleStatus } from '#/lib/lifecycle'
import { useQueryClient } from '@tanstack/react-query'
import { createFileRoute, Link } from '@tanstack/react-router'
import { createColumnHelper } from '@tanstack/react-table'
import { Pencil, Plus, Star } from 'lucide-react'
import { useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'

export const Route = createFileRoute(
  '/_authenticated/_nav/devices/logical-locations/',
)({
  component: AllLogicalLocations,
})

const columnHelper = createColumnHelper<
  DataTableFeatures,
  LogicalLocationResponse
>()

function useColumns(
  onEdit: ((location: LogicalLocationResponse) => void) | undefined,
) {
  const { t } = useTranslation('logicalLocations')
  const name = useLogicalLocationName()

  return useMemo(
    () =>
      columnHelper.columns([
        columnHelper.accessor((location) => name(location), {
          id: 'name',
          header: ({ column }) => (
            <DataTableColumnHeader column={column}>
              {t('list.name')}
            </DataTableColumnHeader>
          ),
          sortFn: 'text',
          cell: ({ row }) => (
            <span className="flex min-w-0 items-center gap-2">
              <LogicalLocationLabel location={row.original} />
              {row.original.isDefault && (
                <span className="rounded bg-primary/10 px-1.5 text-xs text-primary">
                  {t('list.default')}
                </span>
              )}
            </span>
          ),
        }),
        columnHelper.accessor('deviceCount', {
          header: ({ column }) => (
            <DataTableColumnHeader column={column}>
              {t('list.devices')}
            </DataTableColumnHeader>
          ),
          sortFn: 'alphanumeric',
          sortDescFirst: true,
          meta: { width: '10rem' },
          cell: ({ row }) =>
            row.original.deviceCount === 0 ? (
              <MutedCell>0</MutedCell>
            ) : (
              <Link
                to="/devices"
                search={{
                  logicalLocationId: [row.original.id],
                  status: ALL_LIFECYCLE_STATUSES,
                }}
                className="hover:underline"
                onClick={(event) => event.stopPropagation()}
              >
                {t('list.devicesCount', { count: row.original.deviceCount })}
              </Link>
            ),
        }),
        columnHelper.accessor('status', {
          header: ({ column }) => (
            <DataTableColumnHeader column={column}>
              {t('list.status')}
            </DataTableColumnHeader>
          ),
          meta: { width: '9rem' },
          cell: ({ getValue }) => <LifecycleBadge status={getValue()} />,
        }),
        ...(onEdit
          ? [
              columnHelper.display({
                id: 'edit',
                meta: { width: '3rem' },
                cell: ({ row }) => (
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    aria-label={t('form.editTitle')}
                    title={t('form.editTitle')}
                    onClick={(event) => {
                      event.stopPropagation()
                      onEdit(row.original)
                    }}
                  >
                    <Pencil />
                  </Button>
                ),
              }),
            ]
          : []),
      ]),
    [t, name, onEdit],
  )
}

function AllLogicalLocations() {
  const { t } = useTranslation('logicalLocations')
  const canWrite = useCan('records:write')
  const [editing, setEditing] = useState<string | 'new' | null>(null)
  const columns = useColumns(
    canWrite ? (location) => setEditing(location.id) : undefined,
  )

  const { locations, isPending } = useLogicalLocations()
  const edited = locations?.find((location) => location.id === editing)

  return (
    <Panel
      title={t('list.title')}
      summary={t('list.description')}
      action={
        canWrite && (
          <Button
            size="icon"
            aria-label={t('list.new')}
            onClick={() => setEditing('new')}
          >
            <Plus />
          </Button>
        )
      }
    >
      {isPending ? (
        <TableSkeleton />
      ) : !locations ? (
        t('list.loadFailed')
      ) : (
        <DataTable
          columns={columns}
          data={locations}
          searchColumn="name"
          searchPlaceholder={t('list.search')}
          onRowClick={
            canWrite ? (location) => setEditing(location.id) : undefined
          }
        />
      )}

      {(editing === 'new' || edited) && (
        <LogicalLocationDialog
          location={edited}
          onClose={() => setEditing(null)}
        />
      )}
    </Panel>
  )
}

/**
 * Creates a logical location, or renames one, changes its status, makes it
 * the default or deletes it. The default stays active and cannot be deleted,
 * so those controls are off for it.
 */
function LogicalLocationDialog({
  location,
  onClose,
}: {
  location: LogicalLocationResponse | undefined
  onClose: () => void
}) {
  const { t } = useTranslation(['logicalLocations', 'common'])
  const displayName = useLogicalLocationName()
  const queryClient = useQueryClient()
  const createLocation = useCreateLogicalLocation()
  const updateLocation = useUpdateLogicalLocation()
  const updateStatus = useUpdateLogicalLocationStatus()
  const setDefault = useSetDefaultLogicalLocation()
  const deleteLocation = useDeleteLogicalLocation()
  const shownName = location ? displayName(location) : ''
  const [name, setName] = useState(shownName)
  const [confirmingDelete, setConfirmingDelete] = useState(false)
  const pending = createLocation.isPending || updateLocation.isPending

  async function request(
    run: () => Promise<{ status: number; data: unknown }>,
    errorTitle: string,
  ) {
    try {
      const res = await run()
      if (res.status >= 300) {
        toast.add({
          type: 'error',
          title: errorTitle,
          description: (res.data as { detail?: string } | undefined)?.detail,
        })
        return false
      }
    } catch {
      toast.add({
        type: 'error',
        title: errorTitle,
        description: t('common:errors.requestFailed'),
      })
      return false
    }

    await queryClient.invalidateQueries()
    return true
  }

  async function save() {
    const trimmed = name.trim()
    if (!trimmed) return

    if (location && trimmed === shownName) {
      onClose()
      return
    }

    const saved = await request(
      () =>
        location
          ? updateLocation.mutateAsync({
              id: location.id,
              data: { name: trimmed },
            })
          : createLocation.mutateAsync({ data: { name: trimmed } }),
      t('form.couldNotSave'),
    )
    if (!saved) return

    toast.add({
      type: 'success',
      description: t(location ? 'form.saved' : 'form.created', {
        name: trimmed,
      }),
    })
    onClose()
  }

  async function changeStatus(status: LifecycleStatus) {
    if (!location) return
    await request(
      () => updateStatus.mutateAsync({ id: location.id, data: { status } }),
      t('status.couldNotChange'),
    )
  }

  async function makeDefault() {
    if (!location) return
    const done = await request(
      () => setDefault.mutateAsync({ id: location.id }),
      t('setDefault.couldNotSet'),
    )
    if (done) {
      toast.add({
        type: 'success',
        description: t('setDefault.done', { name: shownName }),
      })
    }
  }

  async function remove() {
    if (!location) return
    const deleted = await request(
      () => deleteLocation.mutateAsync({ id: location.id }),
      t('delete.couldNotDelete'),
    )
    if (!deleted) return

    toast.add({
      type: 'success',
      description: t('delete.deleted', { name: shownName }),
    })
    onClose()
  }

  return (
    <>
      <Dialog open onOpenChange={(open) => !open && onClose()}>
        <DialogContent className="sm:max-w-sm">
          <DialogHeader>
            <DialogTitle>
              {location ? t('form.editTitle') : t('form.newTitle')}
            </DialogTitle>
          </DialogHeader>

          <form
            noValidate
            id="logical-location-form"
            className="grid min-w-0 grid-cols-1 gap-4"
            onSubmit={(event) => {
              event.preventDefault()
              void save()
            }}
          >
            <div className="grid gap-1.5">
              <Label htmlFor="logical-location-name">{t('form.name')}</Label>
              <Input
                id="logical-location-name"
                value={name}
                onChange={(event) => setName(event.target.value)}
                autoComplete="off"
                autoFocus
              />
            </div>

            {location && (
              <div className="flex flex-wrap items-center gap-2">
                <LifecycleStatusSelect
                  aria-label={t('list.status')}
                  value={location.status}
                  disabled={location.isDefault || updateStatus.isPending}
                  onValueChange={changeStatus}
                />
                {!location.isDefault && location.status === 'active' && (
                  <Button
                    type="button"
                    variant="ghost"
                    size="xs"
                    disabled={setDefault.isPending}
                    onClick={makeDefault}
                  >
                    <Star />
                    {t('setDefault.label')}
                  </Button>
                )}
              </div>
            )}

            {location?.isDefault && (
              <p className="text-xs text-muted-foreground">
                {t('form.isDefault')}
              </p>
            )}
          </form>

          <DialogFooter className="sm:justify-between">
            {location && !location.isDefault ? (
              <Button
                variant="ghost"
                className="text-destructive hover:bg-destructive/10 hover:text-destructive"
                onClick={() => setConfirmingDelete(true)}
              >
                {t('delete.label')}
              </Button>
            ) : (
              <span />
            )}
            <div className="flex gap-2">
              <Button variant="outline" onClick={onClose}>
                {t('common:actions.cancel')}
              </Button>
              <Button
                type="submit"
                form="logical-location-form"
                disabled={pending || !name.trim()}
              >
                {location ? t('form.save') : t('form.create')}
              </Button>
            </div>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {location && (
        <AlertDialog open={confirmingDelete} onOpenChange={setConfirmingDelete}>
          <ConfirmDialog
            title={t('delete.title', { name: shownName })}
            description={t('delete.description')}
            confirm={t('delete.label')}
            pending={deleteLocation.isPending}
            onConfirm={remove}
          />
        </AlertDialog>
      )}
    </>
  )
}
