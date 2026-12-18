import { useMapLayers } from '#/components/map/map-layers'
import { useGetBuilding, useListBuildings } from '#/api/buildings/buildings'
import type { listBuildingsResponse } from '#/api/buildings/buildings'
import { useMemo } from 'react'
import { Layer, Source } from 'react-map-gl/maplibre'
import { useMapColors } from './colors'
import { useMatchRoute } from '@tanstack/react-router'

type Building = Extract<listBuildingsResponse, { status: 200 }>['data'][number]

function toFeature(building: Building) {
  return {
    type: 'Feature' as const,
    properties: {
      name: building.name,
      id: building.id,
      status: building.status,
      floorCount: building.floorCount,
      deviceCount: building.deviceCount,
    },
    geometry: building.footprint,
  }
}

function toFeatures(data: listBuildingsResponse) {
  if (data.status !== 200) return

  return data.data.map(toFeature)
}

export function BuildingsSource() {
  const { isShown } = useMapLayers()
  const visibility = isShown('buildings') ? 'visible' : 'none'
  const colors = useMapColors()
  const matchRoute = useMatchRoute()
  const viewed = matchRoute({ to: '/buildings/$buildingId' })
  const edited = matchRoute({ to: '/buildings/$buildingId/edit' })
  const { data: features } = useListBuildings(undefined, {
    query: {
      select: toFeatures,
    },
  })

  const selectedId = viewed ? viewed.buildingId : undefined

  // The list leaves out decommissioned and archived buildings, but the one
  // opened is drawn whatever its status.
  const { data: selected } = useGetBuilding(selectedId ?? '', {
    query: { enabled: selectedId !== undefined },
  })
  const selectedBuilding = selected?.status === 200 ? selected.data : undefined

  const hiddenId = edited ? edited.buildingId : undefined

  const data = useMemo(
    () => ({
      type: 'FeatureCollection' as const,
      features: [
        ...(features ?? []).filter(
          (feature) => feature.properties.id !== selectedBuilding?.id,
        ),
        ...(selectedBuilding ? [toFeature(selectedBuilding)] : []),
      ]
        .filter((feature) => feature.properties.id !== hiddenId)
        .map((feature) => ({
          ...feature,
          properties: {
            ...feature.properties,
            selected: feature.properties.id === selectedId,
          },
        })),
    }),
    [features, hiddenId, selectedId, selectedBuilding],
  )

  return (
    <Source type="geojson" data={data}>
      <Layer
        id="buildings"
        type="fill"
        layout={{ visibility }}
        paint={{
          'fill-color': [
            'match',
            ['get', 'status'],
            'planned',
            '#2563eb',
            'active',
            '#ff0000',
            // Decommissioned and archived ones are only drawn when opened.
            '#71717a',
          ],
          'fill-opacity': 0.4,
        }}
      />
      {/* Held back until the footprints are big enough to read a name off. */}
      <Layer
        id="buildings-label"
        type="symbol"
        minzoom={15}
        layout={{
          visibility,
          'text-field': ['get', 'name'],
          'text-font': ['Noto Sans Bold'],
          'text-size': 11,
          'text-max-width': 8,
          'text-padding': 4,
        }}
        paint={{
          'text-color': colors.label,
          'text-halo-color': colors.halo,
          'text-halo-width': 1.5,
        }}
      />
    </Source>
  )
}
