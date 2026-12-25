import type { RoomResponse } from '#/api/model'
import {
  getGetRoomQueryKey,
  getListRoomsQueryKey,
  useGetRoom,
  useUpdateRoom,
} from '#/api/rooms/rooms'
import { Panel, PanelNotFound, PanelPending } from '#/components/panel'
import {
  RoomForm,
  roomFieldsToRequest,
  roomToValues,
} from '#/components/room-form'
import type { RoomFormValues } from '#/components/room-form'
import { toast } from '#/components/ui/toast'
import { can } from '#/lib/auth'
import { useSeedPolygon } from '#/lib/map'
import { useGoBack } from '#/lib/go-back'
import { useQueryClient } from '@tanstack/react-query'
import {
  createFileRoute,
  Link,
  redirect,
  useNavigate,
} from '@tanstack/react-router'
import { useTranslation } from 'react-i18next'

export const Route = createFileRoute(
  '/_authenticated/_floor/rooms/$roomId_/edit',
)({
  beforeLoad: ({ context, params }) => {
    if (!can(context.queryClient, 'records:write')) {
      throw redirect({
        to: '/rooms/$roomId',
        params: { roomId: params.roomId },
      })
    }
  },
  component: EditRoom,
})

function EditRoom() {
  const { t } = useTranslation('rooms')
  const { roomId } = Route.useParams()
  const { data, isPending } = useGetRoom(roomId)
  const room = data?.status === 200 ? data.data : undefined

  if (isPending) {
    return <PanelPending back={<Link to="/buildings" />} />
  }

  if (!room) {
    return (
      <PanelNotFound
        description={t('detail.notFound')}
        back={<Link to="/buildings" />}
      />
    )
  }

  return <EditRoomForm room={room} />
}

function EditRoomForm({ room }: { room: RoomResponse }) {
  const { t } = useTranslation(['rooms', 'common'])
  const updateRoom = useUpdateRoom()
  const queryClient = useQueryClient()
  const navigate = useNavigate()
  const goBack = useGoBack()

  useSeedPolygon(room.outline)

  async function handleSubmit(value: RoomFormValues) {
    try {
      const res = await updateRoom.mutateAsync({
        id: room.id,
        data: roomFieldsToRequest(value),
      })

      if (res.status !== 200) {
        toast.add({
          type: 'error',
          title: t('common:errors.couldNotSave'),
          description: res.data.detail ?? t('edit.notUpdated'),
        })
        return
      }

      await Promise.all([
        queryClient.invalidateQueries({ queryKey: getListRoomsQueryKey() }),
        queryClient.invalidateQueries({
          queryKey: getGetRoomQueryKey(room.id),
        }),
      ])
      toast.add({ type: 'success', description: t('edit.updated') })
      goBack(() =>
        navigate({
          to: '/rooms/$roomId',
          params: { roomId: room.id },
          replace: true,
        }),
      )
    } catch {
      toast.add({
        type: 'error',
        title: t('common:errors.couldNotSave'),
        description: t('common:errors.requestFailed'),
      })
    }
  }

  const backToDetail = <Link to="/rooms/$roomId" params={{ roomId: room.id }} />

  return (
    <Panel title={t('edit.title', { name: room.name })} back={backToDetail}>
      <RoomForm
        formId="edit-room-form"
        defaultValues={roomToValues(room)}
        mode="edit"
        submit={t('common:actions.saveChanges')}
        submitting={t('common:actions.saving')}
        cancel={backToDetail}
        onSubmit={handleSubmit}
      />
    </Panel>
  )
}
