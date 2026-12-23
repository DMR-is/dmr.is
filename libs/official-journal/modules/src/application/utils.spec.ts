import { wordBufferToHtml } from './utils'

const mockConvertToHtml = jest.fn()

jest.mock('mammoth', () => ({
  __esModule: true,
  default: {
    convertToHtml: (...args: unknown[]) => mockConvertToHtml(...args),
    images: { imgElement: jest.fn() },
  },
}))

describe('wordBufferToHtml', () => {
  it('converts without the style map embedded in the document', async () => {
    mockConvertToHtml.mockResolvedValue({ value: '<p>Texti</p>', messages: [] })
    const buffer = Buffer.from('docx')

    await expect(wordBufferToHtml(buffer)).resolves.toBe('<p>Texti</p>')
    expect(mockConvertToHtml).toHaveBeenCalledWith(
      { buffer },
      expect.objectContaining({ includeEmbeddedStyleMap: false }),
    )
  })
})
