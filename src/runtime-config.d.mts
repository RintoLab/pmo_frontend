export type RuntimeConfig = {
  readonly resourceLinkAllowedHosts: readonly string[]
  readonly sketchbookOrigin?: string
  readonly apiToken: string
}
export function parseRuntimeConfig(data: unknown): RuntimeConfig
export function configFromEnv(env: Record<string, string | undefined>): RuntimeConfig
