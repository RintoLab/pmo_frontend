import { execFileSync } from 'node:child_process'
import {
  closeSync, copyFileSync, fstatSync, mkdtempSync, openSync, readFileSync, rmSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { isAbsolute, join } from 'node:path'
import { pathToFileURL, fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('../', import.meta.url))
const dev = join(root, 'deploy/dev')
const shaPattern = /^[0-9a-f]{40}$/
const idPattern = /^[0-9a-f]{64}$/
const namePattern = /^[a-z0-9](?:[a-z0-9-]{0,57}[a-z0-9])?$/
const projectPattern = /^[a-z0-9][a-z0-9_-]*$/
const frontendProjectPattern = /^pmo-fe-[a-z0-9][a-z0-9_-]*$/

export function readBinding(path, role) {
  if (!role || !/^[a-zA-Z0-9][a-zA-Z0-9_-]*$/.test(role)) {
    throw new Error('Specify a backend role')
  }
  if (!path || !isAbsolute(path)) {
    throw new Error('RINTO_DEV_BINDINGS must point to an absolute task-private file')
  }
  let record
  try {
    const fd = openSync(path, 'r')
    try {
      const stat = fstatSync(fd)
      if (!stat.isFile() || (stat.mode & 0o077)) throw new Error('binding file is not private')
      const { roles } = JSON.parse(readFileSync(fd, 'utf8'))
      if (roles && Object.hasOwn(roles, role)) record = roles[role]
    } finally {
      closeSync(fd)
    }
  } catch (error) {
    throw new Error(`Cannot read RINTO_DEV_BINDINGS: ${error.message}`)
  }

  if (!record) throw new Error(`No active binding for role "${role}"`)
  const { instance_id, sha, container_id, host, port, api_proxy_target, pairing_network } = record
  if (
    typeof instance_id !== 'string' || !namePattern.test(instance_id) ||
    typeof sha !== 'string' || !shaPattern.test(sha) ||
    typeof container_id !== 'string' || !idPattern.test(container_id) ||
    host !== '127.0.0.1' || !Number.isInteger(port) || port < 1 || port > 65535 ||
    api_proxy_target !== `http://api-${instance_id}:4000` ||
    typeof pairing_network !== 'string' || !pairing_network.endsWith('_pairing') ||
    !projectPattern.test(pairing_network.slice(0, -'_pairing'.length))
  ) {
    throw new Error(`Invalid backend binding for role "${role}"`)
  }
  return { instance_id, sha, container_id, host, port, api_proxy_target, pairing_network }
}

export function assertLiveBinding(record, container) {
  const network = container?.NetworkSettings?.Networks?.[record.pairing_network]
  const ports = container?.NetworkSettings?.Ports?.['4000/tcp']
  const env = container?.Config?.Env
  const backendProject = record.pairing_network.slice(0, -'_pairing'.length)
  if (
    container?.Id !== record.container_id ||
    container.State?.Running !== true || container.State.Health?.Status !== 'healthy' ||
    container.Config?.Hostname !== record.container_id.slice(0, 12) ||
    container.Config?.Labels?.['com.docker.compose.project'] !== backendProject ||
    container.Config?.Labels?.['com.docker.compose.service'] !== 'api' ||
    !env?.includes(`RINTO_INSTANCE_ID=${record.instance_id}`) ||
    !env?.includes(`RINTO_WORKTREE_SHA=${record.sha}`) ||
    !network?.Aliases?.includes(`api-${record.instance_id}`) ||
    ports?.length !== 1 || ports[0]?.HostIp !== record.host ||
    ports[0]?.HostPort !== String(record.port)
  ) {
    throw new Error(`Backend no longer matches binding for "${record.instance_id}"; refresh the binding`)
  }
}

function inspectBinding(record) {
  const [container] = JSON.parse(execFileSync('docker', [
    'inspect', '--type', 'container', record.container_id,
  ], { encoding: 'utf8' }))
  assertLiveBinding(record, container)
}

function assertFrontendProject(project) {
  const ids = execFileSync('docker', [
    'ps', '-aq', '--filter', `label=com.docker.compose.project=${project}`,
  ], { encoding: 'utf8' }).trim()
  if (!ids) return false
  const labels = execFileSync('docker', [
    'inspect', '--type', 'container', '--format', '{{ index .Config.Labels "io.rinto.pmo.dev-frontend" }}',
    ...ids.split('\n'),
  ], { encoding: 'utf8' }).trim().split('\n')
  if (labels.length !== ids.split('\n').length || labels.some((label) => label !== 'true')) {
    throw new Error(`Compose project "${project}" contains services not owned by the frontend pilot`)
  }
  return true
}

function compose(project, target, network, image, args, capture = false) {
  const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => !key.startsWith('COMPOSE_')))
  Object.assign(env, {
    API_PROXY_TARGET: target,
    PMO_DEV_PAIRING_NETWORK: network,
    PMO_DEV_FRONTEND_IMAGE: image,
  })
  return execFileSync('docker', [
    'compose', '-p', project, '-f', join(root, 'compose.dev.yaml'),
    '--env-file', '/dev/null', ...args,
  ], { env, encoding: 'utf8', stdio: capture ? ['ignore', 'pipe', 'inherit'] : 'inherit' })
}

function build(project, ref, sha) {
  const dir = mkdtempSync(join(tmpdir(), 'pmo-dev-src-'))
  const image = `pmo-dev-${project}:${sha}`
  try {
    execFileSync('git', ['-C', root, 'archive', '--output', join(dir, 'source.tar'), sha])
    execFileSync('tar', ['-xf', join(dir, 'source.tar'), '-C', dir])
    copyFileSync(join(dev, 'dockerignore'), join(dir, '.dockerignore'))
    copyFileSync(join(dev, 'pilot.vite.config.mts'), join(dir, 'pilot.vite.config.mts'))
    console.error(`Building frontend ${ref} at ${sha}`)
    execFileSync('docker', ['build', '--file', join(dev, 'Dockerfile'), '--tag', image, dir], { stdio: 'inherit' })
    return image
  } finally {
    rmSync(dir, { force: true, recursive: true })
  }
}

function main(args) {
  const [command, role, project, ref] = args
  const bindings = process.env.RINTO_DEV_BINDINGS
  if (command === 'binding' && args.length === 2) {
    console.log(JSON.stringify(readBinding(bindings, role)))
    return
  }
  if (command === 'down' && args.length === 2 && frontendProjectPattern.test(role)) {
    // Compose still interpolates the template when stopping a project whose binding is gone.
    if (assertFrontendProject(role)) {
      compose(role, 'http://unused.invalid', 'unused_pairing', 'pmo-dev-unused', ['down'])
    }
    return
  }
  if (command !== 'up' || args.length !== 4 || !frontendProjectPattern.test(project) || !ref) {
    throw new Error('Usage: dev-pair.mjs binding ROLE | up ROLE pmo-fe-PROJECT FRONTEND_REF | down pmo-fe-PROJECT')
  }
  const record = readBinding(bindings, role)
  if (record.pairing_network === `${project}_pairing`) {
    throw new Error('Choose a frontend Compose project name distinct from the backend')
  }
  inspectBinding(record)
  const sha = execFileSync('git', ['-C', root, 'rev-parse', '--verify', '--end-of-options', `${ref}^{commit}`],
    { encoding: 'utf8' }).trim()
  const image = build(project, ref, sha)
  const current = readBinding(bindings, role)
  if (JSON.stringify(current) !== JSON.stringify(record)) {
    throw new Error('Binding changed during build; select the current binding and rerun up')
  }
  inspectBinding(current)
  assertFrontendProject(project)
  const frontend = (...args) => compose(project, current.api_proxy_target, current.pairing_network, image, ...args)
  frontend(['up', '-d', '--wait', '--wait-timeout', '90'])
  const address = frontend(['port', 'web', '5173'], true).trim()
  if (!/^127\.0\.0\.1:[1-9][0-9]{0,4}$/.test(address)) throw new Error('Unexpected frontend port mapping')
  console.log(JSON.stringify({ frontend_sha: sha, preview: `http://${address}`, role, instance_id: record.instance_id }))
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    main(process.argv.slice(2))
  } catch (error) {
    console.error(error.message)
    process.exitCode = 1
  }
}
