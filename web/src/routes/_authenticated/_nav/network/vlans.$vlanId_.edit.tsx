import {
  getGetVlanQueryKey,
  getListVlansQueryKey,
  useGetVlan,
  useUpdateVlan,
} from '#/api/vlans/vlans'
import type { VLANResponse } from '#/api/model'
import { Panel, PanelNotFound, PanelPending } from '#/components/panel'
import { toast } from '#/components/ui/toast'
import { VlanForm, vlanToRequest, vlanToValues } from '#/components/vlan-form'
import type { VlanFormValues } from '#/components/vlan-form'
import { can } from '#/lib/auth'
import { useQueryClient } from '@tanstack/react-query'
import {
  createFileRoute,
  Link,
  redirect,
  useNavigate,
} from '@tanstack/react-router'
import { useTranslation } from 'react-i18next'

export const Route = createFileRoute(
  '/_authenticated/_nav/network/vlans/$vlanId_/edit',
)({
  beforeLoad: ({ context, params }) => {
    if (!can(context.queryClient, 'records:write')) {
      throw redirect({
        to: '/network/vlans/$vlanId',
        params: { vlanId: params.vlanId },
      })
    }
  },
  component: EditVlan,
})

function EditVlan() {
  const { t } = useTranslation('vlans')
  const { vlanId } = Route.useParams()
  const { data, isPending } = useGetVlan(vlanId)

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

  return <EditVlanForm vlan={vlan} />
}

function EditVlanForm({ vlan }: { vlan: VLANResponse }) {
  const { t } = useTranslation(['vlans', 'common'])
  const updateVlan = useUpdateVlan()
  const queryClient = useQueryClient()
  const navigate = useNavigate()

  async function handleSubmit(values: VlanFormValues) {
    try {
      const res = await updateVlan.mutateAsync({
        id: vlan.id,
        data: vlanToRequest(values),
      })

      if (res.status !== 200) {
        toast.add({
          type: 'error',
          title: t('common:errors.couldNotSave'),
          description: res.data.detail ?? t('edit.notUpdated'),
        })
        return
      }

      await Promise.all([
        queryClient.invalidateQueries({ queryKey: getListVlansQueryKey() }),
        queryClient.invalidateQueries({
          queryKey: getGetVlanQueryKey(vlan.id),
        }),
      ])
      toast.add({ type: 'success', description: t('edit.updated') })
      navigate({
        to: '/network/vlans/$vlanId',
        params: { vlanId: vlan.id },
        replace: true,
      })
    } catch {
      toast.add({
        type: 'error',
        title: t('common:errors.couldNotSave'),
        description: t('common:errors.requestFailed'),
      })
    }
  }

  const backToDetail = (
    <Link to="/network/vlans/$vlanId" params={{ vlanId: vlan.id }} />
  )

  return (
    <Panel
      title={t('edit.title', { name: vlan.number })}
      back={backToDetail}
      backLabel={t('detail.backToVlan')}
    >
      <VlanForm
        formId="edit-vlan-form"
        defaultValues={vlanToValues(vlan)}
        submit={t('common:actions.saveChanges')}
        submitting={t('common:actions.saving')}
        cancel={backToDetail}
        onSubmit={handleSubmit}
      />
    </Panel>
  )
}
