import { useMemo, useState } from 'react'
import { Check, ChevronDown, ChevronRight, Copy, MapPin, Minus } from 'lucide-react'
import type { MetadataRecord, MetadataTag, SectionName } from '../types'
import { buildGpsInfo, getDisplayValue, sectionHasGps, valueToString } from '../lib/metadata'

interface MetadataSectionProps {
  title: SectionName
  tags: MetadataTag[]
  record: MetadataRecord
  search: string
  defaultOpen?: boolean
  onOpenMap: (latitude: number, longitude: number) => void
}

export function MetadataSection({
  title,
  tags,
  record,
  search,
  defaultOpen = false,
  onOpenMap,
}: MetadataSectionProps) {
  const [open, setOpen] = useState(defaultOpen)
  const [copied, setCopied] = useState(false)
  const [copyError, setCopyError] = useState(false)
  const gps = useMemo(() => buildGpsInfo(tags), [tags])
  const gpsMissing = sectionHasGps(title, tags)

  async function copySection() {
    const text = tags.map((tag) => `${tag.key}: ${valueToString(tag.value)}`).join('\n')
    if (!text) return
    try {
      await navigator.clipboard.writeText(text)
      setCopyError(false)
      setCopied(true)
      window.setTimeout(() => setCopied(false), 1200)
    } catch {
      setCopyError(true)
    }
  }

  const canOpenMap =
    typeof gps.latitudeDecimal === 'number' && typeof gps.longitudeDecimal === 'number'

  return (
    <section className="metadata-section">
      <button className="section-heading" onClick={() => setOpen((value) => !value)}>
        {open ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
        <span>{title}</span>
        <span className="section-count">{gpsMissing ? '0' : tags.length}</span>
        {tags.length > 0 && (
          <span
            className="icon-action section-copy"
            role="button"
            tabIndex={0}
            aria-label={`Copy ${title} metadata`}
            onClick={(event) => {
              event.stopPropagation()
              void copySection()
            }}
            onKeyDown={(event) => {
              if (event.key === 'Enter' || event.key === ' ') {
                event.stopPropagation()
                void copySection()
              }
            }}
          >
            {copied ? <Check size={13} /> : <Copy size={13} />}
          </span>
        )}
      </button>
      {open && (
        <div className="section-content">
          {title === 'GPS / Location' &&
            (gpsMissing ? (
              <div className="empty-gps" role="status">
                <strong>No GPS information found.</strong>
                <span>Only images with embedded GPS tags can show a location. Sharing or editing may remove them.</span>
              </div>
            ) : (
              <div className="gps-summary">
                <div className="gps-summary-title">
                  <MapPin size={14} />
                  <span>Location coordinates</span>
                </div>
                <div className="gps-coordinates">
                  <span>Latitude</span>
                  <code>{gps.latitude ?? '—'}</code>
                  <span>Longitude</span>
                  <code>{gps.longitude ?? '—'}</code>
                </div>
                {(gps.altitude || gps.timestamp || gps.direction || gps.positioningError) && (
                  <div className="gps-details">
                    {gps.altitude && <GpsDetail label="Altitude" value={gps.altitude} />}
                    {gps.timestamp && <GpsDetail label="GPS timestamp" value={gps.timestamp} />}
                    {gps.direction && <GpsDetail label="Direction" value={gps.direction} />}
                    {gps.positioningError && <GpsDetail label="Positioning error" value={gps.positioningError} />}
                  </div>
                )}
                {canOpenMap && (
                  <button
                    className="text-button map-button"
                    onClick={() => onOpenMap(gps.latitudeDecimal!, gps.longitudeDecimal!)}
                  >
                    Open coordinates in map
                    <span aria-hidden="true">↗</span>
                  </button>
                )}
              </div>
            ))}
          {title === 'General' && (
            <div className="general-overview">
              <OverviewField label="Format" value={record.format} />
              <OverviewField
                label="Resolution"
                value={record.width && record.height ? `${record.width} × ${record.height}` : undefined}
              />
              <OverviewField label="Color space" value={record.colorSpace} />
              <OverviewField label="File size" value={formatRecordSize(record.fileSize)} />
              <OverviewField label="Modified" value={record.modified} />
            </div>
          )}
          {copyError && <p className="copy-error">Could not access the system clipboard.</p>}
          {tags
            .filter((tag) => {
              const query = search.trim().toLowerCase()
              return !query || `${tag.key} ${valueToString(tag.value)}`.toLowerCase().includes(query)
            })
            .map((tag, index) => (
              <MetadataRow key={`${tag.key}-${index}`} tag={tag} />
            ))}
          {!gpsMissing && tags.length === 0 && <p className="no-section-data">No tags in this section.</p>}
        </div>
      )}
    </section>
  )
}

function formatRecordSize(size: number): string {
  if (size < 1024) return `${size} B`
  if (size < 1024 * 1024) return `${(size / 1024).toFixed(1)} KB`
  return `${(size / (1024 * 1024)).toFixed(2)} MB`
}

function OverviewField({ label, value }: { label: string; value?: string }) {
  return (
    <div className="overview-field">
      <span>{label}</span>
      <strong>{value || '—'}</strong>
    </div>
  )
}

function GpsDetail({ label, value }: { label: string; value: string }) {
  return <div className="gps-detail"><span>{label}</span><code>{value}</code></div>
}

function MetadataRow({ tag }: { tag: MetadataTag }) {
  const [expanded, setExpanded] = useState(false)
  const [copied, setCopied] = useState(false)
  const [copyError, setCopyError] = useState(false)
  const rawValue = valueToString(tag.value)
  const long = rawValue.length > 180

  async function copyValue() {
    try {
      await navigator.clipboard.writeText(valueToString(tag.value))
      setCopyError(false)
      setCopied(true)
      window.setTimeout(() => setCopied(false), 1200)
    } catch {
      setCopyError(true)
    }
  }

  return (
    <div className="metadata-row">
      <div className="metadata-label" title={tag.key}>{tag.key}</div>
      <div className={`metadata-value ${expanded ? 'expanded' : ''}`}>
        <span>{expanded ? valueToString(tag.value) : getDisplayValue(tag)}</span>
        {copyError && <span className="copy-error">Copy failed</span>}
        <div className="row-actions">
          {long && (
            <button
              className="icon-action"
              onClick={() => setExpanded((value) => !value)}
              aria-label={expanded ? 'Collapse value' : 'Expand value'}
            >
              {expanded ? <Minus size={13} /> : <ChevronDown size={13} />}
            </button>
          )}
          <button className="icon-action" onClick={() => void copyValue()} aria-label="Copy value">
            {copied ? <Check size={13} /> : <Copy size={13} />}
          </button>
        </div>
      </div>
    </div>
  )
}
