/// <reference types="vite/client" />

interface RintoRuntimeConfig {
  readonly apiBaseUrl?: string
  readonly apiToken?: string
  readonly socketUrl?: string
  readonly resourceLinkAllowedHosts?: readonly string[]
}

var __RINTO_CONFIG__: RintoRuntimeConfig | undefined
