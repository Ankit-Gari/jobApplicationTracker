import { Navigate } from 'react-router-dom'
import { useAppData } from '../state/AppDataContext'
import SignInGate from '../components/SignInGate'

/* ─────────────────────────────────────────────────────────────────────────
   Route: /demo — the shareable link F1's demo mode will live behind.

   The URL is reserved and routable now so it can go straight into a resume or
   a README once F1 ships. Demo mode itself does not exist yet, so a signed-out
   visitor still gets the sign-in gate — the §0.2 wall is unchanged by this
   refactor. F1 replaces the body of this component with the seeded, read-only
   demo dashboard; the URL stays put.

   Note this route sits OUTSIDE the signed-in shell so it stays reachable
   without a session, which is the whole point of it.
   ───────────────────────────────────────────────────────────────────────── */

export default function DemoLanding() {
  const { signedIn } = useAppData()
  if (signedIn) return <Navigate to="/dashboard" replace />
  return <SignInGate />
}
