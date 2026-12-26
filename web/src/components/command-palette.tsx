import * as React from 'react'
import { keepPreviousData } from '@tanstack/react-query'
import { useNavigate } from '@tanstack/react-router'
import type { LinkProps } from '@tanstack/react-router'
import {
  Boxes,
  Building2,
  Factory,
  History,
  Layers,
  LandPlot,
  LoaderCircle,
  Map as MapIcon,
  Network,
  Plus,
  ScanQrCode,
  Server,
  ShieldCheck,
  Tag,
  User,
  Users,
  Waypoints,
} from 'lucide-react'
import type { LucideIcon } from 'lucide-react'

import { useSearch } from '#/api/search/search'
import type { SearchResult, SearchResultKind } from '#/api/model'
import { DeviceTypeIcon } from '#/components/device-type-icon'
import { LifecycleBadge } from '#/components/lifecycle-badge'
import { RoomTypeIcon } from '#/components/room-type-icon'
import { TagDot } from '#/components/tag-badge'
import { Checkbox } from '#/components/ui/checkbox'
import {
  Command,
  CommandDialog,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from '#/components/ui/command'
import { Label } from '#/components/ui/label'
import { useDebounced } from '#/hooks/use-debounced'
import { useCan } from '#/lib/auth'
import type { Permission } from '#/lib/auth'
import { ALL_LIFECYCLE_STATUSES } from '#/lib/lifecycle'
import type { TagColor } from '#/lib/tags'
import { normalizeForSearch } from '#/lib/utils'
import { useTranslation } from 'react-i18next'

/** The server finds nothing for less, so the palette does not ask it. */
const MIN_SEARCH_LENGTH = 2
const SEARCH_DEBOUNCE_MS = 200
const RESULTS_PER_KIND = 5

type PaletteEntry = {
  label: string
  to: LinkProps['to']
  icon: LucideIcon
  permission?: Permission
}

const kindIcons: Record<SearchResultKind, LucideIcon> = {
  device: Server,
  location: LandPlot,
  building: Building2,
  floor: Layers,
  room: Layers,
  deviceModel: Boxes,
  manufacturer: Factory,
  vlan: Waypoints,
  subnet: Network,
  tag: Tag,
}

function useGroups(): { heading: string; entries: PaletteEntry[] }[] {
  const { t } = useTranslation('nav')

  return [
    {
      heading: t('palette.goTo'),
      entries: [
        { label: t('map'), to: '/', icon: MapIcon },
        { label: t('locations'), to: '/locations', icon: LandPlot },
        { label: t('buildings'), to: '/buildings', icon: Building2 },
        {
          label: t('manufacturers'),
          to: '/devices/manufacturers',
          icon: Factory,
        },
        { label: t('deviceModels'), to: '/devices/models', icon: Boxes },
        { label: t('devices'), to: '/devices', icon: Server },
        { label: t('subnets'), to: '/network/subnets', icon: Network },
        { label: t('vlans'), to: '/network/vlans', icon: Waypoints },
        { label: t('scan'), to: '/scan', icon: ScanQrCode },
        {
          label: t('history'),
          to: '/history',
          icon: History,
          permission: 'users:manage',
        },
        { label: t('account'), to: '/auth/account', icon: User },
        {
          label: t('users'),
          to: '/admin/users',
          icon: Users,
          permission: 'users:manage',
        },
        {
          label: t('security'),
          to: '/admin/security',
          icon: ShieldCheck,
          permission: 'users:manage',
        },
      ],
    },
    {
      heading: t('palette.create'),
      entries: [
        {
          label: t('palette.newLocation'),
          to: '/locations/new',
          icon: Plus,
          permission: 'records:write',
        },
        {
          label: t('palette.newBuilding'),
          to: '/buildings/new',
          icon: Plus,
          permission: 'records:write',
        },
        {
          label: t('palette.newManufacturer'),
          to: '/devices/manufacturers/new',
          icon: Plus,
          permission: 'records:write',
        },
        {
          label: t('palette.newDeviceModel'),
          to: '/devices/models/new',
          icon: Plus,
          permission: 'records:write',
        },
        {
          label: t('palette.newDevice'),
          to: '/devices/new',
          icon: Plus,
          permission: 'records:write',
        },
        {
          label: t('palette.newSubnet'),
          to: '/network/subnets/new',
          icon: Plus,
          permission: 'records:write',
        },
        {
          label: t('palette.newVlan'),
          to: '/network/vlans/new',
          icon: Plus,
          permission: 'records:write',
        },
        {
          label: t('palette.newUser'),
          to: '/admin/users/new',
          icon: Plus,
          permission: 'users:manage',
        },
      ],
    },
  ]
}

/**
 * Opens a search result where it lives: a placed device on its floor with its
 * card open, anything else on its own page. A retired device has left the
 * floor plan, so it opens on its page too.
 */
function useOpenResult() {
  const navigate = useNavigate()

  return (result: SearchResult) => {
    const id = result.id

    switch (result.kind) {
      case 'device': {
        const retired =
          result.status === 'decommissioned' || result.status === 'archived'
        if (result.floor && !retired) {
          return navigate({
            to: '/floors/$floorId',
            params: { floorId: result.floor.id },
            search: { show: id },
          })
        }
        return navigate({ to: '/devices/$deviceId', params: { deviceId: id } })
      }
      case 'location':
        return navigate({
          to: '/locations/$locationId',
          params: { locationId: id },
        })
      case 'building':
        return navigate({
          to: '/buildings/$buildingId',
          params: { buildingId: id },
        })
      case 'floor':
        return navigate({ to: '/floors/$floorId', params: { floorId: id } })
      case 'room':
        return navigate({ to: '/rooms/$roomId', params: { roomId: id } })
      case 'deviceModel':
        return navigate({
          to: '/devices/models/$modelId',
          params: { modelId: id },
        })
      case 'manufacturer':
        return navigate({
          to: '/devices/manufacturers/$manufacturerId',
          params: { manufacturerId: id },
        })
      case 'vlan':
        return navigate({
          to: '/network/vlans/$vlanId',
          params: { vlanId: id },
        })
      case 'subnet':
        return navigate({
          to: '/network/subnets/$subnetId',
          params: { subnetId: id },
        })
      case 'tag':
        if (result.tagKind === 'device_model') {
          return navigate({ to: '/devices/models', search: { tagId: [id] } })
        }
        if (result.tagKind === 'manufacturer') {
          return navigate({
            to: '/devices/manufacturers',
            search: { tagId: [id] },
          })
        }
        return navigate({ to: '/devices', search: { tagId: [id] } })
    }
  }
}

function ResultIcon({ result }: { result: SearchResult }) {
  const { t } = useTranslation('nav')
  const label = t(`palette.kinds.${result.kind}`)

  if (result.kind === 'device' || result.kind === 'deviceModel') {
    if (result.icon && result.color) {
      return (
        <DeviceTypeIcon
          type={{ name: label, icon: result.icon, color: result.color }}
        />
      )
    }
  }

  if (result.kind === 'room') {
    return (
      <RoomTypeIcon
        type={
          result.icon ? { code: '', name: label, icon: result.icon } : undefined
        }
      />
    )
  }

  if (result.kind === 'tag' && result.color) {
    return (
      <span className="flex size-4 items-center justify-center">
        <TagDot color={result.color as TagColor} />
      </span>
    )
  }

  const Icon = kindIcons[result.kind]
  return <Icon className="text-muted-foreground" />
}

function ResultItem({
  result,
  onSelect,
}: {
  result: SearchResult
  onSelect: () => void
}) {
  const { t } = useTranslation('nav')
  const place = [result.building, result.floor, result.room]
    .filter((part) => part !== undefined)
    .filter((part) => part.id !== result.id)
    .map((part) => part.name)
    .join(' › ')
  const shown = [result.title, result.code, result.detail]
  const matchedElsewhere =
    result.matchedField === 'contains' ||
    !shown.some(
      (text) =>
        text !== undefined &&
        normalizeForSearch(text) === normalizeForSearch(result.matchedValue),
    )
  const retired =
    result.status === 'decommissioned' || result.status === 'archived'

  return (
    <CommandItem value={`${result.kind}:${result.id}`} onSelect={onSelect}>
      <ResultIcon result={result} />
      <div className="flex min-w-0 flex-1 flex-col">
        <span className="flex min-w-0 items-center gap-2">
          <span className="truncate">{result.title}</span>
          {result.code && (
            <span className="shrink-0 font-mono text-xs text-muted-foreground">
              {result.code}
            </span>
          )}
        </span>
        {(result.detail || place || matchedElsewhere) && (
          <span className="truncate text-xs text-muted-foreground">
            {[
              result.detail,
              place,
              matchedElsewhere &&
                `${t(`palette.fields.${result.matchedField}`)}: ${result.matchedValue}`,
            ]
              .filter(Boolean)
              .join(' · ')}
          </span>
        )}
      </div>
      {retired && result.status && (
        <LifecycleBadge status={result.status} className="shrink-0" />
      )}
    </CommandItem>
  )
}

export function CommandPalette({
  open,
  onOpenChange,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
}) {
  React.useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (event.key.toLowerCase() === 'k' && (event.metaKey || event.ctrlKey)) {
        event.preventDefault()
        onOpenChange(!open)
      }
    }

    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [open, onOpenChange])

  const { t } = useTranslation('nav')
  const groups = useGroups()
  const navigate = useNavigate()
  const openResult = useOpenResult()
  const permitted: Record<Permission, boolean> = {
    'records:read': useCan('records:read'),
    'records:write': useCan('records:write'),
    'users:manage': useCan('users:manage'),
  }

  const [query, setQuery] = React.useState('')
  const [includeRetired, setIncludeRetired] = React.useState(false)
  const trimmedQuery = query.trim()
  const searchTerm = useDebounced(trimmedQuery, SEARCH_DEBOUNCE_MS)
  const searching = searchTerm.length >= MIN_SEARCH_LENGTH

  const { data, isFetching } = useSearch(
    {
      q: searchTerm,
      limit: RESULTS_PER_KIND,
      status: includeRetired ? ALL_LIFECYCLE_STATUSES : undefined,
    },
    {
      query: {
        enabled: open && searching && permitted['records:read'],
        placeholderData: keepPreviousData,
      },
    },
  )
  const results =
    searching && data?.status === 200 ? data.data : ([] as SearchResult[])

  // Groups follow the server's order, so the kind with the best match leads.
  const resultGroups = results.reduce<Map<SearchResultKind, SearchResult[]>>(
    (byKind, result) =>
      byKind.set(result.kind, [...(byKind.get(result.kind) ?? []), result]),
    new Map(),
  )

  const lowercaseQuery = normalizeForSearch(trimmedQuery)
  const entryGroups = groups.map((group) => ({
    ...group,
    entries: group.entries.filter(
      (entry) =>
        (!entry.permission || permitted[entry.permission]) &&
        normalizeForSearch(entry.label).includes(lowercaseQuery),
    ),
  }))

  function close() {
    onOpenChange(false)
    setQuery('')
  }

  return (
    <CommandDialog
      open={open}
      onOpenChange={(next) => {
        onOpenChange(next)
        if (!next) setQuery('')
      }}
    >
      <Command shouldFilter={false}>
        <CommandInput
          placeholder={t('palette.placeholder')}
          value={query}
          onValueChange={setQuery}
        />
        <div className="flex items-center gap-2 px-3 pt-2 pb-1 text-xs text-muted-foreground">
          <Checkbox
            id="palette-include-retired"
            checked={includeRetired}
            onCheckedChange={(checked) => setIncludeRetired(checked)}
          />
          <Label
            htmlFor="palette-include-retired"
            className="text-xs font-normal text-muted-foreground"
          >
            {t('palette.includeRetired')}
          </Label>
          {isFetching && (
            <LoaderCircle className="ml-auto size-3.5 animate-spin" />
          )}
        </div>
        <CommandList>
          <CommandEmpty>
            {searching && isFetching
              ? t('palette.searching')
              : t('palette.empty')}
          </CommandEmpty>
          {[...resultGroups].map(([kind, items]) => (
            <CommandGroup key={kind} heading={t(`palette.groups.${kind}`)}>
              {items.map((result) => (
                <ResultItem
                  key={result.id}
                  result={result}
                  onSelect={() => {
                    close()
                    void openResult(result)
                  }}
                />
              ))}
            </CommandGroup>
          ))}
          {entryGroups.map(
            (group) =>
              group.entries.length > 0 && (
                <CommandGroup key={group.heading} heading={group.heading}>
                  {group.entries.map((entry) => (
                    <CommandItem
                      key={entry.to}
                      value={`entry:${entry.to}`}
                      onSelect={() => {
                        close()
                        void navigate({ to: entry.to })
                      }}
                    >
                      <entry.icon />
                      {entry.label}
                    </CommandItem>
                  ))}
                </CommandGroup>
              ),
          )}
        </CommandList>
      </Command>
    </CommandDialog>
  )
}
