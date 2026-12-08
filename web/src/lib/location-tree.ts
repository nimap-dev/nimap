import { useListLocations } from '#/api/locations/locations'
import type { LocationResponse } from '#/api/model'
import { formatAddress } from '#/lib/address'
import { ALL_LIFECYCLE_STATUSES } from '#/lib/lifecycle'
import type { LifecycleStatus } from '#/lib/lifecycle'
import { buildTree, findTreeNode, flattenTree } from '#/lib/tree'
import type { TreeNode, TreeRow } from '#/lib/tree'
import { compareText, normalizeForSearch } from '#/lib/utils'

type LocationNode = TreeNode<LocationResponse>

/** One rendered line: a location, how far to indent it, and why it is here. */
export type LocationTreeRow = Omit<TreeRow<LocationResponse>, 'item'> & {
  location: LocationResponse
}

interface LocationTreeOptions {
  statuses: LifecycleStatus[]
  /** Free text matched against name and address. Empty matches everything. */
  query?: string
  /** Ids whose children are folded away. Ignored while searching. */
  collapsed?: ReadonlySet<string>
}

// Groups the flat list into roots and children, siblings by name.
export function buildLocationTree(
  locations: readonly LocationResponse[],
): LocationNode[] {
  return buildTree(locations, (a, b) => compareText(a.name, b.name))
}

/**
 * Walks the tree into the flat, parents-first list the table and the select
 * both render, keeping a location that does not match itself whenever
 * something below it does.
 */
export function flattenLocationTree(
  roots: readonly LocationNode[],
  options: LocationTreeOptions,
): LocationTreeRow[] {
  const query = normalizeForSearch(options.query ?? '')
  const statuses = new Set<string>(options.statuses)

  return flattenTree(
    roots,
    (location) =>
      statuses.has(location.status) && matchesQuery(location, query),
    query ? undefined : options.collapsed,
  ).map(({ item, ...row }) => ({ ...row, location: item }))
}

/** The subtree under one location, its own row left out. */
export function descendantsOf(
  roots: readonly LocationNode[],
  id: string,
  options: LocationTreeOptions,
): LocationTreeRow[] {
  const node = findTreeNode(roots, id)
  if (!node) return []

  return flattenLocationTree(node.children, options)
}

function matchesQuery(location: LocationResponse, query: string): boolean {
  if (!query) return true

  return (
    normalizeForSearch(location.name).includes(query) ||
    normalizeForSearch(formatAddress(location.address)).includes(query)
  )
}

export function useAllLocations() {
  return useListLocations({ status: ALL_LIFECYCLE_STATUSES })
}
