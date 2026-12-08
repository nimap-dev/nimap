import { getListSubnetsQueryKey, useCreateSubnet } from '#/api/subnets/subnets'
import { getListVlansQueryKey } from '#/api/vlans/vlans'
import { Panel } from '#/components/panel'
import {
  emptySubnetValues,
  SubnetForm,
  subnetToRequest,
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
import * as zod from 'zod'

export const Route = createFileRoute(
  '/_authenticated/_nav/network/subnets/new',
)({
  validateSearch: zod.object({
    vlanId: zod.uuid().optional().catch(undefined),
  }),
  beforeLoad: ({ context }) => {
    if (!can(context.queryClient, 'records:write')) {
      throw redirect({ to: '/network/subnets' })
    }
  },
  component: NewSubnet,
})

function NewSubnet() {
  const { t } = useTranslation(['subnets', 'common'])
  const { vlanId } = Route.useSearch()
  const createSubnet = useCreateSubnet()
  const queryClient = useQueryClient()
  const navigate = useNavigate()

  async function handleSubmit(values: SubnetFormValues) {
    try {
      const res = await createSubnet.mutateAsync({
        data: { ...subnetToRequest(values), status: values.status },
      })

      if (res.status !== 201) {
        toast.add({
          type: 'error',
          title: t('new.couldNotCreate'),
          description: res.data.detail ?? t('new.notCreated'),
        })
        return
      }

      await Promise.all([
        queryClient.invalidateQueries({ queryKey: getListSubnetsQueryKey() }),
        queryClient.invalidateQueries({ queryKey: getListVlansQueryKey() }),
      ])
      toast.add({
        type: 'success',
        description: t('new.created', { name: res.data.prefix }),
      })
      navigate({
        to: '/network/subnets/$subnetId',
        params: { subnetId: res.data.id },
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
      back={<Link to="/network/subnets" />}
      backLabel={t('detail.back')}
    >
      <SubnetForm
        formId="new-subnet-form"
        defaultValues={{ ...emptySubnetValues, vlanId: vlanId ?? '' }}
        withStatus
        autoFocus
        submit={t('new.submit')}
        submitting={t('new.submitting')}
        cancel={<Link to="/network/subnets" />}
        onSubmit={handleSubmit}
      />
    </Panel>
  )
}
