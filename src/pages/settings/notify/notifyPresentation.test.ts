import { describe, expect, it } from 'vitest'
import { safeVerificationUrl } from './notifyPresentation'

// Shapes verified against the actual begin responses; all query values are fixtures.
const query = '?user_code=fixture-only&name=PMO+fixture&createOnly=true'
const launcher = 'https://open.feishu.cn/page/launcher'

describe('Feishu registration verification URLs', () => {
  it.each(['open.feishu.cn', 'open.larksuite.com'])('allows the official launcher at %s', host => {
    const url = `https://${host}/page/launcher${query}`
    expect(safeVerificationUrl(url)).toBe(url)
    expect(safeVerificationUrl(`https://${host}:443/page/launcher${query}`)).toBe(url)
  })

  it.each([
    null,
    '/page/launcher',
    `http://open.feishu.cn/page/launcher${query}`,
    `https://accounts.feishu.cn/register${query}`,
    `https://child.open.feishu.cn/page/launcher${query}`,
    `https://open.feishu.cn.example.test/page/launcher${query}`,
    `https://user@open.feishu.cn/page/launcher${query}`,
    `https://@open.feishu.cn/page/launcher${query}`,
    `https://open.feishu.cn:444/page/launcher${query}`,
    `https://open.feishu.cn/page/other${query}`,
    `https://open.feishu.cn/page/launcher/${query}`,
    `https://open.feishu.cn/other/../page/launcher${query}`,
    `https://open.feishu.cn/page/%6cauncher${query}`,
    `${launcher}${query}#fragment`,
    `${launcher}\n`,
    `${launcher}${query}&device_code=fixture-private`,
    `${launcher}${query}&%64evice_code=fixture-private`,
  ])('rejects an unapproved or sensitive URL (%s)', url => {
    expect(safeVerificationUrl(url)).toBeNull()
  })
})
