import type { SubnetUsage } from '#/api/model'
import { formatAddressCount, formatUsagePercent } from '#/lib/subnets'
import { cn } from '#/lib/utils'
import { useTranslation } from 'react-i18next'

/** Each kind of taken address with its colour, in the order they stack. */
export const usageSegments = [
  { key: 'used', className: 'bg-emerald-500' },
  { key: 'subnets', className: 'bg-violet-500' },
  { key: 'reserved', className: 'bg-amber-500' },
  { key: 'dhcp', className: 'bg-sky-500' },
] as const

/**
 * How full a subnet is, as a bar of what takes its addresses. The title spells
 * the parts out, since thin segments are hard to tell apart.
 */
export function UsageBar({
  usage,
  showLabel = false,
  className,
}: {
  usage: SubnetUsage
  showLabel?: boolean
  className?: string
}) {
  const { t } = useTranslation('subnets')
  const percent = formatUsagePercent(usage)
  const title = [
    ...usageSegments.map(
      ({ key }) => `${t(`usage.${key}`)}: ${formatAddressCount(usage[key])}`,
    ),
    `${t('usage.free')}: ${formatAddressCount(usage.free)}`,
  ].join('\n')

  return (
    <div className={cn('flex items-center gap-2', className)} title={title}>
      <div
        role="meter"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round(usage.percent)}
        aria-label={t('usage.percent', { percent })}
        className="flex h-1.5 min-w-16 flex-1 overflow-hidden rounded-full bg-muted"
      >
        {usage.total > 0 &&
          usageSegments.map(({ key, className: segment }) =>
            usage[key] > 0 ? (
              <div
                key={key}
                className={cn('h-full min-w-px', segment)}
                style={{ width: `${(usage[key] / usage.total) * 100}%` }}
              />
            ) : null,
          )}
      </div>
      <span className="shrink-0 text-xs text-muted-foreground tabular-nums">
        {showLabel
          ? t('usage.summary', {
              used: formatAddressCount(usage.total - usage.free),
              total: formatAddressCount(usage.total),
            })
          : `${percent} %`}
      </span>
    </div>
  )
}
