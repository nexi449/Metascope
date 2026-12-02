import { useState } from 'react'
import { AlertCircle, ArrowDown, ArrowUp, Check, Download, FileImage, FolderOpen, Images, Search, SlidersHorizontal } from 'lucide-react'
import { formatBytes, formatDate, hasGps } from '../lib/metadata'
import type { BatchItem } from '../types'

export type BatchSortKey = 'fileName' | 'format' | 'resolution' | 'fileSize' | 'camera' | 'date' | 'gps'

interface BatchViewProps {
  items: BatchItem[]
  allCount: number
  completedCount: number
  failedCount: number
  filter: string
  onFilter: (value: string) => void
  onAdd: () => void
  onSelect: (item: BatchItem) => void
  onSort: (key: BatchSortKey) => void
  sortKey: BatchSortKey
  ascending: boolean
  onExport: (format: 'json' | 'csv') => void
  exporting: boolean
}

export function BatchView({
  items,
  allCount,
  completedCount,
  failedCount,
  filter,
  onFilter,
  onAdd,
  onSelect,
  onSort,
  sortKey,
  ascending,
  onExport,
  exporting,
}: BatchViewProps) {
  const [exportOpen, setExportOpen] = useState(false)
  const hasItems = allCount > 0
  const header = (label: string, key: BatchSortKey) => (
    <button className="table-sort" onClick={() => onSort(key)}>
      {label}{sortKey === key && (ascending ? <ArrowUp size={11} /> : <ArrowDown size={11} />)}
    </button>
  )

  return (
    <div className="page batch-page">
      <div className="page-head">
        <div><div className="eyebrow">WORKSPACE</div><h1>Batch Analysis</h1><p>Inspect multiple images in one pass.</p></div>
        <div className="toolbar-actions">
          {hasItems && (
            <div className="export-menu-wrap">
              <button className="secondary-button" disabled={exporting || completedCount === 0} onClick={() => setExportOpen((value) => !value)}>
                <Download size={14} /> Export all
              </button>
              {exportOpen && (
                <>
                  <button className="menu-dismiss" aria-label="Close export menu" onClick={() => setExportOpen(false)} />
                  <div className="export-menu">
                    <button onClick={() => { setExportOpen(false); onExport('json') }}>Export as JSON</button>
                    <button onClick={() => { setExportOpen(false); onExport('csv') }}>Export as CSV</button>
                  </div>
                </>
              )}
            </div>
          )}
          <button className="primary-button" onClick={onAdd}><Images size={14} /> Add images</button>
        </div>
      </div>
      {hasItems ? (
        <>
          <div className="batch-toolbar">
            <div className="batch-count">
              <strong>{allCount}</strong> files <span>·</span> {completedCount} complete
              {failedCount > 0 && <span className="failed-count"> · {failedCount} failed</span>}
            </div>
            <label className="search-field batch-filter">
              <Search size={14} />
              <input value={filter} onChange={(event) => onFilter(event.target.value)} placeholder="Filter files…" />
              <SlidersHorizontal size={13} />
            </label>
          </div>
          <div className="batch-table-wrap">
            <table className="batch-table">
              <thead>
                <tr>
                  <th>{header('Filename', 'fileName')}</th>
                  <th>{header('Format', 'format')}</th>
                  <th>{header('Resolution', 'resolution')}</th>
                  <th>{header('File size', 'fileSize')}</th>
                  <th>{header('Camera', 'camera')}</th>
                  <th>{header('Date taken', 'date')}</th>
                  <th>{header('GPS', 'gps')}</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                {items.map((item) => {
                  const metadata = item.record
                  const gpsPresent = metadata ? hasGps(metadata) : false
                  return (
                    <tr
                      key={item.path}
                      className={metadata ? 'clickable-row' : ''}
                      onClick={() => onSelect(item)}
                      title={item.error}
                    >
                      <td><span className="table-file-icon"><FileImage size={14} /></span><span className="table-file-name">{item.fileName}</span></td>
                      <td>{metadata?.format ?? '—'}</td>
                      <td>{metadata?.width && metadata.height ? `${metadata.width} × ${metadata.height}` : '—'}</td>
                      <td>{metadata ? formatBytes(metadata.fileSize) : '—'}</td>
                      <td>{metadata?.cameraModel ?? '—'}</td>
                      <td>{metadata?.dateTaken ? formatDate(metadata.dateTaken) : '—'}</td>
                      <td><span className={`gps-availability ${gpsPresent ? 'present' : ''}`}>{metadata ? gpsPresent ? 'Yes' : 'No' : '—'}</span></td>
                      <td><Status status={item.status} /></td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
            {items.length === 0 && <div className="table-empty">No files match your filter.</div>}
          </div>
          <div className="batch-footer">
            <span>Click a completed row to view full metadata</span>
            <span>{exporting ? 'Preparing export…' : 'Metadata stays on this device'}</span>
          </div>
        </>
      ) : (
        <div className="batch-empty">
          <div className="empty-icon"><Images size={20} /></div>
          <strong>No images in this batch</strong>
          <span>Select multiple image files to compare their metadata.</span>
          <button className="secondary-button" onClick={onAdd}><FolderOpen size={14} /> Choose images</button>
        </div>
      )}
    </div>
  )
}

function Status({ status }: { status: BatchItem['status'] }) {
  if (status === 'processing') return <span className="status-pill processing"><span className="mini-spinner" /> Reading</span>
  if (status === 'complete') return <span className="status-pill complete"><Check size={11} /> Ready</span>
  if (status === 'failed') return <span className="status-pill failed"><AlertCircle size={11} /> Failed</span>
  return <span className="status-pill queued">Queued</span>
}

