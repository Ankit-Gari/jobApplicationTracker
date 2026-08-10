import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom'
import { AppDataProvider } from './state/AppData'
import { useAppData } from './state/AppDataContext'
import AppShell from './components/AppShell'
import SignInGate from './components/SignInGate'
import Dashboard from './views/Dashboard'
import ApplicationList from './views/ApplicationList'
import ApplicationForm from './views/ApplicationForm'
import DemoLanding from './views/DemoLanding'
import Placeholder from './views/Placeholder'

/* ─────────────────────────────────────────────────────────────────────────
   AppTrack — job application tracker.
   Ported from the Claude Design component "ApplicationTracker.dc.html"
   (Modernist design system); the Modernist CSS classes/tokens live in
   design-system.css.

   This file is the router shell only. The views live in src/views, the shared
   chrome in src/components, and all shared state and Supabase access in
   src/state/AppData.jsx + src/db.js.

   Route map — a 1:1 translation of the old `view` string, plus two reserved
   URLs the PRD needs:
     view 'dashboard' → /dashboard
     view 'all'       → /applications, /applications/:id
     view 'rejected'  → /rejected
     view 'form'      → /applications/new, /applications/:id/edit
     (new)            → /demo      F1 demo mode, reserved, public
     (new)            → /parse     F5 paste-to-parse, reserved
     (new)            → /settings  F12 profile, reserved

   Signed out → the centered sign-in gate only (PRD §0.2), unchanged.
   Signed in  → live Supabase data scoped to the user (RLS).
   ───────────────────────────────────────────────────────────────────────── */

function AppRoutes() {
  const { sessionChecked, signedIn } = useAppData()

  // No session yet (still checking): no dashboard, no sidebar, no data.
  if (!sessionChecked) {
    return <div style={{ minHeight: '100vh', background: 'var(--color-bg)' }} />
  }

  return (
    <Routes>
      {/* Outside the gate on purpose — F1's demo link must work signed out. */}
      <Route path="/demo" element={<DemoLanding />} />

      {signedIn ? (
        <Route element={<AppShell />}>
          <Route path="/" element={<Navigate to="/dashboard" replace />} />
          <Route path="/dashboard" element={<Dashboard />} />
          <Route path="/applications" element={<ApplicationList mode="all" />} />
          <Route path="/applications/new" element={<ApplicationForm />} />
          <Route path="/applications/:id" element={<ApplicationList mode="all" />} />
          <Route path="/applications/:id/edit" element={<ApplicationForm />} />
          <Route path="/rejected" element={<ApplicationList mode="rejected" />} />
          <Route path="/parse" element={<Placeholder title="Parse a message" sub="Paste-to-parse" feature="F5 lands in Phase 2" />} />
          <Route path="/settings" element={<Placeholder title="Settings" sub="Academic profile" feature="F12 lands in Phase 2" />} />
          <Route path="*" element={<Navigate to="/dashboard" replace />} />
        </Route>
      ) : (
        // Every other URL falls through to the gate, exactly as before.
        <Route path="*" element={<SignInGate />} />
      )}
    </Routes>
  )
}

export default function App() {
  return (
    <AppDataProvider>
      <BrowserRouter>
        <AppRoutes />
      </BrowserRouter>
    </AppDataProvider>
  )
}
