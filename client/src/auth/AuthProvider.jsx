import { useCallback, useEffect, useMemo, useState } from 'react'
import * as authApi from '../api/auth.js'
import { setUnauthorizedHandler } from '../api/http.js'

import { AuthContext } from './authContext.js'

export function AuthProvider({ children }) {
  // undefined = still asking Express, null = nobody logged in
  const [user, setUser] = useState(undefined)
  const [checkError, setCheckError] = useState(null)
  const [checkKey, setCheckKey] = useState(0)

  useEffect(() => {
    let cancelled = false
    authApi
      .getMe()
      .then((me) => !cancelled && setUser(me))
      .catch((err) => {
        if (cancelled) return
        if (err.code === 'AUTH_REQUIRED') setUser(null)
        else setCheckError(err) // server down: do not pretend the student is logged out
      })
    return () => {
      cancelled = true
    }
  }, [checkKey])

  useEffect(() => {
    setUnauthorizedHandler(() => setUser(null))
    return () => setUnauthorizedHandler(null)
  }, [])

  const retryCheck = useCallback(() => {
    setCheckError(null)
    setUser(undefined)
    setCheckKey((key) => key + 1)
  }, [])

  const login = useCallback(async (email, password) => {
    setUser(await authApi.login(email, password))
  }, [])

  const register = useCallback(async (name, email, password) => {
    setUser(await authApi.register(name, email, password))
  }, [])

  const logout = useCallback(async () => {
    try {
      await authApi.logout()
    } finally {
      setUser(null)
    }
  }, [])

  // Optimistic: the screen changes at once, and goes back if saving fails.
  // Rejects with the error so the caller can say so.
  const updatePreferences = useCallback(async (changes) => {
    let previous
    setUser((current) => {
      previous = current?.preferences
      return current && { ...current, preferences: { ...current.preferences, ...changes } }
    })
    try {
      setUser(await authApi.updatePreferences(changes))
    } catch (err) {
      setUser((current) => current && { ...current, preferences: previous })
      throw err
    }
  }, [])

  const value = useMemo(
    () => ({ user, checkError, retryCheck, login, register, logout, updatePreferences }),
    [user, checkError, retryCheck, login, register, logout, updatePreferences],
  )
  return <AuthContext value={value}>{children}</AuthContext>
}
