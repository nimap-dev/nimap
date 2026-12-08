import {
  getGetSubnetQueryKey,
  getListSubnetsQueryKey,
  useDeleteSubnet,
  useGetSubnet,
  useListSubnetAddresses,
  useListSubnets,
  useUpdateSubnetStatus,
} from '#/api/subnets/subnets'
import { getListVlansQueryKey } from '#/api/vlans/vlans'
import type { SubnetAddress } from '#/api/model'
import { ConfirmDialog } from '#/components/confirm-dialog'
import { CopyValue } from '#/components/copy-value'
import {
  Detail,
  DetailColumn,
  DetailEmpty,
  DetailGrid,
  DetailList,
  DetailMeta,
  DetailNote,
} from '#/components/detail-list'
import { LifecycleBadge } from '#/components/lifecycle-badge'
import { LifecycleStatusSelect } from '#/components/lifecycle-status-select'
import { Panel, PanelNotFound, PanelPending } from '#/components/panel'
import { RecordTab, RecordTabs, RecordTabsList } from '#/components/record-tabs'
import { RelatedLink, RelatedList } from '#/components/related-list'
import { AlertDialog, AlertDialogTrigger } from '#/components/ui/alert-dialog'
import { Button } from '#/components/ui/button'
import { TabsContent } from '#/components/ui/tabs'
import { toast } from '#/components/ui/toast'
import { UsageBar, usageSegments } from '#/components/usage-bar'
import { useCan } from '#/lib/auth'
import {
  ALL_LIFECYCLE_STATUSES,
  useLifecycleStatusChange,
} from '#/lib/lifecycle'
import { formatAddressCount, formatSubnet } from '#/lib/subnets'
import { cn } from '#/lib/utils'
import { useQueryClient } from '@tanstack/react-query'
import { createFileRoute, Link } from '@tanstack/react-router'
import { Network, Pencil, Server, Trash2 } from 'lucide-react'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import * as zod from 'zod'

const TABS = ['overview', 'addresses', 'subnets'] as const

export const Route = createFileRoute(
  '/_authenticated/_nav/network/subnets/$subnetId',
)({
  validateSearch: zod.object({
    tab: zod.enum(TABS).optional().catch(undefined),
  }),
  component: ViewSubnet,
})

/** The colour of each kind of entry, matching the usage bar. */
const kindStyles: Record<SubnetAddress['kind'], string> = {
  device: 'bg-emerald-500',
  gateway: 'bg-emerald-500',
  subnet: 'bg-violet-500',
  reserved: 'bg-amber-500',
  dhcp: 'bg-sky-500',
  free: 'bg-muted-foreground/20',
}

function AddressRange({ entry }: { entry: SubnetAddress }) {
  return (
    <span className="font-mono">
      {entry.first === entry.last
        ? entry.first
        : `${entry.first} – ${entry.last}`}
    </span>
  )
}

function AddressRow({ entry }: { entry: SubnetAddress }) {
  const { t } = useTranslation('subnets')
  const dot = (
    <span
      aria-hidden
      className={cn('size-2 shrink-0 rounded-full', kindStyles[entry.kind])}
    />
  )
  const meta = (
    <span className="text-muted-foreground">
      {t(`addresses.${entry.kind}`)}
      {entry.size > 1 &&
        ` · ${t('addresses.count', {
          count: entry.size,
          formatted: formatAddressCount(entry.size),
        })}`}
    </span>
  )

  if (entry.device) {
    return (
      <RelatedLink
        to="/devices/$deviceId"
        params={{ deviceId: entry.device.id }}
        icon={<Server className="size-4 text-muted-foreground" />}
        meta={meta}
      >
        <AddressRange entry={entry} />
        <span className="text-muted-foreground">
          {` · ${entry.device.name} (${entry.device.code})`}
        </span>
      </RelatedLink>
    )
  }

  if (entry.subnet) {
    return (
      <RelatedLink
        to="/network/subnets/$subnetId"
        params={{ subnetId: entry.subnet.id }}
        icon={<Network className="size-4 text-muted-foreground" />}
        meta={meta}
      >
        <span className="font-mono">{entry.subnet.prefix}</span>
        {entry.subnet.name && (
          <span className="text-muted-foreground">{` · ${entry.subnet.name}`}</span>
        )}
      </RelatedLink>
    )
  }

  return (
    <div
      className={cn(
        'flex items-center gap-2 px-3 py-2 text-sm',
        entry.kind === 'free' && 'text-muted-foreground',
      )}
    >
      {dot}
      <span className="min-w-0 flex-1 truncate">
        <AddressRange entry={entry} />
        {entry.description && (
          <span className="text-muted-foreground">{` · ${entry.description}`}</span>
        )}
      </span>
      <span className="shrink-0 text-xs">{meta}</span>
      <span className="size-4 shrink-0" />
    </div>
  )
}

function ViewSubnet() {
  const { t } = useTranslation(['subnets', 'common'])
  const { subnetId } = Route.useParams()
  const canWrite = useCan('records:write')
  const { data, isPending } = useGetSubnet(subnetId)
  const { tab = 'overview' } = Route.useSearch()
  const { data: addressesData } = useListSubnetAddresses(subnetId, {
    query: { enabled: tab === 'addresses' },
  })
  const { data: subnetsData } = useListSubnets({
    status: ALL_LIFECYCLE_STATUSES,
  })
  const updateStatus = useUpdateSubnetStatus()
  const changeStatus = useLifecycleStatusChange({
    namespace: 'subnets',
    mutation: updateStatus,
    id: subnetId,
    queryKeys: [getGetSubnetQueryKey(subnetId), getListSubnetsQueryKey()],
  })
  const deleteSubnet = useDeleteSubnet()
  const queryClient = useQueryClient()
  const navigate = Route.useNavigate()
  const [confirmingDelete, setConfirmingDelete] = useState(false)

  const subnet = data?.status === 200 ? data.data : undefined
  const addresses =
    addressesData?.status === 200 ? addressesData.data : undefined
  const allSubnets = subnetsData?.status === 200 ? subnetsData.data : undefined
  const children = allSubnets?.filter((other) => other.parentId === subnetId)
  const parent = allSubnets?.find((other) => other.id === subnet?.parentId)

  if (isPending) {
    return (
      <PanelPending
        back={<Link to="/network/subnets" />}
        backLabel={t('detail.back')}
      />
    )
  }

  if (!subnet) {
    return (
      <PanelNotFound
        description={t('detail.notFound')}
        back={<Link to="/network/subnets" />}
        backLabel={t('detail.back')}
      />
    )
  }

  const name = subnet.prefix

  async function handleDelete() {
    try {
      const res = await deleteSubnet.mutateAsync({ id: subnetId })

      if (res.status !== 204) {
        setConfirmingDelete(false)
        toast.add({
          type: 'error',
          title: t('common:errors.couldNotDelete'),
          description: res.data.detail ?? t('delete.stillThere', { name }),
        })
        return
      }
    } catch {
      toast.add({
        type: 'error',
        title: t('common:errors.couldNotDelete'),
        description: t('common:errors.requestFailed'),
      })
      return
    }

    setConfirmingDelete(false)
    queryClient.removeQueries({ queryKey: getGetSubnetQueryKey(subnetId) })
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: getListSubnetsQueryKey() }),
      queryClient.invalidateQueries({ queryKey: getListVlansQueryKey() }),
    ])
    toast.add({ type: 'success', description: t('delete.deleted', { name }) })
    navigate({ to: '/network/subnets', replace: true })
  }

  return (
    <AlertDialog open={confirmingDelete} onOpenChange={setConfirmingDelete}>
      <RecordTabs
        value={tab}
        defaultTab="overview"
        onTabChange={(next) =>
          navigate({ search: { tab: next }, replace: true })
        }
      >
        <Panel
          title={formatSubnet(subnet)}
          back={<Link to="/network/subnets" />}
          backLabel={t('detail.back')}
          summary={
            <>
              <LifecycleStatusSelect
                value={subnet.status}
                onValueChange={(status) => changeStatus(status, name)}
                readOnly={!canWrite}
                disabled={updateStatus.isPending}
                aria-label={t('detail.status')}
              />
              {subnet.vlan && (
                <Link
                  to="/network/vlans/$vlanId"
                  params={{ vlanId: subnet.vlan.id }}
                  className="hover:text-foreground hover:underline"
                >
                  {`VLAN ${subnet.vlan.number} · ${subnet.vlan.name}`}
                </Link>
              )}
              {subnet.purpose && <span>{subnet.purpose}</span>}
            </>
          }
          action={
            canWrite && (
              <>
                <Button
                  variant="ghost"
                  size="icon"
                  aria-label={t('detail.edit')}
                  render={
                    <Link
                      to="/network/subnets/$subnetId/edit"
                      params={{ subnetId }}
                    />
                  }
                  nativeButton={false}
                >
                  <Pencil />
                </Button>
                <AlertDialogTrigger
                  aria-label={t('delete.label')}
                  render={<Button variant="ghost" size="icon" />}
                  className="text-destructive hover:bg-destructive/10 hover:text-destructive"
                >
                  <Trash2 />
                </AlertDialogTrigger>
              </>
            )
          }
          tabs={
            <RecordTabsList>
              <RecordTab value="overview">
                {t('common:tabs.overview')}
              </RecordTab>
              <RecordTab value="addresses">{t('tabs.addresses')}</RecordTab>
              <RecordTab value="subnets" count={children?.length}>
                {t('tabs.subnets')}
              </RecordTab>
            </RecordTabsList>
          }
        >
          <TabsContent value="overview">
            <DetailGrid>
              <DetailColumn>
                <DetailList title={t('fields.network')}>
                  <Detail label={t('fields.prefix')}>
                    <CopyValue value={subnet.prefix} className="font-mono" />
                  </Detail>
                  <Detail label={t('fields.gateway')}>
                    {subnet.gateway ? (
                      <CopyValue value={subnet.gateway} className="font-mono" />
                    ) : (
                      <DetailEmpty>{t('detail.noGateway')}</DetailEmpty>
                    )}
                  </Detail>
                  <Detail label={t('fields.dhcpRange')}>
                    {subnet.dhcpRange ? (
                      <span className="font-mono">
                        {`${subnet.dhcpRange.first} – ${subnet.dhcpRange.last}`}
                      </span>
                    ) : (
                      <DetailEmpty>{t('detail.noDhcp')}</DetailEmpty>
                    )}
                  </Detail>
                  <Detail label={t('fields.vlan')}>
                    {subnet.vlan ? (
                      <Link
                        to="/network/vlans/$vlanId"
                        params={{ vlanId: subnet.vlan.id }}
                        className="hover:underline"
                      >
                        {`${subnet.vlan.number} · ${subnet.vlan.name}`}
                      </Link>
                    ) : (
                      <DetailEmpty>{t('detail.noVlan')}</DetailEmpty>
                    )}
                  </Detail>
                  <Detail label={t('fields.parent')}>
                    {parent ? (
                      <Link
                        to="/network/subnets/$subnetId"
                        params={{ subnetId: parent.id }}
                        className="font-mono hover:underline"
                      >
                        {parent.prefix}
                      </Link>
                    ) : (
                      <DetailEmpty>{t('detail.topLevel')}</DetailEmpty>
                    )}
                  </Detail>
                  <Detail label={t('fields.place')}>
                    {subnet.location ? (
                      <Link
                        to="/locations/$locationId"
                        params={{ locationId: subnet.location.id }}
                        className="hover:underline"
                      >
                        {subnet.location.name}
                      </Link>
                    ) : subnet.building ? (
                      <Link
                        to="/buildings/$buildingId"
                        params={{ buildingId: subnet.building.id }}
                        className="hover:underline"
                      >
                        {subnet.building.name}
                      </Link>
                    ) : (
                      <DetailEmpty>{t('detail.noPlace')}</DetailEmpty>
                    )}
                  </Detail>
                </DetailList>

                {subnet.reservedRanges.length > 0 && (
                  <DetailList title={t('fields.reservedRanges')}>
                    {subnet.reservedRanges.map((range) => (
                      <Detail
                        key={range.first}
                        label={
                          <span className="font-mono">
                            {range.first === range.last
                              ? range.first
                              : `${range.first} – ${range.last}`}
                          </span>
                        }
                      >
                        {range.description ?? ''}
                      </Detail>
                    ))}
                  </DetailList>
                )}
              </DetailColumn>

              <DetailColumn>
                <DetailList title={t('fields.usage')}>
                  <div className="px-3 py-2">
                    <UsageBar usage={subnet.usage} showLabel />
                  </div>
                  {usageSegments.map(({ key }) => (
                    <Detail key={key} label={t(`usage.${key}`)}>
                      <span className="tabular-nums">
                        {formatAddressCount(subnet.usage[key])}
                      </span>
                    </Detail>
                  ))}
                  <Detail label={t('usage.free')}>
                    <span className="tabular-nums">
                      {formatAddressCount(subnet.usage.free)}
                    </span>
                  </Detail>
                </DetailList>

                {subnet.description && (
                  <DetailNote title={t('fields.description')}>
                    {subnet.description}
                  </DetailNote>
                )}

                <DetailMeta
                  createdAt={subnet.createdAt}
                  updatedAt={subnet.updatedAt}
                />
              </DetailColumn>
            </DetailGrid>
          </TabsContent>

          <TabsContent value="addresses">
            <div className="mx-auto w-full max-w-4xl">
              <RelatedList
                count={addresses?.length}
                empty={t('addresses.empty')}
              >
                {addresses?.map((entry) => (
                  <li key={`${entry.kind}-${entry.first}-${entry.last}`}>
                    <AddressRow entry={entry} />
                  </li>
                ))}
              </RelatedList>
            </div>
          </TabsContent>

          <TabsContent value="subnets">
            <div className="mx-auto w-full max-w-4xl">
              <RelatedList
                count={children?.length}
                empty={t('children.empty')}
                action={
                  canWrite && (
                    <Link
                      to="/network/subnets/new"
                      className="text-xs text-muted-foreground hover:text-foreground hover:underline"
                    >
                      {t('children.add')}
                    </Link>
                  )
                }
              >
                {children?.map((child) => (
                  <li key={child.id}>
                    <RelatedLink
                      to="/network/subnets/$subnetId"
                      params={{ subnetId: child.id }}
                      icon={
                        <Network className="size-4 text-muted-foreground" />
                      }
                      meta={<LifecycleBadge status={child.status} />}
                    >
                      <span className="font-mono">{child.prefix}</span>
                      {child.name && (
                        <span className="text-muted-foreground">
                          {` · ${child.name}`}
                        </span>
                      )}
                    </RelatedLink>
                  </li>
                ))}
              </RelatedList>
            </div>
          </TabsContent>
        </Panel>
      </RecordTabs>

      <ConfirmDialog
        icon={<Trash2 />}
        title={t('delete.title', { name })}
        description={t('delete.description')}
        confirm={
          deleteSubnet.isPending
            ? t('common:actions.deleting')
            : t('delete.label')
        }
        pending={deleteSubnet.isPending}
        onConfirm={handleDelete}
      />
    </AlertDialog>
  )
}
