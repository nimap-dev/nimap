import type { ReactElement } from 'react'
import { useEffect, useRef } from 'react'
import { useBlocker } from '@tanstack/react-router'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '#/components/ui/alert-dialog'
import { BackButton } from '#/components/back-button'
import { Button } from '#/components/ui/button'
import { useTranslation } from 'react-i18next'
import { holdUpdate } from '#/lib/pwa'

/**
 * The submit-and-cancel pair every write form ends with. It takes the flags
 * rather than the form itself, so the call site keeps its own `form.Subscribe`
 * and this stays usable from any of them. While `dirty`, leaving the page by
 * cancel, a link or the browser asks first.
 */
export function FormActions({
  formId,
  submit,
  submitting,
  isSubmitting,
  disabled = false,
  dirty = false,
  cancel,
}: {
  /** The `<form id>` this submits, since the buttons sit outside it. */
  formId: string
  submit: string
  /** Shown in place of `submit` while the request is in flight. */
  submitting: string
  isSubmitting: boolean
  /** Anything beyond being mid-submit that should block the save. */
  disabled?: boolean
  /** Whether anything was changed that leaving would throw away. */
  dirty?: boolean
  /**
   * A `<Link>` to where abandoning the form lands when there is no page to
   * return to, or what closes the dialog the form is in.
   */
  cancel: ReactElement | (() => void)
}) {
  const { t } = useTranslation()
  // Read when a navigation starts, which is after the save that caused it has
  // set isSubmitting, so a successful save is never held up.
  const guardRef = useRef(false)
  guardRef.current = dirty && !isSubmitting

  useEffect(() => (dirty ? holdUpdate() : undefined), [dirty])

  const blocker = useBlocker({
    shouldBlockFn: () => guardRef.current,
    enableBeforeUnload: () => guardRef.current,
    withResolver: true,
  })

  return (
    <div className="sticky -bottom-3 -mx-3 -mb-3 mt-auto border-t bg-(--panel-bg,var(--color-background)) px-3 py-2">
      <div className="mx-auto flex w-full max-w-4xl items-center gap-2">
        <Button type="submit" form={formId} disabled={disabled || isSubmitting}>
          {isSubmitting ? submitting : submit}
        </Button>
        {typeof cancel === 'function' ? (
          <Button type="button" variant="ghost" onClick={cancel}>
            {t('actions.cancel')}
          </Button>
        ) : (
          <BackButton variant="ghost" fallback={cancel}>
            {t('actions.cancel')}
          </BackButton>
        )}
      </div>
      <AlertDialog
        open={blocker.status === 'blocked'}
        onOpenChange={(open) => {
          if (!open && blocker.status === 'blocked') blocker.reset()
        }}
      >
        <AlertDialogContent size="sm">
          <AlertDialogHeader>
            <AlertDialogTitle>{t('unsaved.title')}</AlertDialogTitle>
            <AlertDialogDescription>
              {t('unsaved.description')}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel variant="outline">
              {t('unsaved.stay')}
            </AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              onClick={() => blocker.proceed?.()}
            >
              {t('unsaved.leave')}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}
