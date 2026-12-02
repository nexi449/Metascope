export type SectionName =
  | 'General'
  | 'EXIF'
  | 'Camera'
  | 'GPS / Location'
  | 'IPTC'
  | 'XMP'
  | 'Software'
  | 'File Information'
  | 'Other Metadata'

export type MetadataValue =
  | string
  | number
  | boolean
  | null
  | MetadataValue[]
  | { [key: string]: MetadataValue }

export interface MetadataTag {
  key: string
  group: string
  name: string
  value: MetadataValue
  section: SectionName
}

export interface GpsInfo {
  latitude?: string
  longitude?: string
  latitudeDecimal?: number
  longitudeDecimal?: number
  altitude?: string
  timestamp?: string
  direction?: string
  positioningError?: string
}

export interface MetadataRecord {
  path: string
  fileName: string
  format: string
  fileSize: number
  modified: string
  width?: number
  height?: number
  colorSpace?: string
  cameraModel?: string
  dateTaken?: string
  gps: GpsInfo
  tags: MetadataTag[]
}

export interface RecentFile {
  path: string
  fileName: string
}

export type BatchStatus = 'queued' | 'processing' | 'complete' | 'failed'

export interface BatchItem {
  path: string
  fileName: string
  status: BatchStatus
  record?: MetadataRecord
  error?: string
}
