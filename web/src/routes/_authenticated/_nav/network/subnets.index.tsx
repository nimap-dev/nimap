import { useListSubnets, useListUnassignedDevices } from '#/api/subnets/subnets'
import type { SubnetResponse } from '#/api/model'
import { DataTable } from '#/components/data-table/data-table'
import type { DataTableFeatures } from '#/components/data-table/data-table-features'
import { MutedCell } from '#/components/data-table/muted-cell'
import { TableSkeleton } from '#/components/data-table/table-skeleton'
import { LifecycleBadge } from '#/components/lifecycle-badge'
import { Panel } from '#/components/panel'
import { RelatedLink, RelatedList } from '#/components/related-list'
import { StatusFilter } from '#/components/status-filter'
import { Button } from '#/components/ui/button'
import { UsageBar } from '#/components/usage-bar'
import { useCan } from '#/lib/auth'
import { parseIpPrefix } from '#/lib/ip'
import {
  ALL_LIFECYCLE_STATUSES,
  DEFAULT_LIFECYCLE_STATUSES,
  isDefaultLifecycleStatuses,
} from '#/lib/lifecycle'
import { buildTree, flattenTree } from '#/lib/tree'
import type { TreeRow } from '#/lib/tree'
import { cn, normalizeForSearch } from '#/lib/utils'
import { createFileRoute, Link, useNavigate } from '@tanstack/react-router'
import { createColumnHelper } from '@tanstack/react-table'
import type { TFunction } from 'i18next'
import { ChevronDown, ChevronRight, Plus, Server } from 'lucide-react'
import { useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'

export const Route = createFileRoute('/_authenticated/_nav/network/subnets/')({
  component: AllSubnets,
})

const INDENT_REM = 1.25

const columnHelper = createColumnHelper<
  DataTableFeatures,
  TreeRow<SubnetResponse>
>()

// IPv4 before IPv6, then by address, a larger network before a smaller one
// starting at the same address.
function compareSubnets(a: SubnetResponse, b: SubnetResponse) {
  const left = parseIpPrefix(a.prefix)
  const right = parseIpPrefix(b.prefix)
  if (!left || !right) return a.prefix.localeCompare(b.prefix)

  if (left.address.version !== right.address.version)
    return left.address.version - right.address.version
  if (left.address.value !== right.address.value)
    return left.address.value < right.address.value ? -1 : 1

  return left.bits - right.bits
}

function matchesQuery(subnet: SubnetResponse, query: string) {
  if (!query) return true

  return [
    subnet.prefix,
    subnet.name,
    subnet.purpose,
    subnet.vlan && `${subnet.vlan.number} ${subnet.vlan.name}`,
    subnet.location?.name,
    subnet.building?.name,
  ].some((text) => text && normalizeForSearch(text).includes(query))
}

// No sortable headers: the rows come in tree order, and sorting would pull
// smaller subnets away from the network they sit in.
function makeColumns(
  t: TFunction<['subnets', 'common']>,
  onToggle: (id: string) => void,
) {
  return columnHelper.columns([
    columnHelper.accessor((row) => row.item.prefix, {
      id: 'prefix',
      header: () => t('fields.prefix'),
      cell: ({ row, getValue }) => {
        const {
          item: subnet,
          depth,
          isMatch,
          hasChildren,
          isCollapsed,
        } = row.original
        const Chevron = isCollapsed ? ChevronRight : ChevronDown

        return (
          <div
            className="flex items-start gap-1.5"
            style={{ paddingInlineStart: `${depth * INDENT_REM}rem` }}
          >
            {hasChildren ? (
              <button
                type="button"
                onClick={(event) => {
                  event.stopPropagation()
                  onToggle(subnet.id)
                }}
                aria-expanded={!isCollapsed}
                aria-label={t(
                  isCollapsed ? 'list.showInside' : 'list.hideInside',
                  { name: subnet.prefix },
                )}
                className="-ml-1 mt-0.5 shrink-0 rounded text-muted-foreground hover:text-foreground"
              >
                <Chevron className="size-4" />
              </button>
            ) : (
              depth > 0 && (
                <span
                  aria-hidden
                  className="mt-1.5 -ml-3 size-3 shrink-0 rounded-bl border-b border-l border-border"
                />
              )
            )}
            <div className="grid min-w-0 gap-0.5">
              <Link
                to="/network/subnets/$subnetId"
                params={{ subnetId: subnet.id }}
                className={cn(
                  'block truncate font-mono hover:underline',
                  isMatch ? 'font-medium' : 'text-muted-foreground',
                )}
              >
                {getValue()}
              </Link>
              {(subnet.name || subnet.purpose) && (
                <span className="block truncate text-xs text-muted-foreground">
                  {[subnet.name, subnet.purpose].filter(Boolean).join(' · ')}
                </span>
              )}
            </div>
          </div>
        )
      },
    }),
    columnHelper.accessor((row) => row.item.vlan, {
      id: 'vlan',
      header: () => t('fields.vlan'),
      meta: { width: '10rem', dropOrder: 2 },
      cell: ({ getValue }) => {
        const vlan = getValue()
        if (!vlan) return <MutedCell />

        return (
          <Link
            to="/network/vlans/$vlanId"
            params={{ vlanId: vlan.id }}
            onClick={(event) => event.stopPropagation()}
            className="block truncate hover:underline"
          >
            <span className="tabular-nums">{vlan.number}</span>
            <span className="text-muted-foreground">{` · ${vlan.name}`}</span>
          </Link>
        )
      },
    }),
    columnHelper.accessor(
      (row) => row.item.location?.name ?? row.item.building?.name,
      {
        id: 'place',
        header: () => t('fields.place'),
        meta: { width: '10rem', dropOrder: 1 },
        cell: ({ getValue }) =>
          getValue() ? (
            <span className="block truncate">{getValue()}</span>
          ) : (
            <MutedCell />
          ),
      },
    ),
    columnHelper.accessor((row) => row.item.usage, {
      id: 'usage',
      header: () => t('fields.usage'),
      meta: { width: '10rem' },
      cell: ({ getValue }) => <UsageBar usage={getValue()} />,
    }),
    columnHelper.accessor((row) => row.item.status, {
      id: 'status',
      header: () => t('common:lifecycle.label'),
      meta: { width: '9rem', dropOrder: 3 },
      cell: ({ getValue }) => <LifecycleBadge status={getValue()} />,
    }),
  ])
}

function AllSubnets() {
  const { t } = useTranslation(['subnets', 'common'])
  const canWrite = useCan('records:write')
  const [statuses, setStatuses] = useState(DEFAULT_LIFECYCLE_STATUSES)
  const [query, setQuery] = useState('')
  const [collapsed, setCollapsed] = useState<ReadonlySet<string>>(new Set())
  const { data, isPending } = useListSubnets({ status: ALL_LIFECYCLE_STATUSES })
  const { data: unassignedData } = useListUnassignedDevices()
  const navigate = useNavigate()

  const all = data?.status === 200 ? data.data : undefined
  const unassigned =
    unassignedData?.status === 200 ? unassignedData.data : undefined

  const tree = useMemo(() => buildTree(all ?? [], compareSubnets), [all])
  const rows = useMemo(() => {
    const normalized = normalizeForSearch(query)
    const allowed = new Set<string>(statuses)

    return flattenTree(
      tree,
      (subnet) =>
        allowed.has(subnet.status) && matchesQuery(subnet, normalized),
      normalized ? undefined : collapsed,
    )
  }, [tree, statuses, query, collapsed])

  const columns = useMemo(
    () =>
      makeColumns(t, (id) =>
        setCollapsed((current) => {
          const next = new Set(current)
          if (!next.delete(id)) next.add(id)
          return next
        }),
      ),
    [t],
  )

  const newSubnet = canWrite && (
    <Button
      size="icon"
      aria-label={t('list.new')}
      render={<Link to="/network/subnets/new" />}
      nativeButton={false}
    >
      <Plus />
    </Button>
  )

  if (isPending) {
    return (
      <Panel title={t('list.title')} action={newSubnet}>
        <TableSkeleton />
      </Panel>
    )
  }

  if (!all) {
    return (
      <Panel title={t('list.title')} action={newSubnet}>
        {t('list.loadFailed')}
      </Panel>
    )
  }

  return (
    <Panel title={t('list.title')} action={newSubnet}>
      <div className="flex flex-col gap-6">
        <DataTable
          columns={columns}
          data={rows}
          search={{ value: query, onChange: setQuery }}
          searchPlaceholder={t('list.search')}
          actions={<StatusFilter value={statuses} onChange={setStatuses} />}
          onClearFilters={
            isDefaultLifecycleStatuses(statuses)
              ? undefined
              : () => setStatuses(DEFAULT_LIFECYCLE_STATUSES)
          }
          onRowClick={(row) =>
            navigate({
              to: '/network/subnets/$subnetId',
              params: { subnetId: row.item.id },
            })
          }
        />

        {unassigned && unassigned.length > 0 && (
          <div className="flex flex-col gap-1.5">
            <RelatedList
              title={t('unassigned.title')}
              count={unassigned.length}
            >
              {unassigned.map(({ device, managementIp }) => (
                <li key={device.id}>
                  <RelatedLink
                    to="/devices/$deviceId"
                    params={{ deviceId: device.id }}
                    icon={<Server className="size-4 text-muted-foreground" />}
                    meta={<span className="font-mono">{managementIp}</span>}
                  >
                    {device.name}
                    <span className="text-muted-foreground">{` · ${device.code}`}</span>
                  </RelatedLink>
                </li>
              ))}
            </RelatedList>
            <p className="px-1 text-xs text-muted-foreground">
              {t('unassigned.description')}
            </p>
          </div>
        )}
      </div>
    </Panel>
  )
}
