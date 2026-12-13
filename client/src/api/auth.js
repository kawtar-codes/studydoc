import { request } from './http.js'

// The session lives in an httpOnly cookie that the browser sends by itself:
// these functions never see or store any token.

export function getMe() {
  return request('/auth/me')
}

export function login(email, password) {
  return request('/auth/login', { method: 'POST', json: { email, password } })
}

export function register(name, email, password) {
  return request('/auth/register', {
    method: 'POST',
    json: { name, email, password },
  })
}

export function logout() {
  return request('/auth/logout', { method: 'POST' })
}

// Saves display preferences (e.g. { showSources: true }) and returns the user
export function updatePreferences(preferences) {
  return request('/auth/me/preferences', { method: 'PATCH', json: preferences })
}
