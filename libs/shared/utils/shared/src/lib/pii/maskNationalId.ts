// Imports nothing on purpose: logging-next runs in the Edge runtime.

// borrowed from here https://github.com/HermannBjorgvin/Kennitala/blob/1.2.6/kennitala.js#L150
function isPerson(kt: string) {
  const d = Number.parseInt(kt.substring(0, 2), 10)
  const m = Number.parseInt(kt.substring(2, 4), 10)

  return d > 0 && d <= 31 && m > 0 && m <= 12
}

const nationalIdRegexp = /\b\d{6}-?\d{4}\b/g

// A callback replace masks each match where it was found. Replacing by the
// matched string would hit its first occurrence instead, even inside a longer
// token, and leave the real one in place.
export const maskNationalId = (text: string): string => {
  const isProd = process.env['NODE_ENV'] === 'production'

  return text.replace(nationalIdRegexp, (match) => {
    if (isPerson(match)) {
      return isProd ? '--MASKED--' : `**REMOVE_PII: ${match}**`
    }
    return match
  })
}
