import { Button } from '#/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from '#/components/ui/dropdown-menu'
import { useNavigate, useSearch } from '@tanstack/react-router'
import { Layers } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import * as zod from 'zod'

export const MAP_LAYERS = ['buildings', 'locations'] as const
export type MapLayer = (typeof MAP_LAYERS)[number]

/** The map's layers switched off, kept in the address like the floor's. */
export const mapViewSearchSchema = zod.object({
  hide: zod.array(zod.enum(MAP_LAYERS)).min(1).optional().catch(undefined),
})

export function useMapLayers() {
  const search = useSearch({ from: '/_authenticated/_map' })
  const navigate = useNavigate()
  const hidden = search.hide ?? []

  return {
    isShown: (layer: MapLayer) => !hidden.includes(layer),
    setShown: (layer: MapLayer, shown: boolean) => {
      const next = shown
        ? hidden.filter((other) => other !== layer)
        : [...hidden, layer]
      void navigate({
        to: '.',
        search: (previous) => ({
          ...previous,
          hide: next.length > 0 ? next : undefined,
        }),
        replace: true,
      })
    },
  }
}

/** Switches the map's buildings and location areas on and off. */
export function MapLayersMenu() {
  const { t } = useTranslation('map')
  const { isShown, setShown } = useMapLayers()
  const hiddenCount = MAP_LAYERS.filter((layer) => !isShown(layer)).length

  return (
    <div className="absolute bottom-10 left-2.5 z-10">
      <DropdownMenu>
        <DropdownMenuTrigger
          render={
            <Button
              variant="outline"
              size="sm"
              className="bg-background shadow-sm dark:bg-background"
            />
          }
        >
          <Layers />
          {t('layers.label')}
          {hiddenCount > 0 && (
            <span className="text-muted-foreground tabular-nums">
              {`${MAP_LAYERS.length - hiddenCount}/${MAP_LAYERS.length}`}
            </span>
          )}
        </DropdownMenuTrigger>
        <DropdownMenuContent
          side="top"
          align="start"
          className="w-auto min-w-44"
        >
          <DropdownMenuGroup>
            <DropdownMenuLabel>{t('layers.label')}</DropdownMenuLabel>
            {MAP_LAYERS.map((layer) => (
              <DropdownMenuCheckboxItem
                key={layer}
                checked={isShown(layer)}
                onCheckedChange={(checked) => setShown(layer, checked)}
              >
                {t(`layers.${layer}`)}
              </DropdownMenuCheckboxItem>
            ))}
          </DropdownMenuGroup>
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  )
}
