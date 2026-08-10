import { useStartNewApplication } from '../lib/useStartNewApplication'
import { useAppData } from '../state/AppDataContext'

/* The bar at the top of <main>. Title/subtitle are view-specific; the
   "Add new" action is identical everywhere, so it lives here. */

export default function PageHeader({ title, sub }) {
  const onNew = useStartNewApplication()
  const { replayTour } = useAppData()
  return (
    <div style={{ display: 'flex', alignItems: 'flex-end', gap: 16, padding: '20px 24px 16px', borderBottom: '2px solid var(--color-divider)' }}>
      <div style={{ flex: 1, minWidth: 0 }}>
        <h3 style={{ margin: 0 }}>{title}</h3>
        <div style={{ fontSize: 12, color: 'color-mix(in srgb, var(--color-text) 55%, transparent)' }}>{sub}</div>
      </div>
      <button data-replay-tour onClick={replayTour} title="Replay the four-step walkthrough"
        style={{ background: 'none', border: 0, padding: '0 4px', cursor: 'pointer', font: 'inherit', fontSize: 12, color: 'color-mix(in srgb, var(--color-text) 55%, transparent)', textDecoration: 'underline' }}>
        Replay tour
      </button>
      <button className="btn btn-primary" onClick={onNew}>Add new</button>
    </div>
  )
}
