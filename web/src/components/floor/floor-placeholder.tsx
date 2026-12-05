import { useGetFloor } from '#/api/floors/floors'
import { PanelNotFound, PanelPending } from '#/components/panel'
import { Link } from '@tanstack/react-router'
import { useTranslation } from 'react-i18next'

/**
 * For a page that adds something to a floor: the panel to show instead of the
 * form while the floor loads or when it does not exist, or null once it is
 * there, so nothing is filled in for a floor that cannot take it.
 */
export function useFloorPlaceholder(floorId: string) {
  const { t } = useTranslation('floors')
  const { data, isPending } = useGetFloor(floorId)
  const back = <Link to="/buildings" />

  if (isPending)
    return <PanelPending back={back} backLabel={t('detail.backToBuildings')} />

  if (data?.status !== 200) {
    return (
      <PanelNotFound
        description={t('detail.notFound')}
        back={back}
        backLabel={t('detail.backToBuildings')}
      />
    )
  }

  return null
}
