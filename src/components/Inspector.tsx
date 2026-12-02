import { useState } from 'react'
import {
  Check,
  ChevronRight,
  Copy,
  Download,
  FileImage,
  FolderOpen,
  Search,
  X,
} from 'lucide-react'
import { convertFileSrc, invoke } from '@tauri-apps/api/core'
import { MetadataSection } from './MetadataSection'
import { buildGpsInfo, formatBytes, formatDate, SECTIONS } from '../lib/metadata'
import type { MetadataRecord, SectionName } from '../types'

interface InspectorProps {
  record: MetadataRecord | null
  loading: boolean
  search: string
  onSearch: (value: string) => void
  filteredTags: MetadataRecord['tags']
  onOpen: () => void
  onExport: (format: 'json' | 'csv') => void
  onCopy: () => void
  copyState: boolean
  onOpenMap: (latitude: number, longitude: number) => void
}

export function Inspector({
  record,
  loading,
  search,
  onSearch,
  filteredTags,
  onOpen,
  onExport,
  onCopy,
  copyState,
  onOpenMap,
}: InspectorProps) {
  const [previewSource, setPreviewSource] = useState<string | null>(null)
  const [previewUnavailable, setPreviewUnavailable] = useState(false)

  if (loading) {
    return <div className="loading-state"><div className="loading-spinner" /><span>Reading metadata…</span></div>
  }
  if (!record) {
    return (
      <div className="page inspector-empty">
        <div className="page-head"><div><div className="eyebrow">INSPECTOR</div><h1>Image Inspector</h1></div></div>
        <div className="empty-state">
          <div className="empty-icon"><FileImage size={20} /></div>
          <p>Open an image to inspect its metadata.</p>
          <button className="primary-button" onClick={onOpen}><FolderOpen size={15} /> Open image</button>
          <span>or drag and drop an image anywhere in this window</span>
        </div>
      </div>
    )
  }

  const groupedTags = new Map<SectionName, MetadataRecord['tags']>()
  const currentRecord = record
  for (const section of SECTIONS) groupedTags.set(section, [])
  for (const tag of record.tags) groupedTags.get(tag.section)?.push(tag)
  const gps = buildGpsInfo(record.tags.filter((tag) => tag.section === 'GPS / Location'))

  async function loadEmbeddedPreview() {
    if (previewSource || previewUnavailable) {
      setPreviewUnavailable(true)
      return
    }
    try {
      const embedded = await invoke<string | null>('image_preview', { path: currentRecord.path })
      if (embedded) setPreviewSource(embedded)
      else setPreviewUnavailable(true)
    } catch {
      setPreviewUnavailable(true)
    }
  }

  return (
    <div className="page inspector-page">
      <div className="page-head inspector-head">
        <div className="file-title">
          <div className="eyebrow">IMAGE INSPECTOR</div>
          <h1 title={record.fileName}>{record.fileName}</h1>
          <div className="file-subtitle">
            <span>{record.format}</span><i />
            <span>{formatBytes(record.fileSize)}</span><i />
            <span>{record.width && record.height ? `${record.width} × ${record.height}` : 'Dimensions unavailable'}</span><i />
            <span>Modified {formatDate(record.modified)}</span>
          </div>
        </div>
        <div className="toolbar-actions">
          <button className="secondary-button" onClick={onCopy} title="Copy complete metadata as JSON">
            {copyState ? <Check size={14} /> : <Copy size={14} />}
            {copyState ? 'Copied' : 'Copy all'}
          </button>
          <ExportMenu onExport={onExport} />
          <button className="primary-button" onClick={onOpen}><FolderOpen size={14} /> Open</button>
        </div>
      </div>
      <div className="inspector-layout">
        <div className="preview-column">
          <div className="preview-frame">
            {!previewUnavailable && (
              <img
                src={previewSource ?? convertPreviewPath(record.path)}
                alt={`Preview of ${record.fileName}`}
                onError={() => void loadEmbeddedPreview()}
              />
            )}
            {previewUnavailable && <span className="preview-unavailable">Preview unavailable for this format</span>}
          </div>
          <div className="preview-caption">
            <span className="file-type-mark">{record.format.slice(0, 4).toUpperCase()}</span>
            <div className="preview-caption-copy">
              <strong>{record.cameraModel || record.format}</strong>
              <span>{record.dateTaken ? formatDate(record.dateTaken) : 'Capture date unavailable'}</span>
            </div>
          </div>
          <div className="preview-facts">
            <Fact label="Color space" value={record.colorSpace} />
            <Fact label="Date taken" value={record.dateTaken ? formatDate(record.dateTaken) : undefined} />
            <Fact label="GPS" value={gps.latitudeDecimal !== undefined ? 'Coordinates present' : 'Not present'} />
          </div>
        </div>
        <div className="metadata-column">
          <div className="metadata-toolbar">
            <div className="metadata-heading">METADATA <span>{filteredTags.length}</span></div>
            <label className="search-field">
              <Search size={14} />
              <input value={search} onChange={(event) => onSearch(event.target.value)} placeholder="Search tags…" />
              {search && <button onClick={() => onSearch('')} aria-label="Clear search"><X size={13} /></button>}
            </label>
          </div>
          <div className="metadata-sections">
            {SECTIONS.map((section) => (
              <MetadataSection
                key={section}
                title={section}
                tags={groupedTags.get(section) ?? []}
                record={record}
                search={search}
                defaultOpen={['General', 'EXIF', 'Camera', 'GPS / Location'].includes(section)}
                onOpenMap={onOpenMap}
              />
            ))}
            {search && filteredTags.length === 0 && <div className="no-search-results">No matching metadata tags.</div>}
          </div>
        </div>
      </div>
    </div>
  )
}

function convertPreviewPath(path: string): string {
  try {
    return convertFileSrc(path)
  } catch {
    return ''
  }
}

function Fact({ label, value }: { label: string; value?: string }) {
  return <div className="preview-fact"><span>{label}</span><strong>{value || '—'}</strong></div>
}

function ExportMenu({ onExport }: { onExport: (format: 'json' | 'csv') => void }) {
  const [openMenu, setOpenMenu] = useState(false)
  return (
    <div className="export-menu-wrap">
      <button className="secondary-button" onClick={() => setOpenMenu((value) => !value)}>
        <Download size={14} /> Export <ChevronRight className="menu-chevron" size={13} />
      </button>
      {openMenu && (
        <>
          <button className="menu-dismiss" aria-label="Close export menu" onClick={() => setOpenMenu(false)} />
          <div className="export-menu">
            <button onClick={() => { setOpenMenu(false); onExport('json') }}>Export as JSON</button>
            <button onClick={() => { setOpenMenu(false); onExport('csv') }}>Export as CSV</button>
          </div>
        </>
      )}
    </div>
  )
}
