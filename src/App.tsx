import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { AlertCircle, Check, ExternalLink, FolderOpen, MapPin, ShieldCheck, X } from 'lucide-react'
import { getVersion } from '@tauri-apps/api/app'
import { invoke, isTauri } from '@tauri-apps/api/core'
import { open, save } from '@tauri-apps/plugin-dialog'
import { getCurrentWindow } from '@tauri-apps/api/window'
import { BatchView, type BatchSortKey } from './components/BatchView'
import { Inspector } from './components/Inspector'
import { Overview } from './components/Overview'
import { RecentView } from './components/RecentView'
import { Sidebar, type ViewName } from './components/Sidebar'
import { TitleBar } from './components/TitleBar'
import { hasGps, metadataAsJson, valueToString } from './lib/metadata'
import { fetchNewerRelease } from './lib/updates'
import type { BatchItem, MetadataRecord, RecentFile } from './types'
import packageInfo from '../package.json'

const STORAGE_KEY = 'metascope.recent-files'
const PRIVACY_NOTICE_KEY = 'metascope.privacy-notice-v2-accepted'
const UPDATE_CHECK_KEY = 'metascope.last-update-check'
const UPDATE_CHECK_INTERVAL_MS = 24 * 60 * 60 * 1000
const SUPPORTED_EXTENSIONS = [
  'jpg', 'jpeg', 'png', 'heic', 'heif', 'webp', 'tif', 'tiff', 'gif', 'avif', 'bmp',
  'dng', 'cr2', 'cr3', 'nef', 'arw', 'orf', 'rw2',
]

function readRecentFiles(): RecentFile[] {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '[]')
    if (!Array.isArray(value)) return []
    return value.filter(
      (item): item is RecentFile =>
        typeof item === 'object' &&
        item !== null &&
        typeof item.path === 'string' &&
        typeof item.fileName === 'string',
    )
  } catch {
    return []
  }
}

function hasAcceptedPrivacyNotice(): boolean {
  try {
    return localStorage.getItem(PRIVACY_NOTICE_KEY) === 'true'
  } catch (reason) {
    console.error('Could not read the privacy notice preference.', reason)
    return false
  }
}

function lastUpdateCheckAt(): number {
  try {
    const value = Number(localStorage.getItem(UPDATE_CHECK_KEY))
    return Number.isFinite(value) ? value : 0
  } catch (reason) {
    console.error('Could not read the last update check time.', reason)
    return 0
  }
}

function saveUpdateCheckTime(timestamp: number): void {
  try {
    localStorage.setItem(UPDATE_CHECK_KEY, String(timestamp))
  } catch (reason) {
    console.error('Could not save the last update check time.', reason)
  }
}

function App() {
  const [activeView, setActiveView] = useState<ViewName>('overview')
  const [record, setRecord] = useState<MetadataRecord | null>(null)
  const [recentFiles, setRecentFiles] = useState<RecentFile[]>(readRecentFiles)
  const [batchItems, setBatchItems] = useState<BatchItem[]>([])
  const [loading, setLoading] = useState(false)
  const [search, setSearch] = useState('')
  const [filter, setFilter] = useState('')
  const [sortKey, setSortKey] = useState<BatchSortKey>('fileName')
  const [sortAscending, setSortAscending] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [dragging, setDragging] = useState(false)
  const [copyState, setCopyState] = useState(false)
  const [exporting, setExporting] = useState(false)
  const [mapConfirmation, setMapConfirmation] = useState<{ latitude: number; longitude: number } | null>(null)
  const [successMessage, setSuccessMessage] = useState('')
  const [showPrivacyNotice, setShowPrivacyNotice] = useState(() => !hasAcceptedPrivacyNotice())
  const [sourceLinkError, setSourceLinkError] = useState<string | null>(null)
  const [appVersion, setAppVersion] = useState(packageInfo.version)
  const [updateNotice, setUpdateNotice] = useState<
    { type: 'available'; version: string } | { type: 'error'; message: string } | null
  >(null)
  const [checkingUpdates, setCheckingUpdates] = useState(false)
  const processPathsRef = useRef<(paths: string[], batch: boolean) => Promise<void>>(async () => {})
  const checkForUpdatesRef = useRef<() => void>(() => {})
  const appVersionRef = useRef(packageInfo.version)

  useEffect(() => {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(recentFiles.slice(0, 12)))
  }, [recentFiles])

  useEffect(() => {
    if (!isTauri()) return
    let active = true
    void getVersion()
      .then((version) => {
        if (active) {
          appVersionRef.current = version
          setAppVersion(version)
        }
      })
      .catch((reason) => {
        if (active) setError(`Could not load the application version: ${errorMessage(reason)}`)
      })
    return () => {
      active = false
    }
  }, [])

  useEffect(() => {
    if (!isTauri() || showPrivacyNotice) return
    let active = true
    let checking = false
    let controller: AbortController | undefined

    const checkForUpdates = async (force = false) => {
      if (checking) return
      const now = Date.now()
      const lastCheck = lastUpdateCheckAt()
      if (!force && lastCheck > 0 && now >= lastCheck && now - lastCheck < UPDATE_CHECK_INTERVAL_MS) return

      checking = true
      setCheckingUpdates(true)
      saveUpdateCheckTime(now)
      const requestController = new AbortController()
      controller = requestController
      try {
        const latestVersion = await fetchNewerRelease(appVersionRef.current, requestController.signal)
        if (active) {
          setUpdateNotice(latestVersion ? { type: 'available', version: latestVersion } : null)
        }
      } catch (reason) {
        if (active && !requestController.signal.aborted) {
          const message = reason instanceof Error ? reason.message : String(reason)
          console.error('Could not check for Metascope updates.', reason)
          setUpdateNotice({ type: 'error', message })
        }
      } finally {
        checking = false
        if (active) setCheckingUpdates(false)
      }
    }

    checkForUpdatesRef.current = () => void checkForUpdates(true)
    void checkForUpdates()
    const interval = window.setInterval(() => void checkForUpdates(), UPDATE_CHECK_INTERVAL_MS)
    return () => {
      active = false
      controller?.abort()
      window.clearInterval(interval)
      checkForUpdatesRef.current = () => {}
    }
  }, [showPrivacyNotice])

  useEffect(() => {
    if (!isTauri()) return
    let active = true
    let unlisten: (() => void) | undefined
    getCurrentWindow()
      .onDragDropEvent((event) => {
        if (event.payload.type === 'enter' || event.payload.type === 'over') setDragging(true)
        if (event.payload.type === 'leave') setDragging(false)
        if (event.payload.type === 'drop') {
          setDragging(false)
          void processPathsRef.current(event.payload.paths, false)
        }
      })
      .then((dispose) => {
        if (active) unlisten = dispose
        else dispose()
      })
      .catch((reason) => {
        if (active) setError(`Could not initialize file drag-and-drop: ${errorMessage(reason)}`)
      })
    return () => {
      active = false
      unlisten?.()
    }
  }, [])

  const addRecent = useCallback((path: string, fileName: string) => {
    setRecentFiles((current) => [
      { path, fileName },
      ...current.filter((item) => item.path !== path),
    ].slice(0, 12))
  }, [])

  const inspectPath = useCallback(async (path: string): Promise<MetadataRecord> => {
    return invoke<MetadataRecord>('inspect_image', { path })
  }, [])

  const processPaths = useCallback(async (paths: string[], batch: boolean, append = false) => {
    const alreadyQueued = new Set(append ? batchItems.map((item) => item.path) : [])
    const uniquePaths = [...new Set(paths)].filter((path) => !alreadyQueued.has(path))
    if (uniquePaths.length === 0) return
    setError(null)
    if (!batch && !append && uniquePaths.length === 1) {
      setActiveView('inspector')
      setLoading(true)
      try {
        const result = await inspectPath(uniquePaths[0]!)
        setRecord(result)
        addRecent(result.path, result.fileName)
      } catch (reason) {
        setRecord(null)
        setError(errorMessage(reason))
      } finally {
        setLoading(false)
      }
      return
    }

    setActiveView('batch')
    const items: BatchItem[] = uniquePaths.map((path) => ({
      path,
      fileName: path.split(/[\\/]/).pop() || path,
      status: 'queued',
    }))
    setBatchItems((current) => append ? [...current, ...items] : items)
    let nextIndex = 0
    const workers = Array.from({ length: Math.min(2, items.length) }, async () => {
      while (nextIndex < items.length) {
        const index = nextIndex
        nextIndex += 1
        const item = items[index]!
        setBatchItems((current) =>
          current.map((entry) => entry.path === item.path ? { ...entry, status: 'processing' } : entry),
        )
        try {
          const result = await inspectPath(item.path)
          addRecent(result.path, result.fileName)
          setBatchItems((current) =>
            current.map((entry) =>
              entry.path === item.path ? { ...entry, status: 'complete', record: result } : entry,
            ),
          )
        } catch (reason) {
          setBatchItems((current) =>
            current.map((entry) =>
              entry.path === item.path
                ? { ...entry, status: 'failed', error: errorMessage(reason) }
                : entry,
            ),
          )
        }
      }
    })
    await Promise.all(workers)
  }, [addRecent, batchItems, inspectPath])
  processPathsRef.current = (paths, batch) => processPaths(paths, batch, activeView === 'batch')

  async function chooseImages(multiple = false) {
    setError(null)
    try {
      const selected = await open({
        multiple,
        directory: false,
        filters: [{ name: 'Supported images', extensions: SUPPORTED_EXTENSIONS }],
      })
      if (!selected) return
      const paths = Array.isArray(selected) ? selected : [selected]
      await processPaths(paths, multiple || paths.length > 1, activeView === 'batch')
    } catch (reason) {
      setError(errorMessage(reason))
    }
  }

  async function exportRecords(records: MetadataRecord[], format: 'json' | 'csv') {
    if (records.length === 0) return
    setExporting(true)
    try {
      const target = await save({
        defaultPath: records.length === 1
          ? `${records[0]!.fileName}.${format}`
          : `metascope-export.${format}`,
        filters: [{ name: format.toUpperCase(), extensions: [format] }],
      })
      if (!target) return
      await invoke('export_metadata', {
        request: { path: target, format, records },
      })
      setSuccessMessage(`Metadata exported to ${target}`)
      window.setTimeout(() => setSuccessMessage(''), 3500)
    } catch (reason) {
      setError(errorMessage(reason))
    } finally {
      setExporting(false)
    }
  }

  async function copyAll() {
    if (!record) return
    try {
      await navigator.clipboard.writeText(metadataAsJson([record]))
      setCopyState(true)
      window.setTimeout(() => setCopyState(false), 1400)
    } catch {
      setError('Could not access the system clipboard.')
    }
  }

  async function openMap() {
    if (!mapConfirmation) return
    try {
      await invoke('open_external_map', {
        latitude: mapConfirmation.latitude,
        longitude: mapConfirmation.longitude,
      })
      setMapConfirmation(null)
    } catch (reason) {
      setError(errorMessage(reason))
    }
  }

  async function openSourceRepository() {
    setSourceLinkError(null)
    try {
      await invoke('open_source_repository')
    } catch (reason) {
      setSourceLinkError(`Could not open the project repository: ${errorMessage(reason)}`)
    }
  }

  async function openLatestRelease() {
    try {
      await invoke('open_latest_release')
    } catch (reason) {
      setError(`Could not open the latest release page: ${errorMessage(reason)}`)
    }
  }

  function acknowledgePrivacyNotice() {
    try {
      localStorage.setItem(PRIVACY_NOTICE_KEY, 'true')
      setShowPrivacyNotice(false)
    } catch (reason) {
      setError(`Could not save this preference; the notice may appear again next time. ${errorMessage(reason)}`)
      setShowPrivacyNotice(false)
    }
  }

  const displayedTags = useMemo(() => {
    if (!record) return []
    const query = search.trim().toLowerCase()
    if (!query) return record.tags
    return record.tags.filter((tag) => `${tag.key} ${valueToString(tag.value)}`.toLowerCase().includes(query))
  }, [record, search])

  const filteredBatch = useMemo(() => {
    const query = filter.trim().toLowerCase()
    const filtered = batchItems.filter((item) =>
      `${item.fileName} ${item.record?.format ?? ''} ${item.record?.cameraModel ?? ''}`
        .toLowerCase()
        .includes(query),
    )
    return filtered.sort((a, b) => {
      const recordA = a.record
      const recordB = b.record
      let comparison = 0
      switch (sortKey) {
        case 'fileName':
          comparison = a.fileName.localeCompare(b.fileName)
          break
        case 'format':
          comparison = (recordA?.format ?? '').localeCompare(recordB?.format ?? '')
          break
        case 'resolution':
          comparison = ((recordA?.width ?? 0) * (recordA?.height ?? 0)) - ((recordB?.width ?? 0) * (recordB?.height ?? 0))
          break
        case 'fileSize':
          comparison = (recordA?.fileSize ?? 0) - (recordB?.fileSize ?? 0)
          break
        case 'camera':
          comparison = (recordA?.cameraModel ?? '').localeCompare(recordB?.cameraModel ?? '')
          break
        case 'date':
          comparison = (recordA?.dateTaken ?? '').localeCompare(recordB?.dateTaken ?? '')
          break
        case 'gps':
          comparison = Number(Boolean(recordA && hasGps(recordA))) - Number(Boolean(recordB && hasGps(recordB)))
          break
      }
      return sortAscending ? comparison : -comparison
    })
  }, [batchItems, filter, sortAscending, sortKey])

  function navigate(view: ViewName) {
    setError(null)
    setActiveView(view)
  }

  function showRecord(item: BatchItem) {
    if (item.record) {
      setRecord(item.record)
      setSearch('')
      setActiveView('inspector')
    } else if (item.status === 'failed') {
      setError(`${item.fileName}: ${item.error ?? 'Could not inspect this file.'}`)
    }
  }

  const exportableRecords = batchItems.flatMap((item) => item.record ? [item.record] : [])
  const completedBatchCount = batchItems.filter((item) => item.status === 'complete').length
  const failedBatchCount = batchItems.filter((item) => item.status === 'failed').length

  return (
    <div className="app-shell">
      <TitleBar />
      {updateNotice && (
        <div className={`update-banner ${updateNotice.type === 'error' ? 'update-banner-error' : ''}`}
          role={updateNotice.type === 'error' ? 'alert' : 'status'}
        >
          <span>
            {updateNotice.type === 'available'
              ? `Version ${updateNotice.version} is available (installed: v${appVersion}).`
              : `Update check failed: ${updateNotice.message}`}
          </span>
          {updateNotice.type === 'available' ? (
            <button className="update-banner-action" onClick={() => void openLatestRelease()}>
              View release <ExternalLink size={13} />
            </button>
          ) : (
            <button
              className="update-banner-action"
              onClick={() => checkForUpdatesRef.current()}
              disabled={checkingUpdates}
            >
              {checkingUpdates ? 'Checking…' : 'Retry'}
            </button>
          )}
          <button
            className="update-banner-dismiss"
            onClick={() => setUpdateNotice(null)}
            aria-label="Dismiss update notice"
          >
            <X size={14} />
          </button>
        </div>
      )}
      <div className="app-body">
        <Sidebar active={activeView} onNavigate={navigate} recentFiles={recentFiles} version={appVersion} />
        <main className="workspace">
          {error && (
            <div className="error-banner" role="alert">
              <AlertCircle size={15} />
              <span>{error}</span>
              <button onClick={() => setError(null)} aria-label="Dismiss error"><X size={14} /></button>
            </div>
          )}
          {successMessage && (
            <div className="success-banner" role="status">
              <Check size={15} />
              <span>{successMessage}</span>
              <button onClick={() => setSuccessMessage('')} aria-label="Dismiss notification"><X size={14} /></button>
            </div>
          )}
          {activeView === 'overview' && (
            <Overview
              recentFiles={recentFiles}
              onOpen={() => void chooseImages(false)}
              onBatch={() => void chooseImages(true)}
              onRecent={(path) => void processPaths([path], false)}
              onNavigate={(view) => void navigate(view)}
            />
          )}
          {activeView === 'inspector' && (
            <Inspector
              key={record?.path ?? 'empty'}
              record={record}
              loading={loading}
              search={search}
              onSearch={setSearch}
              filteredTags={displayedTags}
              onOpen={() => void chooseImages(false)}
              onExport={(format) => record && void exportRecords([record], format)}
              onCopy={() => void copyAll()}
              copyState={copyState}
              onOpenMap={(latitude, longitude) => setMapConfirmation({ latitude, longitude })}
            />
          )}
          {activeView === 'batch' && (
            <BatchView
              items={filteredBatch}
              allCount={batchItems.length}
              completedCount={completedBatchCount}
              failedCount={failedBatchCount}
              filter={filter}
              onFilter={setFilter}
              onAdd={() => void chooseImages(true)}
              onSelect={showRecord}
              onSort={(key) => {
                if (key === sortKey) setSortAscending((value) => !value)
                else {
                  setSortKey(key)
                  setSortAscending(true)
                }
              }}
              sortKey={sortKey}
              ascending={sortAscending}
              onExport={(format) => void exportRecords(exportableRecords, format)}
              exporting={exporting}
            />
          )}
          {activeView === 'recent' && (
            <RecentView
              recentFiles={recentFiles}
              onOpen={(path) => void processPaths([path], false)}
              onBrowse={() => void chooseImages(false)}
            />
          )}
          {dragging && (
            <div className="drop-overlay">
              <div className="drop-overlay-panel">
                <FolderOpen size={22} />
                <strong>Drop images to inspect</strong>
                <span>Files stay on this device</span>
              </div>
            </div>
          )}
        </main>
      </div>
      {mapConfirmation && (
        <div className="modal-backdrop" role="presentation" onMouseDown={(event) => {
          if (event.target === event.currentTarget) setMapConfirmation(null)
        }}>
          <div className="confirm-dialog" role="dialog" aria-modal="true" aria-labelledby="map-dialog-title">
            <div className="dialog-icon"><MapPin size={17} /></div>
            <h2 id="map-dialog-title">Open location in a map?</h2>
            <p>This will open OpenStreetMap in your browser and share these coordinates with that website.</p>
            <div className="coordinate-preview">
              <span>{mapConfirmation.latitude.toFixed(6)}</span>
              <span>{mapConfirmation.longitude.toFixed(6)}</span>
            </div>
            <div className="dialog-actions">
              <button className="secondary-button" onClick={() => setMapConfirmation(null)}>Cancel</button>
              <button className="primary-button" onClick={() => void openMap()}>Open map <span>↗</span></button>
            </div>
          </div>
        </div>
      )}
      {showPrivacyNotice && (
        <div className="modal-backdrop privacy-notice-backdrop">
          <section
            className="confirm-dialog privacy-notice-dialog"
            role="dialog"
            aria-modal="true"
            aria-labelledby="privacy-notice-title"
            aria-describedby="privacy-notice-copy"
          >
            <div className="dialog-icon"><ShieldCheck size={17} /></div>
            <h2 id="privacy-notice-title">Local by design</h2>
            <p id="privacy-notice-copy">
              Images and metadata stay on this device. Once a day Metascope checks GitHub for a newer release;
              that request does not include your files or metadata. GPS coordinates go to OpenStreetMap only
              if you choose “Open map” and confirm.
            </p>
            <div className="privacy-source-row">
              <span>Project source repository</span>
              <button className="privacy-source-link" onClick={() => void openSourceRepository()}>
                nexi449/Metascope <ExternalLink size={13} />
              </button>
            </div>
            {sourceLinkError && <p className="privacy-dialog-error" role="alert">{sourceLinkError}</p>}
            <div className="dialog-actions">
              <button className="primary-button" onClick={acknowledgePrivacyNotice} autoFocus>
                Understood
              </button>
            </div>
          </section>
        </div>
      )}
    </div>
  )
}

function errorMessage(reason: unknown): string {
  if (typeof reason === 'string') return reason
  if (reason instanceof Error) return reason.message
  return 'An unexpected error occurred while processing the file.'
}

export default App
