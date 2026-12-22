import * as React from 'react'
import {
  Boxes,
  Building2,
  ChevronRight,
  Command,
  Ellipsis,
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
import { NavUser, UserMenuItems } from '@/components/nav-user'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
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
} from '@/components/ui/sidebar'
import { useAuth } from '#/lib/auth'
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

type NavEntry = (typeof navMain)[number]
type NavGroup = Extract<NavEntry, { children: unknown }>
type NavLink = Exclude<NavEntry, NavGroup> | NavGroup['children'][number]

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

/** A rail down the left on desktop, a bottom bar on mobile. */
export function AppSidebarNav() {
  const { t } = useTranslation('nav')
  const [commandPaletteOpen, setCommandPaletteOpen] = React.useState(false)
  const pathname = useLocation({ select: (location) => location.pathname })

  return (
    <>
      <Sidebar
        collapsible="none"
        className="hidden h-svh w-[calc(var(--sidebar-width-icon)+1px)]! shrink-0 border-r md:flex"
      >
        <SidebarHeader>
          <SidebarMenu>
            <SidebarMenuItem>
              <SidebarMenuButton
                size="lg"
                className="h-8 p-0"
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
        <SidebarContent>
          <SidebarGroup>
            <SidebarGroupContent>
              <SidebarMenu>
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
                              className="data-popup-open:bg-sidebar-accent data-popup-open:text-sidebar-accent-foreground"
                            />
                          }
                        >
                          <item.icon />
                          <span>{t(item.title)}</span>
                          <ChevronRight className="ml-auto" />
                        </DropdownMenuTrigger>
                        <DropdownMenuContent
                          className="min-w-48"
                          side="right"
                          align="start"
                          sideOffset={8}
                        >
                          <DropdownMenuGroup>
                            <DropdownMenuLabel>
                              {t(item.title)}
                            </DropdownMenuLabel>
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
                        render={<Link to={item.to} />}
                      >
                        <item.icon />
                        <span>{t(item.title)}</span>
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
      <MobileNav onSearch={() => setCommandPaletteOpen(true)} />
      <CommandPalette
        open={commandPaletteOpen}
        onOpenChange={setCommandPaletteOpen}
      />
    </>
  )
}

const mobileTab =
  'flex h-full min-w-0 flex-1 flex-col items-center justify-center gap-1 text-[0.6875rem] font-medium text-muted-foreground outline-none focus-visible:ring-2 focus-visible:ring-sidebar-ring focus-visible:ring-inset data-active:text-sidebar-accent-foreground data-popup-open:text-sidebar-accent-foreground [&_svg]:size-6'

const mobileMenu = 'min-w-56 **:data-[slot=dropdown-menu-item]:min-h-11'

const mobileMore = [[navMain[1], navMain[2]], navMain[4].children] as const

function MobileNav({ onSearch }: { onSearch: () => void }) {
  const { t } = useTranslation('nav')
  const { user } = useAuth()
  const pathname = useLocation({ select: (location) => location.pathname })
  const moreActive = [
    '/locations',
    '/buildings',
    '/network',
    '/auth/account',
    '/admin',
    '/history',
  ].some((to) => isUnder(pathname, to, []))

  const tab = (item: NavLink) => (
    <Link
      to={item.to}
      className={mobileTab}
      data-active={isUnder(pathname, item.to, []) || undefined}
    >
      <item.icon />
      {t(item.title)}
    </Link>
  )

  return (
    <nav className="order-last flex h-16 w-full shrink-0 border-t bg-sidebar px-1 md:hidden">
      {tab(navMain[0])}
      <DropdownMenu>
        <DropdownMenuTrigger
          className={mobileTab}
          data-active={isUnder(pathname, '/devices', []) || undefined}
        >
          <Router />
          {t('devices')}
        </DropdownMenuTrigger>
        <DropdownMenuContent className={mobileMenu} side="top" sideOffset={8}>
          <MobileMenuLinks items={navMain[3].children} />
        </DropdownMenuContent>
      </DropdownMenu>
      {tab(navMain[5])}
      <button type="button" className={mobileTab} onClick={onSearch}>
        <Search />
        {t('palette.search')}
      </button>
      <DropdownMenu>
        <DropdownMenuTrigger
          className={mobileTab}
          data-active={moreActive || undefined}
        >
          <Ellipsis />
          {t('more')}
        </DropdownMenuTrigger>
        <DropdownMenuContent
          className={mobileMenu}
          side="top"
          align="end"
          sideOffset={8}
        >
          {mobileMore.map((items) => (
            <React.Fragment key={items[0].to}>
              <MobileMenuLinks items={items} />
              <DropdownMenuSeparator />
            </React.Fragment>
          ))}
          <DropdownMenuGroup>
            <DropdownMenuLabel className="truncate">
              {user?.username}
            </DropdownMenuLabel>
          </DropdownMenuGroup>
          <UserMenuItems />
        </DropdownMenuContent>
      </DropdownMenu>
    </nav>
  )
}

function MobileMenuLinks({ items }: { items: readonly NavLink[] }) {
  const { t } = useTranslation('nav')
  const pathname = useLocation({ select: (location) => location.pathname })

  return (
    <DropdownMenuGroup>
      {items.map((item) => (
        <DropdownMenuItem
          key={item.to}
          render={<Link to={item.to} />}
          className={cn(
            isUnder(
              pathname,
              item.to,
              items.map((other) => other.to),
            ) && 'bg-accent font-medium',
          )}
        >
          <item.icon />
          {t(item.title)}
        </DropdownMenuItem>
      ))}
    </DropdownMenuGroup>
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
