import { useListHistoryUsers } from '#/api/history/history'
import { ListHistoryActionItem, ListHistoryKindItem } from '#/api/model'
import { FilterSelect } from '#/components/filter-select'
import { HistoryList } from '#/components/history-list'
import { Panel } from '#/components/panel'
import { Button } from '#/components/ui/button'
import { Input } from '#/components/ui/input'
import { can } from '#/lib/auth'
import { createFileRoute, redirect } from '@tanstack/react-router'
import { X } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import * as zod from 'zod'

const DAY = /^\d{4}-\d{2}-\d{2}$/

export const Route = createFileRoute('/_authenticated/_nav/history')({
  validateSearch: zod.object({
    userId: zod.array(zod.string()).min(1).optional().catch(undefined),
    kind: zod
      .array(zod.enum(ListHistoryKindItem))
      .min(1)
      .optional()
      .catch(undefined),
    action: zod
      .array(zod.enum(ListHistoryActionItem))
      .min(1)
      .optional()
      .catch(undefined),
    requestId: zod.string().optional().catch(undefined),
    from: zod.string().regex(DAY).optional().catch(undefined),
    to: zod.string().regex(DAY).optional().catch(undefined),
  }),
  beforeLoad: ({ context }) => {
    if (!can(context.queryClient, 'users:manage')) {
      throw redirect({ to: '/' })
    }
  },
  component: History,
})

/** The start of a calendar day in local time, as the API takes it. */
function dayStart(day: string, offset = 0) {
  const [year, month, date] = day.split('-').map(Number)
  return new Date(year, month - 1, date + offset).toISOString()
}

function History() {
  const { t } = useTranslation('history')
  const search = Route.useSearch()
  const navigate = Route.useNavigate()
  const { data: usersData } = useListHistoryUsers()
  const users = usersData?.status === 200 ? usersData.data : []
  const kinds = t('kinds', { returnObjects: true }) as Record<
    ListHistoryKindItem,
    string
  >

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
            options={users.map((user) => ({
              value: user.id,
              label: user.name ?? user.id,
            }))}
          />
          <FilterSelect
            label={t('filters.kind')}
            anyLabel={t('filters.anyKind')}
            value={search.kind}
            onChange={(kind) => filter({ kind })}
            options={Object.values(ListHistoryKindItem).map((kind) => ({
              value: kind,
              label: kinds[kind],
            }))}
          />
          <FilterSelect
            label={t('filters.action')}
            anyLabel={t('filters.anyAction')}
            value={search.action}
            onChange={(action) => filter({ action })}
            options={Object.values(ListHistoryActionItem).map((action) => ({
              value: action,
              label: t(`actions.${action}`),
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
          {search.requestId && (
            <Button
              variant="outline"
              size="sm"
              onClick={() => filter({ requestId: undefined })}
            >
              {t('filters.request')}
              <X aria-label={t('filters.clearRequest')} />
            </Button>
          )}
        </div>

        <HistoryList
          params={{
            userId: search.userId,
            kind: search.kind,
            action: search.action,
            requestId: search.requestId,
            from: search.from && dayStart(search.from),
            to: search.to && dayStart(search.to, 1),
          }}
        />
      </div>
    </Panel>
  )
}
