import { ChevronRight, Clock3, FileImage, FolderOpen } from 'lucide-react'
import type { RecentFile } from '../types'
import { parentPath } from '../lib/files'

interface RecentViewProps {
  recentFiles: RecentFile[]
  onOpen: (path: string) => void
  onBrowse: () => void
}

export function RecentView({ recentFiles, onOpen, onBrowse }: RecentViewProps) {
  return (
    <div className="page">
      <div className="page-head">
        <div><div className="eyebrow">LIBRARY</div><h1>Recent Files</h1><p>Recently inspected images on this device.</p></div>
        <button className="primary-button" onClick={onBrowse}><FolderOpen size={14} /> Open image</button>
      </div>
      {recentFiles.length ? (
        <div className="recent-list full">
          {recentFiles.map((file) => (
            <button key={file.path} className="recent-item" onClick={() => onOpen(file.path)}>
              <FileImage size={16} />
              <span className="recent-name">{file.fileName}</span>
              <span className="recent-location">{parentPath(file.path)}</span>
              <ChevronRight size={14} />
            </button>
          ))}
        </div>
      ) : (
        <div className="empty-state recent-empty">
          <div className="empty-icon"><Clock3 size={19} /></div>
          <p>No recent images yet.</p>
          <button className="primary-button" onClick={onBrowse}><FolderOpen size={15} /> Open image</button>
        </div>
      )}
    </div>
  )
}
