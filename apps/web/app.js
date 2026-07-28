(() => {
  'use strict';

  const React = window.React;
  const ReactDOM = window.ReactDOM;
  if (!React || !ReactDOM) {
    document.getElementById('root').innerHTML = '<div class="boot-screen"><div><strong>React yüklenemedi</strong><span>Terminalde npm install çalıştırıp DevCourt’u yeniden başlatın.</span></div></div>';
    return;
  }

  const h = React.createElement;
  const { useCallback, useEffect, useMemo, useRef, useState } = React;
  const ACTIVE = new Set(['queued', 'running', 'cancelling', 'waiting_human']);
  const ROUTES = {
    overview: { eyebrow: 'OPERATIONS HOME', title: 'Kontrol Merkezi', description: 'Projeler, riskler, işler ve sonraki en değerli aksiyon.' },
    projects: { eyebrow: 'SOURCE CONTROL', title: 'Projeler', description: 'Repository ve branch çalışma alanlarını yönetin.' },
    audits: { eyebrow: 'EVIDENCE-LED AUDIT', title: 'Denetimler', description: 'Skill tabanlı audit geçmişi ve kalite kapıları.' },
    cases: { eyebrow: 'REMEDIATION QUEUE', title: 'Vakalar', description: 'P0–P3 sorunları güvenli düzeltme akışına alın.' },
    fixes: { eyebrow: 'CONTROLLED DELIVERY', title: 'Düzeltme Stüdyosu', description: 'İzole AI değişiklikleri, diff, test ve mahkeme sonuçları.' },
    automations: { eyebrow: 'AUTOMATION CONTROL', title: 'Otomasyonlar', description: 'Alan, branch, koşul ve aksiyon bazlı profesyonel planlar.' },
    runtime: { eyebrow: 'AGENT RUNTIME', title: 'Agent Runtime', description: 'Case Engine’den bağımsız review, Court ve GitHub PR teslimatına kadar izlenebilir agent yürütmesi.' },
    opportunities: { eyebrow: 'OUTCOME INTELLIGENCE', title: 'Fırsatlar', description: 'Büyüme, kalite ve ürün fırsatlarını etkiye göre sıralayın.' },
    advisory: { eyebrow: 'AI ADVISORY COUNCIL', title: 'AI Danışman', description: 'Audit kanıtından stratejik yol haritası üretin.' },
    court: { eyebrow: 'GOVERNANCE COURT', title: 'Mahkeme', description: 'Bağımsız incelemeler ve deterministik hakim kararı.' },
    ledger: { eyebrow: 'TAMPER-EVIDENT RECORD', title: 'Kanıt Defteri', description: 'Her kararın doğrulanabilir kanıt zinciri.' },
    skills: { eyebrow: 'SKILL OPERATING SYSTEM', title: 'Skill Studio', description: 'Uzmanlık paketlerini proje bazında yönetin.' },
    providers: { eyebrow: 'MULTI-PROVIDER AI', title: 'AI Sağlayıcıları', description: 'Yerel ve bulut modelleri, routing, bütçe ve kullanım.' },
    policies: { eyebrow: 'POLICY AS CODE', title: 'Politikalar', description: 'Kalite kapıları ve güvenli otonomi sınırları.' },
    integrations: { eyebrow: 'CONNECTED OPERATIONS', title: 'Entegrasyonlar', description: 'GitHub, n8n, analytics ve çalışma ortamı bağlantıları.' },
    market: { eyebrow: 'COMMERCE INTELLIGENCE', title: 'Pazar İstihbaratı', description: 'Ürün, rakip fiyatı, kampanya ve referans fiyat anomalilerini kanıtla.' }
  };

  const NAV_GROUPS = [
    { label: 'Genel', items: [['overview','Kontrol Merkezi','home'],['projects','Projeler','diamond']] },
    { label: 'Çalışma', items: [['audits','Denetimler','target'],['cases','Vakalar','case'],['fixes','Düzeltme Stüdyosu','wand'],['automations','Otomasyonlar','automation'],['runtime','Agent Runtime','ai']] },
    { label: 'İstihbarat', items: [['opportunities','Fırsatlar','spark'],['market','Pazar İstihbaratı','search'],['advisory','AI Danışman','ai']] },
    { label: 'Gelişmiş', items: [['court','Mahkeme','scale'],['ledger','Kanıt Defteri','hash'],['skills','Skill Studio','skill'],['providers','AI Sağlayıcıları','provider'],['policies','Politikalar','policy'],['integrations','Entegrasyonlar','integration']] }
  ];

  const ICONS = {
    home: ['M3 10.5 12 3l9 7.5','M5.5 9.5V21h13V9.5','M9 21v-7h6v7'],
    diamond: ['M12 3 21 12 12 21 3 12Z'], target: ['M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18Z','M12 16a4 4 0 1 0 0-8 4 4 0 0 0 0 8Z','M12 13a1 1 0 1 0 0-2 1 1 0 0 0 0 2Z'],
    case: ['M5 5h14v14H5Z','M9 9h6M9 13h6M9 17h3'], wand: ['m4 20 10-10M14 4l6 6M16 2v4M22 8h-4M6 12H2M8 6 5 3'],
    automation: ['M12 3a9 9 0 1 0 9 9','M21 3v6h-6','M12 7v5l3 2'], spark: ['m12 3 1.3 4.2L17 9l-3.7 1.8L12 15l-1.3-4.2L7 9l3.7-1.8Z','M5 15l.8 2.2L8 18l-2.2.8L5 21l-.8-2.2L2 18l2.2-.8Z'],
    ai: ['M8 4h8v4h4v8h-4v4H8v-4H4V8h4Z','M9 10h.01M15 10h.01M9 15h6'], scale: ['M12 3v18M5 7h14M5 7 2 13h6L5 7Zm14 0-3 6h6l-3-6ZM8 21h8'],
    hash: ['M10 3 8 21M16 3l-2 18M4 9h16M3 15h16'], skill: ['M8 3h8v4h4v8h-4v4H8v-4H4V7h4Z'],
    provider: ['M12 2v5M12 17v5M4.9 4.9l3.5 3.5M15.6 15.6l3.5 3.5M2 12h5M17 12h5M4.9 19.1l3.5-3.5M15.6 8.4l3.5-3.5','M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6Z'],
    policy: ['M12 3 20 6v5c0 5-3.4 8.6-8 10-4.6-1.4-8-5-8-10V6Z','m9 12 2 2 4-4'], integration: ['M8 12H3M21 12h-5M8 6H5v4M16 18h3v-4','M8 8h8v8H8Z'],
    menu: ['M4 6h16M4 12h16M4 18h16'], refresh: ['M20 11a8 8 0 1 0-2.3 5.7','M20 4v7h-7'], jobs: ['M4 5h16v14H4Z','M8 9h8M8 13h5'], plus: ['M12 5v14M5 12h14'], close: ['M5 5l14 14M19 5 5 19'],
    search: ['M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14ZM20 20l-4-4'], sun: ['M12 4V2M12 22v-2M4 12H2M22 12h-2M5.6 5.6 4.2 4.2M19.8 19.8l-1.4-1.4M18.4 5.6l1.4-1.4M4.2 19.8l1.4-1.4','M12 16a4 4 0 1 0 0-8 4 4 0 0 0 0 8Z'],
    moon: ['M20 15.5A8 8 0 0 1 8.5 4 8 8 0 1 0 11 20a8 8 0 0 0 9-4.5Z'], system: ['M3 4h18v13H3Z','M8 21h8M12 17v4'],
    check: ['m5 12 4 4L19 6'], chevron: ['m9 18 6-6-6-6'], retry: ['M20 11a8 8 0 1 0-2.3 5.7','M20 4v7h-7'], stop: ['M7 7h10v10H7Z'],
    branch: ['M6 3v12a3 3 0 0 0 3 3h6','M6 7a2 2 0 1 0 0-4 2 2 0 0 0 0 4ZM18 21a2 2 0 1 0 0-4 2 2 0 0 0 0 4ZM18 9a2 2 0 1 0 0-4 2 2 0 0 0 0 4ZM8 6h7a3 3 0 0 1 3 3v4'],
    clock: ['M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18Z','M12 7v5l3 2'], external: ['M14 4h6v6M20 4l-9 9','M18 13v7H4V6h7'], trash: ['M4 7h16M9 7V4h6v3M7 7l1 14h8l1-14'], edit: ['M4 20h4L19 9l-4-4L4 16Z','M13.5 6.5l4 4']
  };

  function Icon({ name, size = 18 }) {
    const paths = ICONS[name] || ICONS.spark;
    return h('svg', { viewBox: '0 0 24 24', width: size, height: size, fill: 'none', stroke: 'currentColor', strokeWidth: 1.7, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true }, paths.map((d, i) => h('path', { d, key: i })));
  }

  function classNames(...items) { return items.filter(Boolean).join(' '); }
  function sleep(ms) { return new Promise(resolve => setTimeout(resolve, ms)); }
  function clamp(value, min, max) { return Math.max(min, Math.min(max, Number(value) || 0)); }
  function formatDate(value, withTime = true) {
    if (!value) return '—';
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return String(value);
    return new Intl.DateTimeFormat('tr-TR', withTime ? { dateStyle: 'medium', timeStyle: 'short' } : { dateStyle: 'medium' }).format(date);
  }
  function formatDuration(ms) {
    const seconds = Math.max(0, Math.round(Number(ms || 0) / 1000));
    if (seconds < 60) return `${seconds} sn`;
    const minutes = Math.floor(seconds / 60); const rest = seconds % 60;
    if (minutes < 60) return `${minutes} dk ${rest} sn`;
    return `${Math.floor(minutes / 60)} sa ${minutes % 60} dk`;
  }
  function formatMoney(value) { return new Intl.NumberFormat('tr-TR', { style: 'currency', currency: 'USD', maximumFractionDigits: 3 }).format(Number(value || 0)); }
  function formatCurrency(value, currency='TRY') { return new Intl.NumberFormat('tr-TR', { style: 'currency', currency, maximumFractionDigits: 2 }).format(Number(value || 0)); }
  function LiveElapsed({ job }) { const [now,setNow]=useState(Date.now()); useEffect(()=>{ if(!ACTIVE.has(job?.status)) return undefined; const timer=setInterval(()=>setNow(Date.now()),1000); return()=>clearInterval(timer); },[job?.status]); const elapsed=job?.startedAt ? (ACTIVE.has(job.status) ? now-new Date(job.startedAt).getTime() : job.elapsedMs) : job.elapsedMs; return h('span',null,formatDuration(elapsed)); }
  function humanStatus(value) {
    return ({ queued:'Kuyrukta',running:'Çalışıyor',cancelling:'Durduruluyor',completed:'Tamamlandı',failed:'Başarısız',cancelled:'İptal edildi',interrupted:'Kesildi',open:'Açık',resolved:'Çözüldü',dismissed:'Kapatıldı' })[value] || value || 'Bilinmiyor';
  }
  function toneForStatus(value) { return value === 'completed' || value === 'ready' ? 'success' : value === 'failed' || value === 'critical' ? 'danger' : ACTIVE.has(value) || value === 'high' ? 'warning' : 'info'; }
  function truncate(value, length = 120) { const text = String(value ?? ''); return text.length > length ? `${text.slice(0, length - 1)}…` : text; }

  let csrfToken = '';
  async function api(path, options = {}) {
    const method = options.method || 'GET';
    const headers = { ...(options.headers || {}) };
    if (options.body !== undefined && !headers['content-type']) headers['content-type'] = 'application/json';
    if (!['GET','HEAD','OPTIONS'].includes(method)) headers['x-devcourt-csrf'] = csrfToken;
    const response = await fetch(path, { ...options, method, headers, body: options.body !== undefined && typeof options.body !== 'string' ? JSON.stringify(options.body) : options.body });
    const text = await response.text();
    let payload = {};
    try { payload = text ? JSON.parse(text) : {}; } catch { payload = { message: text }; }
    if (!response.ok) {
      const error = new Error(payload.message || payload.error || `HTTP ${response.status}`);
      error.status = response.status; error.payload = payload; throw error;
    }
    return payload;
  }

  function Button({ children, kind = '', size = '', icon = null, loading = false, className = '', ...props }) {
    return h('button', { ...props, className: classNames('btn', kind, size, loading && 'loading', className), disabled: props.disabled || loading }, loading ? h('span',{className:'spinner'}) : icon ? h(Icon,{name:icon,size:15}) : null, children);
  }
  function Badge({ children, tone = '', dot = false }) { return h('span', { className: classNames('badge', tone) }, dot && h('span',{className:'status-dot'}), children); }
  function Switch({ checked, onChange, label, disabled = false }) {
    return h('label', { className:'switch' }, h('input',{ type:'checkbox', checked:Boolean(checked), disabled, onChange:e=>onChange?.(e.target.checked) }), h('span',{className:'switch-track'}), label && h('span',null,label));
  }
  function Card({ children, className = '', padded = true, ...props }) { return h('section',{...props,className:classNames('card',padded&&'card-pad',className)},children); }
  function Empty({ title, text, action = null }) { return h('div',{className:'empty'},h('div',null,h('strong',null,title),h('p',null,text),action&&h('div',{style:{marginTop:14}},action))); }
  function PageSkeleton() { return h('div',{className:'grid metrics'},[1,2,3,4].map(i=>h('div',{className:'card metric',key:i},h('div',{className:'skeleton',style:{width:'45%',height:12}}),h('div',{className:'skeleton',style:{width:'62%',height:34}}),h('div',{className:'skeleton',style:{width:'72%',height:11}})))); }

  function Modal({ title, eyebrow, description, onClose, children, footer, wide = false }) {
    const ref = useRef(null);
    useEffect(() => {
      const previous = document.activeElement;
      const previousOverflow = document.body.style.overflow;
      document.body.style.overflow = 'hidden';
      ref.current?.focus();
      const handler = event => {
        if (event.key === 'Escape') { event.preventDefault(); onClose?.(); return; }
        if (event.key !== 'Tab' || !ref.current) return;
        const focusable = [...ref.current.querySelectorAll('button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), a[href], [tabindex]:not([tabindex="-1"])')];
        if (!focusable.length) { event.preventDefault(); ref.current.focus(); return; }
        const first = focusable[0]; const last = focusable[focusable.length - 1];
        if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
        else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
      };
      window.addEventListener('keydown',handler);
      return () => { window.removeEventListener('keydown',handler); document.body.style.overflow = previousOverflow; previous?.focus?.(); };
    },[onClose]);
    return h('div',{className:'modal-backdrop',onMouseDown:e=>{if(e.target===e.currentTarget)onClose?.();}},
      h('div',{className:classNames('modal',wide&&'wide'),role:'dialog','aria-modal':'true','aria-label':title,tabIndex:-1,ref},
        h('header',{className:'modal-head'},h('div',null,eyebrow&&h('span',{className:'eyebrow'},eyebrow),h('h2',null,title),description&&h('p',null,description)),h(Button,{kind:'ghost',className:'icon-only',icon:'close','aria-label':'Kapat',onClick:onClose})),
        h('div',{className:'modal-body'},children),
        footer&&h('footer',{className:'modal-foot'},footer)
      )
    );
  }

  function Toasts({ items, remove }) {
    return h('div',{className:'toast-stack','aria-live':'polite'},items.map(item=>h('div',{key:item.id,className:classNames('toast',item.type)},h('span',{className:'toast-icon'},item.type==='error'?'!':item.type==='success'?'✓':'i'),h('div',null,h('strong',null,item.title),item.message&&h('p',null,item.message)),h('button',{'aria-label':'Bildirimi kapat',onClick:()=>remove(item.id)},'×'))));
  }

  function App() {
    const [bootstrap, setBootstrap] = useState(null);
    const [state, setState] = useState(null);
    const [route, setRoute] = useState(readRoute());
    const [loading, setLoading] = useState(true);
    const [refreshing, setRefreshing] = useState(false);
    const [mobileOpen, setMobileOpen] = useState(false);
    const [theme, setTheme] = useState(localStorage.getItem('devcourt-theme') || 'system');
    const [jobDrawer, setJobDrawer] = useState(false);
    const [selectedJobId, setSelectedJobId] = useState(null);
    const [jobTab, setJobTab] = useState('active');
    const [modal, setModal] = useState(null);
    const [toasts, setToasts] = useState([]);

    const toast = useCallback((title, message = '', type = 'info') => {
      const id = `${Date.now()}-${Math.random()}`;
      setToasts(items => [...items.slice(-3),{id,title,message,type}]);
      setTimeout(()=>setToasts(items=>items.filter(item=>item.id!==id)),5500);
    },[]);
    const removeToast = id => setToasts(items=>items.filter(item=>item.id!==id));

    const loadState = useCallback(async ({ quiet = false, forceProviders = false } = {}) => {
      if (!quiet) setRefreshing(true);
      try {
        if (!bootstrap) {
          const boot = await api('/api/bootstrap');
          csrfToken = boot.csrfToken; setBootstrap(boot);
        }
        if (forceProviders) await api('/api/ai/providers?force=1');
        const next = await api('/api/state');
        if (!localStorage.getItem('devcourt-theme') && next.preferences?.theme) setTheme(next.preferences.theme);
        setState(next);
      } catch (error) {
        toast('DevCourt verisi alınamadı', error.message, 'error');
      } finally { setLoading(false); setRefreshing(false); }
    },[bootstrap,toast]);

    useEffect(()=>{ void loadState(); },[]);
    useEffect(()=>{
      const onHash=()=>{setRoute(readRoute());setMobileOpen(false);};
      window.addEventListener('hashchange',onHash); return()=>window.removeEventListener('hashchange',onHash);
    },[]);
    useEffect(()=>{
      const root=document.documentElement;
      const media=window.matchMedia('(prefers-color-scheme: dark)');
      const apply=()=>{
        const effective=theme==='system'?(media.matches?'dark':'light'):theme;
        root.dataset.theme=effective; localStorage.setItem('devcourt-theme',theme);
        document.querySelector('meta[name="theme-color"]')?.setAttribute('content',effective==='dark'?'#0f1116':'#f5f6f8');
      };
      apply();
      if(theme==='system')media.addEventListener?.('change',apply);
      return()=>media.removeEventListener?.('change',apply);
    },[theme]);
    useEffect(()=>{
      const timer=setInterval(()=>{if(document.visibilityState==='visible')void loadState({quiet:true});},5000);
      return()=>clearInterval(timer);
    },[loadState]);

    const jobs = state?.jobs || [];
    const activeJobs = jobs.filter(job=>ACTIVE.has(job.status));
    const activeJobKey = activeJobs.map(job=>job.id).sort().join('|');
    useEffect(()=>{
      if (!selectedJobId && activeJobs[0]) setSelectedJobId(activeJobs[0].id);
    },[activeJobKey,selectedJobId]);
    useEffect(()=>{
      if(!activeJobKey || typeof EventSource==='undefined')return undefined;
      const sources=activeJobs.map(job=>{
        const source=new EventSource(`/api/jobs/${encodeURIComponent(job.id)}/events`);
        source.addEventListener('job',event=>{
          try{const next=JSON.parse(event.data);setState(previous=>previous?{...previous,jobs:(previous.jobs||[]).map(item=>item.id===next.id?next:item)}:previous);}catch{}
        });
        source.addEventListener('done',()=>{source.close();void loadState({quiet:true});});
        source.onerror=()=>source.close();
        return source;
      });
      return()=>sources.forEach(source=>source.close());
    },[activeJobKey,loadState]);

    const mutate = useCallback(async (path, options, successText) => {
      try {
        const result=await api(path,options);
        if(successText)toast(successText,'','success');
        await loadState({quiet:true});
        return result;
      } catch(error){toast('İşlem tamamlanamadı',error.message,'error');throw error;}
    },[loadState,toast]);

    if (loading || !state) return h('div',{className:'boot-screen'},h('div',{className:'boot-mark'},'DC'),h('div',null,h('strong',null,'DevCourt hazırlanıyor'),h('span',null,'Projeler, sağlayıcılar ve kanıt defteri yükleniyor…')));

    const page = ROUTES[route] || ROUTES.overview;
    const pageProps = { state, mutate, loadState, toast, openModal:setModal, openJobs:(jobId)=>{if(jobId)setSelectedJobId(jobId);setJobDrawer(true);}, bootstrap };
    return h(React.Fragment,null,
      h('div',{className:'app-shell'},
        h(Sidebar,{route,theme,setTheme,mobileOpen,state}),
        mobileOpen&&h('div',{className:'job-drawer-backdrop',style:{zIndex:35},onClick:()=>setMobileOpen(false)}),
        h('main',{className:'main-shell'},
          h('header',{className:'topbar'},
            h('div',{style:{display:'flex',alignItems:'center',gap:11,minWidth:0}},
              h(Button,{kind:'ghost',className:'icon-only mobile-menu',icon:'menu','aria-label':'Menüyü aç',onClick:()=>setMobileOpen(true)}),
              h('div',{className:'page-heading'},h('span',{className:'eyebrow'},page.eyebrow),h('h1',null,page.title),h('p',null,page.description))
            ),
            h('div',{className:'top-actions'},
              h(Button,{icon:'jobs',onClick:()=>setJobDrawer(true)},activeJobs.length?`${activeJobs.length} İş Çalışıyor`:'İş Merkezi'),
              h(Button,{icon:'refresh',className:'hide-mobile',loading:refreshing,onClick:()=>loadState({forceProviders:true})},'Yenile'),
              h(Button,{kind:'primary',className:'hide-mobile',loading:activeJobs.some(j=>j.type==='audit'),onClick:()=>startAudit(pageProps)},'Denetimi Başlat')
            )
          ),
          h('div',{className:'content'},h(PageForRoute,{route,...pageProps}))
        )
      ),
      jobDrawer&&h(JobDrawer,{jobs,selectedJobId,setSelectedJobId,tab:jobTab,setTab:setJobTab,onClose:()=>setJobDrawer(false),mutate,toast}),
      modal&&h(ModalHost,{modal,onClose:()=>setModal(null),...pageProps}),
      h(Toasts,{items:toasts,remove:removeToast})
    );
  }

  function readRoute() {
    const value=(location.hash.replace(/^#\/?/,'').split('?')[0]||'overview').toLowerCase();
    return ROUTES[value]?value:'overview';
  }

  function Sidebar({ route, theme, setTheme, mobileOpen, state }) {
    const project=state.activeProject;
    return h('aside',{className:classNames('sidebar',mobileOpen&&'open')},
      h('div',{className:'brand'},h('div',{className:'brand-mark'},'DC'),h('div',null,h('strong',null,'DevCourt'),h('small',null,'AI Product & Engineering OS'))),
      h('nav',{className:'nav-scroll','aria-label':'Ana navigasyon'},NAV_GROUPS.map(group=>h('div',{className:'nav-group',key:group.label},h('div',{className:'nav-label'},group.label),group.items.map(([id,label,icon])=>h('a',{href:`#/${id}`,key:id,className:classNames('nav-item',route===id&&'active'),'aria-current':route===id?'page':undefined},h('span',{className:'nav-icon'},h(Icon,{name:icon})),h('span',null,label)))))),
      h('footer',{className:'sidebar-footer'},
        h('div',{className:'context-card'},h('span',null,'Aktif bağlam'),h('strong',null,project?.name||'Proje yok'),h('small',null,`${project?.ref||'—'} · ${project?.mode||'—'}`)),
        h('div',{className:'theme-switcher','aria-label':'Tema'},[['light','sun'],['system','system'],['dark','moon']].map(([value,icon])=>h('button',{key:value,className:classNames('theme-option',theme===value&&'active'),onClick:()=>{setTheme(value);localStorage.setItem('devcourt-theme',value);void api('/api/preferences',{method:'PATCH',body:{theme:value}}).catch(()=>{});},'aria-label':value==='light'?'Açık tema':value==='dark'?'Koyu tema':'Sistem teması'},h(Icon,{name:icon,size:15}))))
      )
    );
  }

  function PageForRoute({ route, ...props }) {
    const Component = ({overview:OverviewPage,projects:ProjectsPage,audits:AuditsPage,cases:CasesPage,fixes:FixesPage,automations:AutomationsPage,runtime:AgentRuntimePage,opportunities:OpportunitiesPage,market:MarketPage,advisory:AdvisoryPage,court:CourtPage,ledger:LedgerPage,skills:SkillsPage,providers:ProvidersPage,policies:PoliciesPage,integrations:IntegrationsPage})[route] || OverviewPage;
    return h(Component,props);
  }

  async function startAudit({ state, mutate, openJobs }) {
    if(!state.activeProject) return;
    const result=await mutate('/api/audits/run',{method:'POST',body:{projectId:state.activeProject.id,async:true}},'Denetim iş kuyruğuna alındı');
    if(result?.job){openJobs(result.job.id);}
  }

  function OverviewPage({ state, mutate, openJobs }) {
    const run = state.latestRun;
    const jobs = state.jobs || [];
    const active = jobs.filter(job => ACTIVE.has(job.status));
    const score = run?.report?.scorecard?.overall ?? run?.report?.score ?? 0;
    const critical = (run?.report?.findings || []).filter(finding => ['critical', 'high'].includes(finding.severity)).length;
    const nextAutomation = state.automations?.filter(item => item.enabled && item.nextRunAt).sort((a, b) => String(a.nextRunAt).localeCompare(String(b.nextRunAt)))[0];
    const readyProviders = state.agents?.providers?.filter(provider => provider.ready && provider.enabled).length || 0;

    const auditCard = h(Card, null,
      h('div', { className: 'card-header' },
        h('div', null, h('h2', null, 'Son denetim'), h('p', null, 'Branch’e sabitlenmiş kalite kanıtı.')),
        run && h(Badge, { tone: run.releaseBlocked ? 'danger' : 'success' }, run.releaseBlocked ? 'Release engelli' : 'Release uygun')
      ),
      run
        ? h('div', { className: 'list' },
            h(InfoRow, { label: 'Run ID', value: run.id, code: true }),
            h(InfoRow, { label: 'Branch', value: run.source?.ref || run.source?.currentBranch || '—' }),
            h(InfoRow, { label: 'Dosya', value: String(run.report?.inventory?.fileCount ?? run.report?.summary?.scannedFiles ?? '—') }),
            h(InfoRow, { label: 'Tamamlandı', value: formatDate(run.completedAt) })
          )
        : h(Empty, {
            title: 'Henüz denetim yok',
            text: 'Repository’yi analiz ederek ilk kalite tabanını oluşturun.',
            action: h(Button, { kind: 'primary', onClick: () => startAudit({ state, mutate, openJobs }) }, 'Denetimi Başlat')
          })
    );

    const planCard = h(Card, null,
      h('div', { className: 'card-header' },
        h('div', null, h('h2', null, 'Operasyon planı'), h('p', null, 'Sıradaki otomasyon ve en değerli aksiyon.'))
      ),
      h('div', { className: 'list' },
        h(InfoRow, { label: 'Sonraki otomasyon', value: nextAutomation ? nextAutomation.name : 'Plan yok' }),
        h(InfoRow, { label: 'Çalışma zamanı', value: nextAutomation ? formatDate(nextAutomation.nextRunAt) : '—' }),
        h(InfoRow, { label: 'Aktif branch', value: state.activeProject?.ref || '—' }),
        h(InfoRow, { label: 'Fırsat portföyü', value: `${state.opportunities?.length || 0} fırsat` }),
        h('div', { style: { paddingTop: 15 } }, h(Button, { kind: 'accent', onClick: () => { location.hash = '#/automations'; } }, 'Otomasyon Tasarla'))
      )
    );

    return h(React.Fragment, null,
      h('div', { className: 'grid metrics' },
        h(Metric, { label: 'Genel hazırlık', value: run ? `${score}/100` : '—', foot: run ? run.verdict?.disposition || 'Son denetim' : 'İlk denetimi çalıştırın', tone: score >= 85 ? 'success' : score >= 65 ? 'warning' : 'danger' }),
        h(Metric, { label: 'Kritik / yüksek', value: String(critical), foot: 'Release etkili bulgular', tone: critical ? 'danger' : 'success' }),
        h(Metric, { label: 'Açık vakalar', value: String(state.openCases?.length || 0), foot: `P0 ${(state.openCases || []).filter(item => item.priority === 'P0').length} · P1 ${(state.openCases || []).filter(item => item.priority === 'P1').length}`, tone: 'info' }),
        h(Metric, { label: 'AI çalışma kapasitesi', value: String(readyProviders), foot: readyProviders ? 'Hazır sağlayıcı' : 'Yerel model bekleniyor', tone: readyProviders ? 'success' : 'warning' })
      ),
      active.length
        ? h('div', { className: 'section' },
            h('div', { className: 'section-title' },
              h('div', null, h('h2', null, 'Canlı işler'), h('p', null, 'Ekranı kilitlemeden arka planda ilerler.')),
              h(Button, { size: 'small', onClick: () => openJobs(active[0]?.id) }, 'İş Merkezi')
            ),
            h('div', { className: 'grid two' }, active.slice(0, 4).map(job => h(ActiveJobCard, { job, key: job.id, onClick: () => openJobs(job.id) })))
          )
        : null,
      h('div', { className: 'section grid two' }, auditCard, planCard),
      h('div', { className: 'section grid two' }, h(CasePreview, { cases: state.openCases || [] }), h(ProviderPreview, { providers: state.agents?.providers || [] }))
    );
  }

  function Metric({label,value,foot,tone}) { return h(Card,{padded:false,className:'metric'},h('div',null,h('div',{className:'metric-label'},label),h('div',{className:'metric-value'},value)),h('div',{className:classNames('metric-foot',tone&&`text-${tone}`)},h('span',{className:'status-dot'}),foot)); }
  function InfoRow({label,value,code=false}) { return h('div',{className:'list-row'},h('span',{className:'muted'},label),h('strong',{className:code?'code':''},value??'—')); }
  function ActiveJobCard({job,onClick}) { return h(Card,{className:'job-card',onClick,padded:true},h('div',{className:'job-title'},h('div',null,h('h3',null,job.label),h('small',null,`${job.type} · ${job.branch||'—'}`)),h(Badge,{tone:toneForStatus(job.status),dot:ACTIVE.has(job.status)},humanStatus(job.status))),h('div',{style:{marginTop:14}},h('div',{className:'progress-track'},h('div',{className:classNames('progress-bar',ACTIVE.has(job.status)&&'running'),style:{width:`${clamp(job.progress,0,100)}%`}}))),h('div',{className:'list-row-meta'},h('span',null,job.stage),h('span',null,`${job.progress||0}%`),h('span',null,h(LiveElapsed,{job})))); }
  function CasePreview({cases}) { return h(Card,null,h('div',{className:'card-header'},h('div',null,h('h2',null,'Öncelikli vakalar'),h('p',null,'İlk üç release etkili iş.')),h(Button,{size:'small',onClick:()=>location.hash='#/cases'},'Tümünü Aç')),cases.length?h('div',{className:'list'},cases.slice().sort(caseSort).slice(0,3).map(item=>h('div',{className:'list-row',key:item.id},h('div',null,h('div',{className:'list-row-title'},item.title),h('div',{className:'list-row-meta'},h(Badge,{tone:item.priority==='P0'?'danger':item.priority==='P1'?'warning':'accent'},item.priority),h('span',null,item.domain),h('span',null,`${item.affectedFiles?.length||0} dosya`))),h(Icon,{name:'chevron',size:16})))):h(Empty,{title:'Açık vaka yok',text:'Denetim tamamlandığında bulgular burada önceliklendirilir.'})); }
  function ProviderPreview({providers}) { const ready=providers.filter(p=>p.enabled&&p.ready); return h(Card,null,h('div',{className:'card-header'},h('div',null,h('h2',null,'AI runtime'),h('p',null,'Inference yalnızca açıkça bir iş başlatıldığında çalışır.')),h(Button,{size:'small',onClick:()=>location.hash='#/providers'},'Yönet')),ready.length?h('div',{className:'list'},ready.slice(0,3).map(p=>h('div',{className:'list-row',key:p.id},h('div',null,h('div',{className:'list-row-title'},p.name),h('div',{className:'list-row-meta'},h(Badge,{tone:'success',dot:true},'Hazır'),h('span',null,p.model||'Model'),h('span',null,p.local?'Yerel':'Bulut'))),h('strong',null,p.latencyMs?`${p.latencyMs} ms`:'—')))):h(Empty,{title:'Hazır sağlayıcı yok',text:'Ollama’yı çalıştırın veya bir sağlayıcıyı yapılandırın.'})); }

  function ProjectsPage({state,mutate,openModal}) {
    return h(React.Fragment,null,h('div',{className:'section-title'},h('div',null,h('h2',null,'Bağlı projeler'),h('p',null,'Her proje seçili branch ve hedef branch ile izole edilir.')),h(Button,{kind:'primary',icon:'plus',onClick:()=>openModal({type:'project'})},'Proje Ekle')),h('div',{className:'grid two'},(state.projects||[]).map(project=>h(Card,{key:project.id,className:project.id===state.activeProject?.id?'provider-card ready':'provider-card'},h('div',{className:'provider-head'},h('div',{className:'provider-title'},h('div',{className:'provider-logo'},project.kind==='github'?'GH':'LOCAL'),h('div',null,h('h3',null,project.name),h('p',null,project.kind==='github'?project.repository:truncate(project.rootPath,48)))),project.id===state.activeProject?.id?h(Badge,{tone:'success'},'Aktif'):h(Button,{size:'small',onClick:()=>mutate(`/api/projects/${encodeURIComponent(project.id)}/select`,{method:'POST'},'Aktif proje değiştirildi')},'Aktif Yap')),h('div',{className:'provider-message'},`Kaynak branch: ${project.ref||'—'} · PR hedefi: ${project.targetBranch||'—'}`),h('div',{className:'provider-meta'},h(Badge,{tone:'accent'},project.vertical),h(Badge,null,project.mode),h(Badge,null,`${project.enabledSkills?.length||0} skill`)),h('div',{className:'provider-actions'},h(Button,{size:'small',icon:'branch',onClick:()=>openModal({type:'branch',project})},'Branch Seç'),project.id!=='PRJ-DEVCOURT'&&h(Button,{size:'small',kind:'danger',icon:'trash',onClick:()=>confirm('Projeyi DevCourt’tan kaldırmak istiyor musunuz?')&&mutate(`/api/projects/${encodeURIComponent(project.id)}`,{method:'DELETE'},'Proje kaldırıldı')},'Kaldır'))))));
  }

  function AuditsPage({state,openJobs}) {
    const run=state.latestRun;
    return h(React.Fragment,null,h(Card,null,h('div',{className:'card-header'},h('div',null,h('h2',null,'Aktif branch kalite özeti'),h('p',null,state.activeProject?`${state.activeProject.name} · ${state.activeProject.ref}`:'Proje seçilmedi')),run&&h(Badge,{tone:run.releaseBlocked?'danger':'success'},run.verdict?.disposition||'Tamamlandı')),run?h('div',{className:'grid metrics'},h(MiniMetric,{label:'Skor',value:`${run.report?.scorecard?.overall??0}/100`}),h(MiniMetric,{label:'Bulgu',value:String(run.report?.findings?.length||0)}),h(MiniMetric,{label:'Backlog',value:String(run.backlog?.length||0)}),h(MiniMetric,{label:'Kanıt',value:String(run.evidenceLedger?.entries||state.ledgerStatus?.entries||0)})):h(Empty,{title:'Denetim verisi yok',text:'Kontrol Merkezi’nden yeni denetim başlatın.'})),h('div',{className:'section'},h('div',{className:'section-title'},h('div',null,h('h2',null,'İş geçmişi'),h('p',null,'Audit işleri ve çalışma durumları.'))),h(JobTable,{jobs:(state.jobs||[]).filter(j=>j.type==='audit'),openJobs})));
  }
  function MiniMetric({label,value}) { return h('div',{className:'card',style:{padding:14}},h('span',{className:'metric-label'},label),h('div',{style:{fontSize:20,fontWeight:750,marginTop:6}},value)); }
  function JobTable({jobs,openJobs}) { return h(Card,{padded:false},jobs.length?h('div',{className:'list'},jobs.map(job=>h('div',{className:'list-row',key:job.id},h('div',null,h('div',{className:'list-row-title'},job.label),h('div',{className:'list-row-meta'},h(Badge,{tone:toneForStatus(job.status)},humanStatus(job.status)),h('span',null,job.branch||'—'),h('span',null,formatDate(job.createdAt)))),h(Button,{size:'small',onClick:()=>openJobs(job.id)},'Ayrıntı')))):h(Empty,{title:'İş geçmişi yok',text:'Başlatılan işler burada kalıcı olarak görünür.'})); }

  function CasesPage({state,openModal}) {
    const [query,setQuery]=useState(''); const [priority,setPriority]=useState('all');
    const cases=(state.openCases||[]).filter(item=>(priority==='all'||item.priority===priority)&&(!query||`${item.title} ${item.domain} ${item.id}`.toLowerCase().includes(query.toLowerCase()))).sort(caseSort);
    return h(React.Fragment,null,h('div',{className:'toolbar'},h('div',{className:'search'},h(Icon,{name:'search'}),h('input',{className:'input',placeholder:'Vaka, alan veya ID ara',value:query,onChange:e=>setQuery(e.target.value)})),h('select',{className:'select',style:{width:150},value:priority,onChange:e=>setPriority(e.target.value)},['all','P0','P1','P2','P3'].map(p=>h('option',{value:p,key:p},p==='all'?'Tüm öncelikler':p)))),cases.length?h('div',{className:'case-grid'},cases.map(item=>h(Card,{key:item.id,className:'case-card'},h('div',{className:classNames('priority',item.priority)},item.priority),h('div',null,h('h3',null,item.title),h('p',null,item.description||item.recommendedAction||'Denetim bulgusuna bağlı kontrollü düzeltme vakası.'),h('div',{className:'case-meta'},h(Badge,{tone:'accent'},item.domain||'general'),h(Badge,null,`${item.affectedFiles?.length||0} dosya`),h(Badge,null,item.risk||'medium'),h(Badge,null,item.branch||'branch'))),h('div',{className:'list-row-actions'},h(Button,{size:'small',onClick:()=>openModal({type:'case-detail',courtCase:item})},'İncele'),h(Button,{size:'small',onClick:()=>location.hash='#/runtime'},'Runtime'),h(Button,{kind:'primary',size:'small',onClick:()=>openModal({type:'fix',courtCase:item})},'Kontrollü Düzelt'))))):h(Card,null,h(Empty,{title:'Filtreye uygun vaka yok',text:'Yeni bir audit çalıştırın veya filtreleri temizleyin.'})));
  }
  function caseSort(a,b){const rank={P0:0,P1:1,P2:2,P3:3};return(rank[a.priority]??9)-(rank[b.priority]??9)||String(b.lastSeenAt||'').localeCompare(String(a.lastSeenAt||''));}

  function FixesPage({ state, openJobs, openModal }) {
    const jobs = (state.jobs || []).filter(job => job.type === 'fix');
    const proposals = state.fixProposals || [];
    const proposalContent = proposals.length
      ? h('div', { className: 'list' }, proposals.map(item =>
          h('div', { className: 'list-row', key: item.id },
            h('div', null,
              h('div', { className: 'list-row-title' }, item.caseTitle || item.title || item.id),
              h('div', { className: 'list-row-meta' },
                h(Badge, { tone: item.verdict?.releaseAllowed ? 'success' : 'warning' }, item.verdict?.verdict || item.status || 'Hazır'),
                h('span', null, `${item.changedFiles?.length || 0} dosya`),
                h('span', null, item.sourceBranch || item.branch || '—')
              )
            ),
            h('div',{className:'list-row-actions'},h(Button,{size:'small',onClick:()=>openModal({type:'fix-detail',proposal:item})},'Diff / Glass Box'))
          )
        ))
      : h(Empty, { title: 'Öneri yok', text: 'Bir vakada Kontrollü Düzelt seçildiğinde sonuç burada görünür.' });

    return h(React.Fragment, null,
      h('div', { className: 'section-title' },
        h('div', null, h('h2', null, 'Düzeltme işleri'), h('p', null, 'İzole workspace, batch planı ve kanıtlanmış sonuçlar.')),
        h(Button, { onClick: () => { location.hash = '#/cases'; } }, 'Vakaları Aç')
      ),
      h(JobTable, { jobs, openJobs }),
      h('div', { className: 'section' },
        h('div', { className: 'section-title' },
          h('div', null, h('h2', null, 'Düzeltme önerileri'), h('p', null, 'Ana repository’ye uygulanmamış değişiklik paketleri.'))
        ),
        h(Card, { padded: false }, proposalContent)
      )
    );
  }

  function AgentRuntimePage({state,mutate,openModal,openJobs}) {
    const executions=state.agentRuntime?.executions||[];
    const cases=state.openCases||[];
    const [selectedCase,setSelectedCase]=useState(cases[0]?.id||'');
    const [reviewMode,setReviewMode]=useState('deterministic');
    const [external,setExternal]=useState(false);
    const active=executions.filter(x=>['planned','running','waiting_human'].includes(x.status));
    const waiting=executions.filter(x=>x.status==='waiting_human');
    const prReady=executions.filter(x=>x.status==='pr_ready');
    const start=async()=>{
      if(!selectedCase)return;
      const result=await mutate('/api/agent-runtime/start',{method:'POST',body:{projectId:state.activeProject?.id,caseId:selectedCase,reviewMode,allowExternalTools:external}},'Agent Runtime başlatıldı');
      if(result?.job?.id)openJobs(result.job.id);
    };
    const pipeline=['Case Engine','Skill Graph','Multi-Agent Evidence','AI Router','Repository Agent','Verification','Independent Review','Court','Human Approval','GitHub PR'];
    const registry=(state.agentRuntime?.agents||[]).map(agent=>h('div',{className:'agent-registry-item',key:agent.id},
      h('div',{className:'agent-registry-icon'},agent.id.slice(0,2).toUpperCase()),
      h('div',null,h('strong',null,agent.name),h('p',null,agent.description),h('div',{className:'list-row-meta'},(agent.capabilities||[]).slice(0,3).map(x=>h('span',{key:x},x))))
    ));
    const executionCards=executions.map(ex=>h(Card,{key:ex.id,className:'runtime-execution-card'},
      h('div',{className:'provider-head'},
        h('div',null,h('div',{className:'runtime-case-kicker'},ex.id),h('h3',null,ex.caseId),h('p',null,`${ex.branch||'branch'} · ${ex.provider||ex.routing?.selectedProvider||'provider seçiliyor'}`)),
        h(Badge,{tone:runtimeTone(ex.status),dot:['planned','running','waiting_human'].includes(ex.status)},runtimeStatusLabel(ex.status))
      ),
      h('div',{className:'runtime-execution-meta'},
        h(Badge,null,`Aşama · ${ex.phase}`),h(Badge,null,`Değişiklik · ${ex.changedFiles||0} dosya`),h(Badge,null,`Court · ${ex.court||'bekliyor'}`),
        ex.delivery?.pullRequest?.url&&h(Badge,{tone:'success'},'PR oluşturuldu')
      ),
      h('div',{className:'runtime-progress'},h('div',{className:'progress-track'},h('div',{className:classNames('progress-bar',ex.status==='running'&&'running'),style:{width:`${runtimeProgress(ex.phase)}%`}})),h('span',null,`${runtimeProgress(ex.phase)}%`)),
      h('div',{className:'provider-actions'},h(Button,{size:'small',onClick:()=>openModal({type:'runtime-detail',execution:ex})},'Glass Box / Execution Detayı'),ex.status==='waiting_human'&&h(Button,{size:'small',kind:'primary',onClick:()=>openModal({type:'runtime-detail',execution:ex})},'Onayla'))
    ));
    return h(React.Fragment,null,
      h('div',{className:'runtime-hero'},
        h('div',null,h('span',{className:'eyebrow'},'CASE → AGENT GRAPH → COURT → DELIVERY'),h('h2',null,'DevCourt Agent Runtime'),h('p',null,'Bir vakayı tek bir AI çağrısı olarak değil; planlanan, kanıt toplayan, izole çalışan, bağımsız incelenen ve insan onayıyla teslim edilen bir execution olarak yönetir.')),
        h('div',{className:'runtime-hero-actions'},h(Badge,{tone:state.agentRuntime?.version?'success':'warning',dot:true},`Runtime ${state.agentRuntime?.version||'—'}`),h(Button,{kind:'primary',onClick:()=>document.getElementById('runtime-start')?.scrollIntoView({behavior:'smooth'})},'Yeni Runtime Başlat'))
      ),
      h('div',{className:'grid metrics'},
        h(Metric,{label:'Aktif execution',value:String(active.length),foot:'Canlı veya bekleyen runtime',tone:'info'}),
        h(Metric,{label:'İnsan onayı',value:String(waiting.length),foot:'Teslimat öncesi karar bekliyor',tone:waiting.length?'warning':'success'}),
        h(Metric,{label:'PR hazır',value:String(prReady.length),foot:'Court sonrası teslimata hazır',tone:'accent'}),
        h(Metric,{label:'Bağlı ajan',value:String(state.agentRuntime?.agents?.length||0),foot:'Planner + specialist + governance',tone:'success'})
      ),
      h('div',{className:'section'},
        h('div',{className:'section-title'},h('div',null,h('h2',null,'Execution akışı'),h('p',null,'Her adım ayrı kanıt ve trace üretir; ekran kilitlenmeden ilerler.'))),
        h('div',{className:'runtime-pipeline'},pipeline.map((label,i)=>h('div',{className:'runtime-pipeline-node',key:label},h('span',{className:'runtime-node-index'},String(i+1).padStart(2,'0')),h('strong',null,label),i<pipeline.length-1&&h('span',{className:'runtime-arrow'},'→'))))
      ),
      h('div',{className:'section grid two',id:'runtime-start'},
        h(Card,null,
          h('div',{className:'card-header'},h('div',null,h('h2',null,'Vaka çalıştır'),h('p',null,'Seçilen branch snapshot üzerinde Agent Runtime başlatın.'))),
          cases.length?h('div',{className:'form-grid'},
            h('div',{className:'field full'},h('label',null,'Vaka'),h('select',{className:'select',value:selectedCase,onChange:e=>setSelectedCase(e.target.value)},cases.map(item=>h('option',{key:item.id,value:item.id},`${item.priority} · ${item.title} · ${item.branch||'branch'}`)))),
            h('div',{className:'field'},h('label',null,'Independent Review'),h('select',{className:'select',value:reviewMode,onChange:e=>setReviewMode(e.target.value)},h('option',{value:'deterministic'},'Deterministic — ek AI maliyeti yok'),h('option',{value:'ai'},'AI Reviewer — ikinci model çağrısı'))),
            h('div',{className:'field'},h('label',null,'Dış kanıt erişimi'),h(Switch,{checked:external,onChange:setExternal,label:external?'GA4 / Web açık':'Kapalı'})),
            h('div',{className:'field full'},h('div',{className:'notice accent'},external?'Browser ve GA4 ajanları yalnızca read-only çalışır. Browser Agent private/local network hedeflerini engeller.':'Maliyet ve güvenlik için dış connector erişimi kapalı başlayabilir.'),h(Button,{kind:'primary',onClick:start},'Agent Runtime Başlat'))
          ):h(Empty,{title:'Çalıştırılabilir açık vaka yok',text:'Önce aktif branch üzerinde audit çalıştırıp bir vaka oluşturun.',action:h(Button,{onClick:()=>location.hash='#/audits'},'Denetimlere Git')})
        ),
        h(Card,null,h('div',{className:'card-header'},h('div',null,h('h2',null,'Agent Registry'),h('p',null,'Runtime’ın uzman ajanları ve görev sınırları.'))),h('div',{className:'agent-registry'},registry))
      ),
      h('div',{className:'section'},
        h('div',{className:'section-title'},h('div',null,h('h2',null,'Execution geçmişi'),h('p',null,'Her runtime’ın provider kararı, evidence, diff, reviewer ve Court sonucu.'))),
        executions.length?h('div',{className:'runtime-execution-list'},executionCards):h(Card,null,h(Empty,{title:'Henüz Agent Runtime çalışmadı',text:'Bir vakayı seçerek ilk uçtan uca execution akışını başlatın.'}))
      )
    );
  }

  function runtimeTone(status){return({waiting_human:'warning',pr_ready:'accent',delivered:'success',failed:'danger',cancelled:'danger',rewound:'info',running:'info',planned:'accent'})[status]||'';}
  function runtimeStatusLabel(status){return({waiting_human:'İnsan onayı bekliyor',pr_ready:'PR hazır',delivered:'Teslim edildi',failed:'Başarısız',cancelled:'İptal',rewound:'Rewind edildi',running:'Çalışıyor',planned:'Planlandı'})[status]||status||'Bilinmiyor';}
  function runtimeProgress(phase){return({intake:5,planning:12,evidence:28,routing:36,execution:72,verification:82,review:88,court:94,human_approval:96,delivery:98,completed:100,failed:100,rewind:100})[phase]||0;}

  function AutomationsPage({state,mutate,openModal}) {
    const items=state.automations||[];
    return h(React.Fragment,null,h('div',{className:'section-title'},h('div',null,h('h2',null,'Otomasyon planları'),h('p',null,'Alan, branch, koşul, AI ve onay politikası tek plan içinde.')),h(Button,{kind:'primary',icon:'plus',onClick:()=>openModal({type:'automation'})},'Otomasyon Oluştur')),items.length?h('div',{className:'grid two'},items.map(item=>h(Card,{key:item.id},h('div',{className:'provider-head'},h('div',{className:'provider-title'},h('div',{className:'provider-logo'},item.category?.slice(0,2).toUpperCase()||'AU'),h('div',null,h('h3',null,item.name),h('p',null,item.description))),h(Switch,{checked:item.enabled,onChange:enabled=>mutate(`/api/automations/${encodeURIComponent(item.id)}`,{method:'PATCH',body:{enabled}},enabled?'Otomasyon açıldı':'Otomasyon durduruldu')})),h('div',{className:'provider-message'},`${cadenceLabel(item)} · ${item.ref||'branch yok'} · ${item.scope?.skillIds?.length||0} skill`),h('div',{className:'provider-meta'},h(Badge,{tone:item.lastRunStatus==='failed'?'danger':item.enabled?'success':''},item.enabled?'Aktif':'Durduruldu'),h(Badge,null,item.conditions?.minimumSeverity||'high'),h(Badge,null,item.ai?.providerPreference||'auto'),h(Badge,null,`${state.automationProfiles?.find(p=>p.id===item.profileId)?.modules?.length||0} kontrol modülü`)),h('div',{className:'list'},h(InfoRow,{label:'Sonraki çalışma',value:formatDate(item.nextRunAt)}),h(InfoRow,{label:'Son sonuç',value:item.lastRunStatus?humanStatus(item.lastRunStatus):'Henüz çalışmadı'})),h('div',{className:'provider-actions'},h(Button,{size:'small',loading:false,onClick:()=>mutate(`/api/automations/${encodeURIComponent(item.id)}/run`,{method:'POST'},'Otomasyon manuel çalıştırıldı')},'Şimdi Çalıştır'),h(Button,{size:'small',kind:'danger',onClick:()=>confirm('Otomasyonu silmek istiyor musunuz?')&&mutate(`/api/automations/${encodeURIComponent(item.id)}`,{method:'DELETE'},'Otomasyon silindi')},'Sil'))))):h(Card,null,h(Empty,{title:'Henüz otomasyon yok',text:'Design, SEO, CRM, commerce veya release kontrolü için uzman bir plan oluşturun.',action:h(Button,{kind:'primary',onClick:()=>openModal({type:'automation'})},'İlk Planı Oluştur')})));
  }
  function MarketPage({state,openModal}) {
    const summary=state.marketWatch?.summary||{}; const analyses=state.marketWatch?.analyses||[];
    return h(React.Fragment,null,
      h('div',{className:'grid metrics'},
        h(Metric,{label:'İncelenen ürün',value:String(summary.products||0),foot:'Kanıtlı teklif gözlemi',tone:'info'}),
        h(Metric,{label:'Piyasanın üzerinde',value:String(summary.aboveMarket||0),foot:'Efektif fiyat karşılaştırması',tone:'warning'}),
        h(Metric,{label:'Yüksek risk anomalisi',value:String(summary.highRiskAnomalies||0),foot:'Referans fiyat / kampanya sinyali',tone:summary.highRiskAnomalies?'danger':'success'}),
        h(Metric,{label:'Öneri',value:String(summary.recommendations||0),foot:'Sonraki aksiyon',tone:'accent'})
      ),
      h('div',{className:'section-title'},h('div',null,h('h2',null,'Ürün pazar analizi'),h('p',null,'DevCourt tek bir indirim yüzdesine değil; efektif fiyat, referans fiyat ve tarihsel kanıta bakar.')),h(Button,{kind:'primary',icon:'plus',onClick:()=>openModal({type:'market'})},'Ürün Analizi Başlat')),
      analyses.length?h('div',{className:'case-grid'},analyses.map(item=>h(Card,{key:item.id||item.product?.id,className:'market-card'},h('div',{className:'provider-head'},h('div',null,h('h3',null,item.product?.name||'Ürün'),h('p',null,item.product?.sku||item.product?.id||'—')),h(Badge,{tone:item.summary?.marketPosition==='above_market'?'warning':item.summary?.marketPosition==='market_aligned'?'success':'info'},marketPositionLabel(item.summary?.marketPosition))),h('div',{className:'provider-meta'},h(Badge,null,`Rakip ${item.summary?.competitorCount||0}`),h(Badge,null,`En düşük ${formatCurrency(item.summary?.lowestCompetitorPrice||0,item.product?.currency||'TRY')}`),h(Badge,null,`${item.summary?.priceGapPercent||0}% fark`)),item.anomalies?.length?h('div',{className:'notice danger',style:{marginTop:12}},`${item.anomalies.length} kampanya/fiyat anomalisi bulundu.`):h('div',{className:'notice success',style:{marginTop:12}},'Belirgin referans fiyat anomalisi bulunmadı.'),h('div',{className:'provider-actions'},h(Button,{size:'small',onClick:()=>openModal({type:'market-detail',analysis:item})},'Analizi Aç'))))):h(Card,null,h(Empty,{title:'Henüz pazar analizi yok',text:'Bir ürün ve gözlenen rakip tekliflerini girerek ilk fiyat/kampanya istihbaratını oluşturun.',action:h(Button,{kind:'primary',onClick:()=>openModal({type:'market'})},'İlk Analizi Başlat')}))
    );
  }
  function marketPositionLabel(value){return({above_market:'Piyasanın üzerinde',market_aligned:'Piyasa ile uyumlu',below_market:'Piyasanın altında',no_competitor_evidence:'Rakip kanıtı yok'})[value]||'Bilinmiyor';}

  function cadenceLabel(item){if(item.cadence==='weekly')return`Haftalık · ${item.time}`;if(item.cadence==='daily')return`Günlük · ${item.time}`;if(item.cadence==='monthly')return`Aylık · ${item.dayOfMonth}. gün`;if(item.cadence==='interval')return`${item.intervalHours} saatte bir`;if(item.cadence==='once')return'Tek sefer';return'Manuel';}

  function OpportunitiesPage({state}) { const items=state.opportunities||[]; return h(React.Fragment,null,h('div',{className:'grid metrics'},h(Metric,{label:'Toplam fırsat',value:String(items.length),foot:'Kanıt destekli portföy',tone:'info'}),h(Metric,{label:'Yüksek etki',value:String(items.filter(i=>(i.impact||0)>=4).length),foot:'Öncelikli iş sonucu',tone:'success'}),h(Metric,{label:'Growth',value:String(items.filter(i=>i.kind==='growth'||i.domain==='growth').length),foot:'Büyüme fırsatları',tone:'accent'}),h(Metric,{label:'Deney',value:String(items.filter(i=>i.kind==='experiment').length),foot:'Ölçülebilir hipotezler',tone:'warning'})),h('div',{className:'section'},h(Card,{padded:false},items.length?h('div',{className:'list'},items.slice().sort((a,b)=>(b.priorityScore||0)-(a.priorityScore||0)).map(item=>h('div',{className:'list-row',key:item.id},h('div',null,h('div',{className:'list-row-title'},item.title),h('div',{className:'list-row-meta'},h(Badge,{tone:'accent'},item.domain),h('span',null,item.classification||item.kind),h('span',null,`Etki ${item.impact||'—'} · Efor ${item.effort||'—'}`),h('span',null,`Güven ${item.confidence||'—'}%`)),item.rationale&&h('p',{className:'muted',style:{fontSize:12,margin:'8px 0 0',lineHeight:1.5}},item.rationale)),h(Badge,{tone:item.priority==='P1'?'warning':'info'},item.priority||Math.round(item.priorityScore||0))))):h(Empty,{title:'Fırsat portföyü yok',text:'İlk audit sonrasında büyüme ve ürün fırsatları burada oluşur.'})))); }

  function AdvisoryPage({ state, openModal }) {
    const advisory = state.latestAdvisory;
    const ready = state.agents?.providers?.filter(provider => provider.enabled && provider.ready) || [];
    const recommendations = advisory?.result?.recommendations || [];
    return h(React.Fragment, null,
      h(Card, null,
        h('div', { className: 'card-header' },
          h('div', null, h('h2', null, 'AI Danışma Konseyi'), h('p', null, 'Deterministik audit kanıtını uzman skill’lerle stratejiye dönüştürür.')),
          h(Badge, { tone: ready.length ? 'success' : 'warning' }, ready.length ? `${ready.length} sağlayıcı hazır` : 'Deterministik mod')
        ),
        h('div', { className: 'notice accent' }, 'Büyük audit’ler context bütçesine göre otomatik sıkıştırılır. Claude kapalıysa prompt gönderilmez; yerel sağlayıcı uygunsa önce o kullanılır.'),
        h('div', { style: { display: 'flex', gap: 9, marginTop: 15 } },
          h(Button, { kind: 'primary', disabled: !state.latestRun, onClick: () => openModal({ type: 'advisory' }) }, 'Danışmanlığı Başlat'),
          h(Button, { onClick: () => { location.hash = '#/providers'; } }, 'AI Politikasını Aç')
        )
      ),
      advisory ? h('div', { className: 'section grid two' },
        h(Card, null,
          h('div', { className: 'card-header' }, h('div', null, h('h2', null, 'Yönetici özeti'), h('p', null, `${advisory.provider} · ${formatDate(advisory.completedAt)}`))),
          h('p', { style: { lineHeight: 1.7, color: 'var(--text-2)' } }, advisory.result?.executiveSummary || '—')
        ),
        h(Card, null,
          h('div', { className: 'card-header' }, h('div', null, h('h2', null, 'Öncelikli öneriler'), h('p', null, 'İlk beş öneri.'))),
          h('div', { className: 'list' }, recommendations.slice(0, 5).map((item, index) =>
            h('div', { className: 'list-row', key: index },
              h('div', null,
                h('div', { className: 'list-row-title' }, item.title),
                h('div', { className: 'list-row-meta' }, h(Badge, { tone: 'accent' }, item.domain), h('span', null, `Etki ${item.impact} · Efor ${item.effort}`))
              ),
              h(Icon, { name: 'chevron', size: 15 })
            )
          ))
        )
      ) : null
    );
  }

  function CourtPage({state}) { const reviews=state.latestRun?.prosecutorReviews||[]; const verdict=state.latestRun?.verdict; return h(React.Fragment,null,h(Card,null,h('div',{className:'card-header'},h('div',null,h('h2',null,'Yüksek hakim kararı'),h('p',null,'Deterministik kanıtlar model yorumundan üstündür.')),verdict&&h(Badge,{tone:verdict.releaseAllowed?'success':'danger'},verdict.disposition||verdict.verdict)),verdict?h('div',{className:'notice',style:{fontSize:14}},verdict.statement||'Karar oluşturuldu.'):h(Empty,{title:'Karar yok',text:'Audit tamamlandığında mahkeme kararı oluşturulur.'})),h('div',{className:'section provider-grid'},reviews.map((item,i)=>h(Card,{key:item.id||i,className:'provider-card'},h('div',{className:'provider-head'},h('div',{className:'provider-title'},h('div',{className:'provider-logo'},(item.domain||item.name||'PR').slice(0,2).toUpperCase()),h('div',null,h('h3',null,item.name||item.domain||'Prosecutor'),h('p',null,item.statement||item.summary||'Alan incelemesi'))),h(Badge,{tone:item.approved===false?'warning':'success'},item.approved===false?'Düzeltme':'Onay')),h('div',{className:'provider-message'},`${item.findings?.length||item.issueCount||0} inceleme bulgusu`))))); }
  function LedgerPage({state}) { return h(React.Fragment,null,h('div',{className:'grid metrics'},h(Metric,{label:'Zincir durumu',value:state.ledgerStatus?.valid?'Geçerli':'Bozuk',foot:'SHA-256 bütünlük kontrolü',tone:state.ledgerStatus?.valid?'success':'danger'}),h(Metric,{label:'Kayıt',value:String(state.ledgerStatus?.entries||0),foot:'Kanıt defteri girdisi',tone:'info'}),h(Metric,{label:'Head hash',value:truncate(state.ledgerStatus?.headHash||'—',12),foot:'Son zincir parmak izi',tone:'accent'}),h(Metric,{label:'Hata',value:String(state.ledgerStatus?.errors?.length||0),foot:'Bütünlük ihlali',tone:state.ledgerStatus?.errors?.length?'danger':'success'})),h(Card,{className:'section'},h('div',{className:'card-header'},h('div',null,h('h2',null,'Kanıt ilkesi'),h('p',null,'Bulgu → skill → değişiklik → test → karar → iş sonucu.'))),h('div',{className:'notice'},'DevCourt kayıtları sonradan değiştirildiğinde zincir doğrulaması başarısız olur. Bu ekran yalnızca özet gösterir; ayrıntılı kayıt API ve audit çıktılarında korunur.'))); }
  function SkillsPage({state,mutate}) { return h('div',{className:'provider-grid'},(state.skills||[]).map(skill=>h(Card,{key:skill.id,className:'provider-card'},h('div',{className:'provider-head'},h('div',{className:'provider-title'},h('div',{className:'provider-logo'},skill.displayName.slice(0,2).toUpperCase()),h('div',null,h('h3',null,skill.displayName),h('p',null,skill.category))),h(Switch,{checked:skill.enabled,onChange:enabled=>mutate(`/api/skills/${encodeURIComponent(skill.id)}/enable`,{method:'PATCH',body:{enabled}},enabled?'Skill etkinleştirildi':'Skill kapatıldı')})),h('div',{className:'provider-message'},skill.description),h('div',{className:'provider-meta'},h(Badge,{tone:'accent'},skill.risk),h(Badge,null,skill.version),h(Badge,null,(skill.modes||[]).join(' · ')))))); }

  function ProvidersPage({ state, mutate, loadState, openModal, toast }) {
    const providers = state.agents?.providers || [];
    const configured = providers.filter(provider => provider.ready || provider.enabled);
    const others = providers.filter(provider => !provider.ready && !provider.enabled);
    const routing = state.providerSettings?.routing || {};

    const actionsFor = provider => ({
      onConfigure: () => openModal({ type: 'provider', provider }),
      onToggle: enabled => mutate(`/api/ai/providers/${encodeURIComponent(provider.id)}`, { method: 'PATCH', body: { enabled } }, enabled ? 'Sağlayıcı açıldı' : 'Sağlayıcı kapatıldı'),
      onTest: async () => {
        try {
          toast('Model testi başlatıldı', provider.name);
          const result = await api(`/api/ai/providers/${encodeURIComponent(provider.id)}/test`, { method: 'POST', body: { model: provider.model || undefined } });
          toast(result.ok ? 'Model yanıt verdi' : 'Model testi başarısız', result.response || result.message || '', result.ok ? 'success' : 'error');
          await loadState({ quiet: true });
        } catch (error) {
          toast('Model testi başarısız', error.message, 'error');
        }
      }
    });

    return h(React.Fragment, null,
      h(Card, null,
        h('div', { className: 'card-header' },
          h('div', null, h('h2', null, 'Akıllı yönlendirme'), h('p', null, 'Risk, context, gizlilik, kalite ve bütçeye göre otomatik seçim.')),
          h(Badge, { tone: state.agents?.inferenceActive ? 'warning' : 'success', dot: true }, state.agents?.inferenceActive ? 'Inference çalışıyor' : 'Sağlık kontrolü tokensız')
        ),
        h('div', { className: 'form-grid' },
          h('div', { className: 'field' },
            h('label', null, 'Routing stratejisi'),
            h('select', {
              className: 'select',
              value: routing.strategy || 'balanced',
              onChange: event => mutate('/api/ai/routing', { method: 'PATCH', body: { strategy: event.target.value } }, 'Routing stratejisi güncellendi')
            },
              h('option', { value: 'balanced' }, 'Balanced'),
              h('option', { value: 'local_first' }, 'Local First'),
              h('option', { value: 'quality_first' }, 'Quality First'),
              h('option', { value: 'cost_first' }, 'Cost First'),
              h('option', { value: 'manual' }, 'Manual')
            )
          ),
          h('div', { className: 'field' },
            h('label', null, 'Bulut fallback'),
            h('div', { className: 'check-row' },
              h(Switch, {
                checked: routing.cloudFallbackEnabled,
                onChange: cloudFallbackEnabled => mutate('/api/ai/routing', { method: 'PATCH', body: { cloudFallbackEnabled } }, cloudFallbackEnabled ? 'Bulut fallback açıldı' : 'Bulut fallback kapatıldı'),
                label: routing.cloudFallbackEnabled ? 'Açık' : 'Kapalı'
              })
            )
          )
        )
      ),
      h('div', { className: 'section' },
        h('div', { className: 'section-title' }, h('div', null, h('h2', null, 'Kullanılabilir sağlayıcılar'), h('p', null, 'Hazır veya açıkça yapılandırılmış modeller.'))),
        h('div', { className: 'provider-grid' }, configured.map(provider => h(ProviderCard, { key: provider.id, provider, ...actionsFor(provider) })))
      ),
      others.length ? h('details', { className: 'collapsible' },
        h('summary', null, h('span', null, `Diğer bağlantılar (${others.length})`), h(Icon, { name: 'chevron', size: 16 })),
        h('div', { className: 'provider-grid' }, others.map(provider => h(ProviderCard, { key: provider.id, provider, ...actionsFor(provider) })))
      ) : null,
      h('div', { className: 'section grid two' },
        h(Card, null,
          h('div', { className: 'card-header' }, h('div', null, h('h2', null, 'Kullanım defteri'), h('p', null, 'Uydurulmadan kaydedilen token ve maliyet.'))),
          h('div', { className: 'list' },
            h(InfoRow, { label: 'Bugünkü çalışma', value: String(state.aiUsage?.today?.runs || 0) }),
            h(InfoRow, { label: 'Bugünkü token', value: String(state.aiUsage?.today?.totalTokens || 0) }),
            h(InfoRow, { label: 'Bugünkü maliyet', value: formatMoney(state.aiUsage?.today?.costUsd) }),
            h(InfoRow, { label: 'Tüm zamanlar', value: `${state.aiUsage?.allTime?.runs || 0} çalışma` })
          )
        ),
        h(Card, null,
          h('div', { className: 'card-header' }, h('div', null, h('h2', null, 'Maliyet güvenliği'), h('p', null, 'Claude yalnızca etkinleştirildiğinde ve iş başlatıldığında çağrılır.'))),
          h('div', { className: 'notice' }, '“Hazır” sağlık kontrolü prompt göndermez. Model Testi, AI Danışman veya Kontrollü Düzeltme inference oluşturabilir. Bulut sağlayıcılar varsayılan olarak kapalıdır.')
        )
      ),
      h('div',{className:'section'},h('div',{className:'section-title'},h('div',null,h('h2',null,'Sağlayıcı bazlı maliyet ve verim'),h('p',null,'En az tokenle en iyi işi seçme hedefi için gerçek kullanım verisini izleyin.')),h(Badge,{tone:'info'},'Cost-aware routing')),h('div',{className:'provider-grid'},Object.entries(state.aiUsage?.costEfficiency||{}).map(([provider,item])=>h(Card,{key:provider,className:'provider-card'},h('div',{className:'provider-head'},h('div',null,h('h3',null,provider),h('p',null,item.local?'Yerel · marjinal maliyet 0':'Bulut / metered')),h(Badge,{tone:item.local?'success':'info'},`${item.costPer1kTokens||0} $ / 1K token`)),h('div',{className:'provider-meta'},h(Badge,null,`${item.runs} çalışma`),h(Badge,null,`${Number(item.totalTokens||0).toLocaleString('tr-TR')} token`),h(Badge,null,formatMoney(item.costUsd||0)))))))
    );
  }

  function ProviderCard({provider,onConfigure,onTest,onToggle}) {
    const status=provider.ready?'Hazır':provider.enabled?'Çevrimdışı':'Kapalı'; const tone=provider.ready?'success':provider.enabled?'warning':'';
    return h(Card,{className:classNames('provider-card',provider.ready&&'ready')},h('div',{className:'provider-head'},h('div',{className:'provider-title'},h('div',{className:'provider-logo'},provider.name.slice(0,2).toUpperCase()),h('div',null,h('h3',null,provider.name),h('p',null,provider.local?'Yerel runtime':'Bulut runtime'))),h(Switch,{checked:provider.enabled,onChange:onToggle,label:provider.enabled?'Açık':'Kapalı'})),h('div',{className:'provider-message'},provider.message||'Sağlayıcı durumu bilinmiyor.'),h('div',{className:'provider-meta'},h(Badge,{tone,dot:provider.ready},status),provider.model&&h(Badge,null,provider.model),h(Badge,null,provider.local?'Yerel · $0':'Bulut'),h(Badge,null,`Risk ≤ ${provider.maxRisk||'medium'}`),provider.contextWindow&&h(Badge,null,`${Math.round(provider.contextWindow/1024)}K ctx`)),h('div',{className:'provider-actions'},h(Button,{size:'small',onClick:onConfigure},'Ayarlar'),h(Button,{size:'small',disabled:!provider.ready,onClick:onTest},'Model Testi')));
  }

  function PoliciesPage({state,openModal}) { const p=state.activeProject; return p?h(Card,null,h('div',{className:'card-header'},h('div',null,h('h2',null,`${p.name} release politikası`),h('p',null,`${p.ref} branch’i için aktif kalite kapıları.`)),h(Button,{onClick:()=>openModal({type:'policy',project:p})},'Düzenle')),h('div',{className:'grid metrics'},h(MiniMetric,{label:'Minimum genel skor',value:String(p.releaseGates?.minimumOverallScore??85)}),h(MiniMetric,{label:'Minimum güvenlik',value:String(p.releaseGates?.minimumSecurityScore??90)}),h(MiniMetric,{label:'Minimum test',value:String(p.releaseGates?.minimumTestingScore??85)}),h(MiniMetric,{label:'Otomatik merge',value:p.releaseGates?.automaticMerge?'Açık':'Kapalı'})),h('div',{className:'notice',style:{marginTop:15}},'Deterministik test, güvenlik veya korunan alan ihlalleri AI hakim tarafından geçersiz kılınamaz. Ödeme, stok, kampanya, CRM ve migration değişiklikleri insan onayı gerektirir.')):h(Empty,{title:'Proje yok',text:'Önce bir proje bağlayın.'}); }
  function IntegrationsPage({state,toast}) {
    const i=state.integrations||{}; const native=i.native||{};
    const test=async(id)=>{try{const result=await api(`/api/integrations/native/${encodeURIComponent(id)}/test`,{method:'POST',body:{}});toast(`${native[id]?.name||id} bağlantısı başarılı`,JSON.stringify(result.result?.account||result.result?.shop||result.result?.connector||'Test tamamlandı'),'success');}catch(e){toast(`${native[id]?.name||id} testi başarısız`,e.message,'error');}};
    const nativeCards=Object.entries(native).map(([id,status])=>h(IntegrationCard,{key:id,name:status.name,description:`${status.capabilities?.slice(0,4).join(' · ')||'Native connector'} · ${status.message||''}`,status:status.configured?'Hazır':'Yapılandırılmadı',tone:status.configured?'success':'warning',action:h(Button,{size:'small',disabled:!status.configured,onClick:()=>test(id)},'Bağlantıyı Test Et')}));
    return h(React.Fragment,null,
      h('div',{className:'section-title'},h('div',null,h('h2',null,'Platform bağlantıları'),h('p',null,'Her connector ayrı kimlik bilgisi, read-only varsayılanı ve gerçek bağlantı testiyle çalışır.')),h(Badge,{tone:'accent'},`${Object.values(native).filter(x=>x.configured).length}/${Object.keys(native).length} native hazır`)),
      h('div',{className:'grid two'},
        h(IntegrationCard,{name:'GitHub',description:'Branch snapshot, GitHub App ve kontrollü commit → push → PR delivery altyapısı.',status:i.github?.session?.connected?'Bağlı':i.github?.app?.configured?'App hazır':'Kurulum gerekli',tone:i.github?.session?.connected||i.github?.app?.configured?'success':'warning'}),
        h(IntegrationCard,{name:'Yerel Repository',description:'Çalışma ağacını değiştirmeden branch snapshot oluşturur.',status:i.localRepository?.enabled?'Hazır':'Kapalı',tone:'success'}),
        h(IntegrationCard,{name:'n8n Adapter',description:'İmzalı runtime, audit, advisory ve delivery olaylarını workflow’a gönderir.',status:i.n8n?.configured?'Hazır':'Yapılandırılmadı',tone:i.n8n?.configured?'success':'warning',action:h(Button,{size:'small',disabled:!i.n8n?.configured,onClick:async()=>{try{await api('/api/integrations/n8n/test',{method:'POST',body:{message:'DevCourt bağlantı testi'}});toast('n8n bağlantısı başarılı','','success');}catch(e){toast('n8n testi başarısız',e.message,'error');}}},'Bağlantıyı Test Et')}),
        h(IntegrationCard,{name:'AI Runtime',description:'Yerel veya kontrollü bulut inference sağlayıcıları.',status:state.agents?.ready?'Hazır':'Sağlayıcı bekleniyor',tone:state.agents?.ready?'success':'warning',action:h(Button,{size:'small',onClick:()=>location.hash='#/providers'},'Sağlayıcıları Aç')}),
        h(IntegrationCard,{name:'Google Analytics 4',description:'Read-only GA4 verisini SEO, growth ve conversion skill’lerine kanıt olarak besler.',status:i.ga4?.configured?'Bağlı':'Yapılandırılmadı',tone:i.ga4?.configured?'success':'warning'}),
        h(IntegrationCard,{name:'CRM Read-only',description:'Legacy generic CRM endpointi. Native Brevo connector ile birlikte çalışabilir.',status:i.crm?.configured?'Bağlı':'Yapılandırılmadı',tone:i.crm?.configured?'success':'warning'}),
        h(IntegrationCard,{name:'Marketing Read-only',description:'Legacy generic marketing endpointi. Native reklam connectorlarıyla birlikte çalışabilir.',status:i.marketing?.configured?'Bağlı':'Yapılandırılmadı',tone:i.marketing?.configured?'success':'warning'})
      ),
      h('div',{className:'section-title',style:{marginTop:28}},h('div',null,h('h2',null,'Native data & operations connectors'),h('p',null,'DevCourt Agent Runtime bu kaynakları Evidence Graph için doğrudan kullanabilir. Yazma operasyonları varsayılan olarak kapalıdır.')),h(Badge,{tone:'info'},'Read-only default')),
      h('div',{className:'grid two'},nativeCards)
    );
  }
  function IntegrationCard({name,description,status,tone,action}) { return h(Card,null,h('div',{className:'card-header'},h('div',null,h('h2',null,name),h('p',null,description)),h(Badge,{tone},status)),action); }

  function JobDrawer({jobs,selectedJobId,setSelectedJobId,tab,setTab,onClose,mutate}) {
    const filtered=jobs.filter(j=>tab==='active'?ACTIVE.has(j.status):!ACTIVE.has(j.status)); const selected=jobs.find(j=>j.id===selectedJobId)||filtered[0];
    return h(React.Fragment,null,h('div',{className:'job-drawer-backdrop',onClick:onClose}),h('aside',{className:'job-drawer','aria-label':'İş Merkezi'},h('header',{className:'drawer-head'},h('div',null,h('span',{className:'eyebrow'},'LIVE EXECUTION'),h('h2',null,'İş Merkezi')),h(Button,{kind:'ghost',className:'icon-only',icon:'close','aria-label':'Kapat',onClick:onClose})),h('div',{className:'drawer-tabs'},h('button',{className:classNames('tab',tab==='active'&&'active'),onClick:()=>setTab('active')},`Aktif ${jobs.filter(j=>ACTIVE.has(j.status)).length}`),h('button',{className:classNames('tab',tab==='history'&&'active'),onClick:()=>setTab('history')},'Geçmiş')),h('div',{className:'drawer-body'},filtered.length?filtered.map(job=>h(JobDrawerCard,{key:job.id,job,selected:selected?.id===job.id,onSelect:()=>setSelectedJobId(job.id),mutate})):h(Empty,{title:tab==='active'?'Aktif iş yok':'Geçmiş boş',text:tab==='active'?'Yeni audit veya düzeltme başlattığınızda burada canlı izlenir.':'Tamamlanan ve başarısız işler burada saklanır.'}))));
  }
  function JobDrawerCard({ job, selected, onSelect, mutate }) {
    const plan = job.routingDecision?.executionPlan;
    const details = selected ? h('div', { className: 'job-detail' },
      h('div', { className: 'job-stats' },
        h('div', { className: 'job-stat' }, h('span', null, 'Aşama'), h('strong', null, job.stage || '—')),
        h('div', { className: 'job-stat' }, h('span', null, 'Sağlayıcı'), h('strong', null, job.provider || 'Seçiliyor')),
        h('div', { className: 'job-stat' }, h('span', null, 'Süre'), h('strong', null, h(LiveElapsed,{job})))
      ),
      plan ? h('div', { className: 'notice accent' },
        plan.mode === 'batched_fix'
          ? `Büyük vaka ${plan.batchCount} güvenli batch’e bölündü. Tahmini ${Number(plan.estimatedTokens || 0).toLocaleString('tr-TR')} token, batch başına en fazla ${Number(plan.usableTokens || 0).toLocaleString('tr-TR')} kullanılabilir context.`
          : plan.mode === 'compressed_advisory'
            ? 'Audit kanıtı model context bütçesine deterministik olarak sıkıştırılıyor.'
            : 'Görev tek context içinde çalışacak.'
      ) : null,
      job.error ? h('div', { className: 'notice danger' }, job.error) : null,
      job.remediation?.length ? h('div', { className: 'remediation' }, h('strong',null,'Önerilen çözüm'),h('ul',null,job.remediation.map((item,index)=>h('li',{key:index},item)))) : null,
      h('div',{className:'glass-box-summary'},h('div',{className:'glass-box-title'},h('span',null,'AI Glass Box'),h(Badge,{tone:job.provider?'success':'info',dot:ACTIVE.has(job.status)},job.provider||'Provider seçiliyor')),h('div',{className:'provider-meta'},h(Badge,null,`Token ${Number(job.metrics?.tokens||0).toLocaleString('tr-TR')}`),h(Badge,null,`Maliyet ${formatMoney(job.metrics?.costUsd||0)}`),job.metrics?.changedFiles!==undefined&&h(Badge,null,`${job.metrics.changedFiles} dosya`))),
      h('div', { className: 'timeline' }, (job.events || []).slice(-24).map((event, index) =>
        h('div', {
          className: classNames('timeline-item', event.stage === job.stage && ACTIVE.has(job.status) && 'current', event.actor === 'error' && 'error'),
          key: event.id || index
        },
          h('strong', null, eventLabel(event.stage)),
          h('p', null, `${formatDate(event.at)} · ${event.message}`),
          event.data&&h('details',{className:'event-data'},h('summary',null,'Teknik ayrıntı'),h('pre',null,JSON.stringify(event.data,null,2)))
        )
      )),
      h('div', { style: { display: 'flex', gap: 8, justifyContent: 'flex-end' } },
        ACTIVE.has(job.status) ? h(Button, {
          size: 'small', kind: 'danger', icon: 'stop',
          onClick: event => { event.stopPropagation(); mutate(`/api/jobs/${encodeURIComponent(job.id)}/cancel`, { method: 'POST' }, 'İptal isteği gönderildi'); }
        }, 'Durdur') : null,
        ['failed', 'cancelled', 'interrupted'].includes(job.status) ? h(Button, {
          size: 'small', icon: 'retry',
          onClick: event => { event.stopPropagation(); mutate(`/api/jobs/${encodeURIComponent(job.id)}/retry`, { method: 'POST' }, 'İş yeniden kuyruğa alındı'); }
        }, 'Tekrar Dene') : null
      )
    ) : null;

    return h(Card, { padded: true, className: classNames('job-card', selected && 'selected'), onClick: onSelect },
      h('div', { className: 'job-title' },
        h('div', null, h('h3', null, job.label), h('small', null, `${job.type} · ${job.id}`)),
        h(Badge, { tone: toneForStatus(job.status), dot: ACTIVE.has(job.status) }, humanStatus(job.status))
      ),
      h('div', { style: { marginTop: 12 } }, h('div', { className: 'progress-track' }, h('div', { className: classNames('progress-bar', ACTIVE.has(job.status) && 'running'), style: { width: `${clamp(job.progress, 0, 100)}%` } }))),
      details
    );
  }

  function eventLabel(stage){return({queued:'Kuyruğa alındı',starting:'İş başlatıldı',branch_snapshot:'Branch snapshot hazırlanıyor',workspace_snapshot:'İzole snapshot hazırlanıyor',provider_routing:'AI sağlayıcısı seçiliyor',workspace:'İzole çalışma alanı',skills:'Skill paketleri yükleniyor',skills_loaded:'Skill paketleri hazır',ai_inference:'AI analiz ve uygulama',batch:'Batch yürütülüyor',diff:'Diff hazırlanıyor',diff_analysis:'Değişiklikler inceleniyor',policy:'Politika kontrolü',policy_gate:'Politika kapısı',tests:'Testler çalışıyor',verification:'Kanıtlar doğrulanıyor',agent:'AI Glass Box',court:'Mahkeme incelemesi',court_review:'Mahkeme incelemesi',completed:'Tamamlandı',failed:'Başarısız',cancelled:'İptal edildi',interrupted:'Yarım kaldı'})[stage]||stage||'İş adımı';}

  function ModalHost({modal,onClose,...props}) {
    if(modal.type==='provider')return h(ProviderModal,{...props,provider:modal.provider,onClose});
    if(modal.type==='fix')return h(FixModal,{...props,courtCase:modal.courtCase,onClose});
    if(modal.type==='automation')return h(AutomationModal,{...props,onClose});
    if(modal.type==='advisory')return h(AdvisoryModal,{...props,onClose});
    if(modal.type==='branch')return h(BranchModal,{...props,project:modal.project,onClose});
    if(modal.type==='project')return h(ProjectModal,{...props,onClose});
    if(modal.type==='policy')return h(PolicyModal,{...props,project:modal.project,onClose});
    if(modal.type==='case-detail')return h(CaseDetailModal,{...props,courtCase:modal.courtCase,onClose});
    if(modal.type==='fix-detail')return h(FixDetailModal,{...props,proposal:modal.proposal,onClose});
    if(modal.type==='market')return h(MarketModal,{...props,onClose});
    if(modal.type==='market-detail')return h(MarketDetailModal,{...props,analysis:modal.analysis,onClose});
    if(modal.type==='runtime-detail')return h(AgentRuntimeDetailModal,{...props,execution:modal.execution,onClose});
    return null;
  }

  function AgentRuntimeDetailModal({execution:initial,onClose,mutate,toast,openJobs}) {
    const [detail,setDetail]=useState(initial);
    const [loading,setLoading]=useState(false);
    const [tab,setTab]=useState('overview');
    const [manifest,setManifest]=useState(null);
    const [selectedFile,setSelectedFile]=useState(null);
    const [artifact,setArtifact]=useState(null);
    const [artifactLoading,setArtifactLoading]=useState(false);

    const refresh=async()=>{setLoading(true);try{const data=await api(`/api/agent-runtime/executions/${encodeURIComponent(initial.id)}`);setDetail(data.execution||initial);}finally{setLoading(false);}};
    const loadManifest=async()=>{try{const data=await api(`/api/agent-runtime/executions/${encodeURIComponent(detail.id)}/artifacts/manifest`);setManifest(data.manifest);}catch{setManifest(null);}};
    useEffect(()=>{void refresh();},[initial.id]);
    useEffect(()=>{if(tab==='files'||tab==='artifacts')void loadManifest();},[tab,detail.id]);

    const openFile=async(file,side='after')=>{
      setSelectedFile({path:file.path,side});setArtifactLoading(true);
      try{const data=await api(`/api/agent-runtime/executions/${encodeURIComponent(detail.id)}/artifacts/file?path=${encodeURIComponent(file.path)}&side=${encodeURIComponent(side)}`);setArtifact(data.artifact);}
      catch(e){toast('Dosya artifact alınamadı',e.message,'error');}
      finally{setArtifactLoading(false);}
    };
    const approve=async()=>{await mutate(`/api/agent-runtime/executions/${encodeURIComponent(detail.id)}/approve`,{method:'POST',body:{note:'Human approval from DevCourt Agent Runtime'}},'Execution onaylandı');await refresh();};
    const reject=async()=>{await mutate(`/api/agent-runtime/executions/${encodeURIComponent(detail.id)}/reject`,{method:'POST',body:{note:'Human reviewer rejected the execution'}},'Execution reddedildi');await refresh();};
    const deliver=async()=>{await mutate(`/api/agent-runtime/executions/${encodeURIComponent(detail.id)}/deliver`,{method:'POST',body:{}},'GitHub commit, push ve PR delivery tamamlandı');await refresh();};
    const rewind=async()=>{await mutate(`/api/agent-runtime/executions/${encodeURIComponent(detail.id)}/rewind`,{method:'POST'},'Workspace rewind edildi');await refresh();};
    const replay=async()=>{const result=await api(`/api/agent-runtime/executions/${encodeURIComponent(detail.id)}/replay`,{method:'POST',body:{reviewMode:detail.reviewMode,allowExternalTools:detail.allowExternalTools}});if(result?.job?.id)openJobs(result.job.id);onClose();};

    const nodes=detail.graph?.nodes||[];
    const evidence=detail.evidence||[];
    const trace=detail.trace||[];
    const files=detail.proposal?.diff?.files||[];
    const delivery=detail.delivery;
    const deliverySteps=delivery?.steps||[];
    const tabs=[['overview','Genel'],['files','Kod & Diff'],['trace','AI Glass Box'],['delivery','Commit / Push / PR'],['artifacts','Dosyalar & Saklama']];
    const statusIcon=(status)=>status==='completed'?'✓':status==='failed'?'!':status==='running'?'◌':'○';

    const pipelineNodes=nodes.map(node=>{
      const active=node.id.includes(detail.phase)||node.id.includes('court')&&detail.phase==='court';
      const done=['verification','review','court','human_approval','delivery','completed'].some(x=>detail.phase===x&&node.id.includes(x));
      return h('div',{key:node.id,className:classNames('runtime-graph-node',active&&'active',done&&'done')},h('span',{className:'runtime-graph-status'},done?'✓':active?'●':'○'),h('div',null,h('strong',null,node.agent||node.id),h('small',null,node.description)));
    });

    const evidenceItems=evidence.length?evidence.map(item=>h('div',{className:'runtime-evidence-item',key:item.id},h(Badge,{tone:item.status==='passed'?'success':item.status==='failed'?'danger':item.status==='blocked'?'warning':'info'},item.status),h('div',null,h('strong',null,item.type),h('p',null,`${item.agent||'agent'} · ${item.message||''}`)))):[h('div',{className:'notice',key:'empty'},'Henüz evidence yok.')];

    const diffFiles=files.length?files.map(file=>h('details',{key:file.path,className:'diff-file'},
      h('summary',null,h('strong',null,file.path),h('span',null,`${file.status} · +${file.added||0} / -${file.removed||0}`)),
      h('div',{className:'list-row-actions',style:{marginTop:10}},h(Button,{size:'small',onClick:()=>openFile(file,'before')},'Önceki kod'),h(Button,{size:'small',onClick:()=>openFile(file,'after')},'Sonraki kod')),
      h('pre',{className:'diff-view'},(file.operations||[]).map((op,i)=>h('div',{key:i,className:`diff-line ${op.type}`},`${op.type==='add'?'+':op.type==='remove'?'-':' '} ${op.text}`)))
    )):[h('div',{className:'notice',key:'empty'},'Değişiklik üretilmedi.')];

    const traceItems=trace.length?trace.slice(-100).reverse().map((item,i)=>{
      const children=[h('strong',{key:'title'},item.tool||item.name||item.type||item.agent||'event'),h('p',{key:'meta'},`${formatDate(item.at)} · ${item.ok===false?'Hata':'İşlendi'}${item.durationMs?` · ${formatDuration(item.durationMs)}`:''}`)];
      if(item.args)children.push(h('details',{className:'event-data',key:'args'},h('summary',null,'Girdi'),h('pre',null,JSON.stringify(item.args,null,2))));
      if(item.result)children.push(h('details',{className:'event-data',key:'result'},h('summary',null,'Sonuç'),h('pre',null,JSON.stringify(item.result,null,2))));
      return h('div',{className:classNames('timeline-item',item.ok===false&&'error'),key:item.id||i},...children);
    }):[h('div',{className:'notice',key:'empty'},'Henüz tool trace yok.')];

    const deliveryTimeline=deliverySteps.length?deliverySteps.map((step,i)=>{
      const children=[h('strong',{key:'title'},`${statusIcon(step.status)} ${step.label}`),h('p',{key:'meta'},`${step.status} · ${step.completedAt?formatDate(step.completedAt):'çalışıyor'}`)];
      if(step.details)children.push(h('details',{className:'event-data',key:'details'},h('summary',null,'Teknik ayrıntı'),h('pre',null,JSON.stringify(step.details,null,2))));
      if(step.error)children.push(h('div',{className:'notice danger',key:'error'},step.error));
      return h('div',{className:classNames('timeline-item',step.status==='failed'&&'error'),key:step.id||i},...children);
    }):[h('div',{className:'notice',key:'empty'},'Henüz delivery çalışmadı.')];

    const artifactFileList=manifest?h('div',{className:'list'},(manifest.files||[]).map(file=>{
      const target=files.find(x=>x.path===file.path)||file;
      return h('div',{className:'list-row',key:file.path},h('div',null,h('div',{className:'list-row-title'},file.path),h('div',{className:'list-row-meta'},h('span',null,file.status),h('span',null,`before ${file.beforeBytes} B`),h('span',null,`after ${file.afterBytes} B`))),h(Button,{size:'small',onClick:()=>openFile(target,'after')},'Görüntüle'));
    })):h('div',{className:'notice'},'Artifact manifest henüz oluşturulmadı. Runtime execution tamamlandıktan sonra burada görünür.');

    const artifactStoragePanel=h(React.Fragment,null,
      h(Card,null,h('h3',null,'Artifact & Workspace Storage'),h('div',{className:'route-preview'},
        h('div',{className:'route-row'},h('span',null,'Retained workspace'),h('code',null,detail.proposal?.workspace?.rootPath||'—')),
        h('div',{className:'route-row'},h('span',null,'Artifact root'),h('code',null,detail.artifacts?.root||manifest?.retention?.artifactRoot||'—')),
        h('div',{className:'route-row'},h('span',null,'Manifest'),h('code',null,detail.artifacts?.manifestPath||'—'))
      )),
      manifest?h('div',{className:'section grid two'},h(Card,null,h('h3',null,'Manifest'),h('pre',{className:'diff-view'},JSON.stringify(manifest,null,2))),h(Card,null,h('h3',null,'Saklanan dosyalar'),artifactFileList)):artifactFileList
    );

    const fileArtifactModal=selectedFile?h(Modal,{wide:true,title:`${selectedFile.path} · ${selectedFile.side==='before'?'Önceki':'Sonraki'} Kod`,eyebrow:'FULL ARTIFACT',description:'Artifact Store’dan alınan tam dosya snapshotı.',onClose:()=>{setSelectedFile(null);setArtifact(null);},footer:[h(Button,{key:'c',onClick:()=>{setSelectedFile(null);setArtifact(null);}},'Kapat')]},artifactLoading?h('div',{className:'notice'},'Dosya okunuyor…'):h(React.Fragment,null,h('div',{className:'route-preview'},h('div',{className:'route-row'},h('span',null,'Dosya'),h('code',null,artifact?.path||selectedFile.path)),h('div',{className:'route-row'},h('span',null,'SHA-256'),h('code',null,artifact?.sha256||'—'))),h('pre',{className:'diff-view',style:{maxHeight:520}},artifact?.content||''))):null;

    let content;
    if(loading) content=h('div',{className:'notice'},'Execution ayrıntıları yükleniyor…');
    else {
      const overview=h(React.Fragment,null,
        h('div',{className:'section'},h('h3',null,'Execution pipeline'),h('div',{className:'runtime-detail-graph'},pipelineNodes)),
        h('div',{className:'section grid two'},
          h(Card,null,h('h3',null,'Case & source context'),h('div',{className:'route-preview'},h('div',{className:'route-row'},h('span',null,'Kaynak branch'),h('strong',null,detail.branch||'—')),h('div',{className:'route-row'},h('span',null,'Hedef branch'),h('strong',null,detail.targetBranch||'—')),h('div',{className:'route-row'},h('span',null,'Kaynak commit'),h('strong',null,detail.commitSha||'—')),h('div',{className:'route-row'},h('span',null,'Workspace'),h('code',null,detail.proposal?.workspace?.rootPath||'—')))),
          h(Card,null,h('h3',null,'Evidence Ledger'),h('div',{className:'runtime-evidence-list'},...evidenceItems))
        )
      );
      const filesTab=h(React.Fragment,null,h('div',{className:'section grid two'},h(Card,null,h('h3',null,'Değişiklik özeti'),h('div',{className:'grid metrics'},h(MiniMetric,{label:'Dosya',value:String(files.length)}),h(MiniMetric,{label:'Eklenen',value:String(files.reduce((n,f)=>n+(f.added||0),0))}),h(MiniMetric,{label:'Silinen',value:String(files.reduce((n,f)=>n+(f.removed||0),0))}),h(MiniMetric,{label:'Workspace',value:detail.proposal?.workspace?.retained?'Saklanıyor':'Geçici'})),h('p',{className:'muted'},'Her dosyanın before/after snapshotı Artifact Store’da ayrı tutulur.')),h(Card,null,h('h3',null,'Patch'),h('pre',{className:'diff-view'},detail.proposal?.diff?.patch||'Patch yok.'))),h(Card,null,h('h3',null,'Dosya bazlı değişiklikler'),h('div',{className:'runtime-diff-list'},...diffFiles)));
      const traceTab=h('div',{className:'section grid two'},h(Card,null,h('h3',null,'AI / Tool Trace'),h('div',{className:'timeline'},...traceItems)),h(Card,null,h('h3',null,'Provider & Context'),h('div',{className:'route-preview'},h('div',{className:'route-row'},h('span',null,'Provider'),h('strong',null,detail.routing?.selectedProvider||detail.proposal?.provider||'—')),h('div',{className:'route-row'},h('span',null,'Model'),h('strong',null,detail.routing?.selectedModel||detail.proposal?.providerMetadata?.model||'—')),h('div',{className:'route-row'},h('span',null,'Seçim nedeni'),h('strong',null,(detail.routing?.reasons||[]).join(' · ')||'—')),h('div',{className:'route-row'},h('span',null,'Context plan'),h('code',null,JSON.stringify(detail.routing?.contextPlan||{},null,2))))));
      const deliveryTab=h('div',{className:'section grid two'},h(Card,null,h('h3',null,'Git akışı'),h('div',{className:'delivery-flow'},[['1','Base branch',detail.targetBranch||detail.proposal?.baseBranch||'—'],['2','Tree',delivery?.commit?.sha?'Oluşturuldu':'Bekliyor'],['3','Commit',delivery?.commit?.sha||'Henüz yok'],['4','Push',delivery?.push?.ref||'Henüz yok'],['5','Pull Request',delivery?.pullRequest?.url||'Henüz yok']].map(([n,label,value])=>h('div',{className:'delivery-step',key:n},h('span',null,n),h('div',null,h('strong',null,label),h('code',null,value))))),h('div',{className:'notice accent',style:{marginTop:14}},'GitHub API akışı: base ref → tree → commit → refs/heads update (push) → PR.')),h(Card,null,h('h3',null,'Delivery transaction'),h('div',{className:'route-preview'},h('div',{className:'route-row'},h('span',null,'Transaction'),h('code',null,delivery?.transactionId||'—')),h('div',{className:'route-row'},h('span',null,'Repository'),h('strong',null,delivery?.repository||'—')),h('div',{className:'route-row'},h('span',null,'PR'),delivery?.pullRequest?.url?h('a',{href:delivery.pullRequest.url,target:'_blank',rel:'noreferrer'},`#${delivery.pullRequest.number}`):h('strong',null,'—'))),h('div',{className:'timeline'},...deliveryTimeline)));
      const byTab={overview,files:filesTab,trace:traceTab,delivery:deliveryTab,artifacts:artifactStoragePanel};
      content=h(React.Fragment,null,h('div',{className:'grid metrics'},h(MiniMetric,{label:'Durum',value:runtimeStatusLabel(detail.status)}),h(MiniMetric,{label:'Branch',value:detail.branch||'—'}),h(MiniMetric,{label:'Commit',value:detail.commitSha?String(detail.commitSha).slice(0,12):'—'}),h(MiniMetric,{label:'Provider',value:detail.routing?.selectedProvider||detail.proposal?.provider||'—'})),h('div',{className:'runtime-tabs'},tabs.map(([id,label])=>h('button',{key:id,className:classNames('tab',tab===id&&'active'),onClick:()=>setTab(id)},label))),byTab[tab],fileArtifactModal);
    }

    return h(Modal,{wide:true,title:'Agent Runtime Glass Box',eyebrow:`EXECUTION · ${detail.id}`,description:`${detail.caseId} · ${detail.branch||'branch'} · ${detail.routing?.selectedProvider||detail.proposal?.provider||'provider seçiliyor'}`,onClose,footer:[h(Button,{key:'close',onClick:onClose},'Kapat'),detail.status==='waiting_human'&&h(Button,{key:'reject',kind:'danger',onClick:reject},'Reddet'),detail.status==='waiting_human'&&h(Button,{key:'approve',kind:'primary',onClick:approve},'İnsan Onayı Ver'),detail.status==='pr_ready'&&h(Button,{key:'deliver',kind:'primary',onClick:deliver},'Commit + Push + PR'),detail.proposal?.workspace?.retained&&h(Button,{key:'rewind',onClick:rewind},'Rewind'),h(Button,{key:'replay',onClick:replay},'Replay')]},content);
  }

  function CaseDetailModal({courtCase,state,onClose,openModal}) {
    const [detail,setDetail]=useState(null); const [loading,setLoading]=useState(true);
    useEffect(()=>{let live=true;api(`/api/cases/${encodeURIComponent(courtCase.id)}`).then(data=>live&&setDetail(data)).finally(()=>live&&setLoading(false));return()=>{live=false;};},[courtCase.id]);
    const item=detail?.case||courtCase; const criteria=Array.isArray(item.acceptanceCriteria)?item.acceptanceCriteria:(item.acceptanceCriteria?[String(item.acceptanceCriteria)]:[]);
    return h(Modal,{wide:true,title:item.title,eyebrow:`CASE ENGINE · ${item.id}`,description:`${item.branch||'branch'} · ${item.commitSha||'commit bilinmiyor'}`,onClose,footer:[h(Button,{key:'c',onClick:onClose},'Kapat'),h(Button,{key:'f',kind:'primary',onClick:()=>{onClose();openModal({type:'fix',courtCase:item});}},'Kontrollü Düzelt')]},loading?h('div',{className:'notice'},'Vaka ayrıntıları yükleniyor…'):h(React.Fragment,null,h('div',{className:'grid metrics'},h(MiniMetric,{label:'Durum',value:humanStatus(item.status)}),h(MiniMetric,{label:'Öncelik',value:item.priority}),h(MiniMetric,{label:'Risk',value:item.risk}),h(MiniMetric,{label:'Dosya',value:String(item.affectedFiles?.length||0)})),h('div',{className:'section grid two'},h(Card,null,h('h3',null,'Neden'),h('p',{className:'muted'},item.description||item.recommendedAction||'—'),h('h3',{style:{marginTop:18}},'Kabul kriterleri'),h('ul',null,criteria.map((x,i)=>h('li',{key:i},x))),h('h3',{style:{marginTop:18}},'Etkilenen dosyalar'),h('div',{className:'code-list'},(item.affectedFiles||[]).map((x,i)=>h('code',{key:i},x)))),h(Card,null,h('h3',null,'Case Engine timeline'),h('div',{className:'timeline'},(detail?.timeline||[]).slice(-20).map((event,i)=>h('div',{className:'timeline-item',key:event.id||i},h('strong',null,event.title),h('p',null,`${formatDate(event.at)} · ${event.message||''}`))))))));
  }
  function FixDetailModal({proposal,onClose,mutate,openJobs}) {
    const [detail,setDetail]=useState(proposal); const [loading,setLoading]=useState(false);
    const refresh=async()=>{setLoading(true);try{const data=await api(`/api/fixes/${encodeURIComponent(proposal.id)}/glass-box`);setDetail(data.fixProposal||proposal);}finally{setLoading(false);}};
    useEffect(()=>{void refresh();},[proposal.id]);
    const diff=detail.diff?.files||[]; const trace=detail.executionTrace||{}; const usage=detail.providerMetadata||{};
    const rewind=async()=>{await mutate(`/api/fixes/${encodeURIComponent(detail.id)}/rewind`,{method:'POST'},'Workspace rewind edildi');await refresh();};
    const replay=async()=>{const result=await api(`/api/fixes/${encodeURIComponent(detail.id)}/replay`,{method:'POST'});onClose();openJobs(result.job?.id);};
    const decisionReasons=(detail.routingDecision?.reasons||[]).join(' · ')||'—';
    const skillNames=(trace.selectedSkills||[]).map(x=>x.name).join(' · ')||'—';
    const fileCards=diff.length?diff.map(file=>h('details',{className:'diff-file',key:file.path},
      h('summary',null,h('strong',null,file.path),h('span',null,`+${file.added} / -${file.removed}`)),
      h('pre',{className:'diff-view'},(file.operations||[]).map((op,i)=>h('div',{key:i,className:`diff-line ${op.type}`},`${op.type==='add'?'+':op.type==='remove'?'-':' '} ${op.text}`)))
    )):h('div',{className:'notice'},'Değişiklik üretilmedi.');
    const toolCards=(trace.toolCalls||[]).length?h('div',{className:'list'},trace.toolCalls.slice(-30).map((call,i)=>h('div',{className:'list-row',key:i},
      h('div',null,h('div',{className:'list-row-title'},call.name),h('div',{className:'list-row-meta'},h(Badge,{tone:call.ok?'success':'danger'},call.ok?'Başarılı':'Hata'),h('span',null,`Turn ${call.turn}`),h('span',null,formatDuration(call.durationMs))))
    ))):h('div',{className:'notice'},'Tool call kaydı yok.');
    return h(Modal,{wide:true,title:'Diff & AI Glass Box',eyebrow:`CONTROLLED DELIVERY · ${detail.id}`,description:`${detail.sourceBranch||'branch'} · ${detail.provider||'provider'} · ${detail.providerMetadata?.model||'model'}`,onClose,
      footer:[h(Button,{key:'c',onClick:onClose},'Kapat'),detail.workspace?.retained&&h(Button,{key:'r',onClick:rewind},'Rewind Workspace'),h(Button,{key:'p',kind:'primary',onClick:replay},'Replay Çalıştır')]},
      loading?h('div',{className:'notice'},'Glass Box ayrıntıları yükleniyor…'):
      h(React.Fragment,null,
        h('div',{className:'grid metrics'},h(MiniMetric,{label:'Durum',value:detail.status}),h(MiniMetric,{label:'Değişen dosya',value:String(diff.length)}),h(MiniMetric,{label:'Token',value:String(usage.usage?.totalTokens||0)}),h(MiniMetric,{label:'Maliyet',value:formatMoney(usage.costUsd||0)})),
        h('div',{className:'section'},h('h3',null,'AI karar kutusu'),h('div',{className:'route-preview'},
          h('div',{className:'route-row'},h('span',null,'Sağlayıcı'),h('strong',null,detail.provider||'—')),
          h('div',{className:'route-row'},h('span',null,'Model'),h('strong',null,usage.model||'—')),
          h('div',{className:'route-row'},h('span',null,'Seçim nedeni'),h('strong',null,decisionReasons)),
          h('div',{className:'route-row'},h('span',null,'Skilller'),h('strong',null,skillNames))
        )),
        h('div',{className:'section grid two'},
          h(Card,null,h('h3',null,'Dosya değişiklikleri'),fileCards),
          h(Card,null,h('h3',null,'AI araç izleri'),toolCards)
        )
      )
    );
  }

  function ProviderModal({provider,state,mutate,onClose}) {
    const config=state.providerSettings?.providers?.[provider.id]||{};
    const [form,setForm]=useState({enabled:provider.enabled,model:config.model||provider.model||'',baseUrl:config.baseUrl||provider.baseUrl||'',maxRisk:config.maxRisk||'medium',contextWindow:config.contextWindow||provider.configuredContextWindow||32768,contextReserveRatio:config.contextReserveRatio??.28,dailyBudgetUsd:config.dailyBudgetUsd||0,monthlyBudgetUsd:config.monthlyBudgetUsd||0,allowModes:config.allowModes||[]});
    const [saving,setSaving]=useState(false);
    const set=(key,value)=>setForm(prev=>({...prev,[key]:value}));
    const toggleMode=mode=>set('allowModes',form.allowModes.includes(mode)?form.allowModes.filter(x=>x!==mode):[...form.allowModes,mode]);
    return h(Modal,{title:provider.name,eyebrow:'PROVIDER POLICY',description:provider.local?'Yerel inference ve görev sınırları.':'Bulut kullanımı açık onay ve bütçe ile sınırlandırılır.',onClose,footer:[h(Button,{key:'cancel',onClick:onClose},'Vazgeç'),h(Button,{key:'save',kind:'primary',loading:saving,onClick:async()=>{setSaving(true);try{await mutate(`/api/ai/providers/${encodeURIComponent(provider.id)}`,{method:'PATCH',body:form},'Sağlayıcı politikası kaydedildi');onClose();}finally{setSaving(false);}}},'Kaydet')]},
      !provider.local&&h('div',{className:'notice warning'},'Bu sağlayıcı dış servise prompt gönderebilir. Etkinleştirmeden önce kullanım planınızı ve bütçe sınırını doğrulayın.'),
      h('div',{className:'form-grid',style:{marginTop:provider.local?0:14}},
        h('div',{className:'field full'},h('div',{className:'check-row'},h(Switch,{checked:form.enabled,onChange:value=>set('enabled',value),label:form.enabled?'Sağlayıcı aktif':'Sağlayıcı kapalı'}))),
        h('div',{className:'field'},h('label',null,'Model'),h('input',{className:'input',value:form.model,onChange:e=>set('model',e.target.value),placeholder:'Örn. qwen3:8b'})),
        h('div',{className:'field'},h('label',null,'Maksimum risk'),h('select',{className:'select',value:form.maxRisk,onChange:e=>set('maxRisk',e.target.value)},['low','medium','high','critical'].map(v=>h('option',{value:v,key:v},v)))),
        provider.local&&h('div',{className:'field full'},h('label',null,'Endpoint'),h('input',{className:'input',value:form.baseUrl,onChange:e=>set('baseUrl',e.target.value),placeholder:'http://127.0.0.1:11434'})),
        h('div',{className:'field'},h('label',null,'Context limiti'),h('input',{className:'input',type:'number',min:4096,max:262144,value:form.contextWindow,onChange:e=>set('contextWindow',Number(e.target.value))}),h('small',null,'Modelin gerçek limiti daha düşükse DevCourt onu esas alır.')),
        h('div',{className:'field'},h('label',null,'Context rezervi'),h('input',{className:'input',type:'number',step:.01,min:.15,max:.5,value:form.contextReserveRatio,onChange:e=>set('contextReserveRatio',Number(e.target.value))}),h('small',null,'Yanıt, tool ve güvenlik payı.')),
        h('div',{className:'field full'},h('span',{className:'field-label'},'İzin verilen işler'),h('div',{className:'check-grid'},['advisory','fix','review'].map(mode=>h('label',{className:'check-row',key:mode},h('input',{type:'checkbox',checked:form.allowModes.includes(mode),onChange:()=>toggleMode(mode)}),h('span',null,mode==='advisory'?'Danışmanlık':mode==='fix'?'Kod düzeltme':'Review'))))),
        h('div',{className:'field'},h('label',null,'Günlük bütçe ($)'),h('input',{className:'input',type:'number',min:0,step:.1,value:form.dailyBudgetUsd,onChange:e=>set('dailyBudgetUsd',Number(e.target.value))})),
        h('div',{className:'field'},h('label',null,'Aylık bütçe ($)'),h('input',{className:'input',type:'number',min:0,step:1,value:form.monthlyBudgetUsd,onChange:e=>set('monthlyBudgetUsd',Number(e.target.value))}))
      )
    );
  }

  function FixModal({courtCase,state,onClose,openJobs,toast}) {
    const [provider,setProvider]=useState('auto'); const [preview,setPreview]=useState(null); const [loading,setLoading]=useState(true); const [starting,setStarting]=useState(false);
    const eligible=(state.agents?.providers||[]).filter(p=>p.enabled&&p.ready&&p.allowModes?.includes('fix'));
    useEffect(()=>{let live=true;setLoading(true);api(`/api/ai/router/preview?caseId=${encodeURIComponent(courtCase.id)}&mode=fix&provider=${encodeURIComponent(provider)}`).then(data=>live&&setPreview(data)).catch(error=>live&&setPreview({error:error.message})).finally(()=>live&&setLoading(false));return()=>{live=false;};},[courtCase.id,provider]);
    const decision=preview?.decision; const plan=decision?.executionPlan;
    return h(Modal,{wide:true,title:'AI Kontrollü Düzeltme',eyebrow:'CONTROLLED FIX',description:'Ana repository değişmez; iş branch snapshot ve izole workspace üzerinde ilerler.',onClose,footer:[h(Button,{key:'cancel',onClick:onClose},'Vazgeç'),h(Button,{key:'start',kind:'primary',loading:starting,disabled:loading||!decision?.selectedProviderId,onClick:async()=>{setStarting(true);try{const result=await api('/api/fixes/propose',{method:'POST',body:{caseId:courtCase.id,provider,async:true,keepWorkspace:true}});toast('Düzeltme arka planda başladı',result.job?.id||'','success');onClose();openJobs(result.job?.id);}catch(error){toast('Düzeltme başlatılamadı',error.message,'error');}finally{setStarting(false);}}},'Düzeltmeyi Başlat')]},
      h('div',{className:'notice accent'},h('strong',null,`${courtCase.priority} · ${courtCase.title}`),h('div',{style:{marginTop:5}},`${courtCase.domain} · ${courtCase.risk} risk · ${courtCase.affectedFiles?.length||0} dosya · ${courtCase.branch}`)),
      h('div',{className:'field',style:{marginTop:16}},h('label',null,'AI sağlayıcısı'),h('select',{className:'select',value:provider,onChange:e=>setProvider(e.target.value)},h('option',{value:'auto'},'Otomatik seçim'),eligible.map(p=>h('option',{value:p.id,key:p.id},`${p.name} · ${p.model||'model'}`)))),
      loading?h('div',{className:'notice',style:{marginTop:14}},h('span',{className:'spinner',style:{display:'inline-block',marginRight:9}}),'Görev profili ve context planı hesaplanıyor…'):preview?.error?h('div',{className:'notice danger',style:{marginTop:14}},preview.error):h('div',{style:{marginTop:14}},decision?.selectedProviderId?h(React.Fragment,null,h('div',{className:'route-preview'},h('div',{className:'route-row'},h('span',null,'Seçilen sağlayıcı'),h('strong',null,`${decision.selectedProviderId} · ${decision.selectedModel||'model'}`)),h('div',{className:'route-row'},h('span',null,'Çalışma planı'),h('strong',null,plan?.mode==='batched_fix'?`${plan.batchCount} güvenli batch`:plan?.mode==='single'?'Tek context':plan?.mode||'Planlanıyor')),h('div',{className:'route-row'},h('span',null,'Tahmini context'),h('strong',null,`${(plan?.estimatedTokens||0).toLocaleString('tr-TR')} / ${(plan?.usableTokens||0).toLocaleString('tr-TR')} token`)),h('div',{className:'route-row'},h('span',null,'Neden'),h('strong',null,(decision.reasons||[]).slice(0,3).join(' · ')))),plan?.mode==='batched_fix'&&h('div',{className:'notice accent',style:{marginTop:12}},`Bu vaka tek dev prompt’a gönderilmeyecek. ${courtCase.affectedFiles?.length||0} dosya ${plan.batchCount} küçük gruba bölünerek aynı izole workspace üzerinde sıralı çalışacak.`)):h(React.Fragment,null,h('div',{className:'notice danger'},'Görevi çalıştırabilecek açık ve hazır sağlayıcı bulunamadı.'),h('ul',{className:'rejection-list'},(decision?.rejected||[]).map((item,i)=>h('li',{key:i},h('strong',null,item.provider),` — ${friendlyRejection(item.reason)}`))))),
      h('div',{className:'notice',style:{marginTop:15}},'İş başlatıldıktan sonra bu pencere kapanır. İlerleme, batch durumu, provider, test ve mahkeme sonucu İş Merkezi’nde canlı görünür; uygulamanın diğer ekranları kullanılabilir kalır.')
    );
  }
  function friendlyRejection(reason){return String(reason||'').replace('disabled by user','kullanıcı tarafından kapalı').replace('estimated context exceeds provider limit','context büyük; batch planı gerekli').replace('not ready','hazır değil').replace('daily budget exhausted','günlük bütçe doldu').replace('monthly budget exhausted','aylık bütçe doldu');}

  function AdvisoryModal({state,onClose,openJobs,toast}) {
    const ready=(state.agents?.providers||[]).filter(p=>p.enabled&&p.ready&&p.allowModes?.includes('advisory')); const [provider,setProvider]=useState('auto'); const [starting,setStarting]=useState(false);
    return h(Modal,{title:'AI Danışmanlığı Başlat',eyebrow:'ADVISORY JOB',description:'Son audit kanıtı skill konseyi tarafından yorumlanır.',onClose,footer:[h(Button,{key:'c',onClick:onClose},'Vazgeç'),h(Button,{key:'s',kind:'primary',loading:starting,disabled:!state.latestRun,onClick:async()=>{setStarting(true);try{const result=await api('/api/advisories/run',{method:'POST',body:{projectId:state.activeProject.id,provider,async:true}});toast('AI danışmanlığı başladı','','success');onClose();openJobs(result.job?.id);}catch(e){toast('Danışmanlık başlatılamadı',e.message,'error');}finally{setStarting(false);}}},'Başlat')]},h('div',{className:'field'},h('label',null,'Sağlayıcı'),h('select',{className:'select',value:provider,onChange:e=>setProvider(e.target.value)},h('option',{value:'auto'},'Otomatik seçim'),ready.map(p=>h('option',{key:p.id,value:p.id},`${p.name} · ${p.model||'model'}`)))),h('div',{className:'notice accent',style:{marginTop:14}},'DevCourt büyük audit kanıtını önem, severity ve iş etkisine göre deterministik olarak sıkıştırır. Sağlayıcı bulunamazsa öneri motoru deterministik modda çalışır.'));
  }

  function AutomationModal({state,onClose,mutate,toast}) {
    const profiles=state.automationProfiles||[]; const project=state.activeProject; const [step,setStep]=useState(1); const [preview,setPreview]=useState(null); const [saving,setSaving]=useState(false);
    const [form,setForm]=useState(()=>({projectId:project?.id,profileId:'full-health',name:'',description:'',ref:project?.ref,targetBranch:project?.targetBranch||project?.ref,cadence:'weekly',time:'09:00',timezone:'Europe/Istanbul',weekdays:[1],dayOfMonth:1,intervalHours:24,startAt:'',endAt:'',minimumSeverity:'high',onlyNewFindings:false,changedFilesOnly:false,scoreDropThreshold:5,runAudit:true,runAdvisory:true,createCases:true,sendN8n:true,proposeFix:false,requireApproval:true,providerPreference:'auto',maxCostUsd:0,allowCloud:false,timeoutMinutes:30,retries:1,concurrencyPolicy:'skip',includePaths:'',excludePaths:''}));
    const selected=profiles.find(p=>p.id===form.profileId)||profiles[0]; const set=(k,v)=>setForm(prev=>({...prev,[k]:v}));
    useEffect(()=>{if(selected)setForm(prev=>({...prev,name:prev.name||selected.name,description:prev.description||selected.description,cadence:selected.defaults?.cadence||prev.cadence,time:selected.defaults?.time||prev.time,minimumSeverity:selected.defaults?.minimumSeverity||prev.minimumSeverity,runAdvisory:selected.defaults?.runAdvisory??prev.runAdvisory}));},[form.profileId]);
    const previewPlan=async()=>{try{const result=await api('/api/automations/preview',{method:'POST',body:{...form,includePaths:form.includePaths.split(',').map(v=>v.trim()).filter(Boolean),excludePaths:form.excludePaths.split(',').map(v=>v.trim()).filter(Boolean),startAt:form.startAt||null,endAt:form.endAt||null}});setPreview(result);}catch(e){toast('Plan önizlenemedi',e.message,'error');}};
    return h(Modal,{wide:true,title:'Otomasyon Tasarla',eyebrow:'AUTOMATION BLUEPRINT',description:'Kapsam, zaman, koşul ve aksiyon politikasını sade adımlarla oluşturun.',onClose,footer:[h(Button,{key:'cancel',onClick:onClose},'Vazgeç'),step>1&&h(Button,{key:'back',onClick:()=>setStep(step-1)},'Geri'),step<3?h(Button,{key:'next',kind:'primary',onClick:()=>{setStep(step+1);if(step===2)void previewPlan();}},'Devam'):h(Button,{key:'save',kind:'primary',loading:saving,onClick:async()=>{setSaving(true);try{await mutate('/api/automations',{method:'POST',body:{...form,includePaths:form.includePaths.split(',').map(v=>v.trim()).filter(Boolean),excludePaths:form.excludePaths.split(',').map(v=>v.trim()).filter(Boolean),startAt:form.startAt||null,endAt:form.endAt||null}},'Otomasyon oluşturuldu');onClose();}finally{setSaving(false);}}},'Otomasyonu Oluştur')]},
      h('div',{className:'stepper'},[1,2,3].map((n,i)=>h('div',{key:n,className:classNames('step',step>=n&&'active')},h('span',{className:'step-num'},n),h('span',null,['Kapsam','Zaman & koşul','Aksiyon & onay'][i])))),
      step===1&&h(React.Fragment,null,h('div',{className:'automation-profile-grid'},profiles.map(p=>h('button',{type:'button',key:p.id,className:classNames('profile-option',form.profileId===p.id&&'selected'),onClick:()=>{set('profileId',p.id);set('name',p.name);set('description',p.description);}},h('strong',null,p.name),h('p',null,p.description)))),h('div',{className:'form-grid',style:{marginTop:16}},h('div',{className:'field'},h('label',null,'Plan adı'),h('input',{className:'input',value:form.name,onChange:e=>set('name',e.target.value)})),h('div',{className:'field'},h('label',null,'Branch'),h('input',{className:'input',value:form.ref||'',onChange:e=>set('ref',e.target.value)})),h('div',{className:'field full'},h('label',null,'Açıklama'),h('textarea',{className:'textarea',value:form.description,onChange:e=>set('description',e.target.value)})))),
      step===2&&h('div',{className:'form-grid'},h('div',{className:'field'},h('label',null,'Tekrar'),h('select',{className:'select',value:form.cadence,onChange:e=>set('cadence',e.target.value)},[['once','Tek sefer'],['daily','Günlük'],['weekly','Haftalık'],['monthly','Aylık'],['interval','Saat aralığı'],['manual','Manuel']].map(([v,l])=>h('option',{value:v,key:v},l)))),['daily','weekly'].includes(form.cadence)&&h('div',{className:'field'},h('label',null,'Saat'),h('input',{className:'input',type:'time',value:form.time,onChange:e=>set('time',e.target.value)})),form.cadence==='weekly'&&h('div',{className:'field full'},h('span',{className:'field-label'},'Çalışma günleri'),h('div',{className:'weekday-grid'},[['Pzt',1],['Sal',2],['Çar',3],['Per',4],['Cum',5],['Cmt',6],['Paz',0]].map(([label,value])=>h('label',{className:classNames('weekday-option',form.weekdays.includes(value)&&'selected'),key:value},h('input',{type:'checkbox',checked:form.weekdays.includes(value),onChange:()=>set('weekdays',form.weekdays.includes(value)?form.weekdays.filter(day=>day!==value):[...form.weekdays,value])}),h('span',null,label))))),form.cadence==='monthly'&&h('div',{className:'field'},h('label',null,'Ayın günü'),h('input',{className:'input',type:'number',min:1,max:28,value:form.dayOfMonth,onChange:e=>set('dayOfMonth',Number(e.target.value))})),form.cadence==='interval'&&h('div',{className:'field'},h('label',null,'Kaç saatte bir'),h('input',{className:'input',type:'number',min:1,max:720,value:form.intervalHours,onChange:e=>set('intervalHours',Number(e.target.value))})),h('div',{className:'field'},h('label',null,'Başlangıç'),h('input',{className:'input',type:'datetime-local',value:form.startAt,onChange:e=>set('startAt',e.target.value)})),h('div',{className:'field'},h('label',null,'Bitiş'),h('input',{className:'input',type:'datetime-local',value:form.endAt,onChange:e=>set('endAt',e.target.value)})),h('div',{className:'field'},h('label',null,'Saat dilimi'),h('select',{className:'select',value:form.timezone,onChange:e=>set('timezone',e.target.value)},h('option',{value:'Europe/Istanbul'},'Europe/Istanbul'),h('option',{value:'UTC'},'UTC'),h('option',{value:'Europe/London'},'Europe/London'),h('option',{value:'America/New_York'},'America/New_York'))),h('div',{className:'field'},h('label',null,'Minimum önem'),h('select',{className:'select',value:form.minimumSeverity,onChange:e=>set('minimumSeverity',e.target.value)},['low','medium','high','critical'].map(v=>h('option',{value:v,key:v},v)))),h('div',{className:'field'},h('label',null,'Skor düşüş eşiği'),h('input',{className:'input',type:'number',min:0,max:100,value:form.scoreDropThreshold,onChange:e=>set('scoreDropThreshold',Number(e.target.value))})),h('div',{className:'field full'},h('div',{className:'check-grid'},h('label',{className:'check-row'},h('input',{type:'checkbox',checked:form.onlyNewFindings,onChange:e=>set('onlyNewFindings',e.target.checked)}),h('span',null,'Yalnızca yeni bulgular')),h('label',{className:'check-row'},h('input',{type:'checkbox',checked:form.changedFilesOnly,onChange:e=>set('changedFilesOnly',e.target.checked)}),h('span',null,'Yalnızca değişen dosyalar'))))),
      step===3&&h(React.Fragment,null,h('div',{className:'form-grid'},h('div',{className:'field full'},h('span',{className:'field-label'},'Aksiyonlar'),h('div',{className:'check-grid'},[['runAudit','Audit çalıştır'],['runAdvisory','AI danışmanlık'],['createCases','Vaka oluştur'],['sendN8n','n8n bildirimi'],['proposeFix','Düzeltme taslağı'],['requireApproval','İnsan onayı']].map(([key,label])=>h('label',{className:'check-row',key},h('input',{type:'checkbox',checked:form[key],onChange:e=>set(key,e.target.checked)}),h('span',null,label))))),h('div',{className:'field'},h('label',null,'AI sağlayıcısı'),h('select',{className:'select',value:form.providerPreference,onChange:e=>set('providerPreference',e.target.value)},h('option',{value:'auto'},'Otomatik seçim'),(state.agents?.providers||[]).filter(p=>p.enabled&&p.ready).map(p=>h('option',{key:p.id,value:p.id},p.name)))),h('div',{className:'field'},h('label',null,'Maksimum AI maliyeti ($)'),h('input',{className:'input',type:'number',min:0,step:.1,value:form.maxCostUsd,onChange:e=>set('maxCostUsd',Number(e.target.value))})),h('div',{className:'field'},h('label',null,'Timeout (dakika)'),h('input',{className:'input',type:'number',min:1,max:720,value:form.timeoutMinutes,onChange:e=>set('timeoutMinutes',Number(e.target.value))})),h('div',{className:'field'},h('label',null,'Retry'),h('input',{className:'input',type:'number',min:0,max:5,value:form.retries,onChange:e=>set('retries',Number(e.target.value))})),h('div',{className:'field'},h('label',null,'Çakışma politikası'),h('select',{className:'select',value:form.concurrencyPolicy,onChange:e=>set('concurrencyPolicy',e.target.value)},h('option',{value:'skip'},'Aktif iş varsa atla'),h('option',{value:'queue'},'Kuyruğa al'),h('option',{value:'replace'},'Önceki işi değiştir'))),h('div',{className:'field full'},h('label',null,'Dahil edilen yollar'),h('input',{className:'input',value:form.includePaths,onChange:e=>set('includePaths',e.target.value),placeholder:'assets/**, pages/** (boşsa profil kapsamı)'})),h('div',{className:'field full'},h('label',null,'Hariç tutulan yollar'),h('input',{className:'input',value:form.excludePaths,onChange:e=>set('excludePaths',e.target.value),placeholder:'vendor/**, archive/**'})),h('div',{className:'field full'},h('div',{className:'check-row'},h(Switch,{checked:form.allowCloud,onChange:value=>set('allowCloud',value),label:'Bu otomasyon bulut AI kullanabilir'})))),preview&&h('div',{className:'notice accent',style:{marginTop:15}},h('strong',null,'Plan önizlemesi'),h('div',{style:{marginTop:6}},preview.summary?.join?.(' · ')||`${preview.automation?.name} · Sonraki çalışma ${formatDate(preview.nextRunAt)}`)))
    );
  }

  function MarketModal({state,onClose,mutate}) {
    const [form,setForm]=useState({name:'',sku:'',ownPrice:'',ownShippingCost:0,currency:'TRY',ownUrl:'',offers:[{seller:'Rakip',domain:'',price:'',referencePrice:'',previousPrice:'',shippingCost:0,url:'',campaignLabel:''}]});
    const set=(k,v)=>setForm(p=>({...p,[k]:v}));
    const updateOffer=(index,key,value)=>setForm(p=>({...p,offers:p.offers.map((item,i)=>i===index?{...item,[key]:value}:item)}));
    const addOffer=()=>setForm(p=>({...p,offers:[...p.offers,{seller:'',domain:'',price:'',referencePrice:'',previousPrice:'',shippingCost:0,url:'',campaignLabel:''}]}));
    const submit=async()=>{
      const payload={...form,projectId:state.activeProject?.id,ownPrice:Number(form.ownPrice),ownShippingCost:Number(form.ownShippingCost),offers:form.offers.map(o=>({...o,price:Number(o.price),referencePrice:Number(o.referencePrice),previousPrice:Number(o.previousPrice),shippingCost:Number(o.shippingCost)}))};
      await mutate('/api/market/analyze',{method:'POST',body:payload},'Pazar analizi oluşturuldu'); onClose();
    };
    const offerCards=form.offers.map((offer,index)=>h(Card,{key:index},
      h('div',{className:'form-grid'},
        ['seller','domain','price','referencePrice','previousPrice','shippingCost'].map(key=>h('div',{className:'field',key},h('label',null,offerLabel(key)),h('input',{className:'input',type:['price','referencePrice','previousPrice','shippingCost'].includes(key)?'number':'text',value:offer[key],onChange:e=>updateOffer(index,key,e.target.value)}))),
        h('div',{className:'field full'},h('label',null,'Ürün URL'),h('input',{className:'input',value:offer.url,onChange:e=>updateOffer(index,'url',e.target.value)})),
        h('div',{className:'field full'},h('label',null,'Kampanya etiketi'),h('input',{className:'input',value:offer.campaignLabel,onChange:e=>updateOffer(index,'campaignLabel',e.target.value)}))
      )
    ));
    return h(Modal,{wide:true,title:'Ürün Pazar Analizi',eyebrow:'MARKET INTELLIGENCE',description:'Gözlenen teklif verisini girin. DevCourt fiyat, kargo, referans fiyat ve tarihsel sinyalleri ayrı değerlendirir.',onClose,
      footer:[h(Button,{key:'c',onClick:onClose},'Vazgeç'),h(Button,{key:'s',kind:'primary',onClick:submit,disabled:!form.name||!form.ownPrice},'Analizi Oluştur')]},
      h('div',{className:'form-grid'},
        h('div',{className:'field'},h('label',null,'Ürün adı'),h('input',{className:'input',value:form.name,onChange:e=>set('name',e.target.value)})),
        h('div',{className:'field'},h('label',null,'SKU'),h('input',{className:'input',value:form.sku,onChange:e=>set('sku',e.target.value)})),
        h('div',{className:'field'},h('label',null,'COSMOSKIN fiyatı'),h('input',{className:'input',type:'number',value:form.ownPrice,onChange:e=>set('ownPrice',e.target.value)})),
        h('div',{className:'field'},h('label',null,'Kendi kargo maliyeti'),h('input',{className:'input',type:'number',value:form.ownShippingCost,onChange:e=>set('ownShippingCost',e.target.value)})),
        h('div',{className:'field full'},h('label',null,'Ürün URL'),h('input',{className:'input',value:form.ownUrl,onChange:e=>set('ownUrl',e.target.value)}))
      ),
      h('div',{className:'section-title',style:{marginTop:20}},h('div',null,h('h2',null,'Rakip teklifleri'),h('p',null,'Her teklif için gözlenen fiyat ve referans fiyatı ayrı girin.')),h(Button,{size:'small',onClick:addOffer},'Rakip Ekle')),
      h('div',{className:'grid two'},offerCards)
    );
  }
  function offerLabel(key){return({seller:'Satıcı',domain:'Site / domain',price:'Gözlenen fiyat',referencePrice:'Gösterilen referans fiyat',previousPrice:'Önceki gözlenen fiyat',shippingCost:'Kargo'})[key]||key;}
  function MarketDetailModal({analysis,onClose}) {
    const anomalyCards=(analysis.anomalies||[]).map((item,i)=>h('div',{className:'list-row',key:i},
      h('div',null,
        h('div',{className:'list-row-title'},item.message),
        h('div',{className:'list-row-meta'},h(Badge,{tone:item.severity==='high'?'danger':'warning'},item.severity),h('span',null,item.seller))
      ),
      h('code',null,JSON.stringify(item.evidence))
    ));
    const recommendationCards=(analysis.recommendations||[]).map((item,i)=>h('div',{className:'list-row',key:i},
      h('div',null,
        h('div',{className:'list-row-title'},item.message),
        h('div',{className:'list-row-meta'},h(Badge,{tone:item.priority==='P1'?'danger':'info'},item.priority),h('span',null,item.action))
      )
    ));
    return h(Modal,{wide:true,title:analysis.product?.name||'Pazar Analizi',eyebrow:'EVIDENCE REPORT',description:'Fiyat konumu ve kampanya anomalileri.',onClose,footer:[h(Button,{key:'c',onClick:onClose},'Kapat')]},
      h('div',{className:'grid metrics'},
        h(MiniMetric,{label:'Piyasa konumu',value:marketPositionLabel(analysis.summary?.marketPosition)}),
        h(MiniMetric,{label:'En düşük rakip',value:formatCurrency(analysis.summary?.lowestCompetitorPrice||0,analysis.product?.currency||'TRY')}),
        h(MiniMetric,{label:'Medyan',value:formatCurrency(analysis.summary?.medianCompetitorPrice||0,analysis.product?.currency||'TRY')}),
        h(MiniMetric,{label:'Anomali',value:String(analysis.anomalies?.length||0)})
      ),
      h('div',{className:'section'},h('h3',null,'Bulgular'),anomalyCards.length?h('div',{className:'list'},anomalyCards):h('div',{className:'notice success'},'Belirgin kampanya anomalisi bulunmadı.')),
      h('div',{className:'section'},h('h3',null,'Öneriler'),recommendationCards.length?h('div',{className:'list'},recommendationCards):h('div',{className:'notice'},'Ek öneri bulunmadı.'))
    );
  }

  function BranchModal({project,onClose,mutate,toast}) { const [branches,setBranches]=useState([]);const [loading,setLoading]=useState(true);const [ref,setRef]=useState(project.ref);const [target,setTarget]=useState(project.targetBranch||project.ref);useEffect(()=>{api(`/api/projects/${encodeURIComponent(project.id)}/branches`).then(data=>setBranches(data.branches||[])).catch(e=>toast('Branch listesi alınamadı',e.message,'error')).finally(()=>setLoading(false));},[project.id]);return h(Modal,{title:'Branch Çalışma Alanı',eyebrow:'BRANCH WORKSPACE',description:'Audit ve AI işlemleri kaynak commit snapshot’ına sabitlenir.',onClose,footer:[h(Button,{key:'c',onClick:onClose},'Vazgeç'),h(Button,{key:'s',kind:'primary',disabled:loading,onClick:async()=>{await mutate(`/api/projects/${encodeURIComponent(project.id)}/branch`,{method:'PATCH',body:{ref,targetBranch:target,snapshotMode:'committed_ref'}},'Branch çalışma alanı güncellendi');onClose();}},'Branch’i Seç')]},loading?h('div',{className:'notice'},h('span',{className:'spinner',style:{display:'inline-block',marginRight:8}}),'Branch’ler yükleniyor…'):h('div',{className:'form-grid'},h('div',{className:'field'},h('label',null,'Kaynak branch'),h('select',{className:'select',value:ref,onChange:e=>{setRef(e.target.value);if(!target)setTarget(e.target.value);}},branches.map(b=>h('option',{key:b.name||b.ref,value:b.name||b.ref},b.name||b.ref)))),h('div',{className:'field'},h('label',null,'PR hedef branch’i'),h('select',{className:'select',value:target,onChange:e=>setTarget(e.target.value)},branches.map(b=>h('option',{key:b.name||b.ref,value:(b.name||b.ref).replace(/^origin\//,'')},(b.name||b.ref).replace(/^origin\//,''))))),h('div',{className:'field full'},h('div',{className:'notice accent'},'DevCourt yerel checkout’unuzu değiştirmez. Seçilen branch, git archive veya GitHub commit SHA ile salt okunur snapshot olarak hazırlanır.')))); }

  function ProjectModal({onClose,mutate}) { const [form,setForm]=useState({kind:'local',name:'COSMOSKIN',rootPath:'',repository:'',ref:'main',vertical:'commerce'});const [saving,setSaving]=useState(false);const set=(k,v)=>setForm(p=>({...p,[k]:v}));return h(Modal,{title:'Proje Bağla',eyebrow:'PROJECT ONBOARDING',description:'Yerel repository veya özel GitHub repository bağlayın.',onClose,footer:[h(Button,{key:'c',onClick:onClose},'Vazgeç'),h(Button,{key:'s',kind:'primary',loading:saving,onClick:async()=>{setSaving(true);try{await mutate('/api/projects',{method:'POST',body:form},'Proje bağlandı');onClose();}finally{setSaving(false);}}},'Projeyi Bağla')]},h('div',{className:'form-grid'},h('div',{className:'field'},h('label',null,'Bağlantı türü'),h('select',{className:'select',value:form.kind,onChange:e=>set('kind',e.target.value)},h('option',{value:'local'},'Yerel repository'),h('option',{value:'github'},'GitHub repository'))),h('div',{className:'field'},h('label',null,'Proje adı'),h('input',{className:'input',value:form.name,onChange:e=>set('name',e.target.value)})),form.kind==='local'?h('div',{className:'field full'},h('label',null,'Repository klasör yolu'),h('input',{className:'input',value:form.rootPath,onChange:e=>set('rootPath',e.target.value),placeholder:'/Users/can/Projects/cosmoskin'})):h(React.Fragment,null,h('div',{className:'field'},h('label',null,'owner/repository'),h('input',{className:'input',value:form.repository,onChange:e=>set('repository',e.target.value),placeholder:'cankolsun-coder/cosmoskin'})),h('div',{className:'field'},h('label',null,'Branch'),h('input',{className:'input',value:form.ref,onChange:e=>set('ref',e.target.value)}))),h('div',{className:'field'},h('label',null,'Dikey'),h('select',{className:'select',value:form.vertical,onChange:e=>set('vertical',e.target.value)},h('option',{value:'commerce'},'E-Ticaret'),h('option',{value:'general'},'Genel yazılım'))))); }

  function PolicyModal({project,onClose,mutate}) { const [gates,setGates]=useState({...project.releaseGates});const set=(k,v)=>setGates(p=>({...p,[k]:v}));return h(Modal,{title:'Release Politikası',eyebrow:'QUALITY GATES',description:`${project.name} · ${project.ref}`,onClose,footer:[h(Button,{key:'c',onClick:onClose},'Vazgeç'),h(Button,{key:'s',kind:'primary',onClick:async()=>{await mutate(`/api/projects/${encodeURIComponent(project.id)}/policy`,{method:'PATCH',body:{releaseGates:gates}},'Politika güncellendi');onClose();}},'Kaydet')]},h('div',{className:'form-grid'},[['minimumOverallScore','Minimum genel skor'],['minimumSecurityScore','Minimum güvenlik skoru'],['minimumTestingScore','Minimum test skoru'],['openP0Allowed','İzin verilen P0'],['openP1Allowed','İzin verilen P1'],['criticalJourneyPassRate','Kritik yolculuk geçişi (%)']].map(([k,l])=>h('div',{className:'field',key:k},h('label',null,l),h('input',{className:'input',type:'number',min:0,max:100,value:gates[k]??0,onChange:e=>set(k,Number(e.target.value))}))),h('div',{className:'field full'},h('div',{className:'check-row'},h(Switch,{checked:gates.humanApprovalForProtectedDomains!==false,onChange:v=>set('humanApprovalForProtectedDomains',v),label:'Korunan alanlarda insan onayı zorunlu'}))))); }

  ReactDOM.createRoot(document.getElementById('root')).render(h(App));
})();
