import {
  getListDeviceModelsQueryKey,
  useCreateDeviceModel,
} from '#/api/device-models/device-models'
import {
  getListManufacturersQueryKey,
  useCreateManufacturer,
} from '#/api/manufacturers/manufacturers'
import type { DeviceModelResponse } from '#/api/model'
import { DeviceModelForm } from '#/components/device-model-form'
import { FieldIdPrefix } from '#/components/form/field-id'
import { Button } from '#/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from '#/components/ui/dialog'
import { Input } from '#/components/ui/input'
import { toast } from '#/components/ui/toast'
import {
  deviceModelToRequest,
  emptyDeviceModelValues,
  formatModelFullName,
} from '#/lib/device-models'
import type { DeviceModelFormValues } from '#/lib/device-models'
import { useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'

/**
 * Saves a new device model and refreshes the lists it shows up in. Returns the
 * model, or undefined after saying why it was not created.
 */
export function useSubmitNewDeviceModel() {
  const { t } = useTranslation(['deviceModels', 'common'])
  const createDeviceModel = useCreateDeviceModel()
  const queryClient = useQueryClient()

  return async (
    values: DeviceModelFormValues,
  ): Promise<DeviceModelResponse | undefined> => {
    try {
      const res = await createDeviceModel.mutateAsync({
        data: { ...deviceModelToRequest(values), status: values.status },
      })

      if (res.status !== 201) {
        toast.add({
          type: 'error',
          title: t('new.couldNotCreate'),
          description: res.data.detail ?? t('new.notCreated'),
        })
        return undefined
      }

      await queryClient.invalidateQueries({
        queryKey: getListDeviceModelsQueryKey(),
      })
      toast.add({
        type: 'success',
        description: t('new.created', { name: formatModelFullName(res.data) }),
      })
      return res.data
    } catch {
      toast.add({
        type: 'error',
        title: t('new.couldNotCreate'),
        description: t('common:errors.requestFailed'),
      })
      return undefined
    }
  }
}

/**
 * The device model form over a half-filled device, so adding the model it
 * needs does not throw the rest away. Render it outside the device's `<form>`:
 * React passes a submit on to the forms around the dialog in the tree.
 */
export function NewDeviceModelDialog({
  open,
  onOpenChange,
  suggested,
  onCreated,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  /** What to start the form with, such as what a photo of the label says. */
  suggested?: Partial<DeviceModelFormValues>
  onCreated: (model: DeviceModelResponse) => void
}) {
  const { t } = useTranslation('deviceModels')
  const createDeviceModel = useSubmitNewDeviceModel()

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="flex max-h-[calc(100dvh-2rem)] flex-col overflow-y-auto p-3 [--panel-bg:var(--popover)] sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle>{t('new.title')}</DialogTitle>
        </DialogHeader>
        <FieldIdPrefix value="new-model-">
          <DeviceModelForm
            formId="new-device-model-dialog-form"
            defaultValues={{ ...emptyDeviceModelValues, ...suggested }}
            withStatus
            submit={t('new.submit')}
            submitting={t('new.submitting')}
            cancel={() => onOpenChange(false)}
            newManufacturer={(pick) => <NewManufacturer onCreated={pick} />}
            onSubmit={async (values) => {
              const model = await createDeviceModel(values)
              if (!model) return

              onCreated(model)
              onOpenChange(false)
            }}
          />
        </FieldIdPrefix>
      </DialogContent>
    </Dialog>
  )
}

/** A manufacturer by name alone; its page takes the rest later. */
function NewManufacturer({
  onCreated,
}: {
  onCreated: (manufacturerId: string) => void
}) {
  const { t } = useTranslation(['manufacturers', 'deviceModels', 'common'])
  const createManufacturer = useCreateManufacturer()
  const queryClient = useQueryClient()
  const [adding, setAdding] = useState(false)
  const [name, setName] = useState('')

  async function create() {
    if (!name.trim() || createManufacturer.isPending) return

    try {
      const res = await createManufacturer.mutateAsync({
        data: { name: name.trim(), tagIds: [] },
      })

      if (res.status !== 201) {
        toast.add({
          type: 'error',
          title: t('new.couldNotCreate'),
          description: res.data.detail ?? t('new.notCreated'),
        })
        return
      }

      await queryClient.invalidateQueries({
        queryKey: getListManufacturersQueryKey(),
      })
      onCreated(res.data.id)
      setAdding(false)
      setName('')
    } catch {
      toast.add({
        type: 'error',
        title: t('new.couldNotCreate'),
        description: t('common:errors.requestFailed'),
      })
    }
  }

  if (!adding) {
    return (
      <button
        type="button"
        className="cursor-pointer underline underline-offset-4 hover:text-primary"
        onClick={() => setAdding(true)}
      >
        {t('deviceModels:form.addManufacturer')}
      </button>
    )
  }

  return (
    <span className="flex gap-2">
      <Input
        autoFocus
        aria-label={t('deviceModels:form.manufacturerName')}
        placeholder={t('deviceModels:form.manufacturerName')}
        autoComplete="off"
        value={name}
        onChange={(event) => setName(event.target.value)}
        // Enter adds the manufacturer; it must not submit the model.
        onKeyDown={(event) => {
          if (event.key !== 'Enter') return
          event.preventDefault()
          void create()
        }}
      />
      <Button
        type="button"
        variant="outline"
        disabled={!name.trim() || createManufacturer.isPending}
        onClick={() => void create()}
      >
        {t('deviceModels:form.createManufacturer')}
      </Button>
    </span>
  )
}
