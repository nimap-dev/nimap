import { useListSecurityEventUsers } from '#/api/admin/admin'
import { ListSecurityEventsKindItem } from '#/api/model'
import { FilterSelect } from '#/components/filter-select'
import { Panel } from '#/components/panel'
import { SecurityEventList } from '#/components/security-event-list'
import { Input } from '#/components/ui/input'
import { DAY, dayStart } from '#/lib/day-filter'
import { createFileRoute } from '@tanstack/react-router'
import { useTranslation } from 'react-i18next'
import * as zod from 'zod'

export const Route = createFileRoute('/_authenticated/_nav/admin/security')({
  validateSearch: zod.object({
    userId: zod.array(zod.string()).min(1).optional().catch(undefined),
    kind: zod
      .array(zod.enum(ListSecurityEventsKindItem))
      .min(1)
      .optional()
      .catch(undefined),
    from: zod.string().regex(DAY).optional().catch(undefined),
    to: zod.string().regex(DAY).optional().catch(undefined),
  }),
  component: Security,
})

function Security() {
  const { t } = useTranslation('security')
  const search = Route.useSearch()
  const navigate = Route.useNavigate()
  const { data: usersData } = useListSecurityEventUsers()
  const users = usersData?.status === 200 ? usersData.data : []

  function filter(next: Partial<typeof search>) {
    navigate({ search: { ...search, ...next }, replace: true })
  }

  return (
    <Panel title={t('title')} summary={t('description')}>
      <div className="mx-auto grid w-full max-w-4xl gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <FilterSelect
            label={t('filters.user')}
            anyLabel={t('filters.anyUser')}
            value={search.userId}
            onChange={(userId) => filter({ userId })}
            options={users.flatMap((user) =>
              user.id ? [{ value: user.id, label: user.name ?? user.id }] : [],
            )}
          />
          <FilterSelect
            label={t('filters.kind')}
            anyLabel={t('filters.anyKind')}
            value={search.kind}
            onChange={(kind) => filter({ kind })}
            options={Object.values(ListSecurityEventsKindItem).map((kind) => ({
              value: kind,
              label: t(`kinds.${kind}`),
            }))}
          />
          <Input
            type="date"
            aria-label={t('filters.from')}
            title={t('filters.from')}
            className="w-auto"
            value={search.from ?? ''}
            onChange={(event) =>
              filter({ from: event.target.value || undefined })
            }
          />
          <Input
            type="date"
            aria-label={t('filters.to')}
            title={t('filters.to')}
            className="w-auto"
            value={search.to ?? ''}
            onChange={(event) =>
              filter({ to: event.target.value || undefined })
            }
          />
        </div>

        <SecurityEventList
          params={{
            userId: search.userId,
            kind: search.kind,
            from: search.from && dayStart(search.from),
            to: search.to && dayStart(search.to, 1),
          }}
        />
      </div>
    </Panel>
  )
}
