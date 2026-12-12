import { use } from 'react'
import { AuthContext } from './authContext.js'

export function useAuth() {
  return use(AuthContext)
}
