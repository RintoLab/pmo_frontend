# 07 · 国际化与主题

## 国际化

`src/i18n/`。当前两种语言：`zh-CN`（默认）、`en-US`。

### 类型强制完整翻译

```ts
export type MessageKey = keyof typeof zhCN
const DICTS: Record<LocaleId, Record<MessageKey, string>> = { 'zh-CN': zhCN, 'en-US': enUS }
```

**`zh-CN` 是 key 的事实来源**，其他语言的字典类型是 `Record<MessageKey, string>`，
少一个 key 就编译不过。`pnpm build` 会跑 `tsc --noEmit`，所以漏翻在 CI 就会被拦下。

当前约 1100 条 key。

### 新增一种语言

1. 在 `src/i18n/locales/` 加字典文件，类型标注为 `Record<MessageKey, string>`；
2. 在 `LOCALES` 里追加 `{ id, label }`——**`label` 用该语言自己的写法**
   （`简体中文` / `English`）；
3. 在 `DICTS` 里挂上。

### 使用

```tsx
const { t, locale, setLocale } = useI18n()   // 组件里
const t = useT()                              // 只要 t 时
t('docs.formalize.action')
t('proposal.bar.changes', { n: 3 })           // {param} 插值
```

非 React 代码（API 错误层）用 `translate(getActiveLocale(), key, params)`。
`I18nProvider` 在 locale 变化时调 `setActiveLocale()` 同步这个模块级变量，
所以 `ApiError.summary` 也是当前语言。

### 回退链

- **取值**：当前语言 → 默认语言 → key 本身（永不抛错、永不显示 undefined）。
- **初始语言**：localStorage `pmo-locale` → `navigator.language` 前缀匹配 → `zh-CN`。

locale 变化时同步写 `document.documentElement.lang`。

### 文案约定

- 错误码与字段名各有一张映射表（见 [03](03-rest-api.md#错误)），
  新增后端错误码时要同时加 `error.code.<code>` 文案，否则退回原始 code。
- `ApiError.summary` 拼多条字段错误时，中文用 `；`、其他语言用 `; ` 分隔
  （按 `locale.startsWith('zh')` 判断）。

---

## 主题

`src/theme/`。**14 套主题**，7 亮 7 暗。

| scheme | 主题 |
|---|---|
| light | `light`、`doom-one-light`、`solarized`、`catppuccin-latte`、`gruvbox-light`、`flexoki` |
| dark | `dark`、`doom-one`、`dracula`、`nord`、`catppuccin-mocha`、`tokyo-night`、`gruvbox`、`flexoki-dark` |

配色全部来自开源调色板（MIT / 公共领域）：Solarized、Dracula、Nord、
Catppuccin、Gruvbox、Tokyo Night、Flexoki、Doom One。**无商业版权负担。**

### 机制

主题 = CSS 变量集合。`ThemeProvider` 只做两件事：

```ts
document.documentElement.dataset.theme = theme.id
document.documentElement.style.colorScheme = theme.scheme
```

`colorScheme` 影响滚动条、表单控件等浏览器原生 UI，**必须设**，否则暗色主题下
原生控件会突兀地保持亮色。

### 跟随系统

`mode` 存 localStorage `pmo-theme`，值是主题 id 或 `'system'`（默认）。
`system` 模式下监听 `matchMedia('(prefers-color-scheme: dark)')`，
用 `resolveSystemTheme()` 在**同系主题里挑第一个**——
即亮色挑 `light`、暗色挑 `dark`。

### 新增一套主题

1. 在 `THEMES` 追加 `{ id, labelKey, scheme }`；
2. 在 `src/index.css` 加 `html[data-theme='<id>'] { ... }` 变量块；
3. （可选）在 `companions.ts` 登记代码 / 图表配套，不登记会按 scheme 回落。

`labelKey` 是 `MessageKey`，所以主题名也随界面语言切换。

---

## 文档副主题

文档正文里的**代码块**（shiki）与 **Mermaid 图**需要各自的主题，
它们不吃 CSS 变量。`src/theme/companions.ts` 维护一张配套表：

```
应用主题 id → { code: BundledTheme, mermaid: MermaidBuiltinTheme }
```

- 优先同名调色板（`dracula` → shiki `dracula`）；
  Shiki / Mermaid 没有同款时选观感接近的（Flexoki → `one-light`）。
- 未登记的主题回落到 `SCHEME_COMPANION_FALLBACK`
  （light → `github-light`/`default`，dark → `one-dark-pro`/`dark`）。

阅读设置里 `codeTheme` / `mermaidTheme` 的 `auto` 就是走这张表；
选具体值则是**覆盖，不是另一套独立状态**。

### 覆盖的生命周期

`DocReaderSettings.boundAppThemeId` 记录覆盖值绑定在哪个应用主题上。
**换全局主题时之前的覆盖自动失效**，回到新主题的配套值。

这就是 `DocReaderSettingsProvider` 挂在 `AppShell`（而非文档页）的原因：
用户在任意页面切主题，覆盖都要立刻取消。

## 文档字体

`src/lib/docFonts.ts` 提供 7 个选项：`theme`（跟随主题，默认）、`sans`、`serif`、
`kai`（楷体）、`round`（圆体）、`yueguangwu`、`wanfengsong`。
正文与标题可以分别设置。

字号见 [05 · 阅读设置](05-document-workspace.md#阅读设置)：12–28 px，
其余元素以 `em` 相对缩放。
