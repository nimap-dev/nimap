/** An IP address as a number, so ranges and prefixes can be compared. */
export interface IpAddress {
  version: 4 | 6
  value: bigint
}

/** A network: its first address and the length of its prefix. */
export interface IpPrefix {
  address: IpAddress
  bits: number
}

const IPV4_OCTET = '(25[0-5]|2[0-4]\\d|1\\d\\d|[1-9]?\\d)'
const IPV4 = new RegExp(`^(${IPV4_OCTET}\\.){3}${IPV4_OCTET}$`)

function parseIpv4(text: string): bigint | undefined {
  if (!IPV4.test(text)) return undefined

  return text
    .split('.')
    .reduce((value, octet) => (value << 8n) | BigInt(octet), 0n)
}

function parseIpv6(text: string): bigint | undefined {
  if (!text.includes(':') || text.includes('%')) return undefined

  try {
    // Only a valid IPv6 address parses as a bracketed URL host, and the URL
    // hands it back in one canonical, compressed spelling.
    text = new URL(`http://[${text}]/`).hostname.slice(1, -1)
  } catch {
    return undefined
  }

  const [head, tail] = text.includes('::')
    ? text.split('::')
    : [text, undefined]
  const words = (part: string) => {
    if (!part) return []
    return part.split(':').flatMap((word) => {
      const v4 = parseIpv4(word)
      return v4 === undefined
        ? [BigInt(`0x${word}`)]
        : [v4 >> 16n, v4 & 0xffffn]
    })
  }

  const front = words(head)
  const back = tail === undefined ? [] : words(tail)
  const all = [
    ...front,
    ...Array(8 - front.length - back.length).fill(0n),
    ...back,
  ]

  return all.reduce((value, word) => (value << 16n) | word, 0n)
}

/** One IPv4 or IPv6 address, or undefined when the text is not one. */
export function parseIpAddress(text: string): IpAddress | undefined {
  const trimmed = text.trim()
  const v4 = parseIpv4(trimmed)
  if (v4 !== undefined) return { version: 4, value: v4 }

  const v6 = parseIpv6(trimmed)
  if (v6 !== undefined) return { version: 6, value: v6 }

  return undefined
}

/** One IPv4 or IPv6 address, as the server accepts it. */
export function isIpAddress(value: string): boolean {
  return parseIpAddress(value) !== undefined
}

const width = (version: 4 | 6) => (version === 4 ? 32 : 128)

/**
 * A network in CIDR notation with its host bits cleared, as the server saves
 * it: 10.20.0.5/24 becomes 10.20.0.0/24.
 */
export function parseIpPrefix(text: string): IpPrefix | undefined {
  const parts = text.trim().split('/')
  if (parts.length !== 2 || !/^\d{1,3}$/.test(parts[1])) return undefined
  const [addressText, bitsText] = parts

  const address = parseIpAddress(addressText)
  const bits = Number(bitsText)
  if (!address || bits > width(address.version)) return undefined

  const hostBits = BigInt(width(address.version) - bits)

  return {
    address: {
      version: address.version,
      value: (address.value >> hostBits) << hostBits,
    },
    bits,
  }
}

/** The address in its usual spelling, IPv6 compressed. */
export function formatIpAddress(address: IpAddress): string {
  if (address.version === 4) {
    return [24n, 16n, 8n, 0n]
      .map((shift) => String((address.value >> shift) & 0xffn))
      .join('.')
  }

  const hex = address.value.toString(16).padStart(32, '0')
  const groups = hex.match(/.{4}/g)!.join(':')

  return new URL(`http://[${groups}]/`).hostname.slice(1, -1)
}

export function formatIpPrefix(prefix: IpPrefix): string {
  return `${formatIpAddress(prefix.address)}/${prefix.bits}`
}

/** Whether `address` lies inside `prefix`. */
export function prefixContains(prefix: IpPrefix, address: IpAddress): boolean {
  if (prefix.address.version !== address.version) return false

  const hostBits = BigInt(width(address.version) - prefix.bits)

  return address.value >> hostBits === prefix.address.value >> hostBits
}
