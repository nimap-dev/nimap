import {
  getGetSubnetQueryKey,
  getListSubnetAddressesQueryKey,
  getListSubnetsQueryKey,
  useGetSubnet,
  useUpdateSubnet,
} from '#/api/subnets/subnets'
import { getListVlansQueryKey } from '#/api/vlans/vlans'
import type { SubnetResponse } from '#/api/model'
import { Panel, PanelNotFound, PanelPending } from '#/components/panel'
import {
  SubnetForm,
  subnetToRequest,
  subnetToValues,
} from '#/components/subnet-form'
import type { SubnetFormValues } from '#/components/subnet-form'
import { toast } from '#/components/ui/toast'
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
  '/_authenticated/_nav/network/subnets/$subnetId_/edit',
)({
  beforeLoad: ({ context, params }) => {
    if (!can(context.queryClient, 'records:write')) {
      throw redirect({
        to: '/network/subnets/$subnetId',
        params: { subnetId: params.subnetId },
      })
    }
  },
  component: EditSubnet,
})

function EditSubnet() {
  const { t } = useTranslation('subnets')
  const { subnetId } = Route.useParams()
  const { data, isPending } = useGetSubnet(subnetId)

  const subnet = data?.status === 200 ? data.data : undefined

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

  return <EditSubnetForm subnet={subnet} />
}

function EditSubnetForm({ subnet }: { subnet: SubnetResponse }) {
  const { t } = useTranslation(['subnets', 'common'])
  const updateSubnet = useUpdateSubnet()
  const queryClient = useQueryClient()
  const navigate = useNavigate()

  async function handleSubmit(values: SubnetFormValues) {
    try {
      const res = await updateSubnet.mutateAsync({
        id: subnet.id,
        data: subnetToRequest(values),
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
        queryClient.invalidateQueries({ queryKey: getListSubnetsQueryKey() }),
        queryClient.invalidateQueries({
          queryKey: getGetSubnetQueryKey(subnet.id),
        }),
        queryClient.invalidateQueries({
          queryKey: getListSubnetAddressesQueryKey(subnet.id),
        }),
        queryClient.invalidateQueries({ queryKey: getListVlansQueryKey() }),
      ])
      toast.add({ type: 'success', description: t('edit.updated') })
      navigate({
        to: '/network/subnets/$subnetId',
        params: { subnetId: subnet.id },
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
    <Link to="/network/subnets/$subnetId" params={{ subnetId: subnet.id }} />
  )

  return (
    <Panel
      title={t('edit.title', { name: subnet.prefix })}
      back={backToDetail}
      backLabel={t('detail.backToSubnet')}
    >
      <SubnetForm
        formId="edit-subnet-form"
        defaultValues={subnetToValues(subnet)}
        submit={t('common:actions.saveChanges')}
        submitting={t('common:actions.saving')}
        cancel={backToDetail}
        onSubmit={handleSubmit}
      />
    </Panel>
  )
}
