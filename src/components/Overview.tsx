import { ChevronRight, FileImage, FolderOpen, Images } from 'lucide-react'
import type { RecentFile } from '../types'
import type { ViewName } from './Sidebar'
import { parentPath } from '../lib/files'

interface OverviewProps {
  recentFiles: RecentFile[]
  onOpen: () => void
  onBatch: () => void
  onRecent: (path: string) => void
  onNavigate: (view: ViewName) => void
}

export function Overview({ recentFiles, onOpen, onBatch, onRecent, onNavigate }: OverviewProps) {
  return (
    <div className="page overview-page">
      <div className="page-head">
        <div>
          <div className="eyebrow">WORKSPACE</div>
          <h1>Overview</h1>
          <p>Inspect image metadata locally, without altering your files.</p>
        </div>
      </div>
      <div className="overview-main">
        <div className="open-panel">
          <div className="open-panel-icon"><FileImage size={21} strokeWidth={1.6} /></div>
          <div className="open-panel-copy">
            <strong>Open an image to inspect its metadata.</strong>
            <span>Image files are processed on this device and are never modified.</span>
          </div>
          <button className="primary-button" onClick={onOpen}><FolderOpen size={15} /> Open image</button>
        </div>
        <div className="overview-actions">
          <button onClick={onBatch}><Images size={15} /> Analyze multiple images <ChevronRight size={14} /></button>
        </div>
        {recentFiles.length > 0 && (
          <div className="recent-preview">
            <div className="subsection-title">
              <span>Recent files</span>
              <button className="text-button" onClick={() => onNavigate('recent')}>View all <ChevronRight size={13} /></button>
            </div>
            <div className="recent-list compact">
              {recentFiles.slice(0, 5).map((file) => (
                <button key={file.path} className="recent-item" onClick={() => onRecent(file.path)}>
                  <FileImage size={15} />
                  <span className="recent-name">{file.fileName}</span>
                  <span className="recent-location">{parentPath(file.path)}</span>
                  <ChevronRight size={14} />
                </button>
              ))}
            </div>
          </div>
        )}
      </div>
      <footer className="page-footer">
        <span>Metascope · Desktop</span>
      </footer>
    </div>
  )
}
