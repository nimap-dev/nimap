import { LifecycleBadge } from '#/components/lifecycle-badge'
import { isRetired } from '#/lib/lifecycle'
import type { LifecycleStatus } from '#/lib/lifecycle'
import { cn } from '#/lib/utils'
import { createLink } from '@tanstack/react-router'
import { ChevronRight } from 'lucide-react'
import type { ComponentPropsWithRef, ReactNode } from 'react'

/**
 * The records hanging off this one, each a row linking to its own page. The
 * same card as a `DetailList`, so a tab of related records reads as part of
 * the same page rather than a table dropped into it.
 */
export function RelatedList({
  title,
  count,
  /** Beside the heading, a way to the full list, say. */
  action,
  /** Said in the card when there is nothing to list. */
  empty,
  className,
  children,
}: {
  title?: ReactNode
  count?: number
  action?: ReactNode
  empty?: ReactNode
  className?: string
  children?: ReactNode
}) {
  return (
    <section className={cn('grid content-start gap-1.5', className)}>
      {(title || action) && (
        <div className="flex items-center justify-between gap-2 px-1">
          <h3 className="text-xs font-medium text-muted-foreground">
            {title}
            {title && count !== undefined && (
              <span className="ml-1.5 tabular-nums">{count}</span>
            )}
          </h3>
          {action}
        </div>
      )}
      {count === 0 && empty ? (
        <p className="rounded-lg border bg-card px-3 py-2 text-sm text-muted-foreground">
          {empty}
        </p>
      ) : (
        <ul className="divide-y overflow-hidden rounded-lg border bg-card">
          {children}
        </ul>
      )}
    </section>
  )
}

/**
 * What a row of a `RelatedList` shows: the record's name on top, what tells it
 * apart from its neighbours below. Only a status other than active is shown,
 * since that is what most rows are, and a retired row fades back.
 */
function RowContent({
  icon,
  description,
  meta,
  status,
  children,
}: {
  icon?: ReactNode
  description?: ReactNode
  meta?: ReactNode
  status?: LifecycleStatus
  children?: ReactNode
}) {
  const retired = status !== undefined && isRetired(status)

  return (
    <>
      {icon != null && (
        <span
          className={cn(
            'flex size-8 shrink-0 items-center justify-center rounded-md bg-muted text-xs font-medium tabular-nums text-muted-foreground [&_svg]:size-4',
            retired && 'opacity-60 grayscale',
          )}
        >
          {icon}
        </span>
      )}
      <span className={cn('grid min-w-0 flex-1', retired && 'opacity-60')}>
        <span className="truncate font-medium">{children}</span>
        {description && (
          <span className="truncate text-xs text-muted-foreground">
            {description}
          </span>
        )}
      </span>
      {meta && (
        <span className="shrink-0 text-xs text-muted-foreground">{meta}</span>
      )}
      {status && status !== 'active' && (
        <LifecycleBadge status={status} className="shrink-0" />
      )}
      <ChevronRight className="size-4 shrink-0 text-muted-foreground/60 transition-transform group-hover:translate-x-0.5 group-hover:text-foreground" />
    </>
  )
}

type RowProps = {
  icon?: ReactNode
  /** Below the name: a code, a number, where it is. */
  description?: ReactNode
  /** At the end of the row, a short value such as an address. */
  meta?: ReactNode
  status?: LifecycleStatus
}

const rowClassName =
  'group flex w-full items-center gap-3 px-3 py-2 text-left text-sm hover:bg-accent hover:text-accent-foreground'

function RelatedRow({
  icon,
  description,
  meta,
  status,
  /** How deep in a tree the row sits; each level indents it a step. */
  depth = 0,
  className,
  style,
  children,
  ...props
}: ComponentPropsWithRef<'a'> & RowProps & { depth?: number }) {
  return (
    <a
      className={cn(rowClassName, className)}
      style={{ paddingInlineStart: `${0.75 + depth * 1.25}rem`, ...style }}
      {...props}
    >
      <RowContent
        icon={icon}
        description={description}
        meta={meta}
        status={status}
      >
        {children}
      </RowContent>
    </a>
  )
}

/** One row of a `RelatedList`: a typed router link, put inside an `<li>`. */
export const RelatedLink = createLink(RelatedRow)

/** A row of a `RelatedList` that acts on the page rather than leaving it. */
export function RelatedButton({
  icon,
  description,
  meta,
  status,
  className,
  children,
  ...props
}: ComponentPropsWithRef<'button'> & RowProps) {
  return (
    <button type="button" className={cn(rowClassName, className)} {...props}>
      <RowContent
        icon={icon}
        description={description}
        meta={meta}
        status={status}
      >
        {children}
      </RowContent>
    </button>
  )
}
