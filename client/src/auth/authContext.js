import { createContext } from 'react'

// A context makes the logged-in user available to every component
// (sidebar, pages, route guard) without passing it down by hand.
export const AuthContext = createContext(null)
