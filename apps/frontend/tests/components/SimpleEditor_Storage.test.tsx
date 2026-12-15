import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, waitFor } from '@testing-library/react'
import { SimpleEditor } from '@/components/tiptap-templates/simple/simple-editor'
import { storageService } from '@/services/storageService'

vi.mock('@/context/AuthContext', () => ({
  useAuth: () => ({ user: { id: 'admin', role: 'admin', roles: ['admin'], teacherClassIds: [] }, isAuthenticated: true }),
}))
vi.mock('@/services/storageService', () => ({
  storageService: { getSignedUrl: vi.fn() },
}))

describe('SimpleEditor storage references', () => {
  const signed = 'https://school.example.test/media/image.jpg?token=temporary'
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(storageService.getSignedUrl).mockResolvedValue(signed)
  })

  it.each([
    ['src="storage://media/test.jpg"', 'test.jpg'],
    ['src="" data-storage-src="storage://media/test.jpg"', 'test.jpg'],
    ['src="http://127.0.0.1:54321/storage/v1/object/sign/media/user/file.jpg?token=abc"', 'user/file.jpg'],
  ])('displays the signed image and saves only the stable path for %s', async (attributes, path) => {
    const ready = vi.fn()
    const { container } = render(<SimpleEditor content={`<p>Image</p><img ${attributes}>`} onEditorReady={ready} />)
    await waitFor(() => expect(container.querySelector('.secure-image-wrapper img')).toHaveAttribute('src', signed))
    expect(storageService.getSignedUrl).toHaveBeenCalledWith('media', path, 300)
    const html = ready.mock.calls.at(-1)![0].getHTML()
    expect(html).toContain(`data-storage-src="storage://media/${path}"`)
    expect(html).not.toContain('token=')
    expect(html).not.toContain(' src="storage://')
  })
})
