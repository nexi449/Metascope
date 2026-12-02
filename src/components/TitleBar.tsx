import { useState } from 'react'
import { Minus, X } from 'lucide-react'
import { getCurrentWindow } from '@tauri-apps/api/window'
import brandIcon from '../../src-tauri/icons/app-icon.svg'

export function TitleBar() {
  const [desktopError, setDesktopError] = useState(false)

  async function minimize() {
    try {
      await getCurrentWindow().minimize()
    } catch {
      setDesktopError(true)
    }
  }

  async function close() {
    try {
      await getCurrentWindow().close()
    } catch {
      setDesktopError(true)
    }
  }

  return (
    <header className="titlebar" data-tauri-drag-region>
      <div className="titlebar-brand" data-tauri-drag-region>
        <img className="brand-icon" src={brandIcon} alt="" aria-hidden="true" />
        <span>Metascope</span>
      </div>
      {desktopError && <span className="titlebar-error">Desktop window controls are unavailable.</span>}
      <div className="window-actions">
        <button className="window-control" onClick={() => void minimize()} aria-label="Minimize">
          <Minus size={15} />
        </button>
        <button className="window-control close-control" onClick={() => void close()} aria-label="Close">
          <X size={15} />
        </button>
      </div>
    </header>
  )
}
