'use client'

import { useTable } from '@tanstack/react-table'
import type {
  ColumnDef,
  RowData,
  SortingState,
  ColumnVisibilityState,
  ColumnFiltersState,
  PaginationState,
  RowSelectionState,
} from '@tanstack/react-table'
import { ChevronLeft, ChevronRight } from 'lucide-react'

import { cn } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Input } from '@/components/ui/input'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'

import { DEFAULT_MIN_COLUMN_WIDTH, features } from './data-table-features'
import type { DataTableFeatures } from './data-table-features'
import { useEffect, useMemo, useRef, useState } from 'react'
import type { RefObject } from 'react'
import { useTranslation } from 'react-i18next'

const PAGE_SIZES = [15, 30, 50, 100]
const SELECT_COLUMN_WIDTH = '2.5rem'

interface DataTableProps<TData extends RowData> {
  columns: ColumnDef<DataTableFeatures, TData>[]
  data: TData[]
  /**
   * Called when a row is clicked anywhere outside an interactive element.
   * Rows that use this should still render a real link in one of their cells
   * so the destination stays reachable by keyboard and openable in a new tab.
   */
  onRowClick?: (row: TData) => void
  /** Column id the search field filters on. Omit to hide the search field. */
  searchColumn?: string
  searchPlaceholder?: string
  search?: {
    value: string
    onChange: (value: string) => void
  }
  /** Rendered at the end of the toolbar row, e.g. a "new item" button. */
  actions?: React.ReactNode
  /**
   * Set while the list is narrowed by anything beyond the search box (a
   * status, a type), so the footer can say so and offer the way back.
   */
  onClearFilters?: () => void
  /**
   * Puts a checkbox on every row and shows what `actions` returns while any is
   * ticked. Only rows that pass the current filters count as selected, so
   * nothing out of sight is acted on; they come in the table's order.
   */
  selection?: {
    getRowId: (row: TData) => string
    actions: (selected: TData[]) => React.ReactNode
  }
  className?: string
}

export function DataTable<TData extends RowData>({
  columns,
  data,
  onRowClick,
  searchColumn,
  searchPlaceholder,
  search: controlledSearch,
  actions,
  onClearFilters,
  selection,
  className,
}: DataTableProps<TData>) {
  const { t } = useTranslation()
  const [sorting, setSorting] = useState<SortingState>([])
  const [columnFilters, setColumnFilters] = useState<ColumnFiltersState>([])
  const [pagination, setPagination] = useState<PaginationState>({
    pageIndex: 0,
    pageSize: PAGE_SIZES[0],
  })
  const [rowSelection, setRowSelection] = useState<RowSelectionState>({})
  const containerRef = useRef<HTMLDivElement>(null)
  const containerWidth = useElementWidth(containerRef)
  const columnVisibility = useMemo(
    () => droppedColumns(columns, containerWidth),
    [columns, containerWidth],
  )

  const table = useTable({
    features,
    data,
    columns,
    onSortingChange: setSorting,
    onColumnFiltersChange: setColumnFilters,
    onPaginationChange: setPagination,
    onRowSelectionChange: setRowSelection,
    getRowId: selection?.getRowId,
    state: {
      sorting,
      columnFilters,
      pagination,
      columnVisibility,
      rowSelection,
    },
  })

  const minTableWidth = `calc(${selection ? `${SELECT_COLUMN_WIDTH} + ` : ''}${table
    .getVisibleLeafColumns()
    .map(
      ({ columnDef: { meta } }) =>
        meta?.width ?? meta?.minWidth ?? DEFAULT_MIN_COLUMN_WIDTH,
    )
    .join(' + ')})`

  const column = searchColumn ? table.getColumn(searchColumn) : undefined
  const search =
    controlledSearch ??
    (column && {
      value: (column.getFilterValue() as string) || '',
      onChange: (value: string) => column.setFilterValue(value),
    })

  const shownRows = table.getPrePaginatedRowModel().rows
  const shown = shownRows.length
  const selectedRows = selection
    ? shownRows.filter((row) => row.getIsSelected())
    : []
  const allSelected = shown > 0 && selectedRows.length === shown
  const firstShown = pagination.pageIndex * pagination.pageSize + 1
  const lastShown = Math.min(firstShown + pagination.pageSize - 1, shown)
  const clearFilters = onClearFilters && (
    <button
      type="button"
      onClick={() => {
        onClearFilters()
        search?.onChange('')
      }}
      className="underline-offset-2 hover:text-foreground hover:underline"
    >
      {t('table.clearFilters')}
    </button>
  )

  return (
    <div className={cn('flex flex-col gap-3', className)}>
      {(search || actions) && (
        <div className="flex flex-wrap items-center gap-2">
          {search && (
            <Input
              type="search"
              value={search.value}
              onChange={(event) => search.onChange(event.target.value)}
              placeholder={searchPlaceholder ?? t('table.search')}
              aria-label={searchPlaceholder ?? t('table.search')}
              className="min-w-48 flex-1"
            />
          )}
          {actions}
        </div>
      )}
      {selection && selectedRows.length > 0 && (
        <div className="flex flex-wrap items-center gap-2 rounded-lg border bg-muted/40 px-3 py-1.5 text-sm">
          <span className="tabular-nums">
            {t('table.selected', { count: selectedRows.length })}
          </span>
          <Button variant="ghost" size="sm" onClick={() => setRowSelection({})}>
            {t('table.clearSelection')}
          </Button>
          <div className="ml-auto flex items-center gap-2">
            {selection.actions(selectedRows.map((row) => row.original))}
          </div>
        </div>
      )}
      <div
        ref={containerRef}
        className="overflow-hidden rounded-lg border bg-card"
      >
        <Table className="table-fixed" style={{ minWidth: minTableWidth }}>
          <TableHeader className="bg-muted/40 text-xs text-muted-foreground">
            {table.getHeaderGroups().map((headerGroup) => (
              <TableRow key={headerGroup.id}>
                {selection && (
                  <TableHead style={{ width: SELECT_COLUMN_WIDTH }}>
                    <Checkbox
                      aria-label={t('table.selectAll')}
                      checked={allSelected}
                      indeterminate={selectedRows.length > 0 && !allSelected}
                      onCheckedChange={() =>
                        setRowSelection(
                          allSelected
                            ? {}
                            : Object.fromEntries(
                                shownRows.map((row) => [row.id, true]),
                              ),
                        )
                      }
                    />
                  </TableHead>
                )}
                {headerGroup.headers.map((header) => {
                  return (
                    <TableHead
                      key={header.id}
                      className={header.column.columnDef.meta?.className}
                      style={{ width: header.column.columnDef.meta?.width }}
                      aria-sort={
                        header.column.getIsSorted() === 'asc'
                          ? 'ascending'
                          : header.column.getIsSorted() === 'desc'
                            ? 'descending'
                            : undefined
                      }
                    >
                      {header.isPlaceholder ? null : (
                        <table.FlexRender header={header} />
                      )}
                    </TableHead>
                  )
                })}
              </TableRow>
            ))}
          </TableHeader>
          <TableBody>
            {table.getRowModel().rows.length ? (
              table.getRowModel().rows.map((row) => (
                <TableRow
                  key={row.id}
                  data-state={row.getIsSelected() && 'selected'}
                  className={cn(onRowClick && 'cursor-pointer')}
                  onClick={
                    onRowClick &&
                    ((event) => {
                      // Links and buttons inside the row handle their own clicks.
                      if (
                        (event.target as HTMLElement).closest(
                          "a, button, input, select, [role='button'], [data-select-cell]",
                        )
                      ) {
                        return
                      }
                      onRowClick(row.original)
                    })
                  }
                >
                  {selection && (
                    <TableCell data-select-cell className="cursor-default">
                      <Checkbox
                        aria-label={t('table.selectRow')}
                        checked={row.getIsSelected()}
                        onCheckedChange={(checked) =>
                          row.toggleSelected(checked)
                        }
                      />
                    </TableCell>
                  )}
                  {row.getVisibleCells().map((cell) => (
                    <TableCell
                      key={cell.id}
                      className={cell.column.columnDef.meta?.className}
                    >
                      <table.FlexRender cell={cell} />
                    </TableCell>
                  ))}
                </TableRow>
              ))
            ) : (
              <TableRow>
                <TableCell
                  colSpan={columns.length + (selection ? 1 : 0)}
                  className="h-24 text-center text-muted-foreground"
                >
                  {t('table.noResults')}
                </TableCell>
              </TableRow>
            )}
          </TableBody>
        </Table>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2 px-1 text-xs text-muted-foreground">
        <p className="flex flex-wrap items-center gap-x-2">
          <span className="tabular-nums">
            {shown < data.length
              ? t('table.shown', { count: shown, total: data.length })
              : t('results', { count: data.length })}
          </span>
          {clearFilters && (
            <>
              <span aria-hidden="true">·</span>
              {clearFilters}
            </>
          )}
        </p>
        {shown > PAGE_SIZES[0] && (
          <div className="flex items-center gap-2">
            <span>{t('table.pageSize')}</span>
            <Select
              items={PAGE_SIZES.map((size) => ({
                value: String(size),
                label: size,
              }))}
              value={String(pagination.pageSize)}
              onValueChange={(value) => table.setPageSize(Number(value))}
            >
              <SelectTrigger
                size="sm"
                aria-label={t('table.pageSize')}
                className="text-xs"
              >
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {PAGE_SIZES.map((size) => (
                  <SelectItem key={size} value={String(size)}>
                    {size}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Button
              variant="outline"
              size="icon-sm"
              onClick={() => table.previousPage()}
              disabled={!table.getCanPreviousPage()}
              aria-label={t('table.previousPage')}
            >
              <ChevronLeft />
            </Button>
            <span className="tabular-nums">
              {t('table.range', { from: firstShown, to: lastShown })}
            </span>
            <Button
              variant="outline"
              size="icon-sm"
              onClick={() => table.nextPage()}
              disabled={!table.getCanNextPage()}
              aria-label={t('table.nextPage')}
            >
              <ChevronRight />
            </Button>
          </div>
        )}
      </div>
    </div>
  )
}

/** The element's width in pixels, kept up to date as it resizes. */
function useElementWidth(ref: RefObject<HTMLElement | null>) {
  const [width, setWidth] = useState<number | undefined>(undefined)

  useEffect(() => {
    const element = ref.current
    if (!element) return

    const observer = new ResizeObserver(([entry]) =>
      setWidth(entry.contentRect.width),
    )
    observer.observe(element)
    return () => observer.disconnect()
  }, [ref])

  return width
}

/**
 * The columns to hide so the rest fit `width`: those with a `dropOrder`, the
 * lowest first, until the remaining tracks add up to no more than it.
 */
function droppedColumns<TData extends RowData>(
  columns: ColumnDef<DataTableFeatures, TData>[],
  width: number | undefined,
): ColumnVisibilityState {
  if (width === undefined) return {}

  const remPx = parseFloat(getComputedStyle(document.documentElement).fontSize)
  const trackPx = ({ meta }: ColumnDef<DataTableFeatures, TData>) => {
    const track = meta?.width ?? meta?.minWidth ?? DEFAULT_MIN_COLUMN_WIDTH
    return track.endsWith('rem') ? parseFloat(track) * remPx : 0
  }

  let total = columns.reduce((sum, column) => sum + trackPx(column), 0)
  const hidden: ColumnVisibilityState = {}
  const droppable = columns
    .filter((column) => column.meta?.dropOrder !== undefined)
    .sort((a, b) => (a.meta?.dropOrder ?? 0) - (b.meta?.dropOrder ?? 0))

  for (const column of droppable) {
    if (total <= width) break
    const id =
      column.id ??
      ('accessorKey' in column ? String(column.accessorKey) : undefined)
    if (!id) continue
    hidden[id] = false
    total -= trackPx(column)
  }

  return hidden
}
