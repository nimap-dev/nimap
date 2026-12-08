import { getListVlansQueryKey, useCreateVlan } from '#/api/vlans/vlans'
import { Panel } from '#/components/panel'
import { toast } from '#/components/ui/toast'
import {
  emptyVlanValues,
  VlanForm,
  vlanToRequest,
} from '#/components/vlan-form'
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

export const Route = createFileRoute('/_authenticated/_nav/network/vlans/new')({
  beforeLoad: ({ context }) => {
    if (!can(context.queryClient, 'records:write')) {
      throw redirect({ to: '/network/vlans' })
    }
  },
  component: NewVlan,
})

function NewVlan() {
  const { t } = useTranslation(['vlans', 'common'])
  const createVlan = useCreateVlan()
  const queryClient = useQueryClient()
  const navigate = useNavigate()

  async function handleSubmit(values: VlanFormValues) {
    try {
      const res = await createVlan.mutateAsync({
        data: { ...vlanToRequest(values), status: values.status },
      })

      if (res.status !== 201) {
        toast.add({
          type: 'error',
          title: t('new.couldNotCreate'),
          description: res.data.detail ?? t('new.notCreated'),
        })
        return
      }

      await queryClient.invalidateQueries({ queryKey: getListVlansQueryKey() })
      toast.add({
        type: 'success',
        description: t('new.created', { name: res.data.number }),
      })
      navigate({
        to: '/network/vlans/$vlanId',
        params: { vlanId: res.data.id },
        replace: true,
      })
    } catch {
      toast.add({
        type: 'error',
        title: t('new.couldNotCreate'),
        description: t('common:errors.requestFailed'),
      })
    }
  }

  return (
    <Panel
      title={t('new.title')}
      back={<Link to="/network/vlans" />}
      backLabel={t('detail.back')}
    >
      <VlanForm
        formId="new-vlan-form"
        defaultValues={emptyVlanValues}
        withStatus
        autoFocus
        submit={t('new.submit')}
        submitting={t('new.submitting')}
        cancel={<Link to="/network/vlans" />}
        onSubmit={handleSubmit}
      />
    </Panel>
  )
}
