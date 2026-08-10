import { createContext, useContext } from 'react'

/* Context + accessor kept in their own module so AppData.jsx exports only the
   provider component (React Fast Refresh requires component-only modules). */

export const AppDataContext = createContext(null)

export function useAppData() {
  const ctx = useContext(AppDataContext)
  if (!ctx) throw new Error('useAppData must be used inside <AppDataProvider>')
  return ctx
}
