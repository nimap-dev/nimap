import { mapViewSearchSchema } from '#/components/map/map-layers'
import { AppSidebarNav, MapPanel } from '#/components/app-sidebar'
import { WorldMap } from '#/components/map/world-map'
import { Button } from '#/components/ui/button'
import { SidebarInset } from '#/components/ui/sidebar'
import { cn } from '#/lib/utils'
import { MapProvider } from '#/lib/map'
import {
  createFileRoute,
  Outlet,
  retainSearchParams,
  useMatchRoute,
} from '@tanstack/react-router'
import { PanelRightClose, PanelRightOpen } from 'lucide-react'
import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'

export const Route = createFileRoute('/_authenticated/_map')({
  validateSearch: mapViewSearchSchema,
  search: { middlewares: [retainSearchParams(['hide'])] },
  component: RouteComponent,
})

function RouteComponent() {
  const { t } = useTranslation('map')
  const matchRoute = useMatchRoute()
  const withPanel = !matchRoute({ to: '/' })
  const wide =
    !!matchRoute({ to: '/buildings' }) || !!matchRoute({ to: '/locations' })
  const [panelOpen, setPanelOpen] = useState(true)

  // Arriving from the bare map opens the panel again, whatever the last
  // collapse left it at.
  useEffect(() => {
    if (withPanel) setPanelOpen(true)
  }, [withPanel])

  return (
    <MapProvider>
      <AppSidebarNav />

      <SidebarInset>
        <WorldMap />
        {withPanel && (
          <Button
            variant="outline"
            size="icon"
            aria-label={panelOpen ? t('panel.collapse') : t('panel.expand')}
            onClick={() => setPanelOpen((open) => !open)}
            className={cn(
              'absolute top-2.5 right-12 z-30 bg-background shadow-sm',
              panelOpen && 'max-md:hidden',
            )}
          >
            {panelOpen ? <PanelRightOpen /> : <PanelRightClose />}
          </Button>
        )}
      </SidebarInset>
      {withPanel && (
        <MapPanel
          open={panelOpen}
          wide={wide}
          onClose={() => setPanelOpen(false)}
        >
          <Outlet />
        </MapPanel>
      )}
    </MapProvider>
  )
}
