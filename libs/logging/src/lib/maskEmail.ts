const isProd = process.env['NODE_ENV'] === 'production'
const replaceString = isProd ? '--MASKED--' : '**REMOVE_PII: $&**'

// An address with a dotted domain that ends in letters, so version strings
// such as `sequelize@6.37.8` and scoped package names such as `@nestjs/core`
// are left alone. A match starts only where a run of address characters
// starts, and every part has an upper bound (64 characters before the @, as in
// RFC 5321, and DNS label lengths after it), so masking takes linear time even
// on a large request body with no address in it.
const emailRegexp =
  /(?<![\p{L}\p{N}._%+-])[\p{L}\p{N}._%+-]{1,64}@(?:[\p{L}\p{N}](?:[\p{L}\p{N}-]{0,61}[\p{L}\p{N}])?\.){1,8}\p{L}{2,63}/gu

/** Masks every email address in `text`. */
export const maskEmail = (text: string) =>
  text.replace(emailRegexp, replaceString)
