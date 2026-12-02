import { config } from '@/config'

/** Existing shared credential of this trusted browser origin (not a backend secret). */
export function getApiToken(): string {
  return config.apiToken
}
