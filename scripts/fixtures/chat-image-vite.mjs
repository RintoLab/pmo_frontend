import { createServer } from 'vite'

const html = `<main id="root"></main><script type="module">
import React from 'react'; import {createRoot} from 'react-dom/client';
import {MemoryRouter} from 'react-router-dom';
import {ConversationChatPanel} from '/src/components/chat/ConversationChatPanel.tsx';
import {I18nContext} from '/src/i18n/context.ts'; import {translate} from '/src/i18n/index.ts';
import {loadRuntimeConfig} from '/src/config.ts'; import '/src/index.css';
await loadRuntimeConfig(); const h=React.createElement;
createRoot(root).render(h(MemoryRouter,null,h(I18nContext.Provider,{value:{locale:'en-US',t:k=>translate('en-US',k)}},h(ConversationChatPanel,{layout:'workbench'}))));
</script>`
export const chatImageServer = () => createServer({mode:'test', server:{host:'127.0.0.1', port:0}, plugins:[{
  name:'chat-images-check', configureServer(vite) { vite.middlewares.use(async (req,res,next) => {
    if (req.url !== '/check') return next()
    res.setHeader('Content-Type','text/html'); res.end(await vite.transformIndexHtml('/check', html))
  }) },
}]})
