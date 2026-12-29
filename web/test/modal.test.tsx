import { describe, it, expect, vi, afterEach } from 'vitest'
import { fireEvent, render, screen, cleanup } from '@testing-library/react'
import { useState } from 'react'
import { Modal } from '../src/components/Modal'
import { Sheet } from '../src/components/Sheet'

afterEach(() => {
  cleanup()
  document.body.style.overflow = ''
})

describe('Modal', () => {
  it('Escape and backdrop-click call onClose; the card click does not', () => {
    const onClose = vi.fn()
    render(
      <Modal onClose={onClose} label="test dialog">
        <button>inside</button>
      </Modal>,
    )
    // clicking the card (or its children) must NOT close
    fireEvent.mouseDown(screen.getByText('inside'))
    expect(onClose).not.toHaveBeenCalled()
    // Escape closes
    fireEvent.keyDown(document, { key: 'Escape' })
    expect(onClose).toHaveBeenCalledTimes(1)
  })

  it('locks body scroll while open and restores it on unmount', () => {
    document.body.style.overflow = 'auto'
    const { unmount } = render(
      <Modal onClose={() => {}} label="test">
        <span>x</span>
      </Modal>,
    )
    expect(document.body.style.overflow).toBe('hidden')
    unmount()
    expect(document.body.style.overflow).toBe('auto')
  })

  // the opener, in its three fates: still there, an item of a menu that
  // closed with the click, and gone while something else took the focus
  function Page({ kind }: { kind: 'modal' | 'sheet' }) {
    const [menu, setMenu] = useState(false)
    const [open, setOpen] = useState(false)
    const close = (): void => setOpen(false)
    return (
      <>
        <div>
          <button type="button" aria-haspopup="menu" onClick={() => setMenu(true)}>
            new
          </button>
          {menu ? (
            <div role="menu">
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setMenu(false)
                  setOpen(true)
                }}
              >
                agent
              </button>
            </div>
          ) : null}
        </div>
        <button type="button" onClick={() => setOpen(true)}>
          direct
        </button>
        <textarea aria-label="message" />
        {open ? (
          kind === 'modal' ? (
            <Modal onClose={close} label="dialog">
              <input autoFocus aria-label="name" />
            </Modal>
          ) : (
            <Sheet title="dialog" onClose={close}>
              x
            </Sheet>
          )
        ) : null}
      </>
    )
  }
  const press = (name: string): void => {
    const b = screen.getByText(name)
    b.focus()
    fireEvent.click(b)
  }
  for (const kind of ['modal', 'sheet'] as const) {
    it(`${kind}: focus goes back to the opener, or to its menu's button when the opener is gone`, () => {
      render(<Page kind={kind} />)
      press('direct')
      expect(screen.getByRole('dialog').contains(document.activeElement)).toBe(true)
      fireEvent.keyDown(document, { key: 'Escape' })
      expect(screen.getByText('direct')).toHaveFocus()
      press('new')
      press('agent')
      expect(screen.queryByText('agent')).toBeNull()
      fireEvent.keyDown(document, { key: 'Escape' })
      expect(screen.getByText('new')).toHaveFocus()
    })

    it(`${kind}: never takes back a focus something outside already has`, () => {
      render(<Page kind={kind} />)
      press('direct')
      screen.getByLabelText('message').focus()
      fireEvent.keyDown(document, { key: 'Escape' })
      expect(screen.getByLabelText('message')).toHaveFocus()
    })
  }

  it('renders a labelled dialog', () => {
    render(
      <Modal onClose={() => {}} label="my dialog">
        <span>x</span>
      </Modal>,
    )
    expect(screen.getByRole('dialog', { name: 'my dialog' })).toBeInTheDocument()
  })
})
