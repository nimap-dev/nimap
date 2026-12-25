import { useRouter } from '@tanstack/react-router'

/**
 * Returns to the page before this one once its work is done. `fallback` is for
 * a page opened straight from its address, which has nothing before it.
 */
export function useGoBack() {
  const { history } = useRouter()

  return (fallback: () => void) => {
    if (history.canGoBack()) {
      // The form can be done submitting before the browser gets there, and a
      // saved form must not ask about unsaved changes.
      history.back({ ignoreBlocker: true })
    } else {
      fallback()
    }
  }
}
