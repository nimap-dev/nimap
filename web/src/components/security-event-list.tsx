import {
  getListSecurityEventsQueryKey,
  listSecurityEvents,
} from '#/api/admin/admin'
import {
  getListAccountSecurityEventsQueryKey,
  listAccountSecurityEvents,
} from '#/api/auth/auth'
import type {
  ErrorModel,
  ListSecurityEventsParams,
  SecurityEventResponse,
  SecurityEventsResponse,
} from '#/api/model'
import { RelativeDate } from '#/components/formatted-date'
import { Button } from '#/components/ui/button'
import { asRole, useRoleLabels } from '#/lib/roles'
import { cn } from '#/lib/utils'
import { useInfiniteQuery } from '@tanstack/react-query'
import type { QueryKey } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import { ArrowRight } from 'lucide-react'
import type { ReactNode } from 'react'
import { useTranslation } from 'react-i18next'

type EventsResult =
  | { status: 200; data: SecurityEventsResponse }
  | { status: number; data: ErrorModel }

/** Every login and account change `params` select, for administrators. */
export function SecurityEventList({
  params,
}: {
  params: Omit<ListSecurityEventsParams, 'cursor' | 'limit'>
}) {
  return (
    <EventPages
      queryKey={getListSecurityEventsQueryKey(params)}
      load={(cursor) => listSecurityEvents({ ...params, cursor })}
      showUser
    />
  )
}

/** The current user's own logins and account changes, for the account page. */
export function AccountActivity() {
  const { t } = useTranslation('security')

  return (
    <div className="mx-auto grid w-full max-w-4xl gap-3">
      <p className="px-1 text-sm text-muted-foreground">
        {t('accountDescription')}
      </p>
      <EventPages
        queryKey={getListAccountSecurityEventsQueryKey()}
        load={(cursor) => listAccountSecurityEvents({ cursor })}
      />
    </div>
  )
}

function EventPages({
  queryKey,
  load,
  showUser = false,
}: {
  queryKey: QueryKey
  load: (cursor: number | undefined) => Promise<EventsResult>
  /** Name the account each event is about, when they are not all the same. */
  showUser?: boolean
}) {
  const { t } = useTranslation('security')
  const query = useInfiniteQuery({
    queryKey: [...queryKey, 'pages'],
    queryFn: async ({ pageParam }) => {
      const res = await load(pageParam)
      if (!('events' in res.data)) throw new Error(res.data.detail)
      return res.data
    },
    initialPageParam: undefined as number | undefined,
    getNextPageParam: (page) => page.nextCursor,
  })

  if (query.isPending || query.isError) {
    return (
      <p className="rounded-lg border bg-card px-3 py-2 text-sm text-muted-foreground">
        {query.isPending ? t('loading') : t('loadFailed')}
      </p>
    )
  }

  const events = query.data.pages.flatMap((page) => page.events)
  if (events.length === 0) {
    return (
      <p className="rounded-lg border bg-card px-3 py-2 text-sm text-muted-foreground">
        {t('empty')}
      </p>
    )
  }

  return (
    <div className="grid content-start gap-3">
      <ol className="divide-y overflow-hidden rounded-lg border bg-card">
        {events.map((event) => (
          <li key={event.id}>
            <Event event={event} showUser={showUser} />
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

function Event({
  event,
  showUser,
}: {
  event: SecurityEventResponse
  showUser: boolean
}) {
  const { t } = useTranslation('security')
  const { details, user, actor } = event
  const refused =
    event.kind === 'login_failed' || event.kind === 'api_key_rejected'
  const client = event.userAgent && describeUserAgent(event.userAgent)
  const facts: ReactNode[] = [
    details.reason
      ? t(`reasons.${details.reason}`)
      : details.method && t(`methods.${details.method}`),
    details.keyName,
    details.keyPrefix && <code>{details.keyPrefix}…</code>,
    details.readOnly && t('readOnly'),
    details.email,
    details.issuer,
  ].filter(Boolean)

  return (
    <div className="grid gap-1 px-3 py-2 text-sm">
      <div className="flex flex-wrap items-baseline gap-x-2">
        <span className={cn('font-medium', refused && 'text-destructive')}>
          {t(`kinds.${event.kind}`)}
        </span>
        {showUser && user && (
          <span className="min-w-0 wrap-anywhere">
            {user.id && event.kind !== 'user_deleted' ? (
              <Link
                to="/admin/users/$userId"
                params={{ userId: user.id }}
                className="hover:underline"
              >
                {user.name ?? user.id}
              </Link>
            ) : (
              (user.name ?? user.id)
            )}
          </span>
        )}
        {actor && actor.id !== user?.id && (
          <span className="text-muted-foreground">
            {t('by', { name: actor.name ?? actor.id })}
          </span>
        )}
        <RelativeDate
          value={event.occurredAt}
          className="ml-auto text-xs text-muted-foreground"
        />
      </div>
      {details.changes?.map((change) => (
        <p
          key={change.field}
          className="flex flex-wrap items-center gap-1.5 text-xs wrap-anywhere"
        >
          <span className="text-muted-foreground">
            {t(`fields.${change.field}`)}
          </span>
          {change.before && (
            <>
              <span className="text-muted-foreground line-through">
                <ChangeValue field={change.field} value={change.before} />
              </span>
              <ArrowRight className="size-3 shrink-0 text-muted-foreground" />
            </>
          )}
          <ChangeValue field={change.field} value={change.after} />
        </p>
      ))}
      {(facts.length > 0 || event.ip || client) && (
        <p className="flex flex-wrap gap-x-3 text-xs wrap-anywhere text-muted-foreground">
          {facts.map((fact, index) => (
            <span key={index}>{fact}</span>
          ))}
          {event.ip && <span>{event.ip}</span>}
          {client && <span title={event.userAgent}>{client}</span>}
        </p>
      )}
    </div>
  )
}

function ChangeValue({ field, value }: { field: string; value: string }) {
  const roles = useRoleLabels()

  return field === 'role' ? roles[asRole(value)] : value
}

/**
 * "Firefox · Windows" out of a user agent, or its start for anything that is
 * not a browser. Browsers name the ones they descend from, so the order
 * matters: Edge also says Chrome, and Chrome also says Safari.
 */
function describeUserAgent(userAgent: string) {
  const find = (names: Array<[RegExp, string]>) =>
    names.find(([pattern]) => pattern.test(userAgent))?.[1]

  const browser = find([
    [/Edg/, 'Edge'],
    [/OPR\//, 'Opera'],
    [/Firefox\/|FxiOS/, 'Firefox'],
    [/Chrome\/|CriOS/, 'Chrome'],
    [/Safari\//, 'Safari'],
  ])
  const system = find([
    [/iPhone|iPad/, 'iOS'],
    [/Android/, 'Android'],
    [/Windows/, 'Windows'],
    [/Mac OS X/, 'macOS'],
    [/Linux/, 'Linux'],
  ])

  if (!browser) return userAgent.split(' ')[0]
  return system ? `${browser} · ${system}` : browser
}
