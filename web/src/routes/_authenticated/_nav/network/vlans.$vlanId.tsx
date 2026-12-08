import {
  getGetVlanQueryKey,
  getListVlansQueryKey,
  useDeleteVlan,
  useGetVlan,
  useUpdateVlanStatus,
} from '#/api/vlans/vlans'
import { useListSubnets } from '#/api/subnets/subnets'
import { ConfirmDialog } from '#/components/confirm-dialog'
import { DetailGrid, DetailMeta, DetailNote } from '#/components/detail-list'
import { LifecycleBadge } from '#/components/lifecycle-badge'
import { LifecycleStatusSelect } from '#/components/lifecycle-status-select'
import { Panel, PanelNotFound, PanelPending } from '#/components/panel'
import { RecordTab, RecordTabs, RecordTabsList } from '#/components/record-tabs'
import { RelatedLink, RelatedList } from '#/components/related-list'
import { AlertDialog, AlertDialogTrigger } from '#/components/ui/alert-dialog'
import { Button } from '#/components/ui/button'
import { TabsContent } from '#/components/ui/tabs'
import { toast } from '#/components/ui/toast'
import { useCan } from '#/lib/auth'
import {
  ALL_LIFECYCLE_STATUSES,
  useLifecycleStatusChange,
} from '#/lib/lifecycle'
import { useQueryClient } from '@tanstack/react-query'
import { createFileRoute, Link } from '@tanstack/react-router'
import { Network, Pencil, Trash2 } from 'lucide-react'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import * as zod from 'zod'

const TABS = ['overview', 'subnets'] as const

export const Route = createFileRoute(
  '/_authenticated/_nav/network/vlans/$vlanId',
)({
  validateSearch: zod.object({
    tab: zod.enum(TABS).optional().catch(undefined),
  }),
  component: ViewVlan,
})

function ViewVlan() {
  const { t } = useTranslation(['vlans', 'common'])
  const { vlanId } = Route.useParams()
  const canWrite = useCan('records:write')
  const { data, isPending } = useGetVlan(vlanId)
  const { data: subnetsData } = useListSubnets({
    vlanId,
    status: ALL_LIFECYCLE_STATUSES,
  })
  const subnets = subnetsData?.status === 200 ? subnetsData.data : undefined
  const updateStatus = useUpdateVlanStatus()
  const changeStatus = useLifecycleStatusChange({
    namespace: 'vlans',
    mutation: updateStatus,
    id: vlanId,
    queryKeys: [getGetVlanQueryKey(vlanId), getListVlansQueryKey()],
  })
  const deleteVlan = useDeleteVlan()
  const queryClient = useQueryClient()
  const { tab = 'overview' } = Route.useSearch()
  const navigate = Route.useNavigate()
  const [confirmingDelete, setConfirmingDelete] = useState(false)

  const vlan = data?.status === 200 ? data.data : undefined

  if (isPending) {
    return (
      <PanelPending
        back={<Link to="/network/vlans" />}
        backLabel={t('detail.back')}
      />
    )
  }

  if (!vlan) {
    return (
      <PanelNotFound
        description={t('detail.notFound')}
        back={<Link to="/network/vlans" />}
        backLabel={t('detail.back')}
      />
    )
  }

  const name = String(vlan.number)

  async function handleDelete() {
    try {
      const res = await deleteVlan.mutateAsync({ id: vlanId })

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
    queryClient.removeQueries({ queryKey: getGetVlanQueryKey(vlanId) })
    await queryClient.invalidateQueries({ queryKey: getListVlansQueryKey() })
    toast.add({ type: 'success', description: t('delete.deleted', { name }) })
    navigate({ to: '/network/vlans', replace: true })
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
          title={`${vlan.number} · ${vlan.name}`}
          back={<Link to="/network/vlans" />}
          backLabel={t('detail.back')}
          summary={
            <LifecycleStatusSelect
              value={vlan.status}
              onValueChange={(status) => changeStatus(status, name)}
              readOnly={!canWrite}
              disabled={updateStatus.isPending}
              aria-label={t('detail.status')}
            />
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
                      to="/network/vlans/$vlanId/edit"
                      params={{ vlanId }}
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
              <RecordTab value="subnets" count={subnets?.length}>
                {t('tabs.subnets')}
              </RecordTab>
            </RecordTabsList>
          }
        >
          <TabsContent value="overview">
            <DetailGrid>
              {vlan.description && (
                <DetailNote title={t('fields.description')}>
                  {vlan.description}
                </DetailNote>
              )}

              <DetailMeta
                createdAt={vlan.createdAt}
                updatedAt={vlan.updatedAt}
              />
            </DetailGrid>
          </TabsContent>

          <TabsContent value="subnets">
            <div className="mx-auto w-full max-w-4xl">
              <RelatedList
                count={subnets?.length}
                empty={t('subnets.empty')}
                action={
                  canWrite && (
                    <Link
                      to="/network/subnets/new"
                      search={{ vlanId }}
                      className="text-xs text-muted-foreground hover:text-foreground hover:underline"
                    >
                      {t('subnets.add')}
                    </Link>
                  )
                }
              >
                {subnets?.map((subnet) => (
                  <li key={subnet.id}>
                    <RelatedLink
                      to="/network/subnets/$subnetId"
                      params={{ subnetId: subnet.id }}
                      icon={
                        <Network className="size-4 text-muted-foreground" />
                      }
                      meta={<LifecycleBadge status={subnet.status} />}
                    >
                      <span className="font-mono">{subnet.prefix}</span>
                      {subnet.name && (
                        <span className="text-muted-foreground">
                          {` · ${subnet.name}`}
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
          deleteVlan.isPending
            ? t('common:actions.deleting')
            : t('delete.label')
        }
        pending={deleteVlan.isPending}
        onConfirm={handleDelete}
      />
    </AlertDialog>
  )
}
