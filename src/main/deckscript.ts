/**
 * Every script the app runs inside an HTML page lives here, so it can be reviewed in one place.
 * They run in the page's own world because that is where window.ShowDeck lives. Arguments are always
 * passed as JSON, and results are treated as untrusted.
 */
const call = (body: string) => `(async()=>{const D=window.ShowDeck;${body}})()`;
const json = (v: unknown) => JSON.stringify(v ?? null).replace(/\u2028|\u2029/g, '');

export const JS = {
  hasDeck: 'typeof window.ShowDeck==="object"&&window.ShowDeck!==null',
  isReady: 'window.ShowDeck?.ready===true',
  describe: call(`return JSON.stringify({version:D.version,missing:["getCurrent","goTo","next","prev","getState","setState"].filter(k=>typeof D[k]!=="function"),slides:Array.isArray(D.slides)?D.slides.slice(0,2000).map(s=>({title:String(s?.title??"").slice(0,500),notes:String(s?.notes??"").slice(0,20000)})):null,current:typeof D.getCurrent==="function"?D.getCurrent():null})`),
  current: 'Number(window.ShowDeck?.getCurrent?.())',
  goTo: (n: number) => call(`await D.goTo(${Math.trunc(n)});return Number(D.getCurrent())`),
  next: call('await D.next();return Number(D.getCurrent())'),
  prev: call('await D.prev();return Number(D.getCurrent())'),
  getState: call('return JSON.stringify(D.getState())'),
  setState: (s: unknown) => call(`await D.setState(${json(s)});return true`),
  settle: 'new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>r(true))))',
  /** Settles even in a page that never paints. */
  settleSoon: 'new Promise(r=>{setTimeout(()=>r(true),250);requestAnimationFrame(()=>requestAnimationFrame(()=>r(true)))})',
  countChanges: '(window.__scChanges=0,window.addEventListener("showdeck:change",()=>window.__scChanges++),true)',
  changes: 'Number(window.__scChanges||0)',
  soundOn: '[...document.querySelectorAll("video,audio")].some(m=>!m.paused&&!m.muted&&m.volume>0)',
  pause: call('window.__scPaused=[...document.querySelectorAll("video,audio")].filter(m=>!m.paused);window.__scPaused.forEach(m=>m.pause());try{await D?.pause?.()}catch{}return typeof D?.pause==="function"'),
  resume: call('(window.__scPaused||[]).forEach(m=>m.play().catch(()=>{}));window.__scPaused=[];try{await D?.resume?.()}catch{}return true'),
  volume: (v: number) => `document.querySelectorAll("video,audio").forEach(m=>{if(m.__scBase===undefined)m.__scBase=m.volume;m.volume=Math.max(0,Math.min(1,m.__scBase*${Number(v)}))})`,
  basicGet: `JSON.stringify({basic:1,href:location.pathname+location.search+location.hash,x:scrollX,y:scrollY,reveal:(()=>{try{return window.Reveal?.getState?.()??null}catch{return null}})(),media:[...document.querySelectorAll("video,audio")].slice(0,50).map(m=>[m.currentTime,m.paused]),fields:[...document.querySelectorAll("input:not([type=password]):not([type=file]),textarea,select")].slice(0,300).map(f=>f.type==="checkbox"||f.type==="radio"?f.checked:f.value)})`,
  basicSet: (s: unknown) => `(()=>{const s=${json(s)};if(!s||!s.basic)return;try{if(s.reveal&&window.Reveal?.setState)Reveal.setState(s.reveal)}catch{}[...document.querySelectorAll("input:not([type=password]):not([type=file]),textarea,select")].slice(0,300).forEach((f,i)=>{const v=s.fields?.[i];if(v===undefined)return;if(typeof v==="boolean")f.checked=v;else f.value=v;f.dispatchEvent(new Event("input",{bubbles:true}));f.dispatchEvent(new Event("change",{bubbles:true}))});[...document.querySelectorAll("video,audio")].forEach((m,i)=>{const v=s.media?.[i];if(v){m.currentTime=v[0];if(!v[1])m.play().catch(()=>{})}});scrollTo(s.x||0,s.y||0)})()`,
  hasReveal: 'typeof window.Reveal?.next==="function"',
  reveal: (op: 'next' | 'prev') => `Reveal.${op}()`
};
