// The only file in the client that calls fetch().
// Every Express error looks like { error: "French message", code: "STABLE_CODE" }.

export class ApiError extends Error {
  constructor(status, code, message) {
    super(message)
    this.name = 'ApiError'
    this.status = status // HTTP status (0 = no response at all)
    this.code = code // stable code the UI can test
  }
}

// Called when Express answers 401 AUTH_REQUIRED (session expired or logged
// out in another tab). AuthProvider registers a function that clears the user,
// which sends the student back to the login page.
let onUnauthorized = null
export function setUnauthorizedHandler(handler) {
  onUnauthorized = handler
}

// signal: an AbortSignal, to cancel a long request (AI drafts)
export async function request(path, { method = 'GET', json, formData, signal } = {}) {
  const options = { method, headers: {}, signal }

  if (json !== undefined) {
    options.headers['Content-Type'] = 'application/json'
    options.body = JSON.stringify(json)
  } else if (formData) {
    // No Content-Type here: the browser adds it, with the multipart boundary.
    options.body = formData
  }

  let response
  try {
    response = await fetch(`/api${path}`, options)
  } catch (err) {
    if (err?.name === 'AbortError') throw new ApiError(0, 'ABORTED', 'Demande annulée.')
    throw new ApiError(
      0,
      'NETWORK_ERROR',
      'Impossible de joindre le serveur. Vérifiez votre connexion.',
    )
  }

  if (response.status === 204) return null

  let data = null
  try {
    data = await response.json()
  } catch {
    // The body was not JSON: handled below.
  }

  if (!response.ok) {
    if (data && typeof data.error === 'string') {
      if (data.code === 'AUTH_REQUIRED' && onUnauthorized) onUnauthorized()
      throw new ApiError(response.status, data.code ?? 'UNKNOWN_ERROR', data.error)
    }
    // No { error } body: something between the browser and Express failed
    // (for example Express is stopped and the Vite proxy answers instead).
    throw new ApiError(
      response.status,
      'SERVER_UNREACHABLE',
      'Le serveur ne répond pas. Réessayez dans un instant.',
    )
  }

  return data
}
