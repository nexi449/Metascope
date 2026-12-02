import type { GpsInfo, MetadataRecord, MetadataTag, MetadataValue, SectionName } from '../types'

export const SECTIONS: SectionName[] = [
  'General',
  'EXIF',
  'Camera',
  'GPS / Location',
  'IPTC',
  'XMP',
  'Software',
  'File Information',
  'Other Metadata',
]

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  const units = ['KB', 'MB', 'GB', 'TB']
  let value = bytes / 1024
  let unitIndex = 0
  while (value >= 1024 && unitIndex < units.length - 1) {
    value /= 1024
    unitIndex += 1
  }
  return `${value.toFixed(value >= 10 ? 1 : 2)} ${units[unitIndex]}`
}

export function formatDate(value: string): string {
  if (!value) return '—'
  const date = new Date(value)
  return Number.isNaN(date.getTime())
    ? value
    : new Intl.DateTimeFormat(undefined, {
        year: 'numeric',
        month: 'short',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
      }).format(date)
}

export function metadataAsJson(records: MetadataRecord[]): string {
  return JSON.stringify(records, null, 2)
}

export function toCsvValue(value: string): string {
  return `"${value.replaceAll('"', '""')}"`
}

export function metadataAsCsv(records: MetadataRecord[]): string {
  const rows = [['Filename', 'Format', 'Group', 'Tag', 'Value']]
  for (const record of records) {
    for (const tag of record.tags) {
      rows.push([record.fileName, record.format, tag.group, tag.name, valueToString(tag.value)])
    }
  }
  return rows.map((row) => row.map(toCsvValue).join(',')).join('\r\n')
}

export function parseCoordinate(value?: string, reference?: string): number | undefined {
  if (!value) return undefined
  const parts = value.match(/-?\d+(?:\.\d+)?/g)?.map(Number)
  if (!parts?.length || parts.some((part) => !Number.isFinite(part))) return undefined
  const magnitude =
    parts.length >= 3
      ? Math.abs(parts[0]!) + parts[1]! / 60 + parts[2]! / 3600
      : parts.length === 2
        ? Math.abs(parts[0]!) + parts[1]! / 60
        : Math.abs(parts[0]!)
  const hemisphere = (reference ?? '').trim().toUpperCase()
  const direction = `${hemisphere} ${value}`.toUpperCase()
  const negative =
    parts[0]! < 0 ||
    ['S', 'SOUTH', 'W', 'WEST'].includes(hemisphere) ||
    /(?:^|[^A-Z])(?:S|SOUTH|W|WEST)(?:$|[^A-Z])/.test(direction)
  return negative ? -magnitude : magnitude
}

export function firstTag(tags: MetadataTag[], names: string[]): MetadataTag | undefined {
  for (const name of names) {
    const tag = tags.find((candidate) => candidate.name === name)
    if (tag) return tag
  }
  return undefined
}

export function getGpsCoordinate(
  tags: MetadataTag[],
  axis: 'Latitude' | 'Longitude',
): number | undefined {
  const tag = firstTag(tags, [`GPS${axis}`, axis])
  const reference = firstTag(tags, [`GPS${axis}Ref`, `${axis}Ref`])
  return parseCoordinate(
    tag ? valueToString(tag.value) : undefined,
    reference ? valueToString(reference.value) : undefined,
  )
}

export function buildGpsInfo(tags: MetadataTag[]): GpsInfo {
  const coordinate = (axis: 'Latitude' | 'Longitude'): MetadataTag | undefined =>
    firstTag(tags, [`GPS${axis}`, axis])
  const find = (names: string[]): string | undefined => {
    const tag = firstTag(tags, names)
    return tag ? valueToString(tag.value) : undefined
  }
  const lat = coordinate('Latitude')
  const lon = coordinate('Longitude')
  const date = find(['GPSDateStamp'])
  const time = find(['GPSTimeStamp'])
  return {
    latitude: lat ? valueToString(lat.value) : undefined,
    longitude: lon ? valueToString(lon.value) : undefined,
    latitudeDecimal: getGpsCoordinate(tags, 'Latitude'),
    longitudeDecimal: getGpsCoordinate(tags, 'Longitude'),
    altitude: find(['GPSAltitude', 'Altitude']),
    timestamp: find(['GPSDateTime']) ?? (date && time ? `${date} ${time}` : time ?? date),
    direction: find(['GPSImgDirection', 'GPSDestBearing', 'GPSDirection']),
    positioningError: find(['GPSHPositioningError']),
  }
}

export function hasGps(record: MetadataRecord): boolean {
  const gps = buildGpsInfo(record.tags.filter((tag) => tag.section === 'GPS / Location'))
  return gps.latitudeDecimal !== undefined && gps.longitudeDecimal !== undefined
}

export function sectionHasGps(section: SectionName, tags: MetadataTag[]): boolean {
  return section === 'GPS / Location' && tags.length === 0
}

export function getDisplayValue(tag: MetadataTag): string {
  const value = valueToString(tag.value)
  return value.length > 180 ? `${value.slice(0, 180)}…` : value
}

export function valueToString(value: MetadataValue): string {
  if (typeof value === 'string') return value
  if (value === null) return ''
  if (typeof value === 'number' || typeof value === 'boolean') return String(value)
  return JSON.stringify(value) ?? ''
}

export function sectionForTag(group: string, name: string): SectionName {
  const normalizedGroup = group.toLowerCase()
  const normalizedName = name.toLowerCase()
  if (normalizedGroup.includes('gps') || normalizedName.startsWith('gps')) return 'GPS / Location'
  if (normalizedGroup.includes('iptc') || normalizedGroup.includes('photoshop')) return 'IPTC'
  if (normalizedGroup.includes('xmp')) return 'XMP'
  if (normalizedName === 'software' || normalizedName === 'creator_tool') return 'Software'
  if (
    normalizedGroup.includes('maker') ||
    ['make', 'model', 'lensmodel', 'lensmake', 'focallength', 'fnumber', 'iso', 'exposuretime', 'flash'].includes(
      normalizedName,
    )
  ) {
    return 'Camera'
  }
  if (normalizedGroup.toLowerCase() === 'file' || normalizedGroup.toLowerCase() === 'system') {
    return 'File Information'
  }
  if (normalizedGroup.toLowerCase() === 'composite') return 'General'
  return 'EXIF'
}
