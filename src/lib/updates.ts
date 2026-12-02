const RELEASES_API_URL = 'https://api.github.com/repos/nexi449/Metascope/releases/latest'

interface ParsedVersion {
  core: [string, string, string]
  prerelease: string[]
}

function parseVersion(value: string): ParsedVersion {
  const match = /^v?(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-([0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*))?(?:\+[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?$/.exec(value)
  if (!match) throw new Error(`Invalid semantic version: ${value}`)

  const prerelease = match[4]?.split('.') ?? []
  if (prerelease.some((part) => /^\d+$/.test(part) && part.length > 1 && part.startsWith('0'))) {
    throw new Error(`Invalid semantic version: ${value}`)
  }

  return { core: [match[1]!, match[2]!, match[3]!], prerelease }
}

function compareNumericIdentifiers(left: string, right: string): number {
  if (left.length !== right.length) return left.length < right.length ? -1 : 1
  return left === right ? 0 : left < right ? -1 : 1
}

function compareVersions(left: ParsedVersion, right: ParsedVersion): number {
  for (let index = 0; index < left.core.length; index += 1) {
    const comparison = compareNumericIdentifiers(left.core[index]!, right.core[index]!)
    if (comparison !== 0) return comparison
  }

  if (left.prerelease.length === 0 || right.prerelease.length === 0) {
    if (left.prerelease.length === right.prerelease.length) return 0
    return left.prerelease.length === 0 ? 1 : -1
  }

  const sharedLength = Math.min(left.prerelease.length, right.prerelease.length)
  for (let index = 0; index < sharedLength; index += 1) {
    const leftPart = left.prerelease[index]!
    const rightPart = right.prerelease[index]!
    const leftNumeric = /^\d+$/.test(leftPart)
    const rightNumeric = /^\d+$/.test(rightPart)
    let comparison: number
    if (leftNumeric && rightNumeric) {
      comparison = compareNumericIdentifiers(leftPart, rightPart)
    } else if (leftNumeric !== rightNumeric) {
      comparison = leftNumeric ? -1 : 1
    } else {
      comparison = leftPart === rightPart ? 0 : leftPart < rightPart ? -1 : 1
    }
    if (comparison !== 0) return comparison
  }

  return left.prerelease.length === right.prerelease.length
    ? 0
    : left.prerelease.length < right.prerelease.length ? -1 : 1
}

export function isNewerVersion(candidate: string, current: string): boolean {
  return compareVersions(parseVersion(candidate), parseVersion(current)) > 0
}

export function getNewerReleaseVersion(release: unknown, currentVersion: string): string | null {
  if (
    typeof release !== 'object' ||
    release === null ||
    !('tag_name' in release) ||
    typeof release.tag_name !== 'string'
  ) {
    throw new Error('GitHub returned a release without a version tag.')
  }

  return isNewerVersion(release.tag_name, currentVersion)
    ? release.tag_name.replace(/^v/, '')
    : null
}

export async function fetchNewerRelease(
  currentVersion: string,
  signal: AbortSignal,
): Promise<string | null> {
  const response = await fetch(RELEASES_API_URL, {
    headers: { Accept: 'application/vnd.github+json' },
    cache: 'no-store',
    signal,
  })

  if (response.status === 404) {
    throw new Error('No public GitHub release was found. The repository must be public and have a published release.')
  }
  if (!response.ok) {
    throw new Error(`GitHub release check failed (HTTP ${response.status}).`)
  }

  return getNewerReleaseVersion(await response.json(), currentVersion)
}
