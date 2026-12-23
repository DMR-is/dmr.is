/** @jest-environment jsdom */
import { act } from 'react'
import { createRoot, Root } from 'react-dom/client'

import type { EditorV2 } from '@dmr.is/regulations-tools/EditorV2'
import type { HTMLText } from '@dmr.is/regulations-tools/types'

import { HTMLEditor } from './Editor'

type EditorProps = Parameters<typeof EditorV2>[0]

// Stands in for EditorV2: holds the text it would serialize, exposes the props
// it was given, and renders a focusable text area plus one of its own controls
// (as a dialog input or menu button would be) so blur can be tested.
let mockEditor: EditorProps
let mockText = ''
jest.mock('@dmr.is/regulations-tools/EditorV2', () => ({
  EditorV2: (props: EditorProps) => {
    props.valueRef.current = () => mockText as HTMLText
    mockEditor = props
    return (
      <div>
        <div data-testid="text" tabIndex={0} />
        <button data-testid="control" />
      </div>
    )
  },
}))
jest.mock('@dmr.is/regulations-tools/editorV2.css', () => ({}))
jest.mock('./Editor.css', () => ({ classes: {} }))

const mockLoggerError = jest.fn()
jest.mock('@dmr.is/logging-next', () => ({
  getLogger: () => ({
    error: (...args: unknown[]) => mockLoggerError(...args),
  }),
}))
jest.mock('@dmr.is/ui/components/island-is/AlertMessage', () => ({
  AlertMessage: ({ title }: { title: string }) => (
    <div data-testid="alert">{title}</div>
  ),
}))

// The real sanitiser, unless a test makes it fail
let mockSanitizeFails = false
jest.mock('@dmr.is/utils-shared/html/cleanLegacyHtml', () => {
  const actual = jest.requireActual('@dmr.is/utils-shared/html/cleanLegacyHtml')
  return {
    ...actual,
    sanitizeAdvertForDisplay: (html: string) => {
      if (mockSanitizeFails) throw new Error('Loading chunk failed')
      return actual.sanitizeAdvertForDisplay(html)
    },
  }
})

const type = (value: string) => {
  mockText = value
  act(() => mockEditor.onChange?.())
}

describe('HTMLEditor', () => {
  let container: HTMLDivElement
  let outside: HTMLButtonElement
  let root: Root
  const onChange = jest.fn()
  const onBlur = jest.fn()
  const handleUpload = jest.fn()

  const get = (id: string) =>
    container.querySelector(`[data-testid="${id}"]`) as HTMLElement
  const focus = (element: HTMLElement) => act(() => element.focus())

  beforeEach(() => {
    jest.useFakeTimers()
    ;(
      globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
    ).IS_REACT_ACT_ENVIRONMENT = true
    onChange.mockReset()
    onBlur.mockReset()
    mockLoggerError.mockReset()
    mockSanitizeFails = false
    mockText = ''
    container = document.createElement('div')
    outside = document.createElement('button')
    document.body.append(container, outside)
    root = createRoot(container)
    act(() =>
      root.render(
        <HTMLEditor
          onChange={onChange}
          onBlur={onBlur}
          handleUpload={handleUpload}
        />,
      ),
    )
  })

  afterEach(() => {
    act(() => root.unmount())
    container.remove()
    outside.remove()
    jest.useRealTimers()
  })

  it('reads the value once per pause in typing', () => {
    type('a')
    type('ab')
    type('abc')
    expect(onChange).not.toHaveBeenCalled()

    act(() => jest.advanceTimersByTime(249))
    expect(onChange).not.toHaveBeenCalled()

    act(() => jest.advanceTimersByTime(1))

    expect(onChange).toHaveBeenCalledTimes(1)
    expect(onChange).toHaveBeenCalledWith('abc')
  })

  it('flushes a pending change on blur, before onBlur', () => {
    focus(get('text'))
    type('abc')
    focus(outside)

    expect(onChange).toHaveBeenCalledWith('abc')
    expect(onBlur).toHaveBeenCalledWith('abc')
    expect(onChange.mock.invocationCallOrder[0]).toBeLessThan(
      onBlur.mock.invocationCallOrder[0],
    )

    act(() => jest.advanceTimersByTime(250))
    expect(onChange).toHaveBeenCalledTimes(1)
  })

  it("ignores focus moving into the editor's own controls", () => {
    focus(get('text'))
    type('abc')
    focus(get('control'))

    expect(onBlur).not.toHaveBeenCalled()

    focus(outside)

    expect(onBlur).toHaveBeenCalledTimes(1)
    expect(onBlur).toHaveBeenCalledWith('abc')
  })

  it('counts the next outside interaction as leaving when focus was lost without a blur', () => {
    focus(get('text'))
    type('abc')
    focus(get('control'))
    // Closing the table menu removes its focused button; jsdom, like some
    // browsers, fires no blur for that.
    act(() => get('control').remove())
    expect(onBlur).not.toHaveBeenCalled()

    act(() => {
      outside.dispatchEvent(new Event('pointerdown', { bubbles: true }))
    })
    act(() => jest.runOnlyPendingTimers())

    expect(onBlur).toHaveBeenCalledTimes(1)
    expect(onBlur).toHaveBeenCalledWith('abc')
  })

  it('counts focus moving outside as leaving when focus was lost without a blur', () => {
    focus(get('text'))
    type('abc')
    focus(get('control'))
    act(() => get('control').remove())

    focus(outside)
    act(() => jest.runOnlyPendingTimers())

    expect(onBlur).toHaveBeenCalledTimes(1)
    expect(onBlur).toHaveBeenCalledWith('abc')
  })

  it('does not count an outside press that leaves focus in the editor', () => {
    // A scrollbar, or a control that prevents default on mousedown
    focus(get('text'))
    act(() => {
      outside.dispatchEvent(new Event('pointerdown', { bubbles: true }))
    })
    act(() => jest.runOnlyPendingTimers())

    expect(onBlur).not.toHaveBeenCalled()
  })

  it('drops a pending outside check when the editor unmounts', () => {
    focus(get('text'))
    focus(get('control'))
    act(() => get('control').remove())
    act(() => {
      outside.dispatchEvent(new Event('pointerdown', { bubbles: true }))
    })
    act(() => root.unmount())
    act(() => jest.runOnlyPendingTimers())

    expect(onBlur).not.toHaveBeenCalled()
    root = createRoot(container)
  })

  it('does not count an outside interaction twice after a normal blur', () => {
    focus(get('text'))
    focus(outside)
    act(() => {
      outside.dispatchEvent(new Event('pointerdown', { bubbles: true }))
    })
    act(() => jest.runOnlyPendingTimers())

    expect(onBlur).toHaveBeenCalledTimes(1)
  })

  it('flushes a pending change on unmount', () => {
    type('abc')
    act(() => root.unmount())

    expect(onChange).toHaveBeenCalledWith('abc')
    root = createRoot(container)
  })

  it('calls the latest onChange prop', () => {
    const nextOnChange = jest.fn()
    type('abc')
    act(() =>
      root.render(
        <HTMLEditor
          onChange={nextOnChange}
          onBlur={onBlur}
          handleUpload={handleUpload}
        />,
      ),
    )

    act(() => jest.advanceTimersByTime(250))

    expect(onChange).not.toHaveBeenCalled()
    expect(nextOnChange).toHaveBeenCalledWith('abc')
  })

  it('passes no read-only state or toolbar override when editable', () => {
    expect(mockEditor.toolbar).toBeUndefined()
    expect(mockEditor.readOnly).toBeUndefined()
  })

  it('shows the stored HTML, sanitised, without an editor when readonly', async () => {
    act(() =>
      root.render(
        <HTMLEditor
          readonly
          defaultValue={
            '<table border="0" class="advertText"><tbody>' +
            '<tr class="advertSubSerial"><td valign="top">B deild</td></tr>' +
            '</tbody></table><font>Texti</font><p onclick="x()">a</p>'
          }
          handleUpload={handleUpload}
        />,
      ),
    )
    await act(async () => {
      await import('@dmr.is/utils-shared/html/cleanLegacyHtml')
    })

    expect(get('text')).toBeNull()
    expect(container.innerHTML).toContain(
      '<table border="0" class="advertText"><tbody>' +
        '<tr class="advertSubSerial"><td valign="top">B deild</td></tr>' +
        '</tbody></table>Texti<p>a</p>',
    )
  })

  it('shows an error instead of a blank text when the sanitiser fails to load', async () => {
    mockSanitizeFails = true
    act(() =>
      root.render(
        <HTMLEditor
          readonly
          defaultValue="<p>Texti</p>"
          handleUpload={handleUpload}
        />,
      ),
    )
    await act(async () => {
      await import('@dmr.is/utils-shared/html/cleanLegacyHtml')
    })

    expect(get('alert')).not.toBeNull()
    expect(container.innerHTML).not.toContain('Texti')
    expect(mockLoggerError).toHaveBeenCalledTimes(1)
  })

  it('flushes a pending change when switching to readonly', async () => {
    type('abc')
    act(() =>
      root.render(
        <HTMLEditor readonly onChange={onChange} handleUpload={handleUpload} />,
      ),
    )
    await act(async () => {
      await import('@dmr.is/utils-shared/html/cleanLegacyHtml')
    })

    expect(onChange).toHaveBeenCalledWith('abc')
  })

  it("passes the caller's uploader through", () => {
    expect(mockEditor.fileUploader).toBe(handleUpload)
  })

  it('does not call onChange on blur when nothing changed', () => {
    focus(get('text'))
    focus(outside)

    expect(onChange).not.toHaveBeenCalled()
    expect(onBlur).toHaveBeenCalledTimes(1)
  })
})
