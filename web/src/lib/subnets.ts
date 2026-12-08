import type { SubnetUsage } from '#/api/model'
import i18n from '#/lib/i18n'

/**
 * A count of addresses for people: exact while it reads well, a power of two
 * beyond that, which is how IPv6 sizes are thought about anyway.
 */
export function formatAddressCount(count: number): string {
  if (count < 1e7) return Math.round(count).toLocaleString(i18n.language)

  return `≈ 2^${Math.round(Math.log2(count))}`
}

/** The share taken, to one decimal place below one percent. */
export function formatUsagePercent(usage: SubnetUsage): string {
  const digits = usage.percent > 0 && usage.percent < 1 ? 1 : 0

  return usage.percent.toLocaleString(i18n.language, {
    maximumFractionDigits: digits,
    minimumFractionDigits: digits,
  })
}

/** "10.20.0.0/24 · tiskárny", or just the network for a subnet without a name. */
export function formatSubnet(subnet: { prefix: string; name?: string }) {
  return subnet.name ? `${subnet.prefix} · ${subnet.name}` : subnet.prefix
}
