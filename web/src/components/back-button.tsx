import { Button } from '#/components/ui/button'
import { useRouter } from '@tanstack/react-router'
import type { ComponentProps, ReactElement } from 'react'

/**
 * Goes to the page the user came from. `fallback` is the `<Link>` followed
 * when there is none, or when it is opened in a new tab.
 */
export function BackButton({
  fallback,
  ...props
}: Omit<
  ComponentProps<typeof Button>,
  'render' | 'nativeButton' | 'onClick'
> & {
  fallback: ReactElement
}) {
  const { history } = useRouter()

  return (
    <Button
      {...props}
      render={fallback}
      nativeButton={false}
      onClick={(event) => {
        if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey)
          return
        if (!history.canGoBack()) return

        event.preventDefault()
        history.back()
      }}
    />
  )
}
