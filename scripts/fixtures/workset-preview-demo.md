## 今日工作台 · 交互预览验收稿

两版使用同一组虚构任务。点击任务可切换完成状态，更新计数；不依赖网络、图片或外部库。

```html title="A · 清单视图"
<meta charset="utf-8"><style>body{font:18px system-ui;background:#fffaf1;color:#302a23;padding:24px}button{display:block;background:white;color:inherit;font:inherit;text-align:left;border:1px solid #b6aa97;border-radius:8px;padding:12px;margin:8px 0;width:100%;cursor:pointer}button[aria-pressed=true]{text-decoration:line-through;color:#60594f}</style>
<small>工作台 / 清单视图</small><h1>今日两件事</h1><p aria-live="polite">已完成 0 / 2</p><button aria-pressed="false">核对文案</button><button aria-pressed="false">确认配色</button>
<script>for(const b of document.querySelectorAll('button')) b.onclick=()=>{b.setAttribute('aria-pressed',String(b.getAttribute('aria-pressed')!=='true'));document.querySelector('p').textContent=`已完成 ${document.querySelectorAll('[aria-pressed=true]').length} / 2`}</script>
```

```html title="B · 看板视图"
<meta charset="utf-8"><style>body{font:18px system-ui;background:#eff7f5;color:#153b32;padding:24px}main{display:grid;grid-template-columns:1fr 1fr;gap:12px}section{background:white;border-top:4px solid #31806c;padding:12px;min-height:100px}h2{font-size:1em}button{display:block;background:#e1f1eb;color:inherit;font:inherit;border:0;border-radius:6px;margin:8px 0;padding:8px;cursor:pointer}</style>
<small>工作台 / 看板视图</small><h1>今日两件事</h1><p aria-live="polite">已完成 0 / 2</p><main><section id="todo"><h2>待完成</h2><button>核对文案</button><button>确认配色</button></section><section id="done"><h2>已完成</h2></section></main>
<script>const todo=document.querySelector('#todo'),done=document.querySelector('#done');for(const b of document.querySelectorAll('button')) b.onclick=()=>{(b.parentElement===todo?done:todo).append(b);document.querySelector('p').textContent=`已完成 ${done.querySelectorAll('button').length} / 2`}</script>
```
