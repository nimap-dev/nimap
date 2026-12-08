import { useListVlans } from '#/api/vlans/vlans'
import { VLANResponseStatus } from '#/api/model'
import type { VLANResponse } from '#/api/model'
import { DataTable } from '#/components/data-table/data-table'
import { DataTableColumnHeader } from '#/components/data-table/data-table-column-header'
import { searchTexts } from '#/components/data-table/data-table-features'
import type { DataTableFeatures } from '#/components/data-table/data-table-features'
import { MutedCell } from '#/components/data-table/muted-cell'
import { TableSkeleton } from '#/components/data-table/table-skeleton'
import { RelativeDate } from '#/components/formatted-date'
import { LifecycleBadge } from '#/components/lifecycle-badge'
import { Panel } from '#/components/panel'
import { StatusFilter } from '#/components/status-filter'
import { Button } from '#/components/ui/button'
import { useCan } from '#/lib/auth'
import {
  DEFAULT_LIFECYCLE_STATUSES,
  isDefaultLifecycleStatuses,
} from '#/lib/lifecycle'
import { keepPreviousData } from '@tanstack/react-query'
import { createFileRoute, Link, useNavigate } from '@tanstack/react-router'
import { createColumnHelper } from '@tanstack/react-table'
import { Plus } from 'lucide-react'
import { useMemo } from 'react'
import { useTranslation } from 'react-i18next'
import * as zod from 'zod'

const searchSchema = zod.object({
  status: zod
    .array(zod.enum(VLANResponseStatus))
    .min(1)
    .optional()
    .catch(undefined),
})

export const Route = createFileRoute('/_authenticated/_nav/network/vlans/')({
  validateSearch: searchSchema,
  component: RouteComponent,
})

const columnHelper = createColumnHelper<DataTableFeatures, VLANResponse>()

function useColumns() {
  const { t } = useTranslation(['vlans', 'common'])

  return useMemo(
    () =>
      columnHelper.columns([
        columnHelper.accessor('number', {
          header: ({ column }) => (
            <DataTableColumnHeader column={column}>
              {t('fields.number')}
            </DataTableColumnHeader>
          ),
          sortFn: 'alphanumeric',
          meta: { width: '7rem' },
          filterFn: searchTexts((vlan) => [
            String(vlan.number),
            vlan.name,
            vlan.description,
          ]),
          cell: ({ row, getValue }) => (
            <Link
              to="/network/vlans/$vlanId"
              params={{ vlanId: row.original.id }}
              className="block font-mono font-medium tabular-nums hover:underline"
            >
              {getValue()}
            </Link>
          ),
        }),
        columnHelper.accessor('name', {
          header: ({ column }) => (
            <DataTableColumnHeader column={column}>
              {t('fields.name')}
            </DataTableColumnHeader>
          ),
          sortFn: 'text',
          cell: ({ getValue }) => (
            <span className="block truncate">{getValue()}</span>
          ),
        }),
        columnHelper.accessor('description', {
          header: ({ column }) => (
            <DataTableColumnHeader column={column}>
              {t('fields.description')}
            </DataTableColumnHeader>
          ),
          sortFn: 'text',
          meta: { dropOrder: 1 },
          cell: ({ getValue }) =>
            getValue() ? (
              <span className="block truncate text-muted-foreground">
                {getValue()}
              </span>
            ) : (
              <MutedCell />
            ),
        }),
        columnHelper.accessor('subnetCount', {
          header: ({ column }) => (
            <DataTableColumnHeader column={column}>
              {t('fields.subnets')}
            </DataTableColumnHeader>
          ),
          sortFn: 'alphanumeric',
          meta: { width: '7rem' },
          cell: ({ getValue }) => (
            <span className="tabular-nums">{getValue()}</span>
          ),
        }),
        columnHelper.accessor('status', {
          header: ({ column }) => (
            <DataTableColumnHeader column={column}>
              {t('common:lifecycle.label')}
            </DataTableColumnHeader>
          ),
          meta: { width: '9rem' },
          cell: ({ getValue }) => <LifecycleBadge status={getValue()} />,
        }),
        columnHelper.accessor('updatedAt', {
          header: ({ column }) => (
            <DataTableColumnHeader column={column}>
              {t('fields.updated')}
            </DataTableColumnHeader>
          ),
          sortFn: 'datetime',
          sortDescFirst: true,
          meta: { width: '9rem', dropOrder: 2 },
          cell: ({ getValue }) => (
            <RelativeDate
              value={getValue()}
              className="text-muted-foreground"
            />
          ),
        }),
      ]),
    [t],
  )
}

function RouteComponent() {
  const { t } = useTranslation('vlans')
  const columns = useColumns()
  const canWrite = useCan('records:write')
  const search = Route.useSearch()
  const navigateSearch = Route.useNavigate()
  const navigate = useNavigate()
  const statuses = search.status ?? DEFAULT_LIFECYCLE_STATUSES
  const { data: vlans, isPending } = useListVlans(
    { status: statuses },
    { query: { placeholderData: keepPreviousData } },
  )

  if (isPending)
    return (
      <Panel title={t('list.title')}>
        <TableSkeleton />
      </Panel>
    )

  if (!vlans || vlans.status !== 200)
    return <Panel title={t('list.title')}>{t('list.loadFailed')}</Panel>

  return (
    <Panel
      title={t('list.title')}
      action={
        canWrite && (
          <Button
            size="icon"
            aria-label={t('list.new')}
            render={<Link to="/network/vlans/new" />}
            nativeButton={false}
          >
            <Plus />
          </Button>
        )
      }
    >
      <DataTable
        columns={columns}
        data={vlans.data}
        searchColumn="number"
        searchPlaceholder={t('list.search')}
        actions={
          <StatusFilter
            value={statuses}
            onChange={(value) =>
              navigateSearch({
                search: {
                  status: isDefaultLifecycleStatuses(value) ? undefined : value,
                },
                replace: true,
              })
            }
          />
        }
        onClearFilters={
          search.status
            ? () => navigateSearch({ search: {}, replace: true })
            : undefined
        }
        onRowClick={(vlan) =>
          navigate({
            to: '/network/vlans/$vlanId',
            params: { vlanId: vlan.id },
          })
        }
      />
    </Panel>
  )
}
