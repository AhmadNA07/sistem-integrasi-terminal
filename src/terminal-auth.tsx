import { Auth0Provider } from '@auth0/auth0-react'
import type { ReactNode } from 'react'

const env = (import.meta as ImportMeta & { env: Record<string, string | undefined> }).env
const domain = env.VITE_AUTH0_DOMAIN?.trim().replace(/^https:\/\//i, '').replace(/\/$/, '')
const clientId = env.VITE_AUTH0_CLIENT_ID?.trim()
const audience = env.VITE_AUTH0_AUDIENCE?.trim()
export const authConfigured = Boolean(domain && /^[a-z0-9.-]+$/i.test(domain) && clientId)
export const authReturnUrl = `${window.location.origin}${window.location.pathname}`

export function TerminalAuth({ children }: { children: ReactNode }) {
  if (!authConfigured || !domain || !clientId) return <>{children}</>
  return <Auth0Provider domain={domain} clientId={clientId}
    authorizationParams={{ redirect_uri: authReturnUrl, scope: 'openid profile email', ...(audience ? { audience } : {}) }}
    useRefreshTokens useRefreshTokensFallback
    onRedirectCallback={state => {
      const hash = typeof state?.returnHash === 'string' && /^#[a-z]+$/.test(state.returnHash) ? state.returnHash : '#beranda'
      window.history.replaceState({}, '', `${authReturnUrl}${hash}`)
      window.dispatchEvent(new Event('hashchange'))
    }}>
    {children}
  </Auth0Provider>
}
