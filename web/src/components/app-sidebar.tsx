import * as React from 'react'
import {
  Boxes,
  Building2,
  ChevronRight,
  Command,
  Factory,
  LandPlot,
  Map,
  Network,
  Router,
  ScanQrCode,
  Search,
  Server,
  Tag,
  Warehouse,
  Waypoints,
} from 'lucide-react'

import { CommandPalette } from '@/components/command-palette'
import { NavUser } from '@/components/nav-user'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupContent,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  useSidebar,
} from '@/components/ui/sidebar'
import { cn } from '@/lib/utils'
import { Link, useLocation } from '@tanstack/react-router'
import { useTranslation } from 'react-i18next'

// Titles are keys in the nav namespace.
const navMain = [
  {
    title: 'map',
    to: '/',
    icon: Map,
  },
  {
    title: 'locations',
    to: '/locations',
    icon: LandPlot,
  },
  {
    title: 'buildings',
    to: '/buildings',
    icon: Building2,
  },
  {
    title: 'devices',
    to: '/devices',
    icon: Router,
    children: [
      {
        title: 'devices',
        to: '/devices',
        icon: Server,
      },
      {
        title: 'deviceModels',
        to: '/devices/models',
        icon: Boxes,
      },
      {
        title: 'manufacturers',
        to: '/devices/manufacturers',
        icon: Factory,
      },
      {
        title: 'tags',
        to: '/devices/tags',
        icon: Tag,
      },
      {
        title: 'logicalLocations',
        to: '/devices/logical-locations',
        icon: Warehouse,
      },
    ],
  },
  {
    title: 'network',
    to: '/network',
    icon: Network,
    children: [
      {
        title: 'subnets',
        to: '/network/subnets',
        icon: Network,
      },
      {
        title: 'vlans',
        to: '/network/vlans',
        icon: Waypoints,
      },
    ],
  },
  {
    title: 'scan',
    to: '/scan',
    icon: ScanQrCode,
  },
] as const

/**
 * Whether the page at `pathname` belongs under the nav entry `to`. Floors and
 * rooms belong to buildings, and an entry with a longer match elsewhere in
 * `others` gives way to it, so models are not also the device list.
 */
function isUnder(pathname: string, to: string, others: readonly string[]) {
  const sections: Record<string, string[]> = {
    '/buildings': ['/floors', '/rooms'],
  }
  const matches = (prefix: string) =>
    pathname === prefix || pathname.startsWith(`${prefix}/`)

  if (to === '/') return pathname === '/'
  if (
    others.some(
      (other) =>
        other.length > to.length && other.startsWith(to) && matches(other),
    )
  )
    return false
  return matches(to) || (sections[to] ?? []).some(matches)
}

// A rail down the left on desktop, a bottom bar on mobile: same items, and the
// logo drops out where the bar has no room for it.
export function AppSidebarNav() {
  const { isMobile } = useSidebar()
  const { t } = useTranslation('nav')
  const [commandPaletteOpen, setCommandPaletteOpen] = React.useState(false)
  const pathname = useLocation({ select: (location) => location.pathname })

  return (
    <Sidebar
      collapsible="none"
      className="order-last h-16 w-full shrink-0 flex-row items-center justify-around border-t md:order-0 md:h-svh md:w-[calc(var(--sidebar-width-icon)+1px)]! md:flex-col md:items-stretch md:justify-start md:border-t-0 md:border-r"
    >
      <SidebarHeader className="hidden md:flex">
        <SidebarMenu>
          <SidebarMenuItem>
            <SidebarMenuButton
              size="lg"
              className="md:h-8 md:p-0"
              tooltip={{
                children: `${t('commandPalette')} ⌘K`,
                hidden: false,
              }}
              onClick={() => setCommandPaletteOpen(true)}
            >
              <div className="flex aspect-square size-8 items-center justify-center rounded-lg bg-sidebar-primary text-sidebar-primary-foreground">
                <Command className="size-4" />
              </div>
              <div className="grid flex-1 text-left text-sm leading-tight">
                <span className="truncate font-medium">NIMAP</span>
              </div>
            </SidebarMenuButton>
          </SidebarMenuItem>
        </SidebarMenu>
      </SidebarHeader>
      <CommandPalette
        open={commandPaletteOpen}
        onOpenChange={setCommandPaletteOpen}
      />
      <SidebarContent className="flex-none md:flex-1">
        <SidebarGroup className="p-0 md:p-2">
          <SidebarGroupContent className="px-1.5 md:px-0">
            <SidebarMenu className="flex-row gap-1 md:flex-col md:gap-0">
              <SidebarMenuItem className="md:hidden">
                <SidebarMenuButton
                  className="size-11 justify-center p-0 [&_svg]:size-6"
                  onClick={() => setCommandPaletteOpen(true)}
                >
                  <Search />
                  <span className="sr-only">{t('palette.search')}</span>
                </SidebarMenuButton>
              </SidebarMenuItem>
              {navMain.map((item) => (
                <SidebarMenuItem key={item.to}>
                  {'children' in item ? (
                    <DropdownMenu>
                      <DropdownMenuTrigger
                        openOnHover
                        delay={50}
                        closeDelay={150}
                        render={
                          <SidebarMenuButton
                            isActive={isUnder(pathname, item.to, [])}
                            className="size-11 justify-center p-0 max-md:[&_svg]:size-6 data-popup-open:bg-sidebar-accent data-popup-open:text-sidebar-accent-foreground md:h-8 md:w-full md:justify-start md:px-2"
                          />
                        }
                      >
                        <item.icon />
                        <span className="sr-only md:not-sr-only">
                          {t(item.title)}
                        </span>
                        <ChevronRight className="ml-auto hidden md:block" />
                      </DropdownMenuTrigger>
                      <DropdownMenuContent
                        className="min-w-48"
                        side={isMobile ? 'top' : 'right'}
                        align={isMobile ? 'center' : 'start'}
                        sideOffset={8}
                      >
                        <DropdownMenuGroup>
                          <DropdownMenuLabel>{t(item.title)}</DropdownMenuLabel>
                          {item.children.map((child) => (
                            <DropdownMenuItem
                              key={child.to}
                              render={<Link to={child.to} />}
                              className={cn(
                                isUnder(
                                  pathname,
                                  child.to,
                                  item.children.map((other) => other.to),
                                ) && 'bg-accent font-medium',
                              )}
                            >
                              <child.icon />
                              {t(child.title)}
                            </DropdownMenuItem>
                          ))}
                        </DropdownMenuGroup>
                      </DropdownMenuContent>
                    </DropdownMenu>
                  ) : (
                    <SidebarMenuButton
                      isActive={isUnder(pathname, item.to, [])}
                      tooltip={{
                        children: t(item.title),
                        hidden: false,
                      }}
                      className="size-11 justify-center p-0 max-md:[&_svg]:size-6 md:h-8 md:w-full md:justify-start md:px-2"
                      render={<Link to={item.to} />}
                    >
                      <item.icon />
                      <span className="sr-only md:not-sr-only">
                        {t(item.title)}
                      </span>
                    </SidebarMenuButton>
                  )}
                </SidebarMenuItem>
              ))}
            </SidebarMenu>
          </SidebarGroupContent>
        </SidebarGroup>
      </SidebarContent>
      <SidebarFooter>
        <NavUser />
      </SidebarFooter>
    </Sidebar>
  )
}

export function MapPanel({
  open,
  wide = false,
  onClose,
  children,
}: {
  open: boolean
  /** Room for a table rather than a single record. */
  wide?: boolean
  onClose: () => void
  children: React.ReactNode
}) {
  return (
    <>
      {open && (
        <div
          className="fixed inset-x-0 top-0 bottom-16 z-10 bg-black/40 md:hidden"
          onClick={onClose}
        />
      )}
      <div
        data-state={open ? 'expanded' : 'collapsed'}
        inert={!open}
        className={cn(
          wide
            ? '[--map-panel-width:min(36rem,95vw)] md:[--map-panel-width:min(36rem,50vw)]'
            : '[--map-panel-width:min(20rem,85vw)] md:[--map-panel-width:var(--sidebar-width)]',
          '[--panel-bg:var(--color-sidebar)]',
          'fixed top-0 right-0 bottom-16 z-20 shrink-0 overflow-hidden bg-sidebar text-sidebar-foreground shadow-lg transition-[width] duration-200 ease-linear',
          'md:static md:h-svh md:border-l md:shadow-none',
          open ? 'w-(--map-panel-width)' : 'w-0',
        )}
      >
        <div className="flex h-full w-(--map-panel-width) flex-col">
          {children}
        </div>
      </div>
    </>
  )
}
