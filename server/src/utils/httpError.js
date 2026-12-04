// Builds an Error carrying an HTTP status and a stable code.
// The error handler in index.js turns it into { error, code }.
// `expose = true` lets it show the message of a 5xx error.
export function httpError(status, message, code, expose = false) {
  const err = new Error(message);
  err.status = status;
  err.code = code;
  err.expose = expose;
  return err;
}
