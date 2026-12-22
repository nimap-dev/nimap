import { createFileRoute, redirect, useRouter } from '@tanstack/react-router'
import { useForm } from '@tanstack/react-form'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { LoginBody } from '#/api/endpoints/auth/auth.zod'
import { toast } from '#/components/ui/toast'
import { getListAuthProvidersQueryOptions, useLogin } from '#/api/auth/auth'
import { currentUserQueryOptions } from '#/lib/auth'
import { LoginFloorPlan } from '#/components/login-floor-plan'
import { TextField } from '#/components/form/text-field'
import { Button } from '#/components/ui/button'
import { FieldGroup, FieldSeparator } from '#/components/ui/field'
import { applyLanguage, browserLanguage } from '#/lib/i18n'
import { useTranslation } from 'react-i18next'

/** The ?error= codes a failed single sign-on comes back with. */
const ssoErrors = ['oidc', 'oidc_no_account'] as const
type SsoError = (typeof ssoErrors)[number]

type LoginSearch = { redirect?: string; error?: SsoError }

const authProvidersQueryOptions = getListAuthProvidersQueryOptions({
  query: { retry: false, staleTime: Infinity },
})

export const Route = createFileRoute('/auth/login')({
  validateSearch: (search: Record<string, unknown>): LoginSearch => {
    const raw = search.redirect

    const path =
      typeof raw === 'string' && raw.startsWith('/') && !raw.startsWith('//')
        ? raw
        : undefined

    const error = ssoErrors.find((code) => code === search.error)

    return {
      ...(path ? { redirect: path } : {}),
      ...(error ? { error } : {}),
    }
  },
  // Already logged in: there is nothing to show here.
  beforeLoad: async ({ context }) => {
    const response = await context.queryClient.ensureQueryData(
      currentUserQueryOptions,
    )

    if (response.status === 200) {
      throw redirect({ to: '/' })
    }
    applyLanguage(browserLanguage())
  },
  component: Login,
})

function Login() {
  const { t } = useTranslation('auth')
  const loginMutation = useLogin()
  const router = useRouter()
  const queryClient = useQueryClient()
  const search = Route.useSearch()
  const { data: providers } = useQuery(authProvidersQueryOptions)
  const sso = providers?.status === 200 ? providers.data.oidc : undefined

  const form = useForm({
    defaultValues: {
      username: '',
      password: '',
    },
    validators: {
      onSubmit: LoginBody,
    },
    onSubmit: async ({ value }) => {
      const res = await loginMutation.mutateAsync({ data: value })

      if (res.status !== 200) {
        toast.add({
          type: 'error',
          description: res.data.detail ?? t('login.invalid'),
        })
        return
      }

      queryClient.clear()
      queryClient.setQueryData(currentUserQueryOptions.queryKey, res)
      toast.add({ type: 'success', description: t('login.success') })

      router.history.replace(search.redirect ?? '/')
    },
  })
  return (
    <main className="flex min-h-dvh flex-col md:flex-row">
      <div className="relative min-h-44 flex-1 max-md:landscape:hidden">
        <LoginFloorPlan className="absolute inset-0 size-full max-md:mask-b-from-70%" />
      </div>
      <div className="flex flex-col justify-center px-6 pt-4 pb-10 max-md:landscape:pt-10 md:w-104 md:px-12 md:py-10">
        <div className="mx-auto w-full max-w-sm">
          <h1 className="mb-6 text-2xl font-semibold tracking-tight text-balance">
            {t('login.title')}
          </h1>
          {search.error && (
            <p role="alert" className="mb-4 text-sm text-destructive">
              {t(`login.ssoErrors.${search.error}`)}
            </p>
          )}
          <form
            noValidate
            onSubmit={(e) => {
              e.preventDefault()
              form.handleSubmit()
            }}
          >
            <FieldGroup>
              <form.Field
                name="username"
                children={(field) => (
                  <TextField
                    field={field}
                    label={t('login.username')}
                    autoComplete="username"
                    autoCapitalize="none"
                    spellCheck={false}
                    className="h-11"
                  />
                )}
              />
              <form.Field
                name="password"
                children={(field) => (
                  <TextField
                    field={field}
                    label={t('login.password')}
                    type="password"
                    autoComplete="current-password"
                    className="h-11"
                  />
                )}
              />
              <Button
                type="submit"
                className="h-11 w-full text-base"
                disabled={loginMutation.isPending}
              >
                {t('login.submit')}
              </Button>
              {sso && (
                <>
                  <FieldSeparator>{t('login.or')}</FieldSeparator>
                  <Button
                    variant="outline"
                    className="h-11 w-full text-base"
                    nativeButton={false}
                    render={
                      <a
                        href={`${sso.loginUrl}?next=${encodeURIComponent(search.redirect ?? '/')}`}
                      />
                    }
                  >
                    {t('login.sso', { name: sso.name })}
                  </Button>
                </>
              )}
            </FieldGroup>
          </form>
        </div>
      </div>
    </main>
  )
}
