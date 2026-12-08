/** A record with the records nested under it. */
export interface TreeNode<T> {
  item: T
  children: TreeNode<T>[]
}

/** One rendered line: a record, how far to indent it, and why it is here. */
export interface TreeRow<T> {
  item: T
  depth: number
  /**
   * False when the row itself was filtered out and is only on screen to keep a
   * descendant that wasn't reachable. Render those as context: dimmed, but not
   * hidden, so the hierarchy never has a hole in the middle of it.
   */
  isMatch: boolean
  /** Whether this row has children to disclose, after filtering. */
  hasChildren: boolean
  /** Whether those children are currently folded away. */
  isCollapsed: boolean
}

// Groups a flat list into roots and children, siblings in `compare` order. A
// record whose parent is not in the list becomes a root.
export function buildTree<T extends { id: string; parentId?: string }>(
  items: readonly T[],
  compare: (a: T, b: T) => number,
): TreeNode<T>[] {
  const nodes = new Map<string, TreeNode<T>>()
  for (const item of items) {
    nodes.set(item.id, { item, children: [] })
  }

  const roots: TreeNode<T>[] = []
  for (const node of nodes.values()) {
    const parent = node.item.parentId
      ? nodes.get(node.item.parentId)
      : undefined

    if (parent && parent !== node) parent.children.push(node)
    else roots.push(node)
  }

  const sortNodes = (list: TreeNode<T>[]) => {
    list.sort((a, b) => compare(a.item, b.item))
    for (const node of list) sortNodes(node.children)
  }
  sortNodes(roots)

  return roots
}

/**
 * Walks the tree into a flat, parents-first list, keeping a record that does
 * not match itself whenever something below it does. Collapsed ids fold their
 * children away.
 */
export function flattenTree<T extends { id: string }>(
  roots: readonly TreeNode<T>[],
  matches: (item: T) => boolean,
  collapsed?: ReadonlySet<string>,
): TreeRow<T>[] {
  const rows: TreeRow<T>[] = []
  const seen = new Set<string>()

  function walk(node: TreeNode<T>, depth: number): boolean {
    if (seen.has(node.item.id)) return false
    seen.add(node.item.id)

    const isMatch = matches(node.item)

    const at = rows.length
    rows.push({
      item: node.item,
      depth,
      isMatch,
      hasChildren: false,
      isCollapsed: false,
    })

    let kept = 0
    for (const child of node.children) {
      if (walk(child, depth + 1)) kept++
    }

    if (!isMatch && kept === 0) {
      rows.length = at
      return false
    }

    const isCollapsed = kept > 0 && (collapsed?.has(node.item.id) ?? false)
    rows[at] = { ...rows[at], hasChildren: kept > 0, isCollapsed }

    if (isCollapsed) rows.length = at + 1

    return true
  }

  for (const root of roots) walk(root, 0)

  return rows
}

/** The node with `id`, searched depth first. */
export function findTreeNode<T extends { id: string }>(
  nodes: readonly TreeNode<T>[],
  id: string,
): TreeNode<T> | undefined {
  for (const node of nodes) {
    if (node.item.id === id) return node

    const found = findTreeNode(node.children, id)
    if (found) return found
  }

  return undefined
}
