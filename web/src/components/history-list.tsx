import { getListHistoryQueryKey, listHistory } from '#/api/history/history'
import type {
  HistoryEntry,
  HistoryFieldChange,
  HistoryReference,
  ListHistoryParams,
} from '#/api/model'
import { RelativeDate } from '#/components/formatted-date'
import { useCan } from '#/lib/auth'
import { RecordTab } from '#/components/record-tabs'
import { Button } from '#/components/ui/button'
import { TabsContent } from '#/components/ui/tabs'
import { useLifecycleStatusLabels } from '#/lib/lifecycle'
import type { LifecycleStatus } from '#/lib/lifecycle'
import { useInfiniteQuery } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import { ArrowRight } from 'lucide-react'
import type { ReactNode } from 'react'
import { useTranslation } from 'react-i18next'

type Kind = HistoryEntry['kind']
type References = Partial<Record<string, HistoryReference>>

/** The History tab of a record page, for its `RecordTabsList`. */
export function HistoryTab() {
  const { t } = useTranslation('history')

  return <RecordTab value="history">{t('tab')}</RecordTab>
}

/** What the History tab shows: the record's changes and its children's. */
export function HistoryTabContent({ recordId }: { recordId: string }) {
  return (
    <TabsContent value="history">
      <div className="mx-auto w-full max-w-4xl">
        <HistoryList params={{ recordId }} recordId={recordId} />
      </div>
    </TabsContent>
  )
}

/**
 * The changes `params` select, newest first. Changes one request made, such
 * as a device deleted with its placements, read as one event.
 */
export function HistoryList({
  params,
  recordId,
}: {
  params: Omit<ListHistoryParams, 'cursor' | 'limit'>
  /** The record whose page this is, so it is not linked to itself. */
  recordId?: string
}) {
  const { t } = useTranslation('history')
  const query = useInfiniteQuery({
    queryKey: [...getListHistoryQueryKey(params), 'pages'],
    queryFn: async ({ pageParam }) => {
      const res = await listHistory({ ...params, cursor: pageParam })
      if (res.status !== 200) throw new Error(res.data.detail)
      return res.data
    },
    initialPageParam: undefined as number | undefined,
    getNextPageParam: (page) => page.nextCursor,
  })

  if (query.isPending) {
    return <Note>{t('loading')}</Note>
  }

  if (query.isError) {
    return <Note>{t('loadFailed')}</Note>
  }

  const references: References = Object.assign(
    {},
    ...query.data.pages.map((page) => page.references),
  )
  const groups: HistoryEntry[][] = []
  for (const entry of query.data.pages.flatMap((page) => page.entries)) {
    const last = groups.at(-1)
    if (last && entry.requestId && last[0].requestId === entry.requestId) {
      last.push(entry)
    } else {
      groups.push([entry])
    }
  }

  if (groups.length === 0) {
    return <Note>{t('empty')}</Note>
  }

  return (
    <div className="grid content-start gap-3">
      <ol className="divide-y overflow-hidden rounded-lg border bg-card">
        {groups.map((group) => (
          <li key={group[0].id}>
            <HistoryEvent
              group={group}
              references={references}
              recordId={recordId}
            />
          </li>
        ))}
      </ol>
      {query.hasNextPage && (
        <Button
          variant="outline"
          className="justify-self-center"
          disabled={query.isFetchingNextPage}
          onClick={() => query.fetchNextPage()}
        >
          {query.isFetchingNextPage ? t('loading') : t('loadMore')}
        </Button>
      )}
    </div>
  )
}

function Note({ children }: { children: ReactNode }) {
  return (
    <p className="rounded-lg border bg-card px-3 py-2 text-sm text-muted-foreground">
      {children}
    </p>
  )
}

function HistoryEvent({
  group,
  references,
  recordId,
}: {
  group: HistoryEntry[]
  references: References
  recordId?: string
}) {
  const { t } = useTranslation('history')
  const canSeeAll = useCan('users:manage')
  const first =
    group.find(
      (entry) => !group.some((other) => other.recordId === entry.parentId),
    ) ?? group[0]
  const rest = group.filter((entry) => entry !== first)

  return (
    <div className="grid gap-2 px-3 py-2 text-sm">
      <div className="flex flex-wrap items-baseline gap-x-2 text-xs text-muted-foreground">
        <RelativeDate value={first.changedAt} />
        <span className="font-medium text-foreground">
          {first.user ? (first.user.name ?? first.user.id) : t('system')}
        </span>
        {first.apiKey && (
          <span>
            {t('viaKey', { name: first.apiKey.name ?? first.apiKey.id })}
          </span>
        )}
        {canSeeAll && first.requestId && group.length > 1 && (
          <Link
            to="/history"
            search={{ requestId: first.requestId }}
            className="hover:text-foreground hover:underline"
          >
            {t('filters.showRequest')}
          </Link>
        )}
      </div>
      <HistoryChange
        entry={first}
        references={references}
        recordId={recordId}
      />
      {rest.length > 0 && (
        <details className="grid gap-2">
          <summary className="cursor-pointer text-xs text-muted-foreground hover:text-foreground">
            {t('more', { count: rest.length })}
          </summary>
          <div className="mt-2 grid gap-2 border-l pl-3">
            {rest.map((entry) => (
              <HistoryChange
                key={entry.id}
                entry={entry}
                references={references}
                recordId={recordId}
              />
            ))}
          </div>
        </details>
      )}
    </div>
  )
}

function HistoryChange({
  entry,
  references,
  recordId,
}: {
  entry: HistoryEntry
  references: References
  recordId?: string
}) {
  const { t } = useTranslation('history')
  const kinds = t('kinds', { returnObjects: true }) as Record<Kind, string>
  const fields = t('fields', { returnObjects: true }) as Partial<
    Record<string, string>
  >
  const label = entry.recordLabel ?? references[entry.recordId]?.label

  return (
    <div className="grid gap-1">
      <p>
        <span className="text-muted-foreground">
          {t(`actions.${entry.action}`)} · {kinds[entry.kind]}
        </span>{' '}
        {label && (
          <RecordLink
            kind={entry.kind}
            id={entry.recordId}
            linked={
              entry.recordId !== recordId &&
              references[entry.recordId]?.deleted === false
            }
          >
            {label}
          </RecordLink>
        )}
      </p>
      {entry.changes.length > 0 && (
        <dl className="grid grid-cols-[minmax(8rem,max-content)_1fr] gap-x-3 gap-y-0.5 text-xs">
          {entry.changes.map((change) => (
            <div key={change.field} className="contents">
              <dt className="text-muted-foreground">
                {fields[change.field] ?? change.field}
              </dt>
              <dd className="flex min-w-0 flex-wrap items-center gap-1.5 wrap-break-word">
                <ChangeValues
                  change={change}
                  action={entry.action}
                  references={references}
                />
              </dd>
            </div>
          ))}
        </dl>
      )}
    </div>
  )
}

function ChangeValues({
  change,
  action,
  references,
}: {
  change: HistoryFieldChange
  action: HistoryEntry['action']
  references: References
}) {
  if (action === 'update') {
    return (
      <>
        <span className="text-muted-foreground line-through">
          <Value
            value={change.before}
            field={change.field}
            references={references}
          />
        </span>
        <ArrowRight className="size-3 shrink-0 text-muted-foreground" />
        <Value
          value={change.after}
          field={change.field}
          references={references}
        />
      </>
    )
  }

  return (
    <Value
      value={action === 'delete' ? change.before : change.after}
      field={change.field}
      references={references}
    />
  )
}

function Value({
  value,
  field,
  references,
}: {
  value: unknown
  field: string
  references: References
}) {
  const { t } = useTranslation(['history', 'common'])
  const statuses = useLifecycleStatusLabels()

  if (value === null || value === undefined || value === '') {
    return t('common:states.notRecorded')
  }
  if (typeof value === 'boolean') {
    return value ? t('common:states.yes') : t('common:states.no')
  }
  if (typeof value === 'object' && 'geometry' in value) {
    return t('geometry')
  }
  if (Array.isArray(value)) {
    return value.join(', ')
  }
  if (typeof value === 'string') {
    const reference = references[value]
    if (reference) {
      return (
        <RecordLink
          kind={reference.kind}
          id={value}
          linked={!reference.deleted}
        >
          {reference.label}
        </RecordLink>
      )
    }
    if (field === 'status' && value in statuses) {
      return statuses[value as LifecycleStatus]
    }
    return value
  }

  return String(value)
}

/** A record's name, linked to its page when it has one and still exists. */
function RecordLink({
  kind,
  id,
  linked,
  children,
}: {
  kind: Kind
  id: string
  linked: boolean
  children: ReactNode
}) {
  const className = 'font-medium hover:underline'

  if (linked) {
    switch (kind) {
      case 'devices':
        return (
          <Link
            to="/devices/$deviceId"
            params={{ deviceId: id }}
            className={className}
          >
            {children}
          </Link>
        )
      case 'device_models':
        return (
          <Link
            to="/devices/models/$modelId"
            params={{ modelId: id }}
            className={className}
          >
            {children}
          </Link>
        )
      case 'manufacturers':
        return (
          <Link
            to="/devices/manufacturers/$manufacturerId"
            params={{ manufacturerId: id }}
            className={className}
          >
            {children}
          </Link>
        )
      case 'locations':
        return (
          <Link
            to="/locations/$locationId"
            params={{ locationId: id }}
            className={className}
          >
            {children}
          </Link>
        )
      case 'buildings':
        return (
          <Link
            to="/buildings/$buildingId"
            params={{ buildingId: id }}
            className={className}
          >
            {children}
          </Link>
        )
      case 'floors':
        return (
          <Link
            to="/floors/$floorId"
            params={{ floorId: id }}
            className={className}
          >
            {children}
          </Link>
        )
      case 'rooms':
        return (
          <Link
            to="/rooms/$roomId"
            params={{ roomId: id }}
            className={className}
          >
            {children}
          </Link>
        )
      case 'vlans':
        return (
          <Link
            to="/network/vlans/$vlanId"
            params={{ vlanId: id }}
            className={className}
          >
            {children}
          </Link>
        )
      case 'subnets':
        return (
          <Link
            to="/network/subnets/$subnetId"
            params={{ subnetId: id }}
            className={className}
          >
            {children}
          </Link>
        )
    }
  }

  return <span className="font-medium">{children}</span>
}
