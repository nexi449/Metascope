import {
  Clock3,
  FileImage,
  Images,
  LayoutDashboard,
} from 'lucide-react'
import type { RecentFile } from '../types'
import brandIcon from '../../src-tauri/icons/app-icon.svg'

export type ViewName = 'overview' | 'inspector' | 'batch' | 'recent'

interface SidebarProps {
  active: ViewName
  onNavigate: (view: ViewName) => void
  recentFiles: RecentFile[]
  version: string
}

const navigation: { id: ViewName; label: string; icon: typeof LayoutDashboard }[] = [
  { id: 'overview', label: 'Overview', icon: LayoutDashboard },
  { id: 'inspector', label: 'Image Inspector', icon: FileImage },
  { id: 'batch', label: 'Batch Analysis', icon: Images },
]

export function Sidebar({ active, onNavigate, recentFiles, version }: SidebarProps) {
  return (
    <aside className="sidebar">
      <button className="sidebar-brand" onClick={() => onNavigate('overview')}>
        <span className="brand-mark"><img className="brand-icon" src={brandIcon} alt="" aria-hidden="true" /></span>
        <span>
          <strong>Metascope</strong>
          <small>PHOTO INSPECTOR</small>
        </span>
      </button>
      <div className="sidebar-group-label">WORKSPACE</div>
      <nav className="primary-nav" aria-label="Main navigation">
        {navigation.map(({ id, label, icon: Icon }) => (
          <button
            key={id}
            className={`nav-item ${active === id ? 'active' : ''}`}
            onClick={() => onNavigate(id)}
          >
            <Icon size={16} strokeWidth={1.7} />
            <span>{label}</span>
          </button>
        ))}
      </nav>
      <button
        className={`nav-item recent-nav ${active === 'recent' ? 'active' : ''}`}
        onClick={() => onNavigate('recent')}
      >
        <Clock3 size={16} strokeWidth={1.7} />
        <span>Recent Files</span>
        {recentFiles.length > 0 && <span className="nav-count">{recentFiles.length}</span>}
      </button>
      <div className="sidebar-spacer" />
      <div className="sidebar-foot">
        <span className="sidebar-version">v{version}</span>
      </div>
    </aside>
  )
}
