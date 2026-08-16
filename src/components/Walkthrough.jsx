import { useEffect, useRef } from 'react'
import { driver } from 'driver.js'
import 'driver.js/dist/driver.css'
import { useAppData } from '../state/AppDataContext'

/* ─────────────────────────────────────────────────────────────────────────
   F3 — four-step click-through, using driver.js (not hand-built).

   Auto-starts once on a first demo visit; dismissal persists in
   localStorage. "Replay tour" in the page header bumps `tourNonce`, which
   re-runs it regardless.

   All four targets must exist simultaneously, so the tour opens the detail
   aside for the first application before starting — that is what puts the
   eligibility verdict and the stage timeline on screen next to the nav and
   the deadlines panel.
   ───────────────────────────────────────────────────────────────────────── */

const SEEN_KEY = 'apptrack-tour-seen'

const STEPS = [
  {
    element: '[data-tour="parse"]',
    popover: {
      title: 'Paste any placement message here',
      description: 'WhatsApp forward, email, JD — paste the raw text and the system extracts every field. No retyping.',
      side: 'right',
    },
  },
  {
    element: '[data-elig-panel]',
    popover: {
      title: 'It checks whether you actually qualify',
      description: 'Every application is scored against your profile — CGPA, board percentages, branch. You are only interrupted when a cutoff rules you out, and only while adding it. The reasoning stays here if you want to look it up later.',
      side: 'left',
    },
  },
  {
    element: '[data-tour="stages"]',
    popover: {
      title: 'Track each company’s rounds separately',
      description: 'Companies run different processes. Add, rename, reorder or insert rounds, and set the date once a round is actually scheduled.',
      side: 'left',
    },
  },
  {
    element: '[data-deadlines]',
    popover: {
      title: 'Never miss a deadline',
      description: 'Registration cut-offs and scheduled rounds in one list, soonest first. Red under 24 hours, amber under 72.',
      side: 'bottom',
    },
  },
]

export default function Walkthrough() {
  const { state, select, isDemo, tourNonce } = useAppData()
  const ranFor = useRef(-1)

  useEffect(() => {
    if (!state.apps.length) return
    const replay = tourNonce > 0 && ranFor.current !== tourNonce
    const firstDemoVisit = isDemo && !localStorage.getItem(SEEN_KEY) && ranFor.current === -1
    if (!replay && !firstDemoVisit) return
    ranFor.current = tourNonce

    // Open the detail aside so steps 2 and 3 have something to point at.
    if (!state.selId) select(state.apps[0].id)

    const t = setTimeout(() => {
      const steps = STEPS.filter((s) => document.querySelector(s.element))
      if (!steps.length) return
      const d = driver({
        showProgress: true,
        allowClose: true,
        nextBtnText: 'Next',
        prevBtnText: 'Back',
        doneBtnText: 'Got it',
        steps,
        onDestroyed: () => localStorage.setItem(SEEN_KEY, '1'),
      })
      d.drive()
    }, 350) // let the aside mount before measuring
    return () => clearTimeout(t)
  }, [state.apps.length, tourNonce]) // eslint-disable-line react-hooks/exhaustive-deps

  return null
}
