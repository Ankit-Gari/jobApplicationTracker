import { useNavigate } from 'react-router-dom'
import { useAppData } from '../state/AppDataContext'
import { blank } from './ui'

/* Shared by the page header's "Add new" button and the sidebar's "Add New" nav
   item — both used to call the same
   `setState({ view: 'form', draft: blank(), selId: null })`. */

export function useStartNewApplication() {
  const { setState } = useAppData()
  const navigate = useNavigate()
  return function startNew() {
    setState({ draft: blank(), selId: null })
    navigate('/applications/new')
  }
}
