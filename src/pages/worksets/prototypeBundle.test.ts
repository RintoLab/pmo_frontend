import { describe, expect, it } from 'vitest'
import { assetPath, bundleError, encodeBundle, isolatedGrant, validPath } from './prototypeBundle'

const parent = new URL('https://book.dev.example.org')
describe('server-issued preview grants', () => {
  it('preserves the returned HTTPS URL, including a paired dev hostname', () => {
    const url = 'https://book-preview.dev.example.org/p/opaque/pages/%E7%A5%A8.html'
    expect(isolatedGrant(url, parent)).toBe(url)
  })
  it.each([null, '/entry.html', 'about:blank', 'javascript:void(0)', 'data:text/html,hi',
    'http://outside.example/p', 'https://book.dev.example.org.:4400/p', 'https://user:pw@other.example/p'])('rejects %s', url => {
    expect(isolatedGrant(url, parent)).toBeNull()
  })
  it('limits plaintext preview to two distinct loopback hosts', () => {
    const url = 'http://127.0.0.1:4101/p/example/index.html'
    expect(isolatedGrant(url, new URL('http://localhost:5173'))).toBe(url)
    expect(isolatedGrant(url, parent)).toBeNull()
  })
})
describe('workset website bundle', () => {
  it('drops only the picked root, preserving directory names, case and bytes', async () => {
    const file = new File([new Uint8Array([0, 255, 9, 10])], '票.png')
    Object.defineProperty(file, 'webkitRelativePath', { value: 'dist/Film/images/票.png' })
    expect(assetPath(file, '')).toBe('Film/images/票.png')
    expect(await encodeBundle([file], 'v1')).toEqual([{ path: 'v1/Film/images/票.png', content_base64: 'AP8JCg==' }])
  })
  it.each(['', '../a', '/a', 'a/', 'a//b', './b', 'a%2fb', 'a:b', 'a\\b', 'a?b', 'a#b', 'a\u0000b', '片'.repeat(171)])('rejects invalid relative path %j', path => {
    expect(validPath(path)).toBe(false)
  })
  it('rejects an empty, duplicate, or oversized batch before reading file bytes', () => {
    const file = new File(['abc'], 'a.html')
    expect(bundleError([], '')).toBe('prototypes.chooseFiles')
    expect(bundleError([file, file], '')).toBe('prototypes.badPaths')
    expect(bundleError([new File([new Uint8Array(2 * 1024 ** 2 + 1)], 'large.bin')], '')).toBe('prototypes.limits')
    const draft = { id: 'p', title: 'Film', entry_path: 'a.html', ready: false, file_count: 199, byte_size: 5 * 1024 ** 2 - 3 }
    expect(bundleError([file], '', draft)).toBeNull()
    expect(bundleError([file], '', { ...draft, file_count: 200 })).toBe('prototypes.limits')
    expect(bundleError([file], '', { ...draft, byte_size: draft.byte_size + 1 })).toBe('prototypes.limits')
  })
})
