/** The login page. */
export default {
  login: {
    title: 'Log in to NIMAP',
    username: 'Username',
    password: 'Password',
    submit: 'Log in',
    invalid: 'Invalid username or password',
    success: 'Logged in successfully',
    or: 'or',
    sso: 'Log in with {{name}}',
    ssoErrors: {
      oidc: 'Single sign-on failed. Please try again.',
      oidc_no_account:
        'Your account is not allowed to sign in to NIMAP. Ask an administrator for access.',
    },
  },
}
