import { useEffect, useState } from 'react'
import { StoreProvider, useStore } from './store/CalendarStore'
import { SupabaseProvider } from './store/SupabaseStore'
import { AuthGate } from './components/AuthGate'
import { accentVars } from './lib/config'
import { navigateDate } from './lib/date'
import { useEventReminders } from './lib/reminders'
import { useLiveActivity } from './lib/liveActivity'
import { Sidebar } from './components/Sidebar'
import { TopBar } from './components/TopBar'
import { MonthView } from './components/MonthView'
import { TimeGridView } from './components/TimeGridView'
import { AgendaView } from './components/AgendaView'
import { YearView } from './components/YearView'
import { SchoolView } from './components/SchoolView'
import { EventModal } from './components/EventModal'
import { CommandPalette } from './components/CommandPalette'
import { SettingsModal } from './components/SettingsModal'
import { AIChat } from './components/AIChat'
import { ShortcutsModal } from './components/ShortcutsModal'
import { WatchApp } from './components/WatchApp'
import { SharedSync } from './components/SharedSync'
import { Toasts } from './components/Toasts'

function Shell() {
  const {
    ui,
    settings,
    view,
    cursor,
    setCursor,
    setView,
    goToday,
    openEditor,
    closeEditor,
    setPaletteOpen,
    setAiOpen,
    setSettingsOpen,
    setShortcutsOpen,
    visibleEvents,
    events,
    calendars,
  } = useStore()
  const [sidebarOpen, setSidebarOpen] = useState(false)

  useEventReminders(visibleEvents, settings)
  useLiveActivity(
    visibleEvents,
    calendars,
    settings,
    events.filter((event) => event.homework && !event.homework.done).length,
  )

  useEffect(() => {
    if (!settings.schoolMode && view === 'school') setView('month')
  }, [settings.schoolMode, view, setView])

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null
      const typing =
        target?.tagName === 'INPUT' ||
        target?.tagName === 'TEXTAREA' ||
        target?.tagName === 'SELECT' ||
        Boolean(target?.isContentEditable)
      const cmd = event.metaKey || event.ctrlKey

      if (event.key === 'Escape') {
        if (ui.shortcutsOpen) setShortcutsOpen(false)
        else if (ui.settingsOpen) setSettingsOpen(false)
        else if (ui.paletteOpen) setPaletteOpen(false)
        else if (ui.editor) closeEditor()
        else if (ui.aiOpen) setAiOpen(false)
        return
      }

      if (cmd && event.key.toLowerCase() === 'k') {
        event.preventDefault()
        if (!ui.editor && !ui.settingsOpen && !ui.shortcutsOpen) setPaletteOpen(!ui.paletteOpen)
        return
      }
      if (cmd && event.key.toLowerCase() === 'j') {
        event.preventDefault()
        if (!ui.editor && !ui.settingsOpen && !ui.shortcutsOpen) setAiOpen(!ui.aiOpen)
        return
      }
      if (typing) return

      if (ui.editor || ui.paletteOpen || ui.settingsOpen || ui.shortcutsOpen) return

      if (event.key === 'n' || event.key === 'N') {
        event.preventDefault()
        openEditor(null)
      } else if (event.key === 't' || event.key === 'T') {
        event.preventDefault()
        goToday()
      } else if (event.key === 'm' || event.key === 'M') {
        setView('month')
      } else if (event.key === 'w' || event.key === 'W') {
        setView('week')
      } else if (event.key === 'd' || event.key === 'D') {
        setView('day')
      } else if (event.key === 'a' || event.key === 'A') {
        setView('agenda')
      } else if (event.key === 'y' || event.key === 'Y') {
        setView('year')
      } else if ((event.key === 's' || event.key === 'S') && settings.schoolMode) {
        setView('school')
      } else if (event.key === '/') {
        event.preventDefault()
        setPaletteOpen(true)
      } else if (event.key === '?') {
        event.preventDefault()
        setShortcutsOpen(true)
      } else if (event.key === 'ArrowLeft') {
        event.preventDefault()
        setCursor(navigateDate(view, cursor, -1))
      } else if (event.key === 'ArrowRight') {
        event.preventDefault()
        setCursor(navigateDate(view, cursor, 1))
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [
    ui,
    settings,
    view,
    cursor,
    setCursor,
    setView,
    goToday,
    openEditor,
    closeEditor,
    setPaletteOpen,
    setAiOpen,
    setSettingsOpen,
    setShortcutsOpen,
  ])

  return (
    <div className="app" style={accentVars(settings.accent, settings.customAccent)}>
      <Sidebar open={sidebarOpen} onClose={() => setSidebarOpen(false)} />
      <main className="main">
        <TopBar onMenu={() => setSidebarOpen(true)} />
        <div className="workspace">
          <div className="view-area" key={view}>
            {view === 'month' && <MonthView />}
            {view === 'week' && <TimeGridView mode="week" />}
            {view === 'day' && <TimeGridView mode="day" />}
            {view === 'agenda' && <AgendaView />}
            {view === 'year' && <YearView />}
            {view === 'school' && settings.schoolMode && <SchoolView />}
          </div>
        </div>
      </main>
      {ui.editor && (
        <EventModal key={ui.editor.eventId || `${ui.editor.draft.start || 'new'}`} />
      )}
      {ui.paletteOpen && <CommandPalette />}
      {ui.settingsOpen && <SettingsModal />}
      <AIChat />
      {ui.shortcutsOpen && <ShortcutsModal />}
      <Toasts />
    </div>
  )
}

const watchMode =
  typeof window !== 'undefined' &&
  new URLSearchParams(window.location.search).get('watch') === '1'

export default function App() {
  return (
    <StoreProvider>
      <SupabaseProvider>
        {watchMode ? (
          <>
            <WatchApp />
            <SharedSync />
          </>
        ) : (
          <AuthGate>
            <Shell />
            <SharedSync />
          </AuthGate>
        )}
      </SupabaseProvider>
    </StoreProvider>
  )
}
