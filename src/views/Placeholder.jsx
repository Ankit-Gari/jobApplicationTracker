import PageHeader from '../components/PageHeader'
import { MUTED } from '../lib/ui'

/* ─────────────────────────────────────────────────────────────────────────
   Reserved routes with no implementation yet: /parse (F5) and /settings (F12).
   They exist so the route table is the shape the PRD needs and so later work
   is a component swap rather than a routing change. Neither is linked from the
   sidebar — you only reach them by typing the URL.
   ───────────────────────────────────────────────────────────────────────── */

export default function Placeholder({ title, sub, feature }) {
  return (
    <>
      <PageHeader title={title} sub={sub} />
      <div style={{ padding: '28px 24px', fontSize: 14, color: MUTED, maxWidth: 560 }}>
        Not built yet — {feature}. This route is reserved so the URL is stable.
      </div>
    </>
  )
}
