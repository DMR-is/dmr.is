import { getAdvertImageHosts, isAdvertPdfRequest } from './pdf-requests'

const HOSTS = new Set(['adverts.stjornartidindi.is'])

const image = (url: string) => ({ url, resourceType: 'image' })

describe('isAdvertPdfRequest', () => {
  it.each([
    'https://adverts.stjornartidindi.is/assets/a.png',
    'https://ADVERTS.stjornartidindi.is/assets/a b.png',
    'data:image/png;base64,iVBORw0KGgo=',
  ])('loads the advert image %s', (url) => {
    expect(isAdvertPdfRequest(image(url), HOSTS)).toBe(true)
  })

  it('loads the page itself and the fonts in its styles', () => {
    expect(
      isAdvertPdfRequest(
        { url: 'about:blank', resourceType: 'document' },
        HOSTS,
      ),
    ).toBe(true)
    expect(
      isAdvertPdfRequest(
        { url: 'data:font/woff2;base64,d09G', resourceType: 'font' },
        HOSTS,
      ),
    ).toBe(true)
  })

  it('loads nothing else', () => {
    expect(isAdvertPdfRequest(image('https://example.is/a.png'), HOSTS)).toBe(
      false,
    )
    expect(
      isAdvertPdfRequest(
        {
          url: 'https://adverts.stjornartidindi.is/a.css',
          resourceType: 'stylesheet',
        },
        HOSTS,
      ),
    ).toBe(false)
  })
})

describe('getAdvertImageHosts', () => {
  const original = process.env.ADVERTS_CDN_URL

  afterEach(() => {
    if (original === undefined) {
      delete process.env.ADVERTS_CDN_URL
    } else {
      process.env.ADVERTS_CDN_URL = original
    }
  })

  it('has the hosts of the journal', () => {
    delete process.env.ADVERTS_CDN_URL

    expect([...getAdvertImageHosts()]).toEqual([
      'adverts.stjornartidindi.is',
      'www.stjornartidindi.is',
      'stjornartidindi.is',
    ])
  })

  it('adds the host that uploads get in this environment', () => {
    process.env.ADVERTS_CDN_URL = 'https://adverts.dev.example.is/files'

    expect(getAdvertImageHosts().has('adverts.dev.example.is')).toBe(true)
  })

  it('leaves out an address that cannot be read', () => {
    process.env.ADVERTS_CDN_URL = 'adverts'

    expect(getAdvertImageHosts().size).toBe(3)
  })
})
