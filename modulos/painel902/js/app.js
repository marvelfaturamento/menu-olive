
const SUPABASE_URL = 'https://amuhvmvgwigihgzougwz.supabase.co';
const SUPABASE_ANON_KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImFtdWh2bXZnd2lnaWhnem91Z3d6Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3NzY4MTU3NTgsImV4cCI6MjA5MjM5MTc1OH0.TwNl4Lnilp3Yrl1gAV86BgapIGgXcnUC53E7jjv03FE';
const STORE = 'painel902_supabase_v22_meta';
const DB_NAME = 'painel902_supabase_v22_db';
const DB_STORE = 'appstate';
const LAST_UPDATE_KEY = STORE + '_last_update_at';

const state = {
  rows: [],
  finalizados: [],
  config: {
    aduanas: ['SAO BORJA','SANTO TOME','DIONISIO','BERNARDO','FOZ DO IGUACU','PUERTO IGUACU','CHUI','CHUY'],
    alerta: ['MARS','NISSIN','CAMPARI','COLGATE'],
    expo: [],
    paga: ['BENASSI'],
    fretes: [{pagador:'BENASSI', remetente:'SOCIEDAD EXPORTADORA VERFRUIT SPA', ufOrigem:'EX', ufDestino:'PR', frete:29000}],
    checkpoints: [{cliente:'MINERVA', cidade:'VARGINHA', ufOrigem:'EX', destinoBucket:'alertaInt'}]
  },
  supabase: null,
  remoteFinalizedIds: new Set(),
  lastUpdateAt: null,
  tratativas: {},
  coletaCheckpoints: {},
  coletaMonitor: {},
  competenciasZeradas: new Set(),
  competenciasZeradasMeta: {},
  lastExcelImport: null,
  auditFinalizacoes: {}
};

const marvelAdvCache=new Map();
let marvelAdvLoading=false,marvelAdvLoadedAt=0;
const marvelAdvKey=(pagador,orig,ufOrig,dest,ufDest)=>{
 const normalize=v=>norm(v).replace(/[^A-Z0-9]/g,'');
 const payer=norm(pagador).replace(/\b(S\s*\.?A\.?|LTDA|EIRELI)\s*$/,'').trim();
 return [payer,orig,ufOrig,dest,ufDest].map(normalize).join('|');
};
function marvelAdvDisplay(r){
 const frete=Number(r.frete||0);
 if(!Number.isFinite(frete)||frete<=0)return '';
 const k=marvelAdvKey(r.pagador,r.cidadeOrigem||r.municipio_origem,r.ufRem||r.uf_origem,r.cidadeDestino||r.municipio_destino,r.ufDest||r.uf_destino);
 const t=marvelAdvCache.get(k);
 if(!t||t.adv_percentual===null||t.adv_percentual===undefined){
  return '<div class="small" style="color:#e5b568" title="Sem percentual gravado para esta rota no Supabase. Pode ser captura ausente, tarifa não localizada ou sincronização rejeitada.">ADV: pendente de captura/sincronização</div>';
 }
 const value=Number(t.adv_percentual);
 if(!Number.isFinite(value)||value<0||value>100)return '<div class="small" style="color:#e5b568">ADV: inválido</div>';
 const formatted=value.toLocaleString('pt-BR',{minimumFractionDigits:2,maximumFractionDigits:5});
 const moeda=t.moeda==='USD'?' · Tarifa USD':'';
 return '<div class="small" style="color:#8ed4ff" title="Percentual registrado na tarifa Marvel">ADV: '+formatted+'% (cadastrado)'+moeda+'</div>';
}
async function refreshMarvelAdv(){
 if(marvelAdvLoading||!state.supabase||Date.now()-marvelAdvLoadedAt<60000)return;
 marvelAdvLoading=true;
 try{
  const sessionRaw=localStorage.getItem('sb-rqwmhywgckuwhbidqves-auth-token');
  const session=sessionRaw?JSON.parse(sessionRaw):null;
  const jwt=session?.access_token;
  if(!jwt)throw Error('Sessão Menu Olive não encontrada');
  const response=await fetch(SUPABASE_URL+'/functions/v1/marvel-frete-registros',{
   method:'POST',headers:{'Content-Type':'application/json','Authorization':'Bearer '+jwt,'apikey':SUPABASE_ANON_KEY},
   body:JSON.stringify({action:'adv_read'})
  });
  const payload=await response.json();
  if(!response.ok||!payload.ok)throw Error(payload.error||'Falha na leitura do ADV');
  const grouped=new Map();
  for(const t of payload.tarifas||[]){
   const k=marvelAdvKey(t.pagador,t.municipio_origem,t.uf_origem,t.municipio_destino,t.uf_destino);
   if(!grouped.has(k))grouped.set(k,[]);
   grouped.get(k).push(t);
  }
  marvelAdvCache.clear();
  for(const [k,rows] of grouped)if(rows.length===1)marvelAdvCache.set(k,rows[0]);
  const spotGroups=new Map();
  for(const t of payload.spots||[]){
   if(t.adv_percentual===null||t.adv_percentual===undefined)continue;
   const k=marvelAdvKey(t.pagador,t.municipio_origem,t.uf_origem,t.municipio_destino,t.uf_destino);
   if(!spotGroups.has(k))spotGroups.set(k,[]);
   spotGroups.get(k).push(t);
  }
  for(const [k,rows] of spotGroups)if(rows.length===1)marvelAdvCache.set(k,rows[0]);
  marvelAdvLoadedAt=Date.now();
  renderAll();
 }catch(e){console.warn('ADV Marvel: leitura indisponível',e);marvelAdvLoadedAt=Date.now();}
 finally{marvelAdvLoading=false;}
}


function norm(v){ return String(v ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toUpperCase().replace(/\s+/g,' ').trim(); }
function dedupeList(arr){ const seen = new Set(); return (arr || []).map(v => String(v||'').trim()).filter(Boolean).filter(v => { const k = norm(v); if(seen.has(k)) return false; seen.add(k); return true; }); }
function dedupeFretes(arr){ const seen = new Set(); return (arr || []).filter(Boolean).filter(f => { const k = [norm(f.pagador), norm(f.remetente), norm(f.ufOrigem), norm(f.ufDestino), Number(f.frete||0)].join('|'); if(seen.has(k)) return false; seen.add(k); return true; }).map(f => ({pagador:f.pagador||'', remetente:f.remetente||'', ufOrigem:f.ufOrigem||'', ufDestino:f.ufDestino||'', frete:Number(f.frete||0)})); }
function dedupeCheckpoints(arr){ const seen = new Set(); return (arr || []).filter(Boolean).filter(c => { const k = [norm(c.cliente), norm(c.cidade), norm(c.ufOrigem || c.ufDestino || 'EX'), norm(c.destinoBucket || 'alertaInt')].join('|'); if(seen.has(k)) return false; seen.add(k); return true; }).map(c => ({cliente:c.cliente||'', cidade:c.cidade||'', ufOrigem:c.ufOrigem || c.ufDestino || 'EX', destinoBucket:c.destinoBucket || 'alertaInt'})); }
function money(v){ return Number(v||0).toLocaleString('pt-BR',{style:'currency',currency:'BRL'}); }


function escHtml(v){
  return String(v ?? '').replace(/[&<>\"']/g, ch => ({'&':'&amp;','<':'&lt;','>':'&gt;','\"':'&quot;',"'":'&#39;'}[ch]));
}
function copyable(value, label='Campo'){
  const txt = String(value ?? '').trim();
  if(!txt || txt === '-') return '<span>-</span>';
  return `<span class="copyField" data-copy="${encodeURIComponent(txt)}" title="Clique para copiar ${escHtml(label)}">${escHtml(txt)}</span>`;
}
function showCopyToast(msg='Copiado'){
  let el = document.getElementById('copyToast902');
  if(!el){
    el = document.createElement('div');
    el.id = 'copyToast902';
    el.className = 'copyToast902';
    document.body.appendChild(el);
  }
  el.textContent = `✓ ${msg}`;
  el.classList.add('show');
  clearTimeout(showCopyToast._t);
  showCopyToast._t = setTimeout(() => el.classList.remove('show'), 900);
}
async function copyText902(text){
  try{
    if(navigator.clipboard && window.isSecureContext){
      await navigator.clipboard.writeText(text);
      return true;
    }
  }catch(e){}
  try{
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly','');
    ta.style.position='fixed'; ta.style.opacity='0'; ta.style.pointerEvents='none';
    document.body.appendChild(ta); ta.select(); ta.setSelectionRange(0, ta.value.length);
    const ok = document.execCommand('copy');
    ta.remove();
    return !!ok;
  }catch(e){ return false; }
}
document.addEventListener('click', async (e) => {
  const el = e.target.closest('.copyField');
  if(!el) return;
  e.preventDefault(); e.stopPropagation();
  const text = decodeURIComponent(el.dataset.copy || '');
  if(!text) return;
  const ok = await copyText902(text);
  showCopyToast(ok ? 'Copiado' : 'Não foi possível copiar');
});

function usuarioAtual902(){
  const params = new URLSearchParams(window.location.search);
  return String(params.get('usuario') || params.get('usuarioRef') || 'Usuário').trim() || 'Usuário';
}
function tratativaAtual(row){
  const t = state.tratativas?.[row.id];
  return t && t.status === 'contatado' ? t : null;
}
function formatTratativaData(iso){
  if(!iso) return '';
  const d = new Date(iso);
  if(Number.isNaN(d.getTime())) return '';
  return d.toLocaleString('pt-BR',{day:'2-digit',month:'2-digit',hour:'2-digit',minute:'2-digit'}).replace(',', ' •');
}
async function carregarTratativasSupabase(){
  if(!state.supabase) return false;
  try{
    const rows = await fetchAllRows('configuracoes_902', 'chave,valor', 'chave', true, 1000);
    const out = {};
    const coleta = {};
    const monitor = {};
    const zeradas = new Set();
    const zeradasMeta = {};
    let lastExcelImport = state.lastExcelImport || null;
    (rows || []).forEach(r => {
      const chave = String(r.chave || '');
      try{
        const obj = typeof r.valor === 'string' ? JSON.parse(r.valor) : r.valor;
        if(chave.startsWith('tratativa:')){
          const id = chave.slice('tratativa:'.length);
          if(obj && obj.status === 'contatado') out[id] = obj;
        }else if(chave.startsWith('coleta_checkpoint:')){
          const id = chave.slice('coleta_checkpoint:'.length);
          if(obj && obj.confirmado) coleta[id] = obj;
        }else if(chave.startsWith('coleta_monitor:')){
          const id = chave.slice('coleta_monitor:'.length);
          if(obj) monitor[id] = obj;
        }else if(chave.startsWith('competencia_zerada:')){
          const comp = chave.slice('competencia_zerada:'.length);
          if(obj && obj.zerada){ zeradas.add(comp); zeradasMeta[comp] = obj; }
        }else if(chave === 'ultima_importacao_excel') {
          if(obj) lastExcelImport = obj;
        }
      }catch(e){}
    });
    const antes = JSON.stringify({t:state.tratativas || {}, c:state.coletaCheckpoints || {}, m:state.coletaMonitor || {}, z:[...(state.competenciasZeradas||[])]});
    const depois = JSON.stringify({t:out, c:coleta, m:monitor, z:[...zeradas]});
    state.tratativas = out;
    state.coletaCheckpoints = coleta;
    state.coletaMonitor = monitor;
    state.competenciasZeradas = zeradas;
    state.competenciasZeradasMeta = zeradasMeta;
    state.lastExcelImport = lastExcelImport;
    renderExcelImportGuide();
    return antes !== depois;
  }catch(e){ console.warn('Não foi possível carregar tratativas:', e); return false; }
}

// Atualização leve das tratativas entre máquinas, sem Realtime e sem recarregar a base 902.
let tratativaPollEmAndamento = false;
let tratativaMutacaoEmAndamento = false;
async function atualizarTratativasAutomaticamente(){
  // Não consulta enquanto um usuário está alterando Contatar/Contatado.
  // Isso evita que uma resposta antiga do polling de 30 s sobrescreva a alteração recém-feita.
  if(!state.supabase || tratativaPollEmAndamento || tratativaMutacaoEmAndamento || document.hidden) return;
  tratativaPollEmAndamento = true;
  try{
    const mudou = await carregarTratativasSupabase();
    if(mudou){
      renderAll(false);
      console.info('[902] Tratativas atualizadas automaticamente do Supabase.');
    }
  } finally {
    tratativaPollEmAndamento = false;
  }
}
function iniciarAtualizacaoAutomaticaTratativas(){
  if(iniciarAtualizacaoAutomaticaTratativas._timer) return;
  iniciarAtualizacaoAutomaticaTratativas._timer = setInterval(atualizarTratativasAutomaticamente, 30000);
  document.addEventListener('visibilitychange', () => {
    if(!document.hidden) atualizarTratativasAutomaticamente();
  });
  window.addEventListener('focus', atualizarTratativasAutomaticamente);
}
async function salvarTratativaSupabase(row, tratativa){
  if(!state.supabase || !row?.id) return;
  const chave = `tratativa:${row.id}`;
  if(!tratativa){
    // Não usamos DELETE para voltar a Contatar. Em alguns ambientes a política RLS
    // permite UPDATE/UPSERT, mas bloqueia DELETE; nesse caso o registro antigo
    // continuava como Contatado e reaparecia no próximo polling.
    const { error } = await state.supabase.from('configuracoes_902').upsert({
      chave,
      valor: JSON.stringify({status:'contatar', usuario:'', em:'', bucket:row.bucket || ''}),
      updated_at: new Date().toISOString()
    }, {onConflict:'chave'});
    if(error) throw error;
    return;
  }
  const { error } = await state.supabase.from('configuracoes_902').upsert({
    chave,
    valor: JSON.stringify(tratativa),
    updated_at: new Date().toISOString()
  }, {onConflict:'chave'});
  if(error) throw error;
}
function tratativaButton(row){
  const t = tratativaAtual(row);
  if(!t){
    return `<button class="tratBtn tratPendente" onclick="alternarTratativa('${encodeURIComponent(row.id)}')" title="Clique após realizar o contato">Contatar</button>`;
  }
  const meta = [t.usuario, formatTratativaData(t.em)].filter(Boolean).join(' • ');
  return `<div class="tratWrap"><button class="tratBtn tratFeita" onclick="alternarTratativa('${encodeURIComponent(row.id)}')" title="Clique para voltar a Contatar">Contatado</button>${meta ? `<div class="tratMeta">${escHtml(meta)}</div>` : ''}</div>`;
}
window.alternarTratativa = async function(id){
  id = decodeURIComponent(id);
  const row = state.rows.find(r => r.id === id);
  if(!row || tratativaMutacaoEmAndamento) return;
  const anterior = state.tratativas?.[id] || null;
  tratativaMutacaoEmAndamento = true;
  try{
    if(anterior){
      // Grava primeiro no Supabase e só depois altera a tela.
      // Assim um polling iniciado pouco antes do clique não consegue restaurar "Contatado".
      await salvarTratativaSupabase(row, null);
      delete state.tratativas[id];
      renderAll(false);
      setStatusText('Supabase: tratativa voltou para Contatar');
    }else{
      const t = {status:'contatado', usuario:usuarioAtual902(), em:new Date().toISOString(), bucket:row.bucket || ''};
      await salvarTratativaSupabase(row, t);
      state.tratativas[id] = t;
      renderAll(false);
      setStatusText('Supabase: contato registrado');
    }
  }catch(err){
    console.error('Erro ao salvar tratativa:', err);
    if(anterior) state.tratativas[id] = anterior; else delete state.tratativas[id];
    renderAll(false);
    alert('Não foi possível salvar a tratativa no Supabase.');
  }finally{
    tratativaMutacaoEmAndamento = false;
    // Confere o estado final no servidor sem esperar os próximos 30 s.
    setTimeout(atualizarTratativasAutomaticamente, 300);
  }
};
function filtrarTratativa(rows, value){
  if(!value) return rows;
  return rows.filter(r => value === 'contatado' ? !!tratativaAtual(r) : !tratativaAtual(r));
}

function formatDateTimeBR(iso){
  if(!iso) return 'Importe ou sincronize a base';
  const d = new Date(iso);
  if(Number.isNaN(d.getTime())) return 'Importe ou sincronize a base';
  return d.toLocaleString('pt-BR', {
    day:'2-digit', month:'2-digit', year:'numeric',
    hour:'2-digit', minute:'2-digit'
  }).replace(',', ' •');
}
function formatAgoBR(iso){
  if(!iso) return 'Importe ou sincronize a base para registrar';
  const d = new Date(iso);
  if(Number.isNaN(d.getTime())) return 'Importe ou sincronize a base para registrar';
  const diff = Math.max(0, Date.now() - d.getTime());
  const min = Math.floor(diff / 60000);
  if(min < 1) return 'Atualizado agora';
  if(min < 60) return `Atualizado há ${min} min`;
  const h = Math.floor(min / 60);
  if(h < 24) return `Atualizado há ${h} h ${min % 60} min`;
  const dias = Math.floor(h / 24);
  return `Atualizado há ${dias} dia${dias > 1 ? 's' : ''}`;
}
function loadLastUpdate(){
  // fallback local: usado somente se a Supabase não retornar data
  try{ state.lastUpdateAt = localStorage.getItem(LAST_UPDATE_KEY) || null; }catch(e){ state.lastUpdateAt = state.lastUpdateAt || null; }
}

async function carregarUltimaAtualizacaoSupabase(){
  if(!state.supabase) return;
  try{
    const { data, error } = await state.supabase
      .from('configuracoes_902')
      .select('valor')
      .eq('chave','ultima_atualizacao')
      .maybeSingle();

    if(error){
      console.warn('Não foi possível carregar última atualização da Supabase:', error.message || error);
      return;
    }

    if(data?.valor){
      state.lastUpdateAt = data.valor;
      try{ localStorage.setItem(LAST_UPDATE_KEY, state.lastUpdateAt); }catch(e){}
      renderLastUpdate();
    }
  }catch(e){
    console.warn('Falha ao ler última atualização da Supabase:', e);
  }
}

async function salvarUltimaAtualizacaoSupabase(iso){
  if(!state.supabase) return false;
  try{
    const { error } = await state.supabase
      .from('configuracoes_902')
      .upsert({
        chave:'ultima_atualizacao',
        valor: iso,
        updated_at: new Date().toISOString()
      }, { onConflict:'chave' });

    if(error){
      console.warn('Não foi possível salvar última atualização na Supabase:', error.message || error);
      return false;
    }
    return true;
  }catch(e){
    console.warn('Falha ao salvar última atualização na Supabase:', e);
    return false;
  }
}

function getUpdateAgeMinutes(iso){
  if(!iso) return null;
  const d = new Date(iso);
  if(Number.isNaN(d.getTime())) return null;
  return Math.max(0, Math.floor((Date.now() - d.getTime()) / 60000));
}
function renderLastUpdate(){
  const dateEl = document.getElementById('lastUpdateDate');
  const agoEl = document.getElementById('lastUpdateAgo');
  const dotEl = document.getElementById('lastUpdateDot');
  const boxEl = document.getElementById('lastUpdateBox');
  const fullDate = formatDateTimeBR(state.lastUpdateAt);
  const agoText = formatAgoBR(state.lastUpdateAt);
  if(dateEl) dateEl.textContent = fullDate;
  if(agoEl) agoEl.textContent = agoText;
  if(boxEl) boxEl.title = state.lastUpdateAt ? `Última atualização: ${fullDate}` : 'Última atualização ainda não registrada';
  if(dotEl){
    const min = getUpdateAgeMinutes(state.lastUpdateAt);
    dotEl.classList.remove('ok','warn','danger');
    if(min === null) return;
    if(min <= 15) dotEl.classList.add('ok');
    else if(min <= 60) dotEl.classList.add('warn');
    else dotEl.classList.add('danger');
  }
}
async function markLastUpdate(reason=''){
  // IMPORTANTE: esta função deve ser chamada somente na sincronização Supabase.
  // Abrir/carregar/importar o painel não altera a data de atualização.
  state.lastUpdateAt = new Date().toISOString();
  await salvarUltimaAtualizacaoSupabase(state.lastUpdateAt);
  try{ localStorage.setItem(LAST_UPDATE_KEY, state.lastUpdateAt); }catch(e){}
  renderLastUpdate();
}
setInterval(renderLastUpdate, 60000);

function uniqueRowsById(rows){
  const m = new Map();
  (rows || []).forEach(r => {
    if(r && r.id) m.set(r.id, r);
  });
  return [...m.values()];
}
function uniqueDbPayloadById(rows){
  const m = new Map();
  (rows || []).forEach(r => {
    if(r && r.id) m.set(r.id, r);
  });
  return [...m.values()];
}


function openDB(){
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if(!db.objectStoreNames.contains(DB_STORE)) db.createObjectStore(DB_STORE);
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}
async function idbGet(key){
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(DB_STORE, 'readonly');
    const store = tx.objectStore(DB_STORE);
    const req = store.get(key);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}
async function idbSet(key, value){
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(DB_STORE, 'readwrite');
    const store = tx.objectStore(DB_STORE);
    const req = store.put(value, key);
    req.onsuccess = () => resolve(true);
    req.onerror = () => reject(req.error);
  });
}

async function saveLocal(){
  try{
    localStorage.setItem(STORE, JSON.stringify({config:state.config}));
  }catch(e){}
  try{
    await idbSet('rows', state.rows);
    await idbSet('finalizados', state.finalizados);
  }catch(e){
    console.warn('Falha ao salvar no IndexedDB', e);
  }
}
let saveTimer = null;
function saveLocalDebounced(){
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => { saveLocal(); }, 250);
}
async function loadLocal(){
  loadLastUpdate();
  try{ state.lastExcelImport = JSON.parse(localStorage.getItem(STORE+'_ultima_importacao_excel')||'null'); }catch(e){}
  renderExcelImportGuide();
  try{
    const raw = JSON.parse(localStorage.getItem(STORE)||'null');
    if(raw && raw.config){
      state.config = {
        aduanas: raw.config.aduanas || state.config.aduanas,
        alerta: raw.config.alerta || state.config.alerta,
        expo: raw.config.expo || [],
        paga: raw.config.paga || state.config.paga,
        fretes: raw.config.fretes || state.config.fretes,
        checkpoints: (raw.config.checkpoints || [{cliente:'MINERVA', cidade:'VARGINHA', ufOrigem:'EX', destinoBucket:'alertaInt'}]).map(c => ({cliente:(c.cliente||''), cidade:(c.cidade||''), ufOrigem:(c.ufOrigem || c.ufDestino || 'EX'), destinoBucket:(c.destinoBucket || 'alertaInt')})),
        checkpoints: (raw.config.checkpoints || [{cliente:'MINERVA', cidade:'VARGINHA', ufOrigem:'EX', destinoBucket:'alertaInt'}]).map(c => ({cliente:(c.cliente||''), cidade:(c.cidade||''), ufOrigem:(c.ufOrigem || c.ufDestino || 'EX'), destinoBucket:(c.destinoBucket || 'alertaInt')}))
      };
    }
  }catch(e){}
  try{
    state.rows = await idbGet('rows') || [];
    state.finalizados = await idbGet('finalizados') || [];
  }catch(e){
    state.rows = [];
    state.finalizados = [];
  }
  if(!Array.isArray(state.config.aduanas)) state.config.aduanas = [];
  if(!Array.isArray(state.config.alerta)) state.config.alerta = [];
  if(!Array.isArray(state.config.expo)) state.config.expo = [];
  if(!Array.isArray(state.config.paga)) state.config.paga = [];
  if(!Array.isArray(state.config.fretes)) state.config.fretes = [];
  if(!Array.isArray(state.config.checkpoints)) state.config.checkpoints = [];
  state.config.aduanas = dedupeList(state.config.aduanas);
  state.config.alerta = dedupeList(state.config.alerta);
  state.config.expo = dedupeList(state.config.expo);
  state.config.paga = dedupeList(state.config.paga);
  state.config.fretes = dedupeFretes(state.config.fretes);
  state.config.checkpoints = dedupeCheckpoints(state.config.checkpoints);
  if(!Array.isArray(state.config.checkpoints)) state.config.checkpoints = [{cliente:'MINERVA', cidade:'VARGINHA', ufDestino:'EX', destinoBucket:'alertaInt'}];
  if(!Array.isArray(state.config.checkpoints)) state.config.checkpoints = [{cliente:'MINERVA', cidade:'VARGINHA', ufDestino:'EX', destinoBucket:'alertaExpo', obs:'regra inicial'}];
}
let loading902Pct=0,loading902Target=0,loading902Timer=null;
function loading902Ensure(){
 let el=document.getElementById('loading902Overlay');if(el)return el;
 const style=document.createElement('style');style.textContent=`
 #loading902Overlay{position:fixed;inset:0;z-index:999999;display:grid;place-items:center;background:rgba(9,15,24,.68);color:#fff;font-family:system-ui,sans-serif}
 #loading902Overlay[hidden]{display:none!important}
 #loading902Overlay .loading902Content{width:min(460px,90vw);text-align:center;padding:28px 20px}
 #loading902Overlay .loading902Ring{position:relative;width:148px;height:148px;margin:0 auto 24px;display:grid;place-items:center;isolation:isolate}
 #loading902Overlay .loading902Ring:before{content:"";position:absolute;inset:0;border-radius:50%;background:conic-gradient(from 0deg,transparent 0deg,#ffffff15 60deg,#78a9ed 240deg,#f3f8ff 350deg,transparent 360deg);mask:radial-gradient(farthest-side,transparent 88%,#000 90%);animation:spinLoading902 1.25s linear infinite;will-change:transform}
 #loading902Overlay .loading902Ring:after{content:"";position:absolute;inset:12px;border:1px solid #ffffff24;border-radius:50%;border-top-color:#b7d2fc;border-right-color:#b7d2fc80;animation:spinLoading902 2.8s linear infinite reverse;will-change:transform}
 #loading902Pct{font-size:38px;font-weight:700;font-variant-numeric:tabular-nums;letter-spacing:-1px;z-index:1}
 #loading902Log{font-size:15px;line-height:1.6;white-space:pre-wrap;overflow-wrap:anywhere;color:#edf2fa;min-height:48px}
 #loading902Overlay small{display:block;color:#c3cddd;letter-spacing:.15em;margin-bottom:12px}
 #loading902Track{height:3px;width:min(240px,70%);margin:0 auto 15px;border-radius:10px;background:#ffffff20;overflow:hidden}
 #loading902Fill{height:100%;width:100%;background:linear-gradient(90deg,#5988dc,#dcecff);transform:scaleX(0);transform-origin:left;transition:transform 80ms linear;will-change:transform}
 @keyframes spinLoading902{to{transform:rotate(360deg)}}@media(prefers-reduced-motion:reduce){#loading902Overlay .loading902Ring:before,#loading902Overlay .loading902Ring:after{animation:none}#loading902Fill{transition:none}}
 `;document.head.appendChild(style);el=document.createElement('div');el.id='loading902Overlay';el.hidden=true;el.setAttribute('role','status');el.setAttribute('aria-live','polite');el.innerHTML='<div class="loading902Content"><div class="loading902Ring"><span id="loading902Pct">0%</span></div><small>PROCESSANDO</small><div id="loading902Track"><div id="loading902Fill"></div></div><div id="loading902Log"></div></div>';document.body.appendChild(el);return el;
}
function drawLoading902(){document.getElementById('loading902Pct').textContent=loading902Pct+'%';document.getElementById('loading902Fill').style.transform='scaleX('+(loading902Pct/100)+')';}
function stopLoading902(){if(loading902Timer!==null){clearInterval(loading902Timer);loading902Timer=null;}}
function progress902(p,msg){const el=loading902Ensure();if(el.hidden)return;loading902Target=Math.max(loading902Target,Math.min(99,Math.floor(Number(p)||0)));if(msg)document.getElementById('loading902Log').textContent=msg;if(loading902Timer===null&&loading902Pct<loading902Target){loading902Timer=setInterval(()=>{if(el.hidden||loading902Pct>=loading902Target){stopLoading902();return;}loading902Pct++;drawLoading902();},22);}}
const yield902=()=>new Promise(resolve=>setTimeout(resolve,0));
function setStatusText(msg){ supabaseStatus.textContent = msg; const el=document.getElementById('loading902Overlay');if(el&&!el.hidden)document.getElementById('loading902Log').textContent=msg; }
let busyOperation = '';
function setBusyOperation(label=''){
  const wasBusy=!!busyOperation;busyOperation = label || '';
  const overlay=loading902Ensure();
  if(busyOperation){if(!wasBusy){stopLoading902();loading902Pct=0;loading902Target=0;drawLoading902();}overlay.hidden=false;document.getElementById('loading902Log').textContent=busyOperation;}else{stopLoading902();overlay.hidden=true;}
  const actionsEl = document.querySelector('.actions');
  if(actionsEl) actionsEl.classList.toggle('busy', !!busyOperation);
  const hint = document.getElementById('busyHint');
  if(hint) hint.textContent = busyOperation;
}
function guardBusy(actionName){
  if(busyOperation){
    alert(`Aguarde a operação atual terminar antes de ${actionName}.`);
    return true;
  }
  return false;
}

async function fetchAllRows(table, columns='*', orderColumn=null, ascending=true, pageSize=1000){
  if(!state.supabase) return [];
  let from = 0;
  let all = [];
  while(true){
    let query = state.supabase.from(table).select(columns);

    // v3.17 — paginação determinística: data_pc possui muitos empates.
    // Sem um segundo critério único, páginas diferentes podem repetir/pular linhas.
    if(orderColumn){
      query = query.order(orderColumn, { ascending, nullsFirst:false });
      if(orderColumn !== 'id' && table !== 'configuracoes_902') query = query.order('id', { ascending:true });
    }else{
      query = query.order('id', { ascending:true });
    }

    query = query.range(from, from + pageSize - 1);
    const { data, error } = await query;
    if(error) throw error;
    const batch = data || [];
    all.push(...batch);
    if(busyOperation)progress902(loading902Target,'Carregando '+table+' · '+all.length.toLocaleString('pt-BR')+' registros');
    if(batch.length < pageSize) break;
    from += pageSize;
  }
  return all;
}

function initSupabase(){
  if(!SUPABASE_URL || !SUPABASE_ANON_KEY){ setStatusText('Supabase: preencha URL e anon key no HTML'); return; }
  try{ state.supabase = window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY); setStatusText('Supabase: configurada no HTML'); }catch(e){ setStatusText('Supabase: erro ao criar cliente'); }
}

let realtimeLoaded = false;
let realtimeTimer = null;
let realtimeChannels = [];

function scheduleRealtimeReload(){}

function setupRealtimeSubscriptions(){}

async function carregarHistoricoFinalizadosSupabase(){
  if(!state.supabase) return new Set();
  try{
    const rows = await fetchAllRows('painel_902_finalizados', 'id', 'id', true, 1000);
    state.remoteFinalizedIds = new Set((rows || []).map(x => x.id).filter(Boolean));
    return state.remoteFinalizedIds;
  }catch(e){
    console.warn('Falha ao carregar histórico de finalizados da Supabase', e);
    state.remoteFinalizedIds = state.remoteFinalizedIds || new Set();
    return state.remoteFinalizedIds;
  }
}

async function salvarNoHistoricoFinalizados(row){
  if(!state.supabase || !row?.id) return;
  const payload = {
    ...mapRowToDb({...row, status:'Finalizado'}),
    finalizado_em: row.finalizadoEm || new Date().toISOString()
  };
  const { error } = await state.supabase.from('painel_902_finalizados').upsert(payload, { onConflict:'id' });
  if(error) throw error;
  state.remoteFinalizedIds = state.remoteFinalizedIds || new Set();
  state.remoteFinalizedIds.add(row.id);
}

async function removerDoHistoricoFinalizados(id){
  if(!state.supabase || !id) return;
  const { error } = await state.supabase.from('painel_902_finalizados').delete().eq('id', id);
  if(error) throw error;
  if(state.remoteFinalizedIds) state.remoteFinalizedIds.delete(id);
}

function openTab(tab){
  document.querySelectorAll('.tab').forEach(el => el.classList.add('hidden'));
  document.getElementById('tab-'+tab).classList.remove('hidden');
  document.querySelectorAll('.navbtn').forEach(btn => btn.classList.toggle('active', btn.dataset.tab === tab));
  document.querySelectorAll('.cardBtn').forEach(btn => btn.classList.toggle('card-active', btn.dataset.open === tab));
  const labels = {ativo:'Painel Ativo', agNota:'Ag nota', aduana:'Aduana', alertaNac:'Clientes alerta nacional', alertaInt:'Clientes alerta internacional impo', alertaExpo:'Clientes alerta internacional expo', checkpoint:'Checkpoint não confirmado', finalizados:'Finalizados', config:'Configurações'};
  pageTitle.textContent = labels[tab];
  renderAll(true);
}
document.querySelectorAll('.navbtn').forEach(btn => btn.onclick = () => openTab(btn.dataset.tab));
// Card clicks are handled once by the delegated listener below.
document.addEventListener('click', (e) => {
  const btn = e.target.closest('.cardBtn');
  if(!btn) return;
  const tab = btn.dataset.open;
  if(tab) openTab(tab);
});

function isAduanaPosition(pos){

  const t = norm(pos);

  const emBrasil =
    t.includes('BRASIL');

  return state.config.aduanas.some(x => {

    const nome = norm(x);

    if(!nome) return false;

    const temCidade =
  t.includes(nome) ||
  nome.split(' ').some(p =>
    p.length > 4 &&
    t.includes(p)
  );

    const contextoAduana =
      t.includes('ADUANA') ||
      t.includes('ALFANDEGA') ||
      t.includes('FRONTEIRA');

    return (
      temCidade &&
      (
        contextoAduana ||
        !emBrasil
      )
    );

  });

}
function isInBrazil(pos){ return norm(pos).includes('BRASIL'); }
function isPosicaoExterior(pos){
  const t = norm(pos);
  if(!t) return false;
  // Só considera exterior quando o rastreador informa país/contexto inequívoco.
  // "Sem BRASIL" sozinho não basta, pois posições nacionais podem vir só com cidade/UF.
  return /\b(ARGENTINA|CHILE|PARAGUAI|PARAGUAY|URUGUAI|URUGUAY|BOLIVIA|PERU|EXTERIOR)\b/.test(t);
}
function ufPosicaoBrasil(pos){
  const t = norm(pos);
  if(!t.includes('BRASIL')) return '';
  const antesBrasil = t.split('BRASIL')[0];
  const ufs = ['AC','AL','AP','AM','BA','CE','DF','ES','GO','MA','MT','MS','MG','PA','PB','PR','PE','PI','RJ','RN','RS','RO','RR','SC','SP','SE','TO'];
  const encontrados = [];
  antesBrasil.replace(/\b(AC|AL|AP|AM|BA|CE|DF|ES|GO|MA|MT|MS|MG|PA|PB|PR|PE|PI|RJ|RN|RS|RO|RR|SC|SP|SE|TO)\b/g, (m) => { encontrados.push(m); return m; });
  return encontrados.length ? encontrados[encontrados.length - 1] : '';
}
function temRegraPadrao(row, checkpointRule){
  // A regra de cliente só vale para o tipo de operação cadastrado.
  // Ex.: Nestle cadastrada em EXPO não bloqueia o fluxo automático IMPO.
  if(checkpointRule) return true;
  if(isUFEx(row.ufRem)) return hasPaga(row);
  if(isUFEx(row.ufDest)) return hasExpo(row);
  return hasAlert(row);
}
function isUFEx(v){ const t = norm(v); return t === 'EX' || t === 'UF EX' || t.endsWith(' EX') || t.startsWith('EX '); }
function startsWithCfg(value, cfgList){
  const v = norm(value);
  return cfgList.some(x => {
    const c = norm(x);
    return c && (v === c || v.startsWith(c + ' '));
  });
}
function hasAlert(row){
  // O cadastro de "Clientes alerta nacional" representa o cliente da operação.
  // Ele pode aparecer como pagador/tomador ou como remetente no 902 (ex.: PTS).
  // Por isso, a regra deve reconhecer ambos os campos, sem usar posição/outros textos.
  return startsWithCfg(row.pagador, state.config.alerta) ||
         startsWithCfg(row.remetente, state.config.alerta);
}
function hasExpo(row){ return startsWithCfg(row.pagador, state.config.expo); }
function hasPaga(row){ return startsWithCfg(row.pagador, state.config.paga); }
function hasCheckpointRule(row){
  return (state.config.checkpoints || []).find(cp => {
    const clienteOk = norm(row.pagador).includes(norm(cp.cliente));
    const ufCfg = norm(cp.ufOrigem || 'EX');
    const ufOk = ufCfg === 'EX' ? isUFEx(row.ufRem) : norm(row.ufRem) === ufCfg;
    return clienteOk && ufOk;
  });
}
function rowInCheckpointCity(row, cp){
  return !!cp && norm(row.posicao).includes(norm(cp.cidade));
}

// Checkpoint geral pela cidade de origem (902 com município do remetente).
// Enquanto o veículo ainda estiver na cidade de coleta, a PC permanece ativa.
// Ao mudar de cidade, o fluxo normal decide o destino (Nacional / IMPO / EXPO).
// Regras específicas de aduana/checkpoint continuam tendo prioridade e são
// processadas antes desta regra. Se a cidade não vier no relatório, mantém-se
// o comportamento anterior para não travar a operação.
function rowInOriginCity(row){
  const cidade = norm(row?.cidadeOrigem);
  const posicao = norm(row?.posicao);
  if(!cidade || !posicao) return false;
  return posicao.includes(cidade);
}
function temCheckpointCidadeOrigem(row){
  return !!norm(row?.cidadeOrigem);
}


function checkpointStateKey(row){
  if(!row) return '';
  const comp = competenciaMes(row.dataPC) || 'SEM-COMP';
  const filial = norm(row.filial) || 'SEM-FILIAL';
  const pvpc = norm(row.pv || row.pvReal) || 'SEM-PC';
  // O checkpoint pertence à programação, nunca ao cavalo. A competência evita
  // reaproveitar estado quando o mesmo número de PC/PV voltar em outro mês.
  return [comp, filial, pvpc].join('|');
}
function checkpointColetaAtual(row){
  if(!row || !state.coletaCheckpoints) return null;
  const k = checkpointStateKey(row);
  const atual = state.coletaCheckpoints[k];
  if(atual) return atual;
  // Compatibilidade: versões anteriores persistiam pelo row.id (REF|FILIAL|PC).
  const legado = state.coletaCheckpoints[row.id];
  if(legado){
    state.coletaCheckpoints[k] = {...legado, migradoDe:row.id};
    return state.coletaCheckpoints[k];
  }
  return null;
}
const checkpointSaveTimers = new Map();
function persistirCheckpointColeta(row, origem='automatico'){
  if(!row?.id) return;
  const existente = checkpointColetaAtual(row);
  if(existente?.confirmado) return;
  const cp = {
    confirmado:true,
    origem,
    em:new Date().toISOString(),
    cidade:row.cidadeOrigem || '',
    uf:row.ufRem || '',
    posicao:row.posicao || '',
    usuario: origem === 'manual' ? usuarioAtual902() : 'Robô 902'
  };
  const stateKey = checkpointStateKey(row);
  state.coletaCheckpoints[stateKey] = cp;
  if(!state.supabase) return;
  clearTimeout(checkpointSaveTimers.get(stateKey));
  checkpointSaveTimers.set(stateKey, setTimeout(async()=>{
    try{
      await state.supabase.from('configuracoes_902').upsert({
        chave:`coleta_checkpoint:${stateKey}`,
        valor:JSON.stringify(cp),
        updated_at:new Date().toISOString()
      }, {onConflict:'chave'});
    }catch(e){ console.warn('Falha ao persistir checkpoint de coleta', e); }
  }, 80));
}
function checkpointColetaConfirmado(row){ return !!checkpointColetaAtual(row)?.confirmado; }
const RAIO_CHECKPOINT_KM = 20;
const RAIO_APROXIMACAO_KM = 40;
const AFASTAMENTO_MIN_KM = 15;
const monitorSaveTimers = new Map();
function distanciaReferenciadaOrigem(row){
  const pos = norm(row?.posicao), cidade = norm(row?.cidadeOrigem);
  if(!pos || !cidade || !pos.includes(cidade)) return null;
  const m = pos.match(/(\d+(?:[.,]\d+)?)\s*KM\b/);
  if(!m) return rowInOriginCity(row) ? 0 : null;
  const n = Number(m[1].replace(',','.'));
  return Number.isFinite(n) ? n : null;
}
function persistirMonitorColeta(row, patch){
  if(!row?.id) return;
  const stateKey = checkpointStateKey(row);
  const atual = state.coletaMonitor[stateKey] || state.coletaMonitor[row.id] || {};
  const obj = {...atual, ...patch, atualizadoEm:new Date().toISOString()};
  state.coletaMonitor[stateKey] = obj;
  if(!state.supabase) return;
  clearTimeout(monitorSaveTimers.get(stateKey));
  monitorSaveTimers.set(stateKey, setTimeout(async()=>{
    try{ await state.supabase.from('configuracoes_902').upsert({chave:`coleta_monitor:${stateKey}`, valor:JSON.stringify(obj), updated_at:new Date().toISOString()}, {onConflict:'chave'}); }catch(e){ console.warn('Falha ao persistir monitor de coleta',e); }
  },100));
}
function atualizarMonitorColeta(row){
  if(!row || checkpointColetaConfirmado(row) || !temCheckpointCidadeOrigem(row)) return;
  const d = distanciaReferenciadaOrigem(row);
  const stateKey = checkpointStateKey(row);
  const atual = state.coletaMonitor[stateKey] || state.coletaMonitor[row.id] || {};

  // v3.12 — ESTAR NA CIDADE DE COLETA NÃO É SAÍDA DE CHECKPOINT.
  // Se a posição atual ainda referencia a própria cidade de origem, qualquer
  // pendência antiga/legada é anulada. Entre 20 e 40 km apenas monitoramos;
  // até 20 km a confirmação automática continua sendo tratada abaixo.
  if(rowInOriginCity(row)){
    persistirMonitorColeta(row,{
      lastDistKm:d,
      minDistKm:d === null ? atual.minDistKm : (atual.minDistKm == null ? d : Math.min(Number(atual.minDistKm), d)),
      viuAproximacao:d !== null ? d <= RAIO_APROXIMACAO_KM : !!atual.viuAproximacao,
      afastouDaReferencia:false,
      pendenteCheckpoint:false,
      pendenteDesde:null,
      motivoPendente:null,
      ultimaPosicao:row.posicao||''
    });
    if(d !== null && d <= RAIO_CHECKPOINT_KM) persistirCheckpointColeta(row,'automatico');
    return;
  }

  // Depois que o caso virou pendência de checkpoint ele fica TRAVADO para
  // conferência manual. Uma posição posterior fora da origem não pode fazê-lo desaparecer.
  if(atual.pendenteCheckpoint){
    persistirMonitorColeta(row,{lastDistKm:d,ultimaPosicao:row.posicao||'',pendenteCheckpoint:true});
    return;
  }

  if(d !== null){
    const min = atual.minDistKm == null ? d : Math.min(Number(atual.minDistKm), d);
    const viuAproximacao = min <= RAIO_APROXIMACAO_KM;
    const afastou = viuAproximacao && d >= min + AFASTAMENTO_MIN_KM;
    persistirMonitorColeta(row,{minDistKm:min,lastDistKm:d,viuAproximacao,afastouDaReferencia:!!afastou,pendenteCheckpoint:!!afastou,pendenteDesde:afastou?(atual.pendenteDesde||new Date().toISOString()):(atual.pendenteDesde||null),ultimaPosicao:row.posicao||''});
    // Confirmação automática só ocorre ANTES de o caso virar pendência.
    if(d <= RAIO_CHECKPOINT_KM && !afastou) persistirCheckpointColeta(row,'automatico');
  }else if(atual.viuAproximacao){
    // Saiu da referência depois de ter se aproximado: vira pendência persistente.
    persistirMonitorColeta(row,{afastouDaReferencia:true,pendenteCheckpoint:true,pendenteDesde:atual.pendenteDesde||new Date().toISOString(),ultimaPosicao:row.posicao||''});
  }
}
function rowInDestinationCity(row){
  const cidade = norm(row?.cidadeDestino);
  const posicao = norm(row?.posicao);
  if(!cidade || !posicao) return false;
  return posicao.includes(cidade);
}
function checkpointNaoConfirmadoSuspeito(row){
  // Fluxo já avançado não deve coexistir com pendência de checkpoint.
  if(!row || ['AG Nota','Aduana','Faturar','Finalizado'].includes(row.status) || checkpointColetaConfirmado(row) || !temCheckpointCidadeOrigem(row)) return false;

  const key = checkpointStateKey(row);
  const m = state.coletaMonitor[key] || state.coletaMonitor[row.id] || {};
  // Uma vez pendente, permanece no quadro até confirmação manual ou finalização do PC.
  if(m.pendenteCheckpoint) return true;

  if(rowInDestinationCity(row)){
    persistirMonitorColeta(row,{pendenteCheckpoint:true,pendenteDesde:m.pendenteDesde||new Date().toISOString(),motivoPendente:'destino_sem_checkpoint',ultimaPosicao:row.posicao||''});
    return true;
  }

  if(!m.viuAproximacao) return false;
  const d = distanciaReferenciadaOrigem(row);
  const suspeito = d === null ? !!m.afastouDaReferencia : Number(m.minDistKm) <= RAIO_APROXIMACAO_KM && d >= Number(m.minDistKm) + AFASTAMENTO_MIN_KM;
  if(suspeito) persistirMonitorColeta(row,{pendenteCheckpoint:true,pendenteDesde:m.pendenteDesde||new Date().toISOString(),motivoPendente:'aproximou_e_afastou',ultimaPosicao:row.posicao||''});
  return suspeito;
}
function diagnosticoCheckpoint(row){
  const key = checkpointStateKey(row);
  const cp = checkpointColetaAtual(row);
  const mon = state.coletaMonitor[key] || state.coletaMonitor[row.id] || null;
  let motivo = 'Sem evidência suficiente';
  if(cp?.confirmado) motivo = `Confirmado (${cp.origem || 'salvo'})`;
  else if(rowInDestinationCity(row)) motivo = 'Destino alcançado sem passagem registrada';
  else if(mon?.viuAproximacao){
    const d = distanciaReferenciadaOrigem(row);
    if(d === null && mon.afastouDaReferencia) motivo = 'Aproximou e saiu da referência';
    else if(d !== null) motivo = `Aproximação ${Number(mon.minDistKm||0).toFixed(1)} km → atual ${Number(d).toFixed(1)} km`;
  }
  return {key, cp, mon, motivo};
}
window.confirmarCheckpointColeta = async function(id){
  id = decodeURIComponent(id);
  const row = state.rows.find(r=>r.id===id);
  if(!row) return;
  if(!confirm(`Confirmar que a coleta da PC ${row.pv || row.id} foi realizada em ${row.cidadeOrigem || 'origem'}?`)) return;
  persistirCheckpointColeta(row, 'manual');
  reclassify();
  renderAll(true);
  setStatusText('Supabase: coleta confirmada manualmente');
};
function checkpointAction(row){
  const cp = checkpointColetaAtual(row);
  if(cp?.confirmado){
    const meta = [cp.usuario, formatTratativaData(cp.em)].filter(Boolean).join(' • ');
    return `<div class="checkpointOk">✓ Coleta confirmada${meta?`<div class="small">${escHtml(meta)}</div>`:''}</div>`;
  }
  return `<button class="mini btn-fat" onclick="confirmarCheckpointColeta('${encodeURIComponent(row.id)}')">Confirmar coleta</button>`;
}

function fretePadrao(row){
  // Fonte exclusiva: valor operacional persistido no painel_902.
  // Cadastro legado por tomador/remetente não participa mais dos cálculos.
  return Number(row.frete || 0);
}
function competenciaMes(dataPc){ const raw = String(dataPc || '').trim().split('/'); return raw.length === 3 ? `${raw[2]}-${raw[1]}` : ''; }
function reclassify(){
  state.rows.forEach(row => {

  if(!row) return;

    row.alerta = hasAlert(row);
    row.aduana =
  isAduanaPosition(row.posicao || '') &&
  hasPaga(row) &&
  isUFEx(row.ufRem || '');
    row.frete = fretePadrao(row);
    row.competencia = competenciaMes(row.dataPC);

    const checkpointRule = hasCheckpointRule(row);

    // PCs futuras permanecem ativas até a data programada, no calendário de Brasília.
    // Não altera status persistido nem histórico de finalização.
    const dataOperacao = isoDayFromDataPC902(row.dataPC || row.data_pc || '');
    // Data operacional atual em Brasília, com formato ISO independente do navegador.
    const partesData902 = new Intl.DateTimeFormat('en-CA', {
      timeZone:'America/Sao_Paulo', year:'numeric', month:'2-digit', day:'2-digit'
    }).formatToParts(new Date());
    const parte902 = tipo => partesData902.find(p=>p.type===tipo)?.value;
    const referenciaOperacional = [parte902('year'),parte902('month'),parte902('day')].join('-');
    if(row.status === 'Finalizado'){
      row.bucket = 'finalizados';
      return;
    }
    if(dataOperacao && dataOperacao > referenciaOperacional){
      row.bucket = 'ativo';
      return;
    }

    // Status Faturar persistido: respeitar a decisão operacional antes de regras de posição.
    if(row.status === 'Faturar'){

      if(
        !isUFEx(row.ufRem) &&
        isUFEx(row.ufDest)
      ){
        row.bucket = 'alertaExpo';
        return;
      }

      if(
        isUFEx(row.ufRem)
      ){
        row.bucket = 'alertaInt';
        return;
      }

      if(
        !isUFEx(row.ufRem) &&
        !isUFEx(row.ufDest)
      ){
        row.bucket = 'alertaNac';
        return;
      }

      if(checkpointRule){
        if(row.passouCheckpoint && !rowInCheckpointCity(row, checkpointRule)){
          row.bucket = checkpointRule.destinoBucket || 'alertaInt';
        }else{
          row.bucket = 'ativo';
        }
        return;
      }

      if(isUFEx(row.ufRem)){
        row.bucket = 'alertaInt';
        return;
      }

      row.bucket = 'alertaNac';
      return;
    }

    // Monitora aproximação da coleta. Até 20 km confirma automaticamente; entre
    // 20 e 40 km apenas guarda evidência. O alerta só nasce se depois houver afastamento.
    atualizarMonitorColeta(row);

    if(typeof row.passouCheckpoint !== 'boolean') row.passouCheckpoint = false;
    if(checkpointRule && rowInCheckpointCity(row, checkpointRule)) row.passouCheckpoint = true;
    if(row.aduana) row.foiAduana = true;


    // Confirmação MANUAL de coleta no quadro "Checkpoint não confirmado":
    // o operador validou a coleta e liberou a programação para faturamento.
    // Não interfere nas confirmações automáticas nem em PCs finalizadas.
    const coletaConfirmada = checkpointColetaAtual(row);
    if(coletaConfirmada?.confirmado && coletaConfirmada.origem === 'manual'){
      row.status = 'Faturar';
      row.bucket = isUFEx(row.ufRem) ? 'alertaInt'
        : isUFEx(row.ufDest) ? 'alertaExpo' : 'alertaNac';
      return;
    }

    /* PRIORIDADE MÁXIMA: regra de aduana/checkpoint antes de qualquer alerta.
       Correção v5: clientes cadastrados em "Clientes com regra de aduana"
       que ainda estejam em cidade/posição de aduana devem permanecer na aba Aduana,
       mesmo que o status esteja como Faturar ou que a origem seja EX.
    */
    if(row.aduana){
      row.bucket = 'aduana';
      row.status = 'Aduana';
      return;
    }

    if(checkpointRule && rowInCheckpointCity(row, checkpointRule)){
      row.bucket = 'aduana';
      row.status = 'Aduana';
      row.passouCheckpoint = true;
      return;
    }

    // Sem regra específica: evidência de avanço por UF tem prioridade sobre
    // a comparação textual da cidade e não exige checkpoint de coleta.
    if(!temRegraPadrao(row, checkpointRule)){
      const ufAtual902 = ufPosicaoBrasil(row.posicao);
      const ufOrigem902 = norm(row.ufRem).replace(/^UF\s+/, '');
      if(isUFEx(row.ufRem) && isInBrazil(row.posicao)){
        row.bucket='alertaInt'; row.status='Faturar'; return;
      }
      if(!isUFEx(row.ufRem) && /^[A-Z]{2}$/.test(ufOrigem902) && ufAtual902 && ufAtual902!==ufOrigem902){
        row.bucket=isUFEx(row.ufDest)?'alertaExpo':'alertaNac'; row.status='Faturar'; return;
      }
    }

    /* v3.12 — TRAVA DA ORIGEM ANTES DE STATUS ANTIGO.
       Um status Faturar salvo de uma classificação anterior não pode vencer a
       evidência atual de que o veículo continua na cidade de coleta. Documento
       finalizado e aduana/checkpoint específico já foram tratados acima. */
    /* v3.13 — TRAVA DA ORIGEM SOMENTE NO FLUXO GERAL/EXPO.
       IMPO (EX -> BR) com regra explícita de Ag. Nota/Aduana NÃO pode ser
       devolvido para Ativas só porque ainda está na cidade de origem. Nesses
       clientes, a regra especial continua com prioridade: Ag. Nota -> Aduana -> Faturar. */
    const impoComRegraAduana = isUFEx(row.ufRem) && (hasPaga(row) || !!checkpointRule);
    // v3.14 — CLIENTE DE ALERTA NACIONAL TEM PRIORIDADE NO FLUXO NACIONAL.
    // Se o cliente está cadastrado em "Clientes alerta nacional" e a carga é
    // nacional (origem e destino BR), a trava geral de coleta/origem não pode
    // mantê-la em PCs Ativas. A regra especial deve levá-la ao Alerta Nacional.
    const clienteAlertaNacional = row.alerta && !isUFEx(row.ufRem) && !isUFEx(row.ufDest);
    if(
      temCheckpointCidadeOrigem(row) &&
      rowInOriginCity(row) &&
      !impoComRegraAduana &&
      !clienteAlertaNacional
    ){
      row.bucket = 'ativo';
      row.status = 'Coleta';
      return;
    }

    /* AUTOMÁTICO NORMAL */
    const elegivelAgNotaAduana = hasPaga(row) && isUFEx(row.ufRem);
    const elegivelAgNotaCheckpoint = !!checkpointRule && isUFEx(row.ufRem);

    if(row.aduana){
      row.bucket = 'aduana';
      row.status = 'Aduana';
      return;
    }

    if(checkpointRule){
      if(rowInCheckpointCity(row, checkpointRule)){
        row.bucket = 'aduana';
        row.status = 'Aduana';
        return;
      }

      if(row.passouCheckpoint && !rowInCheckpointCity(row, checkpointRule)){
        row.bucket = checkpointRule.destinoBucket || 'alertaInt';
        row.status = 'Faturar';
        return;
      }

      if(elegivelAgNotaCheckpoint && !row.passouCheckpoint){
        row.bucket = 'agNota';
        row.status = 'AG Nota';
        return;
      }
    }

    if(
      hasPaga(row) &&
      isUFEx(row.ufRem) &&
      !row.aduana &&
      !isInBrazil(row.posicao)
    ){
      row.bucket = 'agNota';
      row.status = 'AG Nota';
      return;
    }

    if(
      hasPaga(row) &&
      isUFEx(row.ufRem) &&
      !row.aduana &&
      isInBrazil(row.posicao) &&
      !isAduanaPosition(row.posicao)
    ){
      row.bucket = 'alertaInt';
      row.status = 'Faturar';
      return;
    }

    if(elegivelAgNotaAduana && !row.foiAduana){
      row.bucket = 'agNota';
      row.status = 'AG Nota';
      return;
    }

    /* CLIENTES COM REGRA DE ALERTA NACIONAL
       Esta regra tem prioridade sobre o checkpoint geral por cidade.
       Se o cliente está cadastrado em "Clientes alerta nacional", ele não
       deve permanecer em PCs ativas apenas por ainda estar na cidade de origem. */
    if(row.alerta && !isUFEx(row.ufRem) && !isUFEx(row.ufDest)){
      row.bucket = 'alertaNac';
      row.status = 'Faturar';
      return;
    }

    /* CHECKPOINT GERAL POR CIDADE DE ORIGEM
       Aplica-se aos fluxos automáticos e às exportações, mas não bloqueia
       clientes que possuem regra explícita de alerta nacional. Assim, uma
       exportação continua em PC ativa enquanto estiver na cidade de coleta e
       sobe ao Alerta EXPO ao sair; já um cliente de alerta nacional entra
       diretamente no respectivo alerta. */
    if(temCheckpointCidadeOrigem(row) && rowInOriginCity(row)){
      row.bucket = 'ativo';
      row.status = 'Coleta';
      return;
    }

    if(hasExpo(row) && isUFEx(row.ufDest)){
      row.bucket = 'alertaExpo';
      row.status = 'Faturar';
      return;
    }

    /* EXPORTAÇÃO BR -> EX — AVANÇO INEQUÍVOCO
       Na exportação a NF já existe na origem. Se a posição já informa outro país,
       o veículo necessariamente deixou a coleta no Brasil. A ausência de checkpoint
       não pode manter o PC em Ativas. */
    if(
      !isUFEx(row.ufRem) &&
      isUFEx(row.ufDest) &&
      isPosicaoExterior(row.posicao)
    ){
      row.bucket = 'alertaExpo';
      row.status = 'Faturar';
      return;
    }

    /* REGRAS AUTOMATICAS PARA CASOS SEM REGRA PADRAO
       1) Origem EX sem regra: ao registrar BRASIL, sobe para alerta internacional impo.
       2) Exportação sem regra: se UF da posição divergir da UF do remetente, sobe para alerta expo.
       3) Nacional sem regra: se UF da posição divergir da UF do remetente, sobe para alerta nacional.
    */
    const semRegraPadrao = !temRegraPadrao(row, checkpointRule);
    const saiuCidadeOrigem = temCheckpointCidadeOrigem(row) && !rowInOriginCity(row);

    /* CHECKPOINT GERAL POR CIDADE — fallback principal
       Depois que a coleta foi CONFIRMADA e o veículo deixa a cidade de origem,
       não dependemos mais exclusivamente da leitura da UF na posição. Isso evita
       PCs travadas quando o rastreador devolve posição com UF em formato diferente.
       As regras específicas (aduana, cliente alerta, checkpoint cadastrado e paga)
       já foram tratadas acima e continuam com prioridade. */
    if(semRegraPadrao && saiuCidadeOrigem && checkpointColetaConfirmado(row)){
      if(isUFEx(row.ufRem)){
        row.bucket = 'alertaInt';
        row.status = 'Faturar';
        return;
      }
      if(isUFEx(row.ufDest)){
        row.bucket = 'alertaExpo';
        row.status = 'Faturar';
        return;
      }
      if(!isUFEx(row.ufRem) && !isUFEx(row.ufDest)){
        row.bucket = 'alertaNac';
        row.status = 'Faturar';
        return;
      }
    }

    // Compatibilidade para bases antigas sem município de origem: mantém as
    // regras anteriores por Brasil/UF da posição.
    if(semRegraPadrao && isUFEx(row.ufRem) && isInBrazil(row.posicao)){
      row.bucket = 'alertaInt';
      row.status = 'Faturar';
      return;
    }

    const ufPosicaoAtual = ufPosicaoBrasil(row.posicao);

    if(
      semRegraPadrao &&
      !isUFEx(row.ufRem) &&
      isUFEx(row.ufDest) &&
      ufPosicaoAtual &&
      norm(row.ufRem) &&
      ufPosicaoAtual !== norm(row.ufRem)
    ){
      row.bucket = 'alertaExpo';
      row.status = 'Faturar';
      return;
    }

    if(
      !checkpointRule &&
      !isUFEx(row.ufRem) &&
      !isUFEx(row.ufDest) &&
      ufPosicaoAtual &&
      norm(row.ufRem) &&
      ufPosicaoAtual !== norm(row.ufRem)
    ){
      row.bucket = 'alertaNac';
      row.status = 'Faturar';
      return;
    }

    row.bucket = 'ativo';

    if(!['Coleta','AG Nota','Aduana','Faturar','Finalizado'].includes(row.status)){
      row.status = 'Coleta';
    }
  });
}
function currentSets(){ return { ativo: state.rows.filter(r => r.bucket === 'ativo'), agNota: state.rows.filter(r => r.bucket === 'agNota'), aduana: state.rows.filter(r => r.bucket === 'aduana'), alertaNac: state.rows.filter(r => r.bucket === 'alertaNac'), alertaInt: state.rows.filter(r => r.bucket === 'alertaInt'), alertaExpo: state.rows.filter(r => r.bucket === 'alertaExpo'), checkpoint: state.rows.filter(checkpointNaoConfirmadoSuspeito) }; }
function fillSelect(el, items, current=''){ const keep = current || el.value || ''; el.innerHTML = '<option value="">Todos</option>' + [...new Set(items.filter(Boolean))].sort().map(v => `<option value="${String(v).replace(/"/g,'&quot;')}">${escHtml(v)}</option>`).join(''); if([...el.options].some(o => o.value === keep)) el.value = keep; }
function filterRows(rows, {q='', client='', status='', ufOrigem='', ufDestino=''}={}){ const text = norm(q); return rows.filter(r => { if(client && norm(r.pagador) !== norm(client)) return false; if(status && r.status !== status) return false; if(ufOrigem && norm(r.ufRem) !== norm(ufOrigem)) return false; if(ufDestino && norm(r.ufDest) !== norm(ufDestino)) return false; const hay = norm([r.id,r.pv,r.numeroDocumento,r.numero_documento,r.documento,r.cte,r.cavalo,r.pagador,r.posicao,r.motorista,r.referencia,r.talhao,r.destinatario,r.remetente,r.cidadeOrigem,r.cidadeDestino,r.ufRem,r.ufDest].join(' ')); return !text || hay.includes(text); }); }
function statusSelect(row, fromFinalizados=false){ const opts = ['Coleta','AG Nota','Aduana','Faturar','Finalizado']; return `<select onchange="alterarStatus('${encodeURIComponent(row.id)}', this.value, ${fromFinalizados ? 'true' : 'false'})">${opts.map(s => `<option value="${s}" ${row.status===s?'selected':''}>${s}</option>`).join('')}</select>`; }

let undo902Timer=null, undo902Action=null;
function showActionToast902(message, undoFn=null){
  let el=document.getElementById('actionToast902');
  if(!el){
    el=document.createElement('div'); el.id='actionToast902';
    el.style.cssText='position:fixed;right:18px;bottom:18px;z-index:99999;background:#0f172a;color:#fff;border:1px solid #334155;border-radius:12px;padding:11px 14px;box-shadow:0 14px 40px #0005;display:flex;align-items:center;gap:12px;max-width:min(520px,calc(100vw - 36px));font-size:13px';
    document.body.appendChild(el);
  }
  undo902Action=undoFn;
  el.innerHTML=`<span>${escHtml(message)}</span>${undoFn?'<button id="undo902Btn" class="mini" style="background:#fff;color:#0f172a;font-weight:900">Desfazer</button>':''}`;
  el.style.display='flex';
  if(undoFn) el.querySelector('#undo902Btn').onclick=async()=>{const fn=undo902Action;undo902Action=null;clearTimeout(undo902Timer);el.style.display='none';try{await fn();}catch(e){console.error(e);alert('Não foi possível desfazer: '+(e?.message||e));}};
  clearTimeout(undo902Timer); undo902Timer=setTimeout(()=>{el.style.display='none';undo902Action=null;},10000);
}


function plural902(n, singular, plural){ return `${n} ${Number(n)===1?singular:plural}`; }


const operacoes902EmAndamento=new Set();
function iniciarOperacao902(chave){
  if(operacoes902EmAndamento.has(chave)) return false;
  operacoes902EmAndamento.add(chave); return true;
}
function finalizarOperacao902(chave){ operacoes902EmAndamento.delete(chave); }

async function registrarHistorico902(row, acao, detalhe=''){
  if(!row || !row.id) return;
  const evento={id:row.id,pv:row.pv||'',cavalo:row.cavalo||'',dataPC:row.dataPC||'',acao,detalhe,
    usuario:usuarioAtual902(),em:new Date().toISOString()};
  try{
    const k=`historico_902:${row.id}:${Date.now()}`;
    localStorage.setItem(`${STORE}_${k}`,JSON.stringify(evento));
    if(state.supabase) await state.supabase.from('configuracoes_902').upsert(
      {chave:k,valor:JSON.stringify(evento),updated_at:evento.em},{onConflict:'chave'});
  }catch(e){ console.warn('Falha ao registrar histórico 902:',e); }
}
function resumoImportacao902(d={}){
  const partes=[];
  for(const [k,label] of [['ativos','ativos'],['atualizados','atualizados'],['finalizados','finalizados'],
    ['bloqueados','ignorados por competência encerrada'],['rotaDivergente','com rota divergente']]){
    if(Number(d[k]||0)>0) partes.push(`${Number(d[k])} ${label}`);
  }
  if(partes.length) showActionToast902(`Importação concluída: ${partes.join(' · ')}`);
}

function rowButtons(row, fromFinalizados=false){
  if(fromFinalizados){ const ev=state.auditFinalizacoes?.[row.id], meta=ev?origemAuditoriaLabel(ev):null; const badge=meta?`<span class="small" style="white-space:nowrap">${meta.icone} ${escHtml(meta.quem)}</span>`:'<span class="small" style="white-space:nowrap">Log anterior</span>'; return `<div class="rowActions" style="gap:5px;align-items:center">${badge}<button class="mini" onclick="abrirHistoricoFinalizacao('${encodeURIComponent(row.id)}')">Histórico</button><button class="mini btn-green" onclick="reabrirRegistro('${encodeURIComponent(row.id)}')">Reabrir</button></div>`; }
  return `<div class="rowActions"><button class="mini btn-fat" onclick="marcarFaturar('${encodeURIComponent(row.id)}')">Faturar</button><button class="mini btn-fin" onclick="marcarFinalizado('${encodeURIComponent(row.id)}')">Finalizado</button></div>`;
}
function columns(includeFrete=false, fromFinalizados=false, alertMode=false){
  const cols = [
    ['Cavalo', r => copyable(r.cavalo || '-', 'cavalo/frota')],
    ['Data PC', r => `${copyable(r.dataPC || '-', 'data PC')}<div class="small">Filial ${copyable(r.filial || '-', 'filial')} | PV ${copyable(r.pv || '-', 'PV')}</div>`],
    ['Posição', r => copyable(r.posicao || '-', 'posição')],
    ['Pagador', r => `${copyable(r.pagador || '-', 'pagador')}${r.alerta ? '<div class="clientTag">cliente alerta</div>' : ''}`],
    ['Remetente / Origem', r => `${copyable(r.remetente || '-', 'remetente')}<div class="small">${r.cidadeOrigem ? copyable(r.cidadeOrigem, 'cidade de origem') + ' / ' : ''}UF ${copyable(r.ufRem || '-', 'UF origem')}</div>`],
    ['Destinatário / Destino', r => `${copyable(r.destinatario || '-', 'destinatário')}<div class="small">${r.cidadeDestino ? copyable(r.cidadeDestino, 'cidade de destino') + ' / ' : ''}UF ${copyable(r.ufDest || '-', 'UF destino')}</div>`],
    ['Motorista', r => copyable(r.motorista || '-', 'motorista')],
    ['Talhão', r => copyable(r.talhao || '-', 'talhão')],
    ['Referência', r => copyable(r.referencia || '-', 'referência')]
  ];

  if(includeFrete) cols.push(['Frete', r => copyable(money(r.frete || 0), 'frete')+marvelAdvDisplay(r)]);
  cols.push(fromFinalizados ? ['Status', r => statusSelect(r, true)] : ['Tratativa', r => tratativaButton(r)]);
  cols.push(['Ações', r => rowButtons(r, fromFinalizados)]);
  return cols;
}
const PAGE_SIZE_902 = 50;
function renderTable(el, rows, includeFrete=false, fromFinalizados=false, alertMode=false){
  const cols = columns(includeFrete, fromFinalizados, alertMode);
  const total = rows.length;
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE_902));
  let page = Number(el.dataset.page || 1);
  if(!Number.isFinite(page) || page < 1) page = 1;
  if(page > pages) page = pages;
  el.dataset.page = String(page);
  const start = (page - 1) * PAGE_SIZE_902;
  const shown = rows.slice(start, start + PAGE_SIZE_902);
  el.innerHTML = `<thead><tr>${cols.map(c => `<th>${c[0]}</th>`).join('')}</tr></thead><tbody>${shown.length ? shown.map(r => `<tr>${cols.map(c => `<td>${c[1](r)}</td>`).join('')}</tr>`).join('') : `<tr><td colspan="${cols.length}" style="text-align:center;color:#9bb0df">Nenhum registro encontrado.</td></tr>`}</tbody>`;
  renderPager(el, total, page, pages);
}

function renderCheckpointTable(el, rows){
  const total = rows.length;
  el.innerHTML = `<thead><tr><th>Cavalo</th><th>Data PC</th><th>Posição atual</th><th>Pagador</th><th>Origem da coleta</th><th>Destino</th><th>Motorista</th><th>Situação</th><th>Ação</th></tr></thead><tbody>${rows.length ? rows.map(r=>`<tr>
    <td>${copyable(r.cavalo||'-','cavalo')}</td>
    <td>${copyable(r.dataPC||'-','data PC')}<div class="small">PV ${copyable(r.pv||'-','PV')}</div></td>
    <td>${copyable(r.posicao||'-','posição')}</td>
    <td>${copyable(r.pagador||'-','pagador')}</td>
    <td>${copyable(r.cidadeOrigem||'-','cidade de origem')} / ${copyable(r.ufRem||'-','UF origem')}</td>
    <td>${copyable(r.cidadeDestino||'-','cidade destino')} / ${copyable(r.ufDest||'-','UF destino')}</td>
    <td>${copyable(r.motorista||'-','motorista')}</td>
    <td><span class="checkpointWarn">⚠ Passagem pela coleta não registrada</span><div class="small">${escHtml(diagnosticoCheckpoint(r).motivo)}</div><div class="small" title="Chave do checkpoint">Chave: ${escHtml(diagnosticoCheckpoint(r).key)}</div></td>
    <td>${checkpointAction(r)}</td>
  </tr>`).join('') : `<tr><td colspan="9" style="text-align:center;color:#9bb0df">Nenhum checkpoint pendente de conferência.</td></tr>`}</tbody>`;
  let pager = document.getElementById('pager-'+el.id); if(pager) pager.remove();
}

function renderPager(el, total, page, pages){
  let pager = document.getElementById('pager-' + el.id);
  if(!pager){
    pager = document.createElement('div');
    pager.id = 'pager-' + el.id;
    pager.className = 'pager902';
    el.insertAdjacentElement('afterend', pager);
  }
  if(total <= PAGE_SIZE_902){ pager.innerHTML = `<span>${total} registro(s)</span>`; return; }
  pager.innerHTML = `
    <button class="mini" ${page<=1?'disabled':''} onclick="setTablePage902('${el.id}', ${page-1})">Anterior</button>
    <span>Página ${page} de ${pages} — ${total} registro(s)</span>
    <button class="mini" ${page>=pages?'disabled':''} onclick="setTablePage902('${el.id}', ${page+1})">Próxima</button>
  `;
}
function setTablePage902(tableId, page){
  const el = document.getElementById(tableId);
  if(el){ el.dataset.page = String(page); }
  renderAll(false);
}
function unique(rows, key){ return [...new Set(rows.map(r => r[key]).filter(Boolean))]; }

function parseDateBr(s){
  const p = String(s || '').trim().split('/');
  if(p.length !== 3) return '';
  return `${p[2]}-${p[1].padStart(2,'0')}-${p[0].padStart(2,'0')}`;
}
const collator902=new Intl.Collator('pt-BR',{numeric:true});
function sortStableRows(rows){
  const dates=new Map();for(const r of rows)if(!dates.has(r.dataPC))dates.set(r.dataPC,parseDateBr(r.dataPC));
  return [...rows].sort((a,b) => {
    const da = dates.get(a.dataPC);
    const db = dates.get(b.dataPC);
    if(da !== db) return da.localeCompare(db);
    const fa = String(a.filial || '');
    const fb = String(b.filial || '');
    if(fa !== fb) return collator902.compare(fa,fb);
    const pa = String(a.pv || '');
    const pb = String(b.pv || '');
    if(pa !== pb) return collator902.compare(pa,pb);
    return collator902.compare(String(a.cavalo||''),String(b.cavalo||''));
  });
}

function brDateFromIsoDay(v){
  const m=String(v||'').match(/^(\d{4})-(\d{2})-(\d{2})$/); return m ? `${m[3]}/${m[2]}/${m[1]}` : String(v||'');
}
function isoDayFromDataPC(v){
  const t=String(v||'').trim();
  let m=t.match(/^(\d{2})\/(\d{2})\/(\d{4})/); if(m) return `${m[3]}-${m[2]}-${m[1]}`;
  m=t.match(/^(\d{4})-(\d{2})-(\d{2})/); if(m) return `${m[1]}-${m[2]}-${m[3]}`;
  return '';
}

function isoDayFromDataPC902(v){
  const s=String(v||'').trim();
  let m=s.match(/^(\d{2})\/(\d{2})\/(\d{4})/);
  if(m) return `${m[3]}-${m[2]}-${m[1]}`;
  m=s.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if(m) return `${m[1]}-${m[2]}-${m[3]}`;
  return '';
}
function dataRecomendadaPorAbertos902(){
  const dias=state.rows.map(r=>{
    const comp=r.competencia||competenciaMes(r.dataPC||r.data_pc||'');
    if(comp && state.competenciasZeradas.has(comp)) return '';
    return isoDayFromDataPC902(r.dataPC||r.data_pc||'');
  }).filter(Boolean).sort();
  return dias[0]||'';
}

function renderExcelImportGuide(){
  const el=document.getElementById('excelImportGuideText'); if(!el) return;
  const m=state.lastExcelImport;
  if(!m){
    el.textContent='📅 Próximo Excel: período ainda não registrado';
    el.title='Ainda não há importação registrada. Gere o relatório incluindo o período necessário.';
    return;
  }
  const quando=m.em ? formatDateTimeBR(m.em) : '-';
  const aberta=dataRecomendadaPorAbertos902();
  const recomendada=aberta || m.data_recomendada || '';
  const dia=recomendada ? brDateFromIsoDay(recomendada) : '-';
  el.innerHTML=aberta ? `📅 Próximo Excel: <b>gerar desde ${dia}</b>` : `📅 Próximo Excel: <b>a partir de ${dia}</b>`;
  el.title=aberta
    ? `Existe programação ainda em aberto desde ${dia}. Gere o próximo relatório a partir desse dia para que alterações e vínculos de CT-e em PCs antigos também sejam recebidos. Última importação: ${quando}${m.arquivo ? ` • ${m.arquivo}`:''}.`
    : `Não há programação aberta anterior identificada. Última importação: ${quando}${m.arquivo ? ` • ${m.arquivo}`:''}.`;
}
async function salvarMetaImportacaoExcel(meta){
  state.lastExcelImport=meta; renderExcelImportGuide();
  try{ localStorage.setItem(STORE+'_ultima_importacao_excel', JSON.stringify(meta)); }catch(e){}
  if(state.supabase){
    const {error}=await state.supabase.from('configuracoes_902').upsert({chave:'ultima_importacao_excel',valor:JSON.stringify(meta),updated_at:new Date().toISOString()},{onConflict:'chave'});
    if(error) console.warn('Não foi possível salvar orientação da próxima importação:',error);
  }
}
function rowFingerprint902(r){
  return JSON.stringify([r.ref,r.dataPC,r.filial,r.pv,r.pvReal,r.cavalo,r.posicao,r.motorista,r.remetente,r.cidadeOrigem,r.ufRem,r.destinatario,r.cidadeDestino,r.ufDest,r.pagador,r.talhao,r.referencia,r.status]);
}

function bulkCloseCandidates(cutoff){
  if(!cutoff) return [];
  const all=new Set();
  state.rows.forEach(r=>{ if(r.competencia && r.competencia<=cutoff && !state.competenciasZeradas.has(r.competencia)) all.add(r.competencia); });
  state.finalizados.forEach(r=>{ if(r.competencia && r.competencia<=cutoff && !state.competenciasZeradas.has(r.competencia)) all.add(r.competencia); });
  return [...all].sort().map(m=>({
    mes:m,
    abertos:state.rows.filter(r=>r.competencia===m).length,
    finalizados:state.finalizados.filter(r=>r.competencia===m).length
  }));
}
window.previewBulkClose=function(){
  const sel=document.getElementById('bulkCloseMonth'), out=document.getElementById('bulkClosePreview'), btn=document.getElementById('bulkCloseBtn');
  if(!sel||!out) return;
  const rows=bulkCloseCandidates(sel.value), eleg=rows.filter(x=>x.abertos===0 && x.finalizados>0), bloqueados=rows.filter(x=>x.abertos>0);
  const total=eleg.reduce((a,x)=>a+x.finalizados,0);
  if(!rows.length){ out.innerHTML='Nenhuma competência aberta encontrada até o período selecionado.'; if(btn)btn.disabled=true; return; }
  let html=eleg.length?`<b>${eleg.length} competência(s) pronta(s)</b> • ${total} finalizado(s) serão removidos: ${eleg.map(x=>`${x.m} (${x.finalizados})`).join(' • ')}`:'Nenhuma competência está pronta para encerramento.';
  if(bloqueados.length) html+=`<br><span style="color:#f6c85f">Protegidas por ainda terem programações em andamento: ${bloqueados.map(x=>`${x.m} (${x.abertos})`).join(' • ')}</span>`;
  out.innerHTML=html; if(btn)btn.disabled=!eleg.length;
};
function setupBulkCloseSelector(){
  const sel=document.getElementById('bulkCloseMonth'); if(!sel)return;
  const months=new Set();
  state.rows.forEach(r=>{if(r.competencia&&!state.competenciasZeradas.has(r.competencia))months.add(r.competencia)});
  state.finalizados.forEach(r=>{if(r.competencia&&!state.competenciasZeradas.has(r.competencia))months.add(r.competencia)});
  const arr=[...months].sort(); const old=sel.value;
  sel.innerHTML=arr.map(m=>`<option value="${m}">${m}</option>`).join('');
  if(old&&arr.includes(old))sel.value=old; else if(arr.length)sel.value=arr[arr.length-1];
  previewBulkClose();
}
window.encerrarCompetenciasAnteriores=async function(){
  if(!state.supabase){alert('Preencha a conexão no HTML.');return;}
  const cutoff=document.getElementById('bulkCloseMonth')?.value;
  const eleg=bulkCloseCandidates(cutoff).filter(x=>x.abertos===0&&x.finalizados>0);
  if(!eleg.length){alert('Não há competências concluídas para encerrar até esse mês.');return;}
  const total=eleg.reduce((a,x)=>a+x.finalizados,0), meses=eleg.map(x=>x.mes);
  if(!confirm(`Encerrar ${meses.length} competência(s) até ${cutoff}?\n\n${meses.map(m=>`${m}: ${eleg.find(x=>x.mes===m).finalizados} finalizado(s)`).join('\n')}\n\nTotal: ${total} finalizado(s).\n\nSomente meses SEM programações em andamento serão encerrados. Eles ficarão bloqueados para futuras importações até que você use “Reabrir competência”.`))return;
  const dbRows=await fetchAllRows('painel_902','id,data_pc,competencia_mes,status','id',true,1000);
  const ids=(dbRows||[]).filter(r=>{const m=competenciaMes(r.data_pc||'')||String(r.competencia_mes||'').slice(0,7);return meses.includes(m)&&norm(r.status)==='FINALIZADO'}).map(r=>r.id).filter(Boolean);
  for(let i=0;i<ids.length;i+=200){const x=await state.supabase.from('painel_902').delete().in('id',ids.slice(i,i+200));if(x.error){alert('Erro ao limpar painel_902: '+x.error.message);return;}}
  const hist=await fetchAllRows('painel_902_finalizados','id,data_pc,competencia_mes','id',true,1000);
  const hids=(hist||[]).filter(r=>{const m=competenciaMes(r.data_pc||'')||String(r.competencia_mes||'').slice(0,7);return meses.includes(m)}).map(r=>r.id).filter(Boolean);
  for(let i=0;i<hids.length;i+=200){const x=await state.supabase.from('painel_902_finalizados').delete().in('id',hids.slice(i,i+200));if(x.error){alert('Erro ao limpar histórico: '+x.error.message);return;}}
  const now=new Date().toISOString(), user=usuarioAtual902();
  for(const x of eleg){
    const marker={zerada:true,em:now,usuario:user,registros:x.finalizados,origem:'encerramento_em_lote'};
    const q=await state.supabase.from('configuracoes_902').upsert({chave:`competencia_zerada:${x.mes}`,valor:JSON.stringify(marker),updated_at:now},{onConflict:'chave'});
    if(q.error){alert(`Os registros foram limpos, mas houve erro ao bloquear ${x.mes}: ${q.error.message}`);return;}
    state.competenciasZeradas.add(x.mes); state.competenciasZeradasMeta[x.mes]=marker;
  }
  state.finalizados=state.finalizados.filter(r=>!meses.includes(r.competencia));
  delete dbMonthCounts902[m]; await saveLocal(); renderAll(true); renderConfigEditors();
  alert(`${total} finalizado(s) removido(s).\n${meses.length} competência(s) encerrada(s) e bloqueada(s) para futuras importações.`);
};


function currentCompetencia902(){ const d=new Date(); return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}`; }
function renderExcluirFinalizadosMes(){
 const sel=document.getElementById('mesExcluirFinalizados'), info=document.getElementById('qtdExcluirFinalizados'), btn=document.getElementById('btnLimparFinalizados'); if(!sel||!btn)return;
 const atual=currentCompetencia902(), counts={}; state.finalizados.forEach(r=>{const m=r.competencia||competenciaMes(r.dataPC||r.data_pc||''); if(m&&m<atual&&!state.competenciasZeradas.has(m))counts[m]=(counts[m]||0)+1;});
 const meses=Object.keys(counts).sort().reverse(), old=sel.value; sel.innerHTML=meses.length?meses.map(m=>`<option value="${m}">${m} — ${counts[m]} finalizado(s)</option>`).join(''):'<option value="">Nenhum mês anterior disponível</option>'; if(old&&meses.includes(old))sel.value=old; btn.disabled=!meses.length;
 const refresh=()=>{const m=sel.value,q=counts[m]||0;if(info)info.textContent=m?`${q} finalizado(s). PCs em andamento permanecem.`:'';}; sel.onchange=refresh;refresh();
}

let dbMonthCounts902={};
let dbMonthFetched902=false;
let dbMonthLoad902=null;
function mesDb902(r){
 const c=String(r.competencia_mes||'').slice(0,7);
 if(/^\d{4}-\d{2}$/.test(c))return c;
 const parseDate=(value)=>{
  const d=String(value||'').trim();
  let match=d.match(/^(\d{2})\/(\d{2})\/(\d{4})(?:\s|$)/);
  if(match&&Number(match[1])>=1&&Number(match[1])<=31&&Number(match[2])>=1&&Number(match[2])<=12)return match[3]+'-'+match[2];
  match=d.match(/^(\d{1,2})\/(\d{1,2})\/(\d{2})$/);
  if(match&&Number(match[1])>=1&&Number(match[1])<=12&&Number(match[2])>12&&Number(match[2])<=31)return '20'+match[3]+'-'+match[1].padStart(2,'0');
  return /^\d{4}-\d{2}/.test(d)?d.slice(0,7):'';
 };
 const direct=parseDate(r.data_pc);
 if(direct)return direct;
 // Historical imports sometimes stored the PC date in filial and in the composite ID.
 const filial=parseDate(r.filial);
 if(filial)return filial;
 const parts=String(r.id||'').split('|');
 for(const part of parts){
  const date=parseDate(part);
  if(date)return date;
 }
 return '';
}
async function carregarMesesSupabase902(){
 if(!state.supabase)return;
 if(dbMonthLoad902)return dbMonthLoad902;
 dbMonthLoad902=(async()=>{
  const counts={};
  for(const table of ['painel_902','painel_902_finalizados','pcs_finalizadas']){
   for(let from=0;from<30000;from+=1000){
    const {data,error}=await state.supabase.from(table).select('id,data_pc,filial,competencia_mes,status').range(from,from+999);
    if(error)throw error;
    for(const r of data||[]){
     const m=mesDb902(r)||'sem-competencia';
     const item=counts[m]||(counts[m]={total:0,finalizados:0});
     item.total++;
     if(table==='painel_902_finalizados'||table==='pcs_finalizadas'||norm(r.status)==='FINALIZADO')item.finalizados++;
    }
    if(!data||data.length<1000)break;
   }
  }
  dbMonthCounts902=counts;
  dbMonthFetched902=true;
  renderMonthsPanel();
 })().catch(e=>{console.warn('Controle mensal: consulta de competências falhou',e);const info=document.getElementById('mesesDbStatus902');if(info)info.textContent='Falha ao consultar Supabase: '+e.message;}).finally(()=>{dbMonthLoad902=null;});
 return dbMonthLoad902;
}
function renderMonthsPanel(){
 if(state.supabase&&!dbMonthFetched902&&!dbMonthLoad902)void carregarMesesSupabase902();
 const box=mesesBox;
 const compet={};
 state.rows.forEach(r=>{if(r.competencia&&!state.competenciasZeradas.has(r.competencia))compet[r.competencia]=true;});
 state.finalizados.forEach(r=>{if(r.competencia&&!state.competenciasZeradas.has(r.competencia))compet[r.competencia]=true;});
 Object.keys(dbMonthCounts902).forEach(m=>{if(m!=='sem-competencia'&&!state.competenciasZeradas.has(m))compet[m]=true;});
 const unknown=dbMonthCounts902['sem-competencia']?.total||0;
 const months=Object.keys(compet).sort();
 const closed=[...state.competenciasZeradas].sort();
 box.innerHTML='<div id="mesesDbStatus902" class="small">Contagem do Supabase; limpeza integral da competência com backup.</div>';
 if(!months.length&&!closed.length)box.innerHTML+='<div class="small">Nenhuma competência encontrada.</div>';
 months.forEach(m=>{
  const localOpen=state.rows.filter(r=>r.competencia===m).length;
  const localFinal=state.finalizados.filter(r=>r.competencia===m).length;
  const db=dbMonthCounts902[m];
  const finalizados=db?db.finalizados:localFinal;
  const abertos=db?Math.max(0,db.total-db.finalizados):localOpen;
  const total=db?db.total:localOpen+localFinal;
  const div=document.createElement('div');div.className='monthCard';
  div.innerHTML=`<div><div style="font-size:30px;font-weight:900;line-height:1">${m}</div><div class="small">Total: ${total} | Em andamento: ${abertos} | Finalizados: ${finalizados}${db?' (Supabase)':' (painel)'}</div></div><div class="monthStatus ok">Limpeza completa disponível</div><div class="monthActions"><button class="mini" onclick="exportarCompetencia('${m}')">Exportar</button><button class="mini btn-red" ${total?'':'disabled'} onclick="zerarCompetenciaSupabase('${m}')">Limpar mês</button></div>`;
  box.appendChild(div);
 });
 if(unknown){
  const warning=document.createElement('div');warning.className='monthCard';
  warning.innerHTML='<div><b>Registros sem competência identificável</b><div class="small">'+unknown+' registros históricos com data ausente ou ambígua. Não incluídos em limpeza mensal automática.</div></div><div class="monthStatus warn">Revisão necessária</div><div class="monthActions"><button class="mini" onclick="exportarSemCompetencia902()">Exportar para análise</button></div>';
  box.appendChild(warning);
 }
 if(closed.length){
  const title=document.createElement('div');title.className='small';title.style.margin='12px 0 6px';title.innerHTML='<b>Competências encerradas / bloqueadas</b>';box.appendChild(title);
  closed.forEach(m=>{const meta=state.competenciasZeradasMeta?.[m]||{};const d=document.createElement('div');d.className='monthCard';d.innerHTML=`<div><div style="font-size:22px;font-weight:900">${m}</div><div class="small">Encerrada ${meta.em?formatDateTimeBR(meta.em):''}${meta.usuario?' • '+escHtml(meta.usuario):''}</div></div><div class="monthStatus ok">Bloqueada para novas importações</div><div class="monthActions"><button class="mini btn-green" onclick="reabrirCompetencia('${m}')">Reabrir competência</button></div>`;box.appendChild(d);});
 }
}
async function obterCompetenciaCompleta902(m){
 if(!/^\d{4}-\d{2}$/.test(m))throw Error('Competência inválida');
 if(!state.supabase)throw Error('Supabase indisponível');
 const result={competencia:m,gerado_em:new Date().toISOString(),tabelas:{}};
 for(const tabela of ['painel_902','painel_902_finalizados','pcs_finalizadas']){
  const rows=await fetchAllRows(tabela,'*','id',true,1000);
  if(!Array.isArray(rows))throw Error('Não foi possível ler '+tabela);
  result.tabelas[tabela]=rows.filter(r=>mesDb902(r)===m);
 }
 result.total=Object.values(result.tabelas).reduce((n,a)=>n+a.length,0);
 return result;
}
function baixarBackup902(payload){
 const blob=new Blob([JSON.stringify(payload,null,2)],{type:'application/json'});
 const url=URL.createObjectURL(blob),a=document.createElement('a');
 a.href=url;a.download='backup_painel902_'+payload.competencia+'_'+new Date().toISOString().slice(0,10)+'.json';
 document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),60000);
}
window.exportarSemCompetencia902=async function(){
 try{
  const payload={competencia:'sem-competencia',gerado_em:new Date().toISOString(),tabelas:{}};
  for(const tabela of ['painel_902','painel_902_finalizados','pcs_finalizadas']){
   const rows=await fetchAllRows(tabela,'*','id',true,1000);
   if(!Array.isArray(rows))throw Error('Falha ao consultar '+tabela);
   payload.tabelas[tabela]=rows.filter(r=>!mesDb902(r));
  }
  payload.total=Object.values(payload.tabelas).reduce((n,a)=>n+a.length,0);
  baixarBackup902(payload);
 }catch(e){alert('Falha ao exportar registros sem competência: '+e.message);}
};
window.exportarCompetencia=async function(m){
 try{
  const payload=await obterCompetenciaCompleta902(m);
  baixarBackup902(payload);
  alert('Backup de '+m+' preparado com '+payload.total+' registros das duas tabelas. Confirme que o arquivo foi baixado antes de limpar.');
 }catch(e){alert('Falha ao exportar competência: '+(e.message||e));}
};
window.reabrirCompetencia = async function(m){
  if(!state.supabase){ alert('Preencha a conexão no HTML.'); return; }
  if(!state.competenciasZeradas.has(m)){ alert(`A competência ${m} já está aberta.`); return; }
  if(!confirm(`Reabrir a competência ${m}?\n\nIsso remove somente o bloqueio de importação. Os finalizados que foram apagados NÃO serão restaurados automaticamente.\nPara recuperar registros desse mês, importe novamente um Excel que contenha a competência ${m}.`)) return;
  try{
    // Desativar o marcador em vez de excluí-lo: RLS pode bloquear DELETE
    // silenciosamente, e a próxima carga reativaria o bloqueio.
    const chave='competencia_zerada:'+m;
    const marker={...(state.competenciasZeradasMeta?.[m]||{}),zerada:false,reaberta_em:new Date().toISOString(),reaberta_por:usuarioAtual902()};
    const {data,error}=await state.supabase.from('configuracoes_902')
      .upsert({chave,valor:JSON.stringify(marker),updated_at:new Date().toISOString()},{onConflict:'chave'})
      .select('chave,valor').single();
    if(error)throw error;
    const confirmado=typeof data?.valor==='string'?JSON.parse(data.valor):data?.valor;
    if(!confirmado || confirmado.zerada!==false)throw Error('O Supabase não confirmou a reabertura.');
    state.competenciasZeradas.delete(m);
    if(state.competenciasZeradasMeta)delete state.competenciasZeradasMeta[m];
    await saveLocal();
    renderAll(true);
    renderConfigEditors();
    alert(`Competência ${m} reaberta com sucesso.\n\nEla voltará a ser aceita nas próximas importações. Se precisar recuperar os registros removidos, importe novamente o Excel contendo esse mês.`);
  }catch(e){
    alert('Erro ao reabrir competência: '+(e?.message||e));
  }
};

window.zerarCompetenciaSupabase=async function(m){
 if(!state.supabase){alert('Supabase indisponível.');return;}
 if(!/^\d{4}-\d{2}$/.test(m)){alert('Competência inválida.');return;}
 if(state.competenciasZeradas.has(m)){alert('Competência já encerrada.');return;}
 try{
  const payload=await obterCompetenciaCompleta902(m);
  if(!payload.total){alert('Não há registros de '+m+' para limpar.');return;}
  baixarBackup902(payload);
  if(!confirm('Backup de '+m+' preparado ('+payload.total+' registros).\n\nConfirme que o arquivo JSON foi baixado e está salvo. A limpeza removerá TODOS os registros desse mês nas duas tabelas, inclusive os que não estiverem finalizados.\n\nDeseja continuar?'))return;
  const typed=prompt('Para confirmar a exclusão definitiva de '+payload.total+' registros, digite exatamente '+m+':');
  if(typed!==m){alert('Limpeza cancelada: confirmação não corresponde à competência.');return;}
  // Bloqueio ANTES da exclusão, para impedir reimportação durante o processo.
  const marker={zerada:true,em:new Date().toISOString(),usuario:usuarioAtual902(),registros:payload.total,limpeza_completa:true};
  const mk=await state.supabase.from('configuracoes_902').upsert({chave:'competencia_zerada:'+m,valor:JSON.stringify(marker),updated_at:new Date().toISOString()},{onConflict:'chave'});
  if(mk.error)throw Error('Não foi possível bloquear a competência: '+mk.error.message);
  for(const tabela of ['painel_902','painel_902_finalizados','pcs_finalizadas']){
   const ids=payload.tabelas[tabela].map(r=>r.id).filter(x=>x!==null&&x!==undefined);
   for(let i=0;i<ids.length;i+=150){
    const {error}=await state.supabase.from(tabela).delete().in('id',ids.slice(i,i+150));
    if(error)throw Error('Falha em '+tabela+': '+error.message);
   }
  }
  // Checagem após a limpeza: nunca informar sucesso se houver registros restantes.
  const remaining=await obterCompetenciaCompleta902(m);
  if(remaining.total)throw Error('Restaram '+remaining.total+' registros; competência permanece bloqueada. Não reimporte o mês.');
  state.competenciasZeradas.add(m);state.competenciasZeradasMeta[m]=marker;
  state.rows=state.rows.filter(r=>(r.competencia||competenciaMes(r.dataPC||r.data_pc||''))!==m);
  state.finalizados=state.finalizados.filter(r=>(r.competencia||competenciaMes(r.dataPC||r.data_pc||''))!==m);
  delete dbMonthCounts902[m];
  await saveLocal();renderAll(true);renderConfigEditors();
  alert('Competência '+m+' limpa: '+payload.total+' registros removidos e novas importações bloqueadas.');
 }catch(e){alert('Limpeza não concluída: '+(e.message||e)+'. Se iniciou a exclusão, mantenha a competência bloqueada e verifique a base.');}
};
function renderConfigEditors(){
  state.config.aduanas = dedupeList(state.config.aduanas);
  state.config.alerta = dedupeList(state.config.alerta);
  state.config.expo = dedupeList(state.config.expo);
  state.config.paga = dedupeList(state.config.paga);
  state.config.fretes = dedupeFretes(state.config.fretes);
  state.config.checkpoints = dedupeCheckpoints(state.config.checkpoints);
  if(!Array.isArray(state.config.aduanas)) state.config.aduanas = [];
  if(!Array.isArray(state.config.alerta)) state.config.alerta = [];
  if(!Array.isArray(state.config.expo)) state.config.expo = [];
  if(!Array.isArray(state.config.paga)) state.config.paga = [];
  if(!Array.isArray(state.config.fretes)) state.config.fretes = [];

  aduanasBox.innerHTML = state.config.aduanas.map((v,i) => `<div class="cfgItem"><div>${v}</div><button class="xbtn btn-red" onclick="removeSimpleCfg('aduanas', ${i})">x</button></div>`).join('') || '<div class="small">Nenhuma aduana cadastrada.</div>';
  alertasBox.innerHTML = state.config.alerta.map((v,i) => `<div class="cfgItem"><div>${v}</div><button class="xbtn btn-red" onclick="removeSimpleCfg('alerta', ${i})">x</button></div>`).join('') || '<div class="small">Nenhum cliente alerta cadastrado.</div>';
  expoBox.innerHTML = state.config.expo.map((v,i) => `<div class="cfgItem"><div>${v}</div><button class="xbtn btn-red" onclick="removeSimpleCfg('expo', ${i})">x</button></div>`).join('') || '<div class="small">Nenhum cliente exportação cadastrado.</div>';
  pagaBox.innerHTML = state.config.paga.map((v,i) => `<div class="cfgItem"><div>${v}</div><button class="xbtn btn-red" onclick="removeSimpleCfg('paga', ${i})">x</button></div>`).join('') || '<div class="small">Nenhum cliente com regra de aduana cadastrado.</div>';
  fretesBox.innerHTML = state.config.fretes.map((f,i) => `<div class="cfgItem5"><div>${f.pagador || '-'}</div><div>${f.remetente || '-'}</div><div>${f.ufOrigem || '-'}</div><div>${f.ufDestino || '-'}</div><div>${money(f.frete || 0)}</div><button class="xbtn btn-red" onclick="removeFrete(${i})">x</button></div>`).join('') || '<div class="small">Nenhuma regra de frete cadastrada.</div>';
  checkpointBox.innerHTML = (state.config.checkpoints || []).map((c,i) => `<div class="checkpointTag"><div>${c.cliente || '-'}</div><div>${c.cidade || '-'}</div><div>${c.ufOrigem || c.ufDestino || '-'}</div><button class="xbtn btn-red" onclick="removeCheckpoint(${i})">x</button></div>`).join('') || '<div class="small">Nenhum checkpoint cadastrado.</div>';
}
window.removeSimpleCfg = function(name, idx){ state.config[name].splice(idx,1); renderConfigEditors(); saveLocalDebounced(); reclassify(); renderAll(true); };
window.removeFrete = function(idx){ state.config.fretes.splice(idx,1); renderConfigEditors(); saveLocalDebounced(); reclassify(); renderAll(true); };
window.removeCheckpoint = function(idx){ state.config.checkpoints.splice(idx,1); renderConfigEditors(); saveLocalDebounced(); reclassify(); renderAll(true); };

addCheckpoint.onclick = () => {
  const cliente = cpCliente.value.trim();
  const cidade = cpCidade.value.trim();
  const ufOrigem = cpUfOrigem.value.trim() || 'EX';
  if(!cliente || !cidade) return;
  state.config.checkpoints.push({
    cliente,
    cidade,
    ufOrigem,
    destinoBucket:'alertaInt'
  });
  cpCliente.value = '';
  cpCidade.value = '';
  cpUfOrigem.value = 'EX';
  renderConfigEditors();
  saveLocalDebounced();
  reclassify();
  renderAll(true);
 
};

addAduana.onclick = () => { const v = novoAduana.value.trim(); if(!v) return; state.config.aduanas.push(v); novoAduana.value=''; renderConfigEditors(); saveLocalDebounced(); reclassify(); renderAll(true); };
addAlerta.onclick = () => { const v = novoAlerta.value.trim(); if(!v) return; state.config.alerta.push(v); novoAlerta.value=''; renderConfigEditors(); saveLocalDebounced(); reclassify(); renderAll(true); };
addExpo.onclick = () => { const v = novoExpo.value.trim(); if(!v) return; state.config.expo.push(v); novoExpo.value=''; renderConfigEditors(); saveLocalDebounced(); reclassify(); renderAll(true); };
addPaga.onclick = () => { const v = novoPaga.value.trim(); if(!v) return; state.config.paga.push(v); novoPaga.value=''; renderConfigEditors(); saveLocalDebounced(); reclassify(); renderAll(true); };
addFrete.onclick = () => {
  const pagador = fPagador.value.trim(), remetente = fRemetente.value.trim(), ufOrigem = fUfOrigem.value.trim() || 'EX', ufDestino = fUfDestino.value.trim(), frete = Number(String(fFrete.value).replace(/\./g,'').replace(',','.')) || 0;
  if(!pagador && !remetente && !ufDestino && !frete) return;
  state.config.fretes.push({pagador, remetente, ufOrigem, ufDestino, frete});
  fPagador.value=''; fRemetente.value=''; fUfOrigem.value='EX'; fUfDestino.value=''; fFrete.value='';
  renderConfigEditors(); saveLocalDebounced(); reclassify(); renderAll(true);
};
btnSalvarCfg.onclick = () => {
  if(guardBusy('salvar as configurações')) return;
  state.config.aduanas = (state.config.aduanas || []).map(v => String(v).trim()).filter(Boolean);
  state.config.alerta = (state.config.alerta || []).map(v => String(v).trim()).filter(Boolean);
  state.config.expo = (state.config.expo || []).map(v => String(v).trim()).filter(Boolean);
  state.config.paga = (state.config.paga || []).map(v => String(v).trim()).filter(Boolean);
  state.config.checkpoints = (state.config.checkpoints || []).filter(c => c && c.cliente && c.cidade).map(c => ({cliente:String(c.cliente).trim(), cidade:String(c.cidade).trim(), ufOrigem:String(c.ufOrigem || 'EX').trim(), destinoBucket:String(c.destinoBucket || 'alertaInt').trim()}));
  saveLocalDebounced(); reclassify(); renderAll(true); alert('Configurações salvas.');
};

function renderAll(full=false){
  if(!marvelAdvLoading && Date.now()-marvelAdvLoadedAt>=60000) setTimeout(refreshMarvelAdv,0);
  setTimeout(renderExcluirFinalizadosMes,0);
  const rawSets = currentSets();
  const sets = {
    ativo: sortStableRows(rawSets.ativo),
    agNota: sortStableRows(rawSets.agNota),
    aduana: sortStableRows(rawSets.aduana),
    alertaNac: sortStableRows(rawSets.alertaNac),
    alertaInt: sortStableRows(rawSets.alertaInt),
    alertaExpo: sortStableRows(rawSets.alertaExpo),
    checkpoint: sortStableRows(rawSets.checkpoint || [])
  };

  cAtivas.textContent = sets.ativo.length;
  cAg.textContent = sets.agNota.length;
  cAgFrete.textContent = `${money(sets.agNota.reduce((a,b) => a + Number(b.frete||0), 0))} em fretes`;
  cAduana.textContent = sets.aduana.length;
  if(cAduanaFrete) cAduanaFrete.textContent = `${money(sets.aduana.reduce((a,b)=>a+Number(b.frete||0),0))} em fretes`;
  cNac.textContent = sets.alertaNac.length;
  cInt.textContent = sets.alertaInt.length;
  if(typeof cIntFrete !== 'undefined' && cIntFrete) cIntFrete.textContent = `${money(sets.alertaInt.reduce((a,b)=>a+Number(b.frete||0),0))} em fretes`;
  cExpo.textContent = sets.alertaExpo.length;
  if(typeof cCheckpoint !== 'undefined' && cCheckpoint) cCheckpoint.textContent = sets.checkpoint.length;
  renderLastUpdate();

  if(full){
    fillSelect(clienteAtivo, unique(sets.ativo, 'pagador'), clienteAtivo.value);
    fillSelect(ufOrigemAtivo, unique(sets.ativo, 'ufRem'), ufOrigemAtivo.value);
    fillSelect(ufDestinoAtivo, unique(sets.ativo, 'ufDest'), ufDestinoAtivo.value);

    fillSelect(clienteAg, unique(sets.agNota, 'pagador'), clienteAg.value);
    fillSelect(ufDestinoAg, unique(sets.agNota, 'ufDest'), ufDestinoAg.value);

    fillSelect(clienteAduana, unique(sets.aduana, 'pagador'), clienteAduana.value);
    fillSelect(ufDestinoAduana, unique(sets.aduana, 'ufDest'), ufDestinoAduana.value);

    fillSelect(clienteNac, unique(sets.alertaNac, 'pagador'), clienteNac.value);
    fillSelect(ufDestinoNac, unique(sets.alertaNac, 'ufDest'), ufDestinoNac.value);

    fillSelect(clienteInt, unique(sets.alertaInt, 'pagador'), clienteInt.value);
    fillSelect(ufDestinoInt, unique(sets.alertaInt, 'ufDest'), ufDestinoInt.value);

    fillSelect(clienteExpo, unique(sets.alertaExpo, 'pagador'), clienteExpo.value);
    fillSelect(ufDestinoExpo, unique(sets.alertaExpo, 'ufDest'), ufDestinoExpo.value);
  }

  renderTable(tbAtivo, filterRows(sets.ativo, {q: buscaAtivo.value, client: clienteAtivo.value, ufOrigem: ufOrigemAtivo.value, ufDestino: ufDestinoAtivo.value}));
  const agRows = filterRows(sets.agNota, {q: buscaAg.value, client: clienteAg.value, ufDestino: ufDestinoAg.value});
  renderTable(tbAg, agRows, true);
  const adRows = filterRows(sets.aduana, {q: buscaAduana.value, client: clienteAduana.value, ufDestino: ufDestinoAduana.value});
  renderTable(tbAduana, adRows, true);
  const nacRows = filtrarTratativa(filterRows(sets.alertaNac, {q: buscaNac.value, client: clienteNac.value, ufDestino: ufDestinoNac.value}), statusNac.value);
  const intRows = filtrarTratativa(filterRows(sets.alertaInt, {q: buscaInt.value, client: clienteInt.value, ufDestino: ufDestinoInt.value}), statusInt.value);
  const expoRows = filtrarTratativa(filterRows(sets.alertaExpo, {q: buscaExpo.value, client: clienteExpo.value, ufDestino: ufDestinoExpo.value}), statusExpo.value);
  renderTable(tbNac, nacRows, false, false, true);
  renderTable(tbInt, intRows, true, false, true);
  renderTable(tbExpo, expoRows, false, false, true);
  const fimRows = filterRows(sortStableRows(state.finalizados), {q: (typeof buscaFim !== 'undefined' && buscaFim) ? buscaFim.value : ''});
  renderTable(tbFim, fimRows, false, true);
  if(typeof qtdFimFiltrada !== 'undefined' && qtdFimFiltrada) qtdFimFiltrada.textContent = (fimRows.length === state.finalizados.length ? `(${fimRows.length})` : `(${fimRows.length} de ${state.finalizados.length})`);
  if(typeof tbCheckpoint !== 'undefined' && tbCheckpoint) renderCheckpointTable(tbCheckpoint, sets.checkpoint);

  sumAgQtd.textContent = agRows.length;
  sumAgFrete.textContent = money(agRows.reduce((a,b) => a + Number(b.frete||0), 0));
  sumAduanaQtd.textContent = adRows.length;
  sumAduanaFrete.textContent = money(adRows.reduce((a,b) => a + Number(b.frete||0), 0));
  renderMonthsPanel();
}
[buscaAtivo,clienteAtivo,ufOrigemAtivo,ufDestinoAtivo,buscaAg,clienteAg,ufDestinoAg,buscaAduana,clienteAduana,ufDestinoAduana,buscaNac,clienteNac,statusNac,ufDestinoNac,buscaInt,clienteInt,statusInt,ufDestinoInt,buscaExpo,clienteExpo,statusExpo,ufDestinoExpo,buscaFim].forEach(el => el && el.addEventListener('input', () => { if(el === buscaFim && typeof tbFim !== 'undefined' && tbFim) tbFim.dataset.page='1'; renderAll(false); }));

function detectHeaderRow(rows){ for(let i=0;i<Math.min(rows.length,15);i++){ const t = (rows[i]||[]).map(x => norm(x)).join('|'); if(t.includes('REF') && t.includes('DATA PC') && t.includes('MOTORISTA')) return i; } return 0; }
async function parseExcelRows(matrix){
  const header = detectHeaderRow(matrix);
  const headers = (matrix[header] || []).map(h => norm(h));
  const rows = matrix.slice(header + 1);
  const totalRows = rows.length;

  // Leitura por nome do cabeçalho: evita quebrar quando novas colunas forem inseridas no relatório 902.
  const idx = (...names) => {
    for(const name of names){
      const i = headers.indexOf(norm(name));
      if(i >= 0) return i;
    }
    return -1;
  };
  const col = (r, ...names) => {
    const i = idx(...names);
    return i >= 0 ? String(r[i] ?? '').trim() : '';
  };

  setStatusText(`Importação 902: preparando ${totalRows.toLocaleString('pt-BR')} linha(s)...`);
  setBusyOperation('Importando 902: carregando histórico...');
  await new Promise(resolve => requestAnimationFrame(resolve));

  await Promise.all([carregarHistoricoFinalizadosSupabase(),carregarAuditoriaFinalizacoes()]);

  // COMPATIBILIDADE 902:
  // O painel historicamente usa a coluna PC como o campo exibido/armazenado em `pv`
  // e, principalmente, como parte da chave única [REF|FILIAL|PC].
  // Não podemos trocar essa chave pela coluna PV real, pois isso faz o histórico de
  // finalizados deixar de casar e reabre programações antigas no painel.
  // A versão imediatamente anterior a esta chegou a usar PV real; abaixo limpamos,
  // somente para as linhas presentes neste arquivo, os IDs transitórios gerados por ela.
  const idsTransitóriosPvReal = new Set();
  const idCorretoPorIdPvReal = new Map();
  rows.forEach(r => {
    if(!r || r.length < 10) return;
    const ref = col(r, 'REF');
    const filial = col(r, 'FILIAL_PC', 'FILIAL PC');
    const pc = col(r, 'PC');
    const pvReal = col(r, 'PV');
    if(!ref || !filial || !pc || !pvReal) return;
    const idCorreto = [ref, filial, pc].join('|');
    const idPvReal = [ref, filial, pvReal].join('|');
    if(idPvReal !== idCorreto){
      idsTransitóriosPvReal.add(idPvReal);
      idCorretoPorIdPvReal.set(idPvReal, idCorreto);
    }
  });

  if(idsTransitóriosPvReal.size){
    state.finalizados = (state.finalizados || []).filter(r => !idsTransitóriosPvReal.has(r?.id));
    // Não apagar IDs do histórico remoto: PV real pode coincidir com uma PC finalizada legítima.
    // Preserva uma eventual tratativa feita enquanto a versão transitória estava aberta.
    idsTransitóriosPvReal.forEach(idAntigo => {
      const idNovo = idCorretoPorIdPvReal.get(idAntigo);
      if(idNovo && state.tratativas?.[idAntigo] && !state.tratativas?.[idNovo]){
        state.tratativas[idNovo] = state.tratativas[idAntigo];
      }
      if(state.tratativas) delete state.tratativas[idAntigo];
    });
  }

  // Fonte de frete validado: spot por rota > tarifa Marvel. Preserve o valor
  // operacional existente se a rota ainda não estiver cadastrada.
  let regrasFrete902={spotsRotas:[],tarifas:[]};
  try{
    const raw=localStorage.getItem('sb-rqwmhywgckuwhbidqves-auth-token');
    const token=JSON.parse(raw||'null')?.access_token;
    if(token){
      const response=await fetch('https://amuhvmvgwigihgzougwz.supabase.co/functions/v1/marvel-frete-registros',{
        method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+token,apikey:SUPABASE_ANON_KEY},
        body:JSON.stringify({action:'list'})
      });
      if(response.ok)regrasFrete902=await response.json();
    }
  }catch(e){console.warn('902: regras de frete indisponíveis; preservando valores existentes',e);}
  const freteNorm=v=>String(v||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/[^a-z0-9]/gi,'').toUpperCase();
  const fretePorRota902=row=>{
    const rota=[row.pagador,row.cidadeOrigem,row.ufRem,row.cidadeDestino,row.ufDest].map(freteNorm);
    if(rota.some(v=>!v))return null;
    const matches=x=>[x.pagador,x.municipio_origem,x.uf_origem,x.municipio_destino,x.uf_destino].map(freteNorm).every((v,i)=>v===rota[i]);
    const spot=(regrasFrete902.spotsRotas||[]).find(x=>x.ativo!==false&&Number(x.frete)>0&&matches(x));
    if(spot)return Number(spot.frete);
    const tarifa=(regrasFrete902.tarifas||[]).find(x=>x.ativo!==false&&Number(x.frete)>0&&matches(x));
    return tarifa?Number(tarifa.frete):null;
  };
  const oldActiveMap = new Map(state.rows.map(r => [r.id, r]));
  const oldFinalMap = new Map(state.finalizados.map(r => [r.id, r]));
  const remoteFinalizedIds = state.remoteFinalizedIds || new Set();

  const importedActiveMap = new Map(oldActiveMap);
  const importedFinalMap = new Map(oldFinalMap);
  let lidas = 0;
  let validas = 0;
  let autoFinalizadas = 0;
  let bloqueadas = 0, novos = 0, atualizados = 0, semAlteracao = 0;
  let maiorDataImportada = '';
  const diagnosticoImportacao902=[];

  for(const r of rows){
    lidas++;
    if(lidas === 1 || lidas % 250 === 0 || lidas === totalRows){
      const pct = totalRows ? Math.round((lidas / totalRows) * 100) : 100;
      setBusyOperation(`Importando 902: processando ${lidas.toLocaleString('pt-BR')}/${totalRows.toLocaleString('pt-BR')} (${pct}%)`);
      setStatusText(`Importação 902: analisando programações... ${pct}%`);progress902(15+75*pct/100);
      await new Promise(resolve => requestAnimationFrame(resolve));
    }

    if(!r || r.length < 10) continue;

    const ref = col(r, 'REF');
    const dataPC = col(r, 'DATA PC');
    const filial = col(r, 'FILIAL_PC', 'FILIAL PC');
    // IMPORTANTE: manter PC aqui por compatibilidade com todo o histórico do painel.
    // Embora a tela chame esse campo de PV, desde a versão original ele lê a coluna PC.
    const pv = col(r, 'PC');
    const pvReal = col(r, 'PV');
    if(!ref || !pv){
      if(ref || pv || col(r,'CAVALO')) diagnosticoImportacao902.push({linha:header+1+lidas,ref,filial,pc:pv,pvReal:col(r,'PV'),cavalo:col(r,'CAVALO'),pagador:col(r,'PAGADOR_PC','PAGADOR'),destino:'IGNORADA',motivo:'REF ou PC ausente'});
      continue;
    }
    validas++;
    const compLinha = competenciaMes(dataPC);
    const isoLinha = isoDayFromDataPC(dataPC);
    if(isoLinha && isoLinha > maiorDataImportada) maiorDataImportada = isoLinha;
    // Marcadores de limpeza histórica não podem bloquear PCs novas do mês atual/futuro.
    // Preservar a proteção somente para competências anteriores ao mês corrente.
    const partesMesAtual=new Intl.DateTimeFormat('en-US',{timeZone:'America/Sao_Paulo',year:'numeric',month:'2-digit'}).formatToParts(new Date());
    const mesAtualImportacao=partesMesAtual.find(p=>p.type==='year').value+'-'+partesMesAtual.find(p=>p.type==='month').value;
    if(compLinha && compLinha < mesAtualImportacao && state.competenciasZeradas.has(compLinha)){
      bloqueadas++;
      diagnosticoImportacao902.push({linha:header+1+lidas,ref,filial,pc:pv,pvReal,cavalo:col(r,'CAVALO'),pagador:col(r,'PAGADOR_PC','PAGADOR'),destino:'IGNORADA',motivo:'Competência encerrada: '+compLinha});
      continue;
    }

    const id = [ref, filial, pv].join('|');
    // Finalização automática só por ID exato. Filial+PC pode coincidir com
    // registro antigo "PC - SEM PV" e NÃO prova finalização desta referência.
    const old = oldActiveMap.get(id) || oldFinalMap.get(id);

    // Documento/CT-e do próprio relatório 902.
    // O Crystal usa layouts em que o cabeçalho pode vir abreviado simplesmente como "NUM"
    // (normalmente logo após SERIE). A regra é prioritária: documento preenchido = Finalizado.
    let numeroDocumento = col(r,
      'NUMERO_DOCUMENTO','NUMERO DOCUMENTO','NÚMERO_DOCUMENTO','NÚMERO DOCUMENTO',
      'NUM_DOCUMENTO','NUM DOCUMENTO','NUM. DOCUMENTO','Nº DOCUMENTO','N° DOCUMENTO',
      'NUMERO DO DOCUMENTO','NÚMERO DO DOCUMENTO','DOCUMENTO','DOCTO',
      'NUM','NÚM','NUM.','NÚM.'
    );

    // Fallback estrutural seguro do 902: SERIE | NUM | REMETENTE | DESTINO.
    // Só usa a coluna imediatamente após SERIE quando o cabeçalho dela é NUM/NUMERO
    // e a seguinte identifica REM/REMETENTE, evitando confundir outros números do relatório.
    if(!numeroDocumento){
      const iSerie = idx('SERIE','SÉRIE');
      if(iSerie >= 0 && iSerie + 2 < headers.length){
        const hNum = norm(headers[iSerie+1]).replace(/[^A-Z0-9]/g,'');
        const hRem = norm(headers[iSerie+2]).replace(/[^A-Z0-9]/g,'');
        if((hNum==='NUM' || hNum==='NUMERO' || hNum==='NUMDOCUMENTO' || hNum==='NUMERODOCUMENTO') &&
           (hRem==='REM' || hRem.includes('REMET'))){
          numeroDocumento = String(r[iSerie+1] ?? '').trim();
        }
      }
    }
    const autoFinalizar = numeroDocumento !== '';
    const motivoDiagnostico=oldFinalMap.has(id)||remoteFinalizedIds.has(id)||old?.status==='Finalizado'?'Já consta como finalizada':autoFinalizar?'Documento informado: '+numeroDocumento:'Programação ativa';
    diagnosticoImportacao902.push({linha:header+1+lidas,ref,filial,pc:pv,pvReal,cavalo:col(r,'CAVALO'),pagador:col(r,'PAGADOR_PC','PAGADOR'),destino:motivoDiagnostico==='Programação ativa'?'ATIVA':'FINALIZADA',motivo:motivoDiagnostico});

    const baseRow = {
      id, ref, dataPC, filial, pv, pvReal,
      cavalo: col(r, 'CAVALO'),
      posicao: col(r, 'ULTIMA POSIÇÃO', 'ULTIMA POSICAO', 'POSICAO', 'POSIÇÃO'),
      motorista: col(r, 'MOTORISTA'),
      remetente: col(r, 'REMETENTE_PC', 'REMETENTE PC'),
      cidadeOrigem: col(r, 'MUNICIPIO_REMETENTE', 'MUNICÍPIO_REMETENTE', 'MUNICIPIO REMETENTE', 'CIDADE_ORIGEM', 'CIDADE ORIGEM'),
      ufRem: col(r, 'UF_REMETENTE', 'UF REMETENTE', 'UF_ORIGEM', 'UF ORIGEM'),
      destinatario: col(r, 'DESTINATARIO_PC', 'DESTINATÁRIO_PC', 'DESTINATARIO PC'),
      cidadeDestino: col(r, 'MUNICIPIO_DESTINATARIO', 'MUNICÍPIO_DESTINATARIO', 'MUNICIPIO DESTINATARIO', 'CIDADE_DESTINO', 'CIDADE DESTINO'),
      ufDest: col(r, 'UF_DESTINATARIO', 'UF DESTINATARIO', 'UF_DESTINO', 'UF DESTINO'),
      pagador: col(r, 'PAGADOR_PC', 'PAGADOR PC', 'PAGADOR'),
      talhao: col(r, 'TALHAO', 'TALHÃO'),
      referencia: col(r, 'REF. CLIENTE', 'REF CLIENTE', 'REF_CLIENTE', 'REFERENCIA CLIENTE', 'REFERENCIA DO CLIENTE', 'REFERENCIA_CLIENTE') || col(r, 'REFERENCIA', 'REFERÊNCIA'),
      frete: null,
      foiAduana: old?.foiAduana || false,
      passouCheckpoint: old?.passouCheckpoint || false,
      finalizadoEm: old?.finalizadoEm || null
    };
    const tarifaRota=fretePorRota902(baseRow);
    baseRow.frete=tarifaRota??Number(old?.frete||0);
    const novoStatus = (oldFinalMap.has(id) || remoteFinalizedIds.has(id) || old?.status === 'Finalizado' || autoFinalizar) ? 'Finalizado' : (old?.status || '');
    const candidatoComparacao = {...baseRow,status:novoStatus};
    if(!old) novos++; else if(rowFingerprint902({...old,status:old.status||''}) === rowFingerprint902(candidatoComparacao)) semAlteracao++; else atualizados++;

    // Qualquer registro reconhecido como Finalizado (já histórico, remoto ou documento atual)
    // deve limpar aliases ativos da MESMA FILIAL_PC + PC, mesmo que a REF tenha mudado
    // (ex.: SEM DOCTO -> CRT). Isso precisa acontecer ANTES do branch de histórico,
    // pois o CRT pode já estar em Finalizados de uma importação anterior.
    const limparAliasesAtivosMesmoPc = () => {
      const filialNorm = norm(filial);
      const pcNorm = norm(pv);
      for(const [activeId, activeRow] of importedActiveMap.entries()){
        if(norm(activeRow?.filial) === filialNorm && norm(activeRow?.pv) === pcNorm){
          importedActiveMap.delete(activeId);
        }
      }
    };

    if(oldFinalMap.has(id) || remoteFinalizedIds.has(id) || old?.status === 'Finalizado'){
      // Histórico do próprio ID não pode eliminar outra REF ativa por coincidência de filial+PC.
      importedActiveMap.delete(id);
      importedFinalMap.set(id, {
        ...baseRow,
        status: 'Finalizado',
        finalizadoEm: oldFinalMap.get(id)?.finalizadoEm || old?.finalizadoEm || new Date().toISOString()
      });
      remoteFinalizedIds.add(id);
      continue;
    }

    if(autoFinalizar){
      // Quando o CT-e é gerado, o Crystal pode mudar REF de "PC - PV - SEM DOCTO"
      // para "PC - PV - CRT". Como REF faz parte da chave histórica, a versão antiga
      // permanecia em Ativas com outro id, embora fosse a mesma programação.
      // Ao receber NUMERO_DOCUMENTO, removemos de Ativas qualquer alias da MESMA
      // FILIAL + PC antes de gravar o registro finalizado.
      limparAliasesAtivosMesmoPc();
      importedActiveMap.delete(id);
      importedFinalMap.set(id, {
        ...baseRow,
        status: 'Finalizado',
        finalizadoEm: old?.finalizadoEm || new Date().toISOString()
      });
      remoteFinalizedIds.add(id);
      autoFinalizadas++;
      await registrarAuditoriaFinalizacao(importedFinalMap.get(id), '902_NUMERO_DOCUMENTO', `NUMERO_DOCUMENTO=${numeroDocumento}`);
      continue;
    }

    importedActiveMap.set(id, {
      ...baseRow,
      status: old?.status || ''
    });
  }

  setBusyOperation('Importando 902: classificando programações...');progress902(92);
  setStatusText('Importação 902: aplicando regras e alertas...');
  await new Promise(resolve => requestAnimationFrame(resolve));

  // A nova posição foi recebida: liberar PCs com data de operação já alcançada.
  state.lastExcelImport = {...(state.lastExcelImport||{}), em:new Date().toISOString()};
  state.rows = uniqueRowsById([...importedActiveMap.values()]);
  state.finalizados = uniqueRowsById([...importedFinalMap.values()]);
  reclassify();

  setBusyOperation('Importando 902: salvando base local...');progress902(97);
  setStatusText('Importação 902: salvando e atualizando o painel...');
  await saveLocal();
  renderAll(true);

  const idsAtivosImportados=new Set(state.rows.map(r=>r.id));
  const idsFinalizadosImportados=new Set(state.finalizados.map(r=>r.id));
  const ausentesInesperados=diagnosticoImportacao902.filter(d=>d.destino==='ATIVA'&&!idsAtivosImportados.has([d.ref,d.filial,d.pc].join('|'))&&!idsFinalizadosImportados.has([d.ref,d.filial,d.pc].join('|')));
  const resumoAuditoria={
    linhasExcel:totalRows,linhasLidas:lidas,programacoesValidas:validas,
    classificadasAtivas:diagnosticoImportacao902.filter(d=>d.destino==='ATIVA').length,
    classificadasFinalizadas:diagnosticoImportacao902.filter(d=>d.destino==='FINALIZADA').length,
    ignoradas:diagnosticoImportacao902.filter(d=>d.destino==='IGNORADA').length,
    ausentesInesperados:ausentesInesperados.length
  };
  window.painel902DiagnosticoImportacao={arquivo:'902',data:new Date().toISOString(),resumo:resumoAuditoria,registros:diagnosticoImportacao902,ausentesInesperados};
  window.exportarAuditoria902=()=>{
    const audit=window.painel902DiagnosticoImportacao;
    if(!audit)return;
    const csvCell=v=>'"'+String(v??'').replace(/"/g,'""')+'"';
    const campos=['linha','ref','filial','pc','pvReal','cavalo','pagador','destino','motivo'];
    const csv='\\uFEFF'+[campos.join(';'),...audit.registros.map(d=>campos.map(k=>csvCell(d[k])).join(';'))].join('\\r\\n');
    const url=URL.createObjectURL(new Blob([csv],{type:'text/csv;charset=utf-8'}));
    const link=document.createElement('a');link.href=url;link.download='auditoria_importacao_902_'+new Date().toISOString().slice(0,10)+'.csv';
    document.body.appendChild(link);link.click();link.remove();setTimeout(()=>URL.revokeObjectURL(url),1000);
  };
  console.info('[902] Auditoria geral da importação',resumoAuditoria);
  if(ausentesInesperados.length){console.warn('[902] Programações do Excel ausentes após importação:',ausentesInesperados);}
  const grassi=diagnosticoImportacao902.filter(d=>/GRASSI/i.test(d.pagador||'')||(/2306/.test(d.cavalo||'')&&String(d.pc)==='161145'));
  if(grassi.length)console.table(grassi);
  const grassi161145=grassi.find(d=>String(d.pc)==='161145'&&String(d.filial)==='1');
  const resumoGrassi=grassi.map(d=>'PC '+d.pc+' / filial '+d.filial+': '+d.destino+' ('+d.motivo+')');
  const avisoGrassi=resumoGrassi.length?' | GRASSI no Excel: '+resumoGrassi.length+' registro(s) — '+resumoGrassi.join(' ; '):' | ATENÇÃO: nenhuma programação GRASSI identificada na leitura do Excel';
  if(grassi161145 && grassi161145.destino==='ATIVA' && !idsAtivosImportados.has([grassi161145.ref,grassi161145.filial,grassi161145.pc].join('|'))){
    console.error('[902] Grassi PC 161145 lida mas ausente das ativas',grassi161145);
  }
  const resumo = `${novos} novo(s), ${atualizados} atualizado(s), ${semAlteracao} sem alteração, ${bloqueadas} ignorado(s) por competência encerrada | Auditoria geral: ${resumoAuditoria.programacoesValidas} válidas, ${resumoAuditoria.classificadasAtivas} ativas, ${resumoAuditoria.classificadasFinalizadas} finalizadas, ${resumoAuditoria.ignoradas} ignoradas, ${resumoAuditoria.ausentesInesperados} ausentes inesperadas. CSV: exportarAuditoria902()${avisoGrassi}`;
  // A auditoria detalhada permanece disponível no console/CSV,
  // sem despejar centenas de PCs na faixa de status do painel.
  const resumoVisual=`${novos} novo(s), ${atualizados} atualizado(s), ${semAlteracao} sem alteração, ${bloqueadas} ignorado(s) por competência encerrada`+
    (resumoAuditoria.ausentesInesperados?` • ATENÇÃO: ${resumoAuditoria.ausentesInesperados} PC(s) ausente(s) após importação`:'');
  setStatusText(`Importação 902 concluída: ${resumoVisual}`);
  console.info('[902] Diagnóstico completo da importação:',resumo);
  return { totalRows, validas, autoFinalizadas, ativas: state.rows.length, finalizadas: state.finalizados.length, novos, atualizados, semAlteracao, bloqueadas, maiorDataImportada };
}

function getHeaderIndex624(headers){
  const normalized = headers.map(h => norm(h));
  let idx = normalized.findIndex(h => h === 'OBSERVACAO');
  if(idx >= 0) return idx;
  idx = normalized.findIndex(h => h.includes('OBSERVACAO') || h === 'OBS');
  return idx;
}

function referencia902Corresponde624(ref, obs){
  const referencia=norm(ref), observacao=norm(obs);
  if(!referencia||!observacao)return false;
  const travel=referencia.match(/\bTRAVEL\s*ID\s*[:#-]?\s*(\d{5,})\b/);
  if(travel){
    return new RegExp('(^|[^0-9])'+travel[1]+'(?![0-9])').test(observacao);
  }
  if(/^\d+$/.test(referencia))return new RegExp('(^|[^0-9])'+referencia+'(?![0-9])').test(observacao);
  return observacao.includes(referencia);
}
function referencia902Valida624(ref){
  const texto = String(ref || '').trim();
  const n = norm(texto);
  if(texto.length < 5) return false;
  // Não usar descrições genéricas como chave de vínculo do 624. Ex.: "Duas coletas".
  // A referência precisa ter algum identificador objetivo (número) e conteúdo suficiente.
  if(!/\d/.test(n)) return false;
  const genericas = ['DUAS COLETAS','COLETA','RETORNO','EXPORTACAO','IMPORTACAO','NACIONAL','CARGA','VIAGEM'];
  if(genericas.includes(n)) return false;
  return true;
}

async function carregarAuditoriaFinalizacoes(){
  const out={};
  try{
    for(let i=0;i<localStorage.length;i++){
      const k=localStorage.key(i)||'', prefix=`${STORE}_audit_finalizacao_`;
      if(!k.startsWith(prefix)) continue;
      try{ const ev=JSON.parse(localStorage.getItem(k)||'null'); if(ev?.id) out[ev.id]=ev; }catch(e){}
    }
    if(state.supabase){
      const rows=await fetchAllRows('configuracoes_902','chave,valor,updated_at','chave',true,1000);
      (rows||[]).filter(x=>String(x.chave||'').startsWith('audit_finalizacao:')).forEach(x=>{
        try{ const ev=JSON.parse(x.valor||'{}'); const id=ev.id||String(x.chave).slice('audit_finalizacao:'.length); if(id) out[id]={...ev,id,em:ev.em||x.updated_at||''}; }catch(e){}
      });
    }
  }catch(e){ console.warn('Falha ao carregar auditoria de finalizações:',e); }
  state.auditFinalizacoes=out; return out;
}
function origemAuditoriaLabel(ev){
  const o=String(ev?.origem||'');
  if(o==='MANUAL') return {icone:'👤',quem:ev.usuario||'Usuário',regra:'Finalização manual'};
  if(o==='902_NUMERO_DOCUMENTO') return {icone:'🤖',quem:'Robô 902',regra:'NUMERO_DOCUMENTO preenchido no relatório 902'};
  if(o==='624_REFERENCIA_OBSERVACAO') return {icone:'🤖',quem:'Robô 902',regra:'Vínculo com observação do relatório 624'};
  return {icone:'•',quem:ev?.usuario||'Não identificado',regra:o||'Origem não registrada'};
}
function formatAuditDate902(iso){ if(!iso)return '-'; const d=new Date(iso); return Number.isNaN(d.getTime())?iso:d.toLocaleString('pt-BR'); }
async function abrirHistoricoFinalizacao(idEnc){
  const id=decodeURIComponent(idEnc); if(!state.auditFinalizacoes?.[id]) await carregarAuditoriaFinalizacoes(); const ev=state.auditFinalizacoes?.[id];
  if(!ev){ alert('Este registro é anterior à implantação da auditoria ou não possui log de finalização.'); return; }
  const meta=origemAuditoriaLabel(ev); let modal=document.getElementById('auditModal902'); if(modal)modal.remove(); modal=document.createElement('div'); modal.id='auditModal902';
  modal.style.cssText='position:fixed;inset:0;background:rgba(2,8,23,.78);z-index:99999;display:flex;align-items:center;justify-content:center;padding:20px';
  modal.innerHTML=`<div style="width:min(620px,96vw);background:#0d1b36;border:1px solid #31518d;border-radius:14px;padding:18px;color:#fff;box-shadow:0 20px 60px #0008"><div style="display:flex;justify-content:space-between;gap:12px;align-items:center"><strong style="font-size:18px">Histórico da finalização</strong><button id="auditClose902" class="mini">Fechar</button></div><div style="display:grid;grid-template-columns:150px 1fr;gap:9px 12px;line-height:1.35;margin-top:14px"><b>PC / PV</b><span>${escHtml(ev.pv||'-')}</span><b>Cavalo</b><span>${escHtml(ev.cavalo||'-')}</span><b>Finalizado por</b><span>${meta.icone} ${escHtml(meta.quem)}</span><b>Regra / origem</b><span>${escHtml(meta.regra)}</span><b>Data e hora</b><span>${escHtml(formatAuditDate902(ev.em))}</span><b>Detalhe</b><span>${escHtml(ev.detalhe||'-')}</span></div></div>`;
  document.body.appendChild(modal); modal.querySelector('#auditClose902').onclick=()=>modal.remove(); modal.onclick=e=>{if(e.target===modal)modal.remove();};
}
window.abrirHistoricoFinalizacao=abrirHistoricoFinalizacao;

async function registrarAuditoriaFinalizacao(row, origem, detalhe=''){
  if(!row?.id) return;
  const evento={id:row.id,pv:row.pv||'',dataPC:row.dataPC||'',cavalo:row.cavalo||'',origem,detalhe,usuario:origem==='MANUAL'?usuarioAtual902():'Robô 902',em:new Date().toISOString()};
  state.auditFinalizacoes[row.id]=evento;
  try{
    localStorage.setItem(`${STORE}_audit_finalizacao_${row.id}`, JSON.stringify(evento));
    if(state.supabase){
      const chave=`audit_finalizacao:${row.id}`;
      await state.supabase.from('configuracoes_902').upsert({chave,valor:JSON.stringify(evento),updated_at:evento.em},{onConflict:'chave'});
    }
  }catch(e){ console.warn('Falha ao registrar auditoria de finalização:',e); }
}

function uf624Valor(v){
  const s=norm(v);
  if(!s) return '';
  if(s==='EX' || s.includes('EXTERIOR') || s.includes('INTERNACIONAL')) return 'EX';
  const ufs=['AC','AL','AP','AM','BA','CE','DF','ES','GO','MA','MT','MS','MG','PA','PB','PR','PE','PI','RJ','RN','RS','RO','RR','SC','SP','SE','TO'];
  if(ufs.includes(s)) return s;
  // Aceita campos como "ARARAQUARA / SP", "PALMARES-PE" ou "... UF SP".
  const tokens=s.replace(/[^A-Z0-9]+/g,' ').trim().split(/\s+/);
  for(let i=tokens.length-1;i>=0;i--) if(ufs.includes(tokens[i])) return tokens[i];
  return '';
}
function indice624(headers, nomes){
  const hs=(headers||[]).map(h=>norm(h));
  for(const nome of nomes){
    const n=norm(nome);
    let i=hs.findIndex(h=>h===n);
    if(i>=0) return i;
  }
  for(const nome of nomes){
    const n=norm(nome);
    let i=hs.findIndex(h=>h.includes(n));
    if(i>=0) return i;
  }
  return -1;
}
function extrairRegistros624(ws){
  const matrix=XLSX.utils.sheet_to_json(ws,{header:1,raw:false,defval:''});
  let header=-1, idxObs=-1;
  for(let i=0;i<matrix.length;i++){
    const found=getHeaderIndex624(matrix[i]||[]);
    if(found>=0){header=i;idxObs=found;break;}
  }
  if(header<0) return [];

  const headers=matrix[header]||[];
  let idxUfOrig=indice624(headers,['UF_ORIGEM','UF ORIGEM','UF REMETENTE','UF_REMETENTE','UF INICIO','UF_INICIO']);
  let idxUfDest=indice624(headers,['UF_DESTINO','UF DESTINO','UF DESTINATARIO','UF_DESTINATARIO','UF ENTREGA','UF_ENTREGA']);
  const idxOrig=indice624(headers,['ORIGEM','MUNICIPIO ORIGEM','MUNICÍPIO ORIGEM','CIDADE ORIGEM','REMETENTE / ORIGEM']);
  const idxDest=indice624(headers,['DESTINO','MUNICIPIO DESTINO','MUNICÍPIO DESTINO','CIDADE DESTINO','DESTINATARIO / DESTINO','DESTINATÁRIO / DESTINO']);

  // Crystal/624 também pode repetir o cabeçalho simplesmente como "UF".
  // Nesse layout, vinculamos a UF pela posição em relação a Origem/Destino:
  // ... UF | Origem | UF | Destino | UF ...
  // Para Origem usamos primeiro a UF imediatamente à direita; se não existir,
  // a imediatamente à esquerda. Para Destino, a UF imediatamente à direita.
  const hs624=(headers||[]).map(h=>norm(h));
  const ufSimples=[];
  hs624.forEach((h,i)=>{ if(h==='UF') ufSimples.push(i); });
  const escolherUfProxima=(idxCampo, preferirDireita=true)=>{
    if(idxCampo<0 || !ufSimples.length) return -1;
    const direita=ufSimples.filter(i=>i>idxCampo).sort((a,b)=>a-b)[0];
    const esquerda=ufSimples.filter(i=>i<idxCampo).sort((a,b)=>b-a)[0];
    return preferirDireita ? (direita ?? esquerda ?? -1) : (esquerda ?? direita ?? -1);
  };
  if(idxUfOrig<0) idxUfOrig=escolherUfProxima(idxOrig,true);
  if(idxUfDest<0) idxUfDest=escolherUfProxima(idxDest,true);

  return matrix.slice(header+1).map(row=>{
    const obs=String((row||[])[idxObs]||'').trim();
    if(!obs) return null;
    const origemBruta=idxUfOrig>=0?(row[idxUfOrig]||''):(idxOrig>=0?(row[idxOrig]||''):'');
    const destinoBruto=idxUfDest>=0?(row[idxUfDest]||''):(idxDest>=0?(row[idxDest]||''):'');
    return {obs,ufOrigem:uf624Valor(origemBruta),ufDestino:uf624Valor(destinoBruto),origemBruta:String(origemBruta||''),destinoBruto:String(destinoBruto||'')};
  }).filter(Boolean);
}
function rota624Compativel(pc, reg){
  const o=norm(pc.ufRem||''), d=norm(pc.ufDest||'');
  // Trava de segurança: sem as duas UFs nos dois lados, não baixa automaticamente.
  if(!o || !d || !reg.ufOrigem || !reg.ufDestino) return false;
  return o===norm(reg.ufOrigem) && d===norm(reg.ufDestino);
}

async function processarImportacao624(file){
  if(!file) return;
  if(guardBusy('importar o 624')) return;

  setBusyOperation('Lendo 624... aguarde');

  try{await yield902();
    const buffer = await file.arrayBuffer();
    const wb = XLSX.read(new Uint8Array(buffer), {type:'array'});
    const registros624 = [];

    wb.SheetNames.forEach(name => {
      const ws = wb.Sheets[name];
      registros624.push(...extrairRegistros624(ws));
    });

    progress902(25,'Planilha 624 interpretada');await yield902();
    const registrosValidos = registros624.map(r => ({...r,obsNorm:norm(r.obs)})).filter(r => r.obsNorm);

    if(!registrosValidos.length){
      alert('Nenhuma observação foi encontrada no 624.');
      return;
    }

    const ativos = uniqueRowsById(state.rows);
    const finalizadosAntes = new Set((state.finalizados || []).map(r => r.id));
    const novosFinalizados = [];
    const idsParaFinalizar = new Set();
    const diagnostico624 = {ativos:ativos.length, referenciasInvalidas:0, semReferencia:0, rotaDivergente:0, ufAusente:0, encontrados:0};
    const exemplos624 = [];

    const wanted=new Set();for(const row of ativos){const ref=norm(row.referencia);const travel=ref.match(/\bTRAVEL\s*ID\s*[:#-]?\s*(\d{5,})\b/);if(travel)wanted.add(travel[1]);else if(/^\d+$/.test(ref))wanted.add(ref);}
    const numericIndex=new Map();let indexed=0;
    for(const reg of registrosValidos){for(const token of new Set(reg.obsNorm.match(/\d+/g)||[])){if(!wanted.has(token))continue;if(!numericIndex.has(token))numericIndex.set(token,[]);numericIndex.get(token).push(reg);}if(++indexed%2000===0){progress902(25+30*indexed/registrosValidos.length,'Indexando observações 624 · '+indexed.toLocaleString('pt-BR')+' / '+registrosValidos.length.toLocaleString('pt-BR'));await yield902();}}
    let checked=0;
    for(const row of ativos){
      if(++checked%25===0||checked===1){progress902(55+35*checked/Math.max(1,ativos.length),'Cruzando PCs e observações · '+checked+' / '+ativos.length);await yield902();}
      const referenciaOriginal = String(row.referencia || '').trim();
      if(!referencia902Valida624(referenciaOriginal)){
        diagnostico624.referenciasInvalidas++;
        continue;
      }

      const referenciaNormalizada = norm(referenciaOriginal);
      const travel=referenciaNormalizada.match(/\bTRAVEL\s*ID\s*[:#-]?\s*(\d{5,})\b/);
      const numericKey=travel?travel[1]:/^\d+$/.test(referenciaNormalizada)?referenciaNormalizada:null;
      const candidatos = numericKey!==null?(numericIndex.get(numericKey)||[]):registrosValidos.filter(reg => reg.obsNorm.includes(referenciaNormalizada));
      if(!candidatos.length){
        diagnostico624.semReferencia++;
        continue;
      }
      const compativel = candidatos.find(reg => rota624Compativel(row, reg));
      if(compativel){
        idsParaFinalizar.add(row.id);
        diagnostico624.encontrados++;
      }else{
        const semUf = candidatos.some(reg => !reg.ufOrigem || !reg.ufDestino) || !row.ufRem || !row.ufDest;
        diagnostico624[semUf?'ufAusente':'rotaDivergente']++;
        if(exemplos624.length<8) exemplos624.push({
          pc:row.pv||row.id,referencia:referenciaOriginal,
          rota902:`${row.ufRem||'?'} → ${row.ufDest||'?'}`,
          rota624:candidatos.slice(0,2).map(reg=>`${reg.ufOrigem||'?'} → ${reg.ufDestino||'?'}`).join(' / ')
        });
      }
    }
    progress902(92,'Conferência do 624 concluída');await yield902();
    const resumoDiagnostico624 = `Diagnóstico 624 (sem alterar registros rejeitados):\n`+
      `Linhas 624 com observação: ${registrosValidos.length}\nPCs ativas: ${diagnostico624.ativos}\n`+
      `Referência inválida no 902: ${diagnostico624.referenciasInvalidas}\n`+
      `Referência não encontrada no 624: ${diagnostico624.semReferencia}\n`+
      `Referência encontrada, mas UF ausente: ${diagnostico624.ufAusente}\n`+
      `Referência encontrada, mas rota divergente: ${diagnostico624.rotaDivergente}\n`+
      `Vínculos seguros: ${diagnostico624.encontrados}`+
      (exemplos624.length?'\n\nExemplos de divergências:\n'+exemplos624.map(x=>`${x.pc} | ${x.referencia} | 902 ${x.rota902} | 624 ${x.rota624}`).join('\n'):'');
    console.info('Diagnóstico da importação 624',diagnostico624,exemplos624);

    if(!idsParaFinalizar.size){
      alert(resumoDiagnostico624+'\n\nNenhuma programação foi finalizada.');
      return;
    }
    if(!confirm(resumoDiagnostico624+'\n\nConfirmar a finalização somente dos vínculos seguros?')) return;

    const remainingRows = [];
    state.rows.forEach(row => {
      if(idsParaFinalizar.has(row.id)){
        row.status = 'Finalizado';
        row.finalizadoEm = row.finalizadoEm || new Date().toISOString();
        row.origemFinalizacao = '624_REFERENCIA_OBSERVACAO';
        if(!finalizadosAntes.has(row.id)) novosFinalizados.push(row);
      }else{
        remainingRows.push(row);
      }
    });

    state.rows = uniqueRowsById(remainingRows);
    state.finalizados = uniqueRowsById([...novosFinalizados, ...(state.finalizados || [])]);

    reclassify();
    await saveLocal();
    for(const row of novosFinalizados){
      await registrarAuditoriaFinalizacao(row, '624_REFERENCIA_OBSERVACAO', `Referência + rota confirmadas no 624: ${row.referencia||''} | ${row.ufRem||'-'} → ${row.ufDest||'-'}`);
    }
    renderAll(true);

    setStatusText(`624: ${idsParaFinalizar.size} programação(ões) finalizada(s)`);

    if(state.supabase){
      setBusyOperation('');
      await syncToSupabase(true);
    }

    alert(`${idsParaFinalizar.size} programação(ões) finalizada(s) pelo relatório 624.`);
  }catch(err){
    console.error(err);
    alert(err.message || 'Erro ao importar o 624.');
  }finally{
    setBusyOperation('');
  }
}


fileExcel.addEventListener('change', async e => {
  if(guardBusy('importar o Excel')){ e.target.value=''; return; }
  const file = e.target.files[0];
  e.target.value = '';
  if(!file) return;

  setBusyOperation('Importando 902: lendo arquivo...');
  setStatusText(`Importação 902: lendo ${file.name}...`);

  try{
    await new Promise(resolve => requestAnimationFrame(resolve));
    const buffer = await file.arrayBuffer();

    setBusyOperation('Importando 902: abrindo planilha...');
    setStatusText('Importação 902: interpretando o Excel...');
    await new Promise(resolve => requestAnimationFrame(resolve));

    const wb = XLSX.read(new Uint8Array(buffer), {type:'array'});
    const ws = wb.Sheets[wb.SheetNames[0]];
    if(!ws) throw new Error('A planilha não possui uma aba válida.');

    const matrix = XLSX.utils.sheet_to_json(ws, {header:1, raw:false, defval:''});
    const resultado = await parseExcelRows(matrix);

    const meta={em:new Date().toISOString(),arquivo:file.name,data_recomendada:dataRecomendadaPorAbertos902()||resultado.maiorDataImportada||'',novos:resultado.novos,atualizados:resultado.atualizados,sem_alteracao:resultado.semAlteracao,bloqueadas:resultado.bloqueadas};
    await salvarMetaImportacaoExcel(meta);
    const resumo=`${resultado.novos} novo(s) • ${resultado.atualizados} atualizado(s) • ${resultado.semAlteracao} sem alteração • ${resultado.bloqueadas} ignorado(s) por mês encerrado`;
    setStatusText(`Importação 902 concluída: ${resumo}`);
    alert(`Importação concluída.\n\n${resultado.novos} novo(s)\n${resultado.atualizados} atualizado(s)\n${resultado.semAlteracao} sem alteração\n${resultado.bloqueadas} ignorado(s) por competência encerrada${dataRecomendadaPorAbertos902()?`\n\nPróximo relatório: gerar desde ${brDateFromIsoDay(dataRecomendadaPorAbertos902())}, pois esta é a programação aberta mais antiga.`:''}`);
  }catch(err){
    console.error('Erro na importação do 902:', err);
    setStatusText('Importação 902: erro ao processar arquivo');
    alert(err.message || 'Erro ao importar o Excel 902.');
  }finally{
    setBusyOperation('');
  }
});

if(typeof file624 !== 'undefined' && file624){
  file624.addEventListener('change', async e => {
    const file = e.target.files[0];
    e.target.value = '';
    await processarImportacao624(file);
  });
}

window.alterarStatus = async function(id, value, fromFinalizados=false){
  id = decodeURIComponent(id);

  try{
    if(fromFinalizados){
      const idx = state.finalizados.findIndex(x => x.id === id);
      if(idx < 0) return;
      const row = state.finalizados[idx];
      row.status = value;
reclassify();

      if(value !== 'Finalizado'){
        row.finalizadoEm = null;
        state.finalizados.splice(idx, 1);
        state.rows.unshift(row);
        reclassify();
      }

      renderAll(true);
      await autoSaveSingleRow(row, 'atualização de status');
      return;
    }

    const row = state.rows.find(x => x.id === id);
    if(!row) return;

    row.status = value;

    if(value === 'Finalizado'){
      const idx = state.rows.findIndex(x => x.id === id);
      row.finalizadoEm = new Date().toISOString();
      state.finalizados.unshift(row);
      state.rows.splice(idx, 1);
      if(state.tratativas?.[id]){
        delete state.tratativas[id];
        try{ await salvarTratativaSupabase(row, null); }catch(e){ console.warn('Não foi possível limpar tratativa ao finalizar:', e); }
      }
      renderAll(true);
      await autoSaveSingleRow(row, 'finalização da PC');
      await registrarAuditoriaFinalizacao(row, 'MANUAL', 'Finalizado pelo botão/status do painel');
      return;
    }

    reclassify();
    renderAll(true);
    await autoSaveSingleRow(row, 'atualização de status');
  }catch(err){
    console.error(err);
    alert(err.message || 'Erro ao salvar alteração na Supabase.');
    await saveLocal();
    renderAll(true);
  }
};
window.marcarFaturar = id => alterarStatus(id, 'Faturar', false);
window.marcarFinalizado = id => alterarStatus(id, 'Finalizado', false);
window.reabrirRegistro = async function(id){
  id = decodeURIComponent(id);
  const idx = state.finalizados.findIndex(x => x.id === id);
  if(idx < 0) return;

  try{
    const row = state.finalizados[idx];
    row.status = 'Coleta';
    row.finalizadoEm = null;
    state.finalizados.splice(idx, 1);
    state.rows.unshift(row);
    reclassify();
    renderAll(true);
    await autoSaveSingleRow(row, 'reabertura da PC');
  }catch(err){
    console.error(err);
    alert(err.message || 'Erro ao reabrir PC na Supabase.');
    await saveLocal();
    renderAll(true);
  }
};
btnLimparFinalizados.onclick = async () => { const m=document.getElementById('mesExcluirFinalizados')?.value; if(!m){alert('Não há mês anterior com finalizados para excluir.');return;} await zerarCompetenciaSupabase(m); renderExcluirFinalizadosMes(); };

btnExport.onclick = () => {
  const blob = new Blob([JSON.stringify({rows: state.rows, finalizados: state.finalizados, config: state.config}, null, 2)], {type:'application/json'});
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = 'painel_902_base.json'; a.click(); URL.revokeObjectURL(a.href);
};
fileBase.addEventListener('change', e => {
  if(guardBusy('importar a base')){ e.target.value=''; return; }
  const file = e.target.files[0]; if(!file) return;
  const reader = new FileReader();
  reader.onload = ev => {
    try{
      const data = JSON.parse(ev.target.result);
      state.rows = data.rows || [];
      state.finalizados = data.finalizados || [];
      if(data.config){
        state.config = {
          aduanas: data.config.aduanas || state.config.aduanas,
          alerta: data.config.alerta || state.config.alerta,
          expo: data.config.expo || [],
          paga: data.config.paga || state.config.paga,
          fretes: data.config.fretes || state.config.fretes,
          checkpoints: (data.config.checkpoints || state.config.checkpoints || [{cliente:'MINERVA', cidade:'VARGINHA', ufOrigem:'EX', destinoBucket:'alertaInt'}]).map(c => ({cliente:(c.cliente||''), cidade:(c.cidade||''), ufOrigem:(c.ufOrigem || c.ufDestino || 'EX'), destinoBucket:(c.destinoBucket || 'alertaInt')}))
        };
      }
      if(!Array.isArray(state.config.expo)) state.config.expo = [];
      reclassify(); renderConfigEditors(); saveLocalDebounced(); renderAll(true);
    }catch(err){ alert('JSON inválido.'); }
  };
  reader.readAsText(file); e.target.value = '';
});

function mapRowToDb(row){
  return {id: row.id, pv: row.pv, ref: row.ref, filial: row.filial, data_pc: row.dataPC || null, cavalo: row.cavalo || null, posicao_atual: row.posicao || null, motorista: row.motorista || null, pagador: row.pagador || null, remetente: row.remetente || null, municipio_origem: row.cidadeOrigem || null, uf_origem: row.ufRem || null, destinatario: row.destinatario || null, municipio_destino: row.cidadeDestino || null, uf_destino: row.ufDest || null, talhao: row.talhao || null, referencia: row.referencia || null, status: row.status || 'Coleta', bucket_atual: row.bucket || 'ativo', foi_aduana: !!row.foiAduana, passou_checkpoint: !!row.passouCheckpoint, frete_padrao: Number(row.frete || 0), competencia_mes: row.competencia ? `${row.competencia}-01` : null};
}

async function autoSaveSingleRow(row, actionLabel='salvar a PC'){
  if(!state.supabase || !row?.id) return;
  if(busyOperation){
    throw new Error('Já existe uma operação em andamento.');
  }

  setBusyOperation('Salvando PC... aguarde');
  try{
    const payload = mapRowToDb(row);
    const { error } = await state.supabase.from('painel_902').upsert(payload, { onConflict: 'id' });
    if(error) throw error;
    if(row.status === 'Finalizado') await salvarNoHistoricoFinalizados(row);
    else await removerDoHistoricoFinalizados(row.id);
    await saveLocal();
    setStatusText(`Supabase: ${actionLabel} concluído`);
  } finally {
    setBusyOperation('');
  }
}
async function syncConfigsToSupabase(){
  state.config.aduanas = dedupeList(state.config.aduanas);
  state.config.alerta = dedupeList(state.config.alerta);
  state.config.expo = dedupeList(state.config.expo);
  state.config.paga = dedupeList(state.config.paga);
  state.config.fretes = dedupeFretes(state.config.fretes);
  state.config.checkpoints = dedupeCheckpoints(state.config.checkpoints);
  await state.supabase.from('config_aduanas').delete().neq('id',0);
  await state.supabase.from('config_clientes_alerta').delete().neq('id',0);
  await state.supabase.from('config_clientes_paga').delete().neq('id',0);
  await state.supabase.from('config_clientes_expo').delete().neq('id',0);
  // Cadastro legado descontinuado: não sincronizar.
  await state.supabase.from('config_checkpoint').delete().neq('id',0);

  if(state.config.aduanas.length) await state.supabase.from('config_aduanas').insert(state.config.aduanas.map(v => ({descricao:v, ativo:true})));
  if(state.config.alerta.length) await state.supabase.from('config_clientes_alerta').insert(state.config.alerta.map(v => ({cliente:v, ativo:true})));
  if(state.config.paga.length) await state.supabase.from('config_clientes_paga').insert(state.config.paga.map(v => ({cliente:v, ativo:true})));
  if(state.config.expo.length) await state.supabase.from('config_clientes_expo').insert(state.config.expo.map(v => ({cliente:v, ativo:true})));
  // Fretes Marvel/spot são a única origem operacional.
  if((state.config.checkpoints || []).length) await state.supabase.from('config_checkpoint').insert((state.config.checkpoints || []).map(v => ({cliente:v.cliente || null, cidade:v.cidade || null, uf_origem:v.ufOrigem || 'EX', destino_bucket:v.destinoBucket || 'alertaInt'})));
}
async function syncToSupabase(silent=false){
  if(!state.supabase){
    if(!silent) alert('Preencha a conexão no HTML primeiro.');
    return;
  }
  if(busyOperation){
    if(!silent) alert('Já existe uma operação em andamento. Aguarde terminar.');
    return;
  }

  setBusyOperation('Sincronizando... aguarde');
  try{
    setStatusText('Supabase: sincronizando espelho bruto...');progress902(5);await yield902();

  state.rows = uniqueRowsById(state.rows);
  state.finalizados = uniqueRowsById(state.finalizados);

  const mergedMap = new Map();
  state.rows.forEach(r => mergedMap.set(r.id, {...r, status: r.status || 'Coleta'}));
  state.finalizados.forEach(r => mergedMap.set(r.id, {...r, status: 'Finalizado', finalizadoEm: r.finalizadoEm || new Date().toISOString()}));

  // O histórico remoto prevalece inclusive se a aba local ainda contiver uma PC antiga.
  await carregarHistoricoFinalizadosSupabase();
  const finalizedKeys=new Set([...(state.remoteFinalizedIds||[]),...state.finalizados.map(r=>r.id)]);
  for(const [id,row] of mergedMap){
    if(finalizedKeys.has(id) && row.status!=='Finalizado')mergedMap.delete(id);
  }
  state.rows=state.rows.filter(r=>!finalizedKeys.has(r.id));
  const payload = uniqueDbPayloadById([...mergedMap.values()].filter(r => !state.competenciasZeradas.has(competenciaMes(r.dataPC))).map(mapRowToDb));

  let error = null;

  // v3.14 — painel_902 é o ESPELHO OPERACIONAL do estado atual do painel.
  // Primeiro grava/atualiza tudo que existe localmente. Depois remove SOMENTE do
  // espelho operacional os IDs antigos que já não existem no estado atual.
  // O histórico painel_902_finalizados continua preservado separadamente.
  if(!error && payload.length){
    for(let i = 0; i < payload.length; i += 500){
      const chunk = payload.slice(i, i + 500);
      const insRes = await state.supabase.from('painel_902').upsert(chunk, { onConflict: 'id' });
      error = insRes.error || error;
      if(error) break;progress902(15+35*Math.min(i+chunk.length,payload.length)/payload.length,'Sincronizando programações · '+Math.min(i+chunk.length,payload.length)+' / '+payload.length);
    }
  }

  if(!error){
    try{
      const remoteSnapshot = await fetchAllRows('painel_902', 'id', 'id', true, 1000);
      const currentIds = new Set(payload.map(x => String(x.id || '')).filter(Boolean));
      const staleIds = (remoteSnapshot || []).map(x => String(x.id || '')).filter(id => id && !currentIds.has(id));
      for(let i = 0; i < staleIds.length; i += 100){
        const chunk = staleIds.slice(i, i + 100);
        const delRes = await state.supabase.from('painel_902').delete().in('id', chunk);
        error = delRes.error || error;
        if(error) break;
      }
    }catch(cleanErr){
      error = cleanErr;
    }
  }

  if(!error){
    progress902(58,'Sincronizando histórico de finalizados...');
    const finalPayload = uniqueDbPayloadById(uniqueRowsById(state.finalizados).filter(r => !state.competenciasZeradas.has(competenciaMes(r.dataPC))).map(r => ({...mapRowToDb({...r, status:'Finalizado'}), finalizado_em: r.finalizadoEm || new Date().toISOString()})));
    if(finalPayload.length){
      for(let i = 0; i < finalPayload.length; i += 500){
        const chunk = finalPayload.slice(i, i + 500);
        const histRes = await state.supabase.from('painel_902_finalizados').upsert(chunk, { onConflict:'id' });
        error = histRes.error || error;
        if(error) break;progress902(58+22*Math.min(i+chunk.length,finalPayload.length)/finalPayload.length);
      }
    }
  }

  if(!error){
    progress902(82,'Sincronizando configurações...');await syncConfigsToSupabase();
  }

  if(error){
    setStatusText('Supabase: erro na sincronização');
    if(!silent) alert(error.message || 'Erro ao sincronizar.');
    throw error;
  }

  // v3.16 — VALIDAÇÃO DE INTEGRIDADE DO ESPELHO
  // Nunca declarar a sincronização concluída sem reler o banco e comprovar
  // que todos os IDs enviados ao painel_902 realmente estão presentes.
  progress902(90,'Validando integridade no Supabase...');
  const verifyRows = await fetchAllRows('painel_902', 'id,status', 'id', true, 1000);
  const expectedIds = new Set(payload.map(x => String(x.id || '')).filter(Boolean));
  const remoteIds = new Set((verifyRows || []).map(x => String(x.id || '')).filter(Boolean));
  const missingIds = [...expectedIds].filter(id => !remoteIds.has(id));
  const unexpectedIds = [...remoteIds].filter(id => !expectedIds.has(id));

  // O histórico também precisa conter todos os finalizados locais.
  const expectedFinalIds = new Set(
    uniqueRowsById(state.finalizados)
      .filter(r => !state.competenciasZeradas.has(competenciaMes(r.dataPC)))
      .map(r => String(r.id || ''))
      .filter(Boolean)
  );
  const verifyFinal = await fetchAllRows('painel_902_finalizados', 'id', 'id', true, 1000);
  const remoteFinalIds = new Set((verifyFinal || []).map(x => String(x.id || '')).filter(Boolean));
  const missingFinalIds = [...expectedFinalIds].filter(id => !remoteFinalIds.has(id));

  if(missingIds.length || unexpectedIds.length || missingFinalIds.length){
    const msg = [
      'Sincronização NÃO validada.',
      missingIds.length ? `${missingIds.length} registro(s) do espelho não gravados` : '',
      unexpectedIds.length ? `${unexpectedIds.length} registro(s) inesperados no espelho` : '',
      missingFinalIds.length ? `${missingFinalIds.length} finalizado(s) ausentes do histórico` : ''
    ].filter(Boolean).join(' ');
    console.error('[902] Falha de integridade Supabase', {
      expected: expectedIds.size,
      remote: remoteIds.size,
      missingIds,
      unexpectedIds,
      expectedFinal: expectedFinalIds.size,
      remoteFinal: remoteFinalIds.size,
      missingFinalIds
    });
    setStatusText(`Supabase: ERRO DE INTEGRIDADE • local ${expectedIds.size} / banco ${remoteIds.size}`);
    if(!silent) alert(msg + '\n\nA base local foi preservada. O painel não considerará esta sincronização concluída.');
    throw new Error(msg);
  }

  await saveLocal();
  progress902(98,'Finalizando sincronização...');await markLastUpdate('Sincronização Supabase validada');
  setStatusText(`Supabase: espelho VALIDADO (${remoteIds.size} registros / ${remoteFinalIds.size} no histórico)`);
  if(!silent) alert(`Sincronização validada: ${remoteIds.size} registros conferidos no Supabase.`);
  } finally {
    setBusyOperation('');
  }
}
async function carregarDaSupabase(silent=false){
  if(!state.supabase){
    if(!silent) alert('Preencha a conexão no HTML primeiro.');
    return;
  }
  if(busyOperation){
    if(!silent) alert('Já existe uma operação em andamento. Aguarde terminar.');
    return;
  }

  setBusyOperation('Carregando... aguarde');
  try{
    setStatusText('Supabase: carregando espelho...');progress902(5);await yield902();

  let allRowsRaw = [];
  try{
    allRowsRaw = await fetchAllRows('painel_902', '*', 'data_pc', true, 1000);
  }catch(err){
    setStatusText('Supabase: erro ao carregar');
    if(!silent) alert(err.message || 'Erro ao carregar.');
    return;
  }

  progress902(45,'Organizando programações recebidas...');await yield902();
  const allRows = allRowsRaw.map(d => ({
    id: d.id,
    pv: d.pv || '',
    ref: d.ref || '',
    filial: d.filial || '',
    dataPC: d.data_pc || '',
    cavalo: d.cavalo || '',
    posicao: d.posicao_atual || '',
    motorista: d.motorista || '',
    pagador: d.pagador || '',
    remetente: d.remetente || '',
    cidadeOrigem: d.municipio_origem || '',
    ufRem: d.uf_origem || '',
    destinatario: d.destinatario || '',
    cidadeDestino: d.municipio_destino || '',
    ufDest: d.uf_destino || '',
    talhao: d.talhao || '',
    referencia: d.referencia || '',
    frete: Number(d.frete_padrao || 0),
    status: d.status || 'Coleta',
    foiAduana: !!d.foi_aduana,
    passouCheckpoint: !!d.passou_checkpoint,
    finalizadoEm: d.finalizado_em || null
  }));

  state.finalizados = uniqueRowsById(allRows.filter(r => r.status === 'Finalizado'));
  state.rows = uniqueRowsById(allRows.filter(r => r.status !== 'Finalizado'));
  await carregarHistoricoFinalizadosSupabase();
  const finalizedRemote=new Set(state.remoteFinalizedIds||[]);
  state.rows=state.rows.filter(r=>!finalizedRemote.has(r.id));
  // Histórico é a fonte de verdade; a linha espelhada não deve reaparecer como ativa.
  state.finalizados=uniqueRowsById(state.finalizados);

  progress902(65,'Carregando configurações e regras...');
  const [cfgA,cfgB,cfgC,cfgE,cfgF]=await Promise.all([
    state.supabase.from('config_aduanas').select('descricao').eq('ativo',true),
    state.supabase.from('config_clientes_alerta').select('cliente').eq('ativo',true),
    state.supabase.from('config_clientes_paga').select('cliente').eq('ativo',true),
    state.supabase.from('config_clientes_expo').select('cliente').eq('ativo',true),
    state.supabase.from('config_checkpoint').select('*')]);
  const cfgD={data:[],error:null};

  if(!cfgA.error && cfgA.data) state.config.aduanas = cfgA.data.map(x => x.descricao);
  if(!cfgB.error && cfgB.data) state.config.alerta = cfgB.data.map(x => x.cliente);
  if(!cfgC.error && cfgC.data) state.config.paga = cfgC.data.map(x => x.cliente);
  if(!cfgD.error && cfgD.data) state.config.fretes = cfgD.data.map(x => ({
    pagador: x.pagador || '',
    remetente: x.remetente || '',
    ufOrigem: x.uf_origem || '',
    ufDestino: x.uf_destino || '',
    frete: x.frete || 0
  }));
  if(!cfgE.error && cfgE.data) state.config.expo = cfgE.data.map(x => x.cliente);
  if(!cfgF.error && cfgF.data) state.config.checkpoints = cfgF.data.map(x => ({
    cliente: x.cliente || '',
    cidade: x.cidade || '',
    ufOrigem: x.uf_origem || 'EX',
    destinoBucket: x.destino_bucket || 'alertaInt'
  }));
  state.config.aduanas = dedupeList(state.config.aduanas);
  state.config.alerta = dedupeList(state.config.alerta);
  state.config.expo = dedupeList(state.config.expo);
  state.config.paga = dedupeList(state.config.paga);
  state.config.fretes = dedupeFretes(state.config.fretes);
  state.config.checkpoints = dedupeCheckpoints(state.config.checkpoints);

  // Atualiza o estado operacional do checkpoint imediatamente antes da
  // classificação. Isso elimina divergência entre a versão isolada e a integrada
  // causada por estado local antigo ou por polling ainda não executado.
  progress902(80,'Carregando tratativas e checkpoints...');await carregarTratativasSupabase();
  renderConfigEditors();
  progress902(90,'Classificando programações...');await yield902();reclassify();
  await saveLocal();progress902(98,'Atualizando painel...');
  renderAll(true);
  setStatusText(`Supabase: espelho carregado (${state.rows.length} ativos / ${state.finalizados.length} finalizados)`);
  } finally {
    setBusyOperation('');
  }
}
btnSyncSupabase.onclick = () => { if(guardBusy('sincronizar')) return; syncToSupabase(); };
btnCarregarSupabase.onclick = () => { if(guardBusy('carregar')) return; carregarDaSupabase(); };

async function initApp(){
  /* v3.15 — INICIALIZAÇÃO DETERMINÍSTICA
     O navegador não participa mais da classificação quando há Supabase.
     Primeiro inicializamos a conexão e carregamos o espelho remoto completo;
     carregarDaSupabase() já traz configurações/tratativas, reclassifica uma única
     vez e só então grava o espelho local como contingência.
     O IndexedDB é usado apenas se o Supabase estiver indisponível/não configurado. */
  initSupabase();
  renderLastUpdate();
  await carregarUltimaAtualizacaoSupabase();

  if(state.supabase){
    await carregarDaSupabase(true);
    iniciarAtualizacaoAutomaticaTratativas();
    // Não recarregar o espelho automaticamente: importações e tratativas locais
    // precisam permanecer intactas até o usuário solicitar Carregar/Sincronizar.
    setStatusText('Supabase: carregado • fonte única • releitura manual do espelho');
  } else {
    await loadLocal();
    renderConfigEditors();
    reclassify();
    renderAll(true);
    setStatusText('Supabase indisponível • modo contingência/cache local');
  }
}
initApp();



/* =========================================================
   PATCH v56.3 - ACL estável do perfil consulta no Painel 902
   Sem MutationObserver para evitar travamento por loop.
   ========================================================= */
(function aplicarAclEstavel902(){
  const params = new URLSearchParams(window.location.search);
  const perfilAcl = String(params.get('perfil') || '').trim().toLowerCase();
  const proibidas = new Set();
  if(perfilAcl === 'consulta' || params.get('bloquearConfig') === 'true') proibidas.add('config');
  if(perfilAcl === 'consulta' || params.get('bloquearFinalizados') === 'true') proibidas.add('finalizados');
  if(!proibidas.size) return;

  const seletores = [];
  proibidas.forEach(tab => {
    seletores.push(`[data-tab="${tab}"]`, `[data-open="${tab}"]`, `#tab-${tab}`);
  });
  const style = document.createElement('style');
  style.id = 'acl-consulta-902';
  style.textContent = seletores.join(',') + '{display:none !important;}';
  document.head.appendChild(style);

  const proibida = tab => proibidas.has(String(tab || '').trim().toLowerCase());
  function garantirAbaPermitida(){
    const visivel = [...document.querySelectorAll('.tab')].find(el => !el.classList.contains('hidden'));
    const atual = String(visivel?.id || '').replace(/^tab-/, '').toLowerCase();
    if(!visivel || proibida(atual)){
      const destino = document.getElementById('tab-ativo') ? 'ativo' : 'aduana';
      originalOpenTab(destino);
    }
  }

  const originalOpenTab = window.openTab || (typeof openTab === 'function' ? openTab : null);
  if(typeof originalOpenTab === 'function'){
    const seguro = function(tab){
      if(proibida(tab)){
        garantirAbaPermitida();
        return false;
      }
      return originalOpenTab.apply(this, arguments);
    };
    window.openTab = seguro;
    try{ openTab = seguro; }catch(_e){}
  }

  document.addEventListener('click', function(e){
    const alvo = e.target.closest('[data-tab], [data-open]');
    if(!alvo) return;
    const tab = alvo.dataset.tab || alvo.dataset.open;
    if(!proibida(tab)) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    garantirAbaPermitida();
  }, true);

  if(document.readyState === 'loading'){
    document.addEventListener('DOMContentLoaded', garantirAbaPermitida, {once:true});
  }else{
    garantirAbaPermitida();
  }
})();

/* =========================================================
   CENTRAL DE CONFIGURAÇÕES v2 - navegação segura por cards
   Não remove, move ou recria campos existentes. Apenas oculta/exibe.
   ========================================================= */
(function(){
  const META = [
    {key:'mensal', title:'Controle mensal', icon:'📅', desc:'Competências, exportação e limpeza mensal.', heading:'Controle mensal'},
    {key:'fretes', title:'Fretes Marvel', icon:'💰', desc:'Sincronização Marvel, pendências, spots e histórico.', heading:'Fretes Marvel — Sincronização'},
    {key:'paga', title:'Clientes com regra de aduana', icon:'🏭', desc:'Clientes que seguem regras específicas de aduana.', heading:'Clientes com regra de aduana'},
    {key:'aduanas', title:'Aduanas monitoradas', icon:'📍', desc:'Pontos de aduana usados na classificação operacional.', heading:'Aduanas monitoradas'},
    {key:'alerta', title:'Clientes alerta nacional', icon:'⚠️', desc:'Clientes acompanhados pelas regras de alerta nacional.', heading:'Clientes alerta nacional'},
    {key:'expo', title:'Clientes exportação EX', icon:'🌎', desc:'Clientes cadastrados para regras de exportação.', heading:'Clientes exportação EX'},
    {key:'checkpoints', title:'Checkpoints especiais', icon:'🎯', desc:'Exceções específicas por cliente, cidade e origem.', heading:'Checkpoints especiais'}
  ];

  let sections = {};
  let activeKey = null;

  function countText(key){
    try{
      if(key==='fretes') return 'Sincronização e pendências';
      if(key==='paga') return `${(state.config.paga||[]).length} clientes cadastrados`;
      if(key==='aduanas') return `${(state.config.aduanas||[]).length} aduanas cadastradas`;
      if(key==='alerta') return `${(state.config.alerta||[]).length} clientes cadastrados`;
      if(key==='expo') return `${(state.config.expo||[]).length} clientes cadastrados`;
      if(key==='checkpoints') return `${(state.config.checkpoints||[]).length} regras cadastradas`;
      if(key==='mensal'){
        const n=document.querySelectorAll('#mesesBox .monthCard').length;
        return n ? `${n} competências disponíveis` : 'Gerenciar competências';
      }
    }catch(_e){}
    return 'Gerenciar';
  }

  function updateCounts(){
    document.querySelectorAll('#configHubSafe [data-config-count]').forEach(el=>{
      el.textContent = countText(el.dataset.configCount);
    });
  }
  window.updateConfigHubCounts = updateCounts;

  function filterActive(term){
    const section = sections[activeKey];
    if(!section) return;
    const q = norm(term||'');
    section.querySelectorAll('.cfgItem,.cfgItem5,.checkpointTag,.monthCard').forEach(el=>{
      el.style.display = !q || norm(el.textContent).includes(q) ? '' : 'none';
    });
  }

  function showHub(){
    const tab=document.getElementById('tab-config');
    const hub=document.getElementById('configHubSafe');
    const header=document.getElementById('configManagerHeaderSafe');
    const grid=tab && tab.querySelector(':scope > .grid2');
    const summary=tab && tab.querySelector(':scope > .summaryLine');
    activeKey=null;
    Object.values(sections).forEach(sec=>{ sec.style.display=''; });
    if(hub) hub.style.display='';
    if(header) header.style.display='none';
    if(grid) grid.style.display='none';
    if(summary) summary.style.display='none';
    updateCounts();
    window.scrollTo({top:0,behavior:'smooth'});
  }

  function openManager(key){
    const tab=document.getElementById('tab-config');
    const hub=document.getElementById('configHubSafe');
    const header=document.getElementById('configManagerHeaderSafe');
    const grid=tab && tab.querySelector(':scope > .grid2');
    const summary=tab && tab.querySelector(':scope > .summaryLine');
    const meta=META.find(x=>x.key===key);
    if(!tab || !grid || !meta || !sections[key]) return;
    activeKey=key;
    Object.entries(sections).forEach(([k,sec])=>{ sec.style.display = k===key ? '' : 'none'; });
    // Oculta a coluna que ficou sem conteúdo para o cadastro ocupar a largura útil.
    grid.querySelectorAll(':scope > .cfgStack').forEach(stack=>{
      const visible=[...stack.children].some(ch=>ch.style.display!=='none');
      stack.style.display = visible ? '' : 'none';
    });
    grid.classList.add('configSingleView');
    grid.style.display='grid';
    if(hub) hub.style.display='none';
    if(header){
      header.style.display='flex';
      const title=header.querySelector('#configManagerTitleSafe');
      const desc=header.querySelector('#configManagerDescSafe');
      const search=header.querySelector('#configManagerSearchSafe');
      if(title) title.textContent=`${meta.icon} ${meta.title}`;
      if(desc) desc.textContent=meta.desc;
      if(search){ search.value=''; search.style.display = key==='mensal' ? 'none' : ''; }
    }
    if(summary) summary.style.display='flex';
    filterActive('');
    window.scrollTo({top:0,behavior:'smooth'});
  }

  function init(){
    const tab=document.getElementById('tab-config');
    if(!tab || document.getElementById('configHubSafe')) return;
    const grid=tab.querySelector(':scope > .grid2');
    if(!grid) return;

    META.forEach(meta=>{
      const h=[...tab.querySelectorAll('h3.sectionTitle')].find(x=>norm(x.textContent)===norm(meta.heading));
      if(h && h.parentElement){
        sections[meta.key]=h.parentElement;
        h.parentElement.dataset.configSection=meta.key;
      }
    });

    const hub=document.createElement('div');
    hub.id='configHubSafe';
    hub.className='configHubSafe';
    hub.innerHTML='<div class="configHubIntro"><div><h3>Central de configurações</h3><p>Escolha uma categoria para consultar ou alterar os cadastros do Painel 902.</p></div><div class="small">Cadastros organizados por categoria</div></div><div class="configHubGrid" id="configHubGridSafe"></div>';
    const cards=hub.querySelector('#configHubGridSafe');
    META.forEach(meta=>{
      if(!sections[meta.key]) return;
      const card=document.createElement('button');
      card.type='button';
      card.className='configHubCard';
      card.innerHTML=`<div class="configHubCardTop"><div class="configHubIcon">${meta.icon}</div><div class="configHubArrow">›</div></div><div class="configHubTitle">${meta.title}</div><div class="configHubDesc">${meta.desc}</div><div class="configHubCount" data-config-count="${meta.key}"></div>`;
      card.addEventListener('click',()=>openManager(meta.key));
      cards.appendChild(card);
    });

    const header=document.createElement('div');
    header.id='configManagerHeaderSafe';
    header.className='configManagerHeader';
    header.style.display='none';
    header.innerHTML='<button type="button" id="configBackBtnSafe" class="configBackBtn">← Configurações</button><div class="configManagerHeading"><h3 id="configManagerTitleSafe">Configuração</h3><p id="configManagerDescSafe"></p></div><div class="configManagerSearch"><input id="configManagerSearchSafe" placeholder="Buscar neste cadastro..." /></div>';

    tab.insertBefore(header, grid);
    tab.insertBefore(hub, header);
    header.querySelector('#configBackBtnSafe').addEventListener('click', showHub);
    header.querySelector('#configManagerSearchSafe').addEventListener('input',e=>filterActive(e.target.value));
    showHub();
  }

  if(document.readyState==='loading') document.addEventListener('DOMContentLoaded',init,{once:true});
  else init();
})();


// Comando de teste: a extensão futura responderá com requestId idêntico.
// Sem resposta, mostrar falha explícita em vez de afirmar que a auditoria foi executada.
(function(){
  function initMarvelTest(){
    const button=document.getElementById('marvelTestRun');
    const status=document.getElementById('marvelTestStatus');
    if(!button||!status)return;
    // Dois modos explícitos de auditoria; ambos são somente leitura.
    const bar=button.parentElement;
    const allButton=document.createElement('button');
    allButton.type='button';allButton.textContent='Reprocessar todos';
    allButton.style.marginLeft='8px';
    button.textContent='Processar sem tarifa';
    button.after(allButton);
    const directButton=document.createElement('button');
    directButton.type='button';directButton.textContent='Testar API Direta';
    directButton.style.marginLeft='8px';
    allButton.after(directButton);directButton.hidden=true;
    directButton.addEventListener('click',async()=>{
      directButton.disabled=true;
      status.textContent='Testando acesso direto à rede Marvel (somente leitura, sem token)...';
      const url=new URL('http://192.168.1.217:8008/api/shipping/tables/fees/items/');
      url.search=new URLSearchParams({'fee__table__description__icontains':'MATEUS','fee__origin_description__icontains':'RAFAELA','fee__destination_description__icontains':'SAO LUIS',status:'active',limit:'1',offset:'0'}).toString();
      const controller=new AbortController();
      const timeout=setTimeout(()=>controller.abort(),12000);
      try{
        const res=await fetch(url,{method:'GET',headers:{Accept:'application/json'},credentials:'omit',cache:'no-store',signal:controller.signal});
        if(res.status===401||res.status===403){status.textContent='API direta alcançável (HTTP '+res.status+'). Falta autenticação autorizada; nenhuma gravação realizada.';return;}
        if(!res.ok){status.textContent='API direta respondeu HTTP '+res.status+'. Nenhuma gravação realizada.';return;}
        const data=await res.json();
        status.textContent=Array.isArray(data.results)?'API direta acessível. Retornou '+data.results.length+' registro(s) de teste, sem autenticação explícita. Nenhuma gravação realizada.':'API respondeu, mas o formato não corresponde à lista de tarifas.';
      }catch(e){status.textContent='API direta não acessível pelo painel: '+(e.name==='AbortError'?'tempo limite':'possível bloqueio de rede, CORS, HTTP ou permissão de rede local')+'. Consulte o console do navegador (F12). Nenhuma gravação realizada.';}
      finally{clearTimeout(timeout);directButton.disabled=false;}
    });

    // Busca geral e processamento isolado por cliente, sem refazer as demais tabelas.
    const toolsBar=document.createElement('div');
    toolsBar.style.cssText='display:flex;flex-wrap:wrap;gap:8px;margin:12px 0;align-items:center;';
    const filterInput=document.createElement('input');
    filterInput.placeholder='Filtrar clientes, rotas, PCs ou tabelas...';
    filterInput.setAttribute('aria-label','Filtro geral Fretes Marvel');
    filterInput.style.cssText='flex:2;min-width:220px;padding:10px;border-radius:8px;border:1px solid #46628a;background:#12254b;color:white;';
    const clientInput=document.createElement('input');
    clientInput.placeholder='Cliente ou tabela: GARDEN, PARKER...';
    clientInput.setAttribute('aria-label','Cliente para reprocessar');
    clientInput.style.cssText='flex:1;min-width:200px;padding:10px;border-radius:8px;border:1px solid #46628a;background:#12254b;color:white;';
    const clientButton=document.createElement('button');
    clientButton.type='button';clientButton.textContent='Reprocessar cliente';
    toolsBar.append(filterInput,clientInput,clientButton);
    bar.after(toolsBar);
    const normalizeFilter=v=>String(v||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]+/g,' ').trim();
    // Aceita uma letra trocada, ausente ou adicional em buscas de pelo menos 5 letras.
    const fuzzyWord=(word,query)=>{
      if(word.includes(query))return true;
      if(query.length<5)return false;
      for(let i=0;i<word.length;i++)if(word.slice(0,i)+word.slice(i+1)===query)return true;
      for(let i=0;i<query.length;i++)if(query.slice(0,i)+query.slice(i+1)===word)return true;
      if(word.length===query.length){
        let errors=0;for(let i=0;i<word.length;i++)if(word[i]!==query[i]&&++errors>1)return false;
        return errors===1;
      }
      return false;
    };
    const applyMarvelFilter=()=>{
      const needle=normalizeFilter(filterInput.value);
      const results=document.querySelectorAll('[data-marvel-view] > *');
      let visible=0;
      results.forEach(el=>{
        const content=normalizeFilter(el.textContent);
        const matches=!needle||content.includes(needle)||content.split(' ').some(word=>fuzzyWord(word,needle));
        el.style.display=matches?'':'none';
        if(matches)visible++;
      });
      const empty=document.getElementById('marvelFilterEmpty');
      if(empty)empty.hidden=!needle||visible>0;
    };
    filterInput.addEventListener('input',applyMarvelFilter);
    clientButton.addEventListener('click',()=>{
      const client=clientInput.value.trim();
      if(!client){clientInput.focus();return;}
      requestedMode='cliente:'+client;
      button.click();
    });
    let requestedMode='sem-tarifa';
    allButton.addEventListener('click',()=>{requestedMode='todos';button.click();});
    button.addEventListener('click',(clickEvent)=>{
      if(button.disabled)return;
      const restored=clickEvent?.detail?.restoreData||null;
      const requestId='marvel-test-'+Date.now()+'-'+Math.random().toString(36).slice(2);
      button.disabled=true;allButton.disabled=true;clientButton.disabled=true;
      status.textContent=restored?'Carregando pendências e histórico salvos no Supabase...':'Solicitação enviada à extensão local. Aguardando resposta...';
      const progress=document.createElement('div');
      progress.style.cssText='margin:12px 0;padding:12px;border:1px solid #326a91;background:#122945;border-radius:10px;color:#eef7ff;';
      const heading=document.createElement('div');heading.textContent='Conferência Marvel: preparando... 0%';heading.style.cssText='font-weight:700;margin-bottom:8px;';
      const track=document.createElement('div');track.style.cssText='height:13px;background:#33465d;border-radius:12px;overflow:hidden;';
      const fill=document.createElement('div');fill.style.cssText='height:100%;width:0%;background:#24a9aa;transition:width .25s;';
      const stage=document.createElement('small');stage.textContent='Aguardando a contagem das rotas.';stage.style.cssText='display:block;margin-top:8px;';
      track.appendChild(fill);progress.append(heading,track,stage);
      document.querySelectorAll('[data-marvel-progress]').forEach(el=>el.remove());
      progress.dataset.marvelProgress='1';
      if(!restored)status.after(progress);
      let completionWatchdog=null;
      let responseReceived=false;
      let cloudBusy=false;
      const cloudPoll=restored?null:setInterval(async()=>{
        if(responseReceived||cloudBusy)return;
        cloudBusy=true;
        try{
          const token=JSON.parse(localStorage.getItem('sb-rqwmhywgckuwhbidqves-auth-token')||'null')?.access_token;
          if(!token)return;
          const res=await fetch('https://amuhvmvgwigihgzougwz.supabase.co/functions/v1/marvel-frete-registros',{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+token,apikey:SUPABASE_ANON_KEY},body:JSON.stringify({action:'conference_read',requestId})});
          const data=await res.json();
          if(res.ok&&data.resultado?.requestId===requestId&&!responseReceived){
            window.postMessage({...data.resultado,source:'marvel-frete-ext',type:'marvel-frete-902-test-response-v1'},location.origin);
          }
        }catch(e){console.warn('Recuperação Marvel',e);}
        finally{cloudBusy=false;}
      },5000);
      function updateProgress(done,total,description){
        if(!Number.isFinite(total)||total<=0)return;
        const count=Math.max(0,Math.min(total,Number(done)||0));
        const pct=Math.floor(count/total*100);
        fill.style.width=pct+'%';
        heading.textContent='Conferência Marvel: '+pct+'% ('+count+' de '+total+' rotas)';
        stage.textContent=description||'Consultando rotas na Marvel...';
        // 100% indica fim da consulta, não confirma a entrega do resultado.
        // Evita manter a interface bloqueada por 15 minutos quando a extensão
        // concluiu as rotas mas não entregou a resposta final.
        if(count===total&&!completionWatchdog){
          stage.textContent='Consultas concluídas. Recuperando resposta final da extensão...';
          // Solicita à ponte a recuperação do resultado persistido pelo service worker.
          window.postMessage({source:'painel-902',type:'marvel-frete-902-recover-result-v1',requestId},location.origin);
          completionWatchdog=setTimeout(()=>{
            if(responseReceived)return;
            window.postMessage({source:'painel-902',type:'marvel-frete-902-recover-result-v1',requestId},location.origin);
            stage.textContent='Consultas concluídas; aguardando confirmação final por até 60 segundos...';
            completionWatchdog=setTimeout(()=>{
              if(responseReceived)return;
              finish('Consulta concluída, mas relatório não recebido. Tarifas podem ter sido gravadas. Clique em Carregar Supabase antes de repetir.');
            },60000);
          },45000);
        }
      }
      function receiveProgress(event){
        if(event.source!==window||event.origin!==location.origin)return;
        const d=event.data;
        if(d?.source!=='marvel-frete-ext'||d.type!=='marvel-frete-902-progress-v1'||d.requestId!==requestId||d.route)return;
        updateProgress(Number(d.done),Number(d.total),String(d.stage||''));
      }
      window.addEventListener('message',receiveProgress);
      const timer=setTimeout(()=>finish('A extensão não confirmou a conclusão em 15 minutos. Verifique o histórico na aba da extensão antes de repetir a consulta. Nenhuma gravação operacional foi iniciada pelo painel.'),900000);
      function finish(message){clearInterval(cloudPoll);clearTimeout(timer);clearTimeout(completionWatchdog);window.removeEventListener('message',receive);window.removeEventListener('message',receiveProgress);button.disabled=false;allButton.disabled=false;clientButton.disabled=false;status.textContent=message;progress.remove();}
      async function receive(event){
        if(event.source!==window||event.origin!==location.origin)return;
        const d=event.data;
        if(d?.source!=='marvel-frete-ext'||d?.type!=='marvel-frete-902-test-response-v1'||d?.requestId!==requestId)return;
        if(responseReceived)return;
        responseReceived=true;
        window.postMessage({source:'painel-902',type:'marvel-frete-902-result-ack-v1',requestId},location.origin);
        if(d.ok&&!restored&&Array.isArray(d.casos)){
          (async()=>{
            try{
              const token=JSON.parse(localStorage.getItem('sb-rqwmhywgckuwhbidqves-auth-token')||'null')?.access_token;
              if(!token)throw Error('Sessão ausente');
              const res=await fetch('https://amuhvmvgwigihgzougwz.supabase.co/functions/v1/marvel-frete-registros',{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+token,apikey:SUPABASE_ANON_KEY},body:JSON.stringify({action:'conference_save',requestId,resultado:d})});
              const data=await res.json();if(!res.ok||!data.ok)throw Error(data.error||'HTTP '+res.status);
            }catch(e){console.error('Marvel: relatório não gravado',e);}
          })();
        }
        const casesReceived=Array.isArray(d.casos)?d.casos.length:0;
        const reportedTotal=Number(d.total)||0;
        const emptyResponse=Boolean(d.ok)&&casesReceived===0&&reportedTotal===0&&!restored;
        if(d.ok&&!emptyResponse){fill.style.width='100%';heading.textContent='Resposta Marvel recebida';stage.textContent='Validando PCs e resultados, sem gravar fretes operacionais.';}
        finish(emptyResponse?'A extensão encerrou sem consultar nenhuma PC. Conferência NÃO realizada. Verifique se a extensão instalada reconhece este modo de teste.':d.ok?'Extensão respondeu com '+casesReceived+' caso(s). Validando pendências e tarifas...':'Falha na extensão: '+String(d.erro||'desconhecida'));
        const out=document.getElementById('marvelTestResults');
        if(out&&d.ok){
          const items=Array.isArray(d.casos)?[...d.casos]:[];
          const extensionOwnsSync=d.syncOwner==='extension';
          const extensionSummary=d.syncSummary;
          const fullConference=items.map(x=>({...x}));

          // Complementa a fila com PCs operacionais zeradas que a extensão não retornou.
          // A própria base é a fonte de verdade para detectar pendências faltantes.
          try{
            if(state.supabase){
              const {data:zeros,error:zeroError}=await state.supabase
                .from('painel_902')
                .select('id,pv,pagador,municipio_origem,uf_origem,municipio_destino,uf_destino,frete_padrao,bucket_atual,ref,referencia,cavalo')
                .in('bucket_atual',['ativo','agNota','aduana','alertaInt'])
                .eq('uf_origem','EX')
                .eq('frete_padrao',0)
                .limit(1000);
              if(zeroError)throw zeroError;
              const known=new Set(items.map(x=>String(x.id||x.pv||'')));
              for(const p of zeros||[]){
                const key=String(p.id||p.pv||'');
                if(!key||known.has(key))continue;
                known.add(key);
                items.push({id:p.id,pv:p.pv,pagador:p.pagador,origem:p.municipio_origem,
                  ufOrigem:p.uf_origem,destino:p.municipio_destino,ufDestino:p.uf_destino,
                  referencia:p.referencia||p.ref,cavalo:p.cavalo,estado:'Não encontrado'});
              }
            }
          }catch(e){console.warn('Marvel: não foi possível complementar PCs sem frete',e);}

          // Somente PCs presentes no espelho operacional ativo entram na fila.
          // Evita reprocessar pendências históricas de PCs já encerradas.
          const activeKeys=new Set();
          let activeVerified=false;
          try{
            for(let offset=0;;offset+=500){
              const active=await state.supabase.from('painel_902').select('id,pv').eq('uf_origem','EX').in('bucket_atual',['ativo','agNota','aduana','alertaInt']).is('finalizado_em',null).order('id').range(offset,offset+499);
              if(active.error)throw active.error;
              for(const p of active.data||[])if(p.id)activeKeys.add(String(p.id));
              if((active.data||[]).length<500)break;
            }
            activeVerified=true;
          }catch(e){console.warn('Marvel: não foi possível validar PCs ativas',e);}
          const isActivePc=x=>activeVerified?activeKeys.has(String(x.id||x.pc_id||'')):false;
          if(!activeVerified){status.textContent='Não foi possível validar as PCs vigentes. Nenhuma pendência foi alterada.';return;}
          for(let i=items.length-1;i>=0;i--)if(!isActivePc(items[i]))items.splice(i,1);
          let pending=items.filter(x=>['Não encontrado','Ambíguo','Tarifa sem ID'].includes(x.estado) || (['Cadastrar','Atualizar'].includes(x.estado) && !(Number(x.freteMarvel)>0)));
          let found=items.filter(x=>(['Cadastrar','Atualizar','USD — requer conversão'].includes(String(x.estado)) || (String(x.estado)==='Correto' && !x.gravadoSupabase)) && Number(x.freteMarvel)>0);
          const alreadyCorrect=items.filter(x=>['Correto','Já cadastrado','Sem alteração','Igual'].includes(String(x.estado)) && Number(x.freteMarvel)>0);
          let savedMarvelData=restored||{vinculos:[],tarifas:[],spots:[],spotsRotas:[]};
          try{
            const raw=localStorage.getItem('sb-rqwmhywgckuwhbidqves-auth-token');
            const token=JSON.parse(raw||'null')?.access_token;
            if(token){
              const response=await fetch('https://amuhvmvgwigihgzougwz.supabase.co/functions/v1/marvel-frete-registros',{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+token,apikey:SUPABASE_ANON_KEY},body:JSON.stringify({action:'list'})});
              if(response.ok){
                const saved=await response.json();
                savedMarvelData=saved;
                const ids=new Set([...pending,...found].map(x=>String(x.id||x.pv||'')));
                for(const p of saved.pendencias||[]){
                  if(ids.has(String(p.pc_id))||!isActivePc(p))continue;
                  pending.push({id:p.pc_id,pv:p.pc_id,pagador:p.pagador,origem:p.municipio_origem,ufOrigem:p.uf_origem,destino:p.municipio_destino,ufDestino:p.uf_destino,estado:p.estado||'Não encontrado',referencia:p.referencia,cavalo:p.cavalo});
                }
              }
            }
          }catch(e){console.warn('Marvel: fila persistida indisponível',e);}

          // Resolve PCs ja cobertas por tarifa fixa ou spot validado antes de criar pendencias.
          const normFrete=v=>String(v||'').normalize('NFD').replace(/\p{M}/gu,'').replace(/[^a-z0-9]/gi,'').toUpperCase();
          const routeMatches=(a,b)=>[a.pagador,a.origem||a.municipio_origem,a.ufOrigem||a.uf_origem,a.destino||a.municipio_destino,a.ufDestino||a.uf_destino].every((v,i)=>normFrete(v)===normFrete([b.pagador,b.municipio_origem,b.uf_origem,b.municipio_destino,b.uf_destino][i]));
          const spotMatches=(a,b)=>{const id=String(a.id||a.pv||'');const saved=String(b.pc_id||'');return saved===id||saved.endsWith('|'+String(a.pv||''))&&String(a.pv||'')!=='';};
          const resolvedMarvel=x=>(savedMarvelData.tarifas||[]).some(t=>t.ativo!==false&&Number(t.frete)>0&&routeMatches(x,t))||(savedMarvelData.spotsRotas||[]).some(t=>t.ativo!==false&&Number(t.frete)>0&&routeMatches(x,t));
          // Tarifa válida da API com valor já igual ao da PC também precisa ser registrada
          // na base por rota, caso ainda não exista; igualdade operacional não é persistência.
          for(const x of alreadyCorrect){
            if(String(x.estado)!=='Correto'||String(x.moeda||x.moedaMarvel||'').toUpperCase()!=='BRL')continue;
            if(!(Number(x.freteMarvel)>0)||!x.tabelaMarvel||resolvedMarvel(x))continue;
            if(!found.some(y=>routeMatches(y,{pagador:x.pagador,municipio_origem:x.origem,uf_origem:x.ufOrigem,municipio_destino:x.destino,uf_destino:x.ufDestino})))found.push(x);
          }
          // Não mostrar como pendência uma PC já resolvida na mesma resposta da extensão.
          // Uma tarifa gravada anteriormente também encerra a pendência visual da rota.
          const foundKeys=new Set(found.map(x=>String(x.id||x.pv||'')));
          pending=pending.filter(x=>!resolvedMarvel(x)&&!(savedMarvelData.spots||[]).some(t=>t.ativo!==false&&Number(t.frete)>0&&spotMatches(x,t))&&!foundKeys.has(String(x.id||x.pv||'')));
          out.replaceChildren();
          const summary=document.createElement('p');
          summary.textContent='Total conferido: '+Number(d.total||0)+' | Casos para revisão: '+pending.length+'. Nenhuma alteração operacional.';
          out.appendChild(summary);
          // Informações técnicas permanecem acessíveis no código, mas não ocupam a tela.
          summary.hidden=true;
          const emptyFilter=document.createElement('p');
          emptyFilter.id='marvelFilterEmpty';
          emptyFilter.textContent='Nenhum resultado corresponde ao filtro informado.';
          emptyFilter.hidden=true;emptyFilter.style.cssText='padding:12px;color:#b6c9e8;';
          if(!items.length && !restored){const hint=document.createElement('p');hint.textContent='A extensão respondeu sem os detalhes das PCs. Atualize para a versão que envia os casos ao painel.';out.appendChild(hint);return;}
          const shell=document.createElement('div');shell.style.cssText='display:flex;flex-wrap:wrap;gap:10px;margin:14px 0;';
          const tabs=[['pendentes','Sem tarifa / spot',pending.length],['encontrados','Resultados Marvel',found.length],['salvos','Tarifas cadastradas','carregando'],['spots','Spots','carregando']];
          const views={};
          const tabButtons={};
          const pcKey=x=>String(x.id||x.pv||'');
          function refreshCounts(){tabButtons.pendentes.textContent='Sem tarifa / spot ('+pending.length+')';tabButtons.encontrados.textContent='Resultados Marvel ('+(extensionOwnsSync?Number(extensionSummary?.rotas??fullConference.length):found.length)+')';summary.textContent=extensionOwnsSync?'Rotas conferidas: '+Number(extensionSummary?.rotas??fullConference.length)+' | Validadas: '+Number(extensionSummary?.validadas??0)+' | Sem confirmação: '+Number(extensionSummary?.semConfirmacao??0):'Total conferido: '+Number(d.total||0)+' | Casos para revisão: '+pending.length+' | Tarifas encontradas: '+found.length+'. Nenhuma alteração operacional.';}
          for(const [key,label,count] of tabs){
            const tab=document.createElement('button');tab.type='button';tab.textContent=label+' ('+count+')';
            tab.style.cssText='padding:12px 18px;border:1px solid #38517b;border-radius:10px;';
            shell.appendChild(tab);tabButtons[key]=tab;
            const view=document.createElement('div');view.dataset.marvelView=key;view.hidden=key!=='pendentes';
            views[key]=view;
            tab.addEventListener('click',()=>{Object.entries(views).forEach(([k,v])=>v.hidden=k!==key);});
          }
          out.appendChild(shell);
          const tabsBody=document.createElement('div');tabsBody.append(views.pendentes,views.encontrados,views.salvos,views.spots);out.appendChild(tabsBody);out.appendChild(emptyFilter);
          // Aplicar o filtro geral também aos resultados recebidos posteriormente.
          const filterObserver=new MutationObserver(applyMarvelFilter);
          filterObserver.observe(tabsBody,{childList:true,subtree:true});
          applyMarvelFilter();
          async function marvelApi(action,item){
            const raw=localStorage.getItem('sb-rqwmhywgckuwhbidqves-auth-token');
            let token='';
            try{token=JSON.parse(raw||'null')?.access_token||'';}catch(_){}
            if(!token)throw Error('Sessão do Menu Olive não encontrada. Acesse o painel pelo Menu Olive.');
            const res=await fetch('https://amuhvmvgwigihgzougwz.supabase.co/functions/v1/marvel-frete-registros',{method:'POST',headers:{'Content-Type':'application/json','Authorization':'Bearer '+token,'apikey':SUPABASE_ANON_KEY},body:JSON.stringify({action,item})});
            const data=await res.json();if(!res.ok||data.error)throw Error(data.error||'HTTP '+res.status);
            return data;
          }
          async function loadSaved(){
            try{
              const data=await marvelApi('list');
              savedMarvelData=data;
              const resolvedIds=new Set(pending.filter(x=>resolvedMarvel(x)||(data.spots||[]).some(t=>t.ativo!==false&&Number(t.frete)>0&&spotMatches(x,t))).map(pcKey));
              pending=pending.filter(x=>!resolvedIds.has(pcKey(x)));
              for(const el of views.pendentes.querySelectorAll('[data-pending-pc]'))if(resolvedIds.has(el.dataset.pendingPc))el.remove();
              for(const el of views.pendentes.querySelectorAll('[data-pending-group]'))if(!el.querySelector('[data-pending-pc]'))el.remove();
              refreshCounts();
              views.salvos.replaceChildren();views.spots.replaceChildren();
              const routes=data.spotsRotas||[];
              const entries=[...(data.tarifas||[]).map(x=>({kind:'Tarifa Marvel',...x}))];
              const routeLabel=x=>(x.municipio_origem||'Origem não identificada')+'/'+(x.uf_origem||'—')+' → '+(x.municipio_destino||'Destino não identificado')+'/'+(x.uf_destino||'—');
              for(const x of entries){
                const line=document.createElement('div');line.style.cssText='padding:10px;margin:6px 0;border:1px solid #38517b;border-radius:7px;';
                line.textContent=x.kind+' | '+x.pagador+' | '+routeLabel(x)+' | '+(x.nome_marvel||x.tabela_marvel||'')+' | '+Number(x.frete).toLocaleString('pt-BR',{style:'currency',currency:'BRL'})+(x.moeda_original==='USD'?' (original US$ '+Number(x.frete_original).toLocaleString('pt-BR',{minimumFractionDigits:2})+' × '+Number(x.cotacao_aplicada).toFixed(4)+'; PTAX '+(x.data_cotacao||'')+')':'');
                views.salvos.appendChild(line);
              }
              for(const x of routes){
                const line=document.createElement('div');line.style.cssText='padding:12px;margin:8px 0;border:1px solid #38517b;border-radius:9px;display:grid;grid-template-columns:minmax(240px,1fr) 145px 132px 100px 115px;align-items:center;column-gap:12px;row-gap:8px;';
                const label=document.createElement('span');label.textContent=x.pagador+' | '+routeLabel(x);
                const advInput=document.createElement('input');advInput.type='text';advInput.placeholder='ADV (%)';advInput.value=x.adv_percentual==null?'':Number(x.adv_percentual).toLocaleString('pt-BR',{minimumFractionDigits:2,maximumFractionDigits:5});advInput.setAttribute('aria-label','ADV manual da rota '+routeLabel(x));advInput.style.cssText='width:100px;padding:9px;background:#0e2043;color:white;border:1px solid #5679aa;border-radius:6px;';
                const saveAdv=document.createElement('button');saveAdv.type='button';saveAdv.textContent='Salvar ADV';saveAdv.style.cssText='padding:9px 12px;background:#17685b;color:white;border:1px solid #48a998;border-radius:7px;';
                const advMsg=document.createElement('small');
                saveAdv.addEventListener('click',async()=>{
                  const raw=advInput.value.trim().replace(',','.');const value=Number(raw);
                  if(!raw||!Number.isFinite(value)||value<0||value>100){advMsg.textContent='Informe um percentual de 0 a 100.';return;}
                  saveAdv.disabled=true;advMsg.textContent='Salvando...';
                  try{await marvelApi('spot_adv',{id:x.id,adv_percentual:value});advMsg.textContent='ADV salvo no Supabase.';marvelAdvLoadedAt=0;await refreshMarvelAdv();await loadSaved();}
                  catch(e){advMsg.textContent='Erro: '+e.message;}finally{saveAdv.disabled=false;}
                });
                const input=document.createElement('input');input.type='text';input.value=Number(x.frete||0).toLocaleString('pt-BR',{minimumFractionDigits:2,maximumFractionDigits:2});input.setAttribute('aria-label','Frete spot da rota '+routeLabel(x));input.style.cssText='width:145px;padding:9px;background:#0e2043;color:white;border:1px solid #5679aa;border-radius:6px;';
                const save=document.createElement('button');save.textContent='Atualizar rota';save.type='button';save.style.cssText='padding:9px 12px;background:#31548a;color:white;border:1px solid #679be3;border-radius:7px;';
                const msg=document.createElement('small');
                save.addEventListener('click',async()=>{
                  const raw=input.value.trim().replace(/[^\d,.-]/g,'').replace(/\./g,'').replace(',','.');
                  const value=Number(raw);
                  if(!raw||!Number.isFinite(value)||value<=0){msg.textContent='Informe um valor válido.';return;}
                  if(!confirm('Atualizar o spot de TODAS as PCs ativas da rota '+routeLabel(x)+' para '+moneyBR(value)+'?'))return;
                  save.disabled=true;msg.textContent='Gravando...';
                  try{const result=await marvelApi('spot_route',{id:'ROTA',...x,frete:value});msg.textContent='Salvo. PCs ativas atualizadas: '+result.pcs_atualizadas;await loadSaved();}
                  catch(e){msg.textContent='Erro: '+e.message;}finally{save.disabled=false;}
                });
                const freteWrap=document.createElement('div');freteWrap.style.cssText='display:flex;flex-direction:column;gap:4px;';const freteLabel=document.createElement('small');freteLabel.textContent='Frete spot (R$)';freteWrap.append(freteLabel,input);
                const advWrap=document.createElement('div');advWrap.style.cssText='display:flex;flex-direction:column;gap:4px;';const advLabel=document.createElement('small');advLabel.textContent='ADV (%)';advWrap.append(advLabel,advInput);
                const notes=document.createElement('div');notes.style.cssText='grid-column:1/-1;display:flex;gap:16px;flex-wrap:wrap;';notes.append(msg,advMsg);
                label.style.cssText='min-width:0;overflow-wrap:anywhere;';
                input.style.width='100%';input.style.boxSizing='border-box';advInput.style.width='100%';advInput.style.boxSizing='border-box';
                save.style.alignSelf='end';saveAdv.style.alignSelf='end';
                line.append(label,freteWrap,save,advWrap,saveAdv,notes);views.spots.appendChild(line);
              }
              tabButtons.salvos.textContent='Tarifas cadastradas ('+entries.length+')';
              tabButtons.spots.textContent='Spots ('+routes.length+')';
              if(!entries.length)views.salvos.textContent='Nenhuma tarifa comercial cadastrada.';
              if(!routes.length)views.spots.textContent='Nenhum spot por rota cadastrado.';
              return data;
            }catch(e){views.salvos.textContent='Não foi possível carregar: '+e.message;views.spots.textContent='Não foi possível carregar: '+e.message;tabButtons.salvos.textContent='Tarifas cadastradas (erro)';tabButtons.spots.textContent='Spots (erro)';throw e;}
          }
          function moneyBR(value){return Number(value).toLocaleString('pt-BR',{style:'currency',currency:'BRL'});}
          function validateMarvel(x,tabela){
            const pc=String(x.id||x.pv||'').trim();
            const amount=Number(x.freteMarvel);
            if(!pc||!x.pagador||!x.origem||!x.destino||!x.ufOrigem||!x.ufDestino||!tabela||!Number.isFinite(amount)||amount<=0)throw Error('Dados da consulta incompletos; reprocessar antes de validar');
            return {pc,amount,pagador:x.pagador,municipio_origem:x.origem,uf_origem:x.ufOrigem,municipio_destino:x.destino,uf_destino:x.ufDestino,nome_marvel:tabela};
          }
          async function persistTariff(x,tabela){
            const v=validateMarvel(x,tabela);
            await marvelApi('tariff',{...x,tabelaMarvel:v.nome_marvel,freteMarvel:v.amount});
            await loadSaved();
          }
          function moveToFound(x,tabela){
            const pc=pcKey(x);
            pending=pending.filter(y=>pcKey(y)!==pc);
            if(!found.some(y=>pcKey(y)===pc))found.push(x);
            for(const el of views.pendentes.querySelectorAll('[data-pending-pc]'))if(el.dataset.pendingPc===pc)el.remove();
            for(const el of views.pendentes.querySelectorAll('[data-pending-group]'))if(!el.querySelector('[data-pending-pc]'))el.remove();
            refreshCounts();
          }
          function appendTariff(x,tabela){
            const pc=pcKey(x);
            const old=Array.from(views.encontrados.children).find(el=>el.dataset.marvelPc===pc);
            if(old)old.remove();
            const row=document.createElement('div');row.dataset.marvelPc=pc;
            row.style.cssText='background:#102f3c;border:1px solid #318879;border-left:5px solid #4bcca0;border-radius:10px;padding:12px;margin:9px 0;color:#e5fff5;';
            row.textContent='PC '+pc+' | '+x.pagador+' | '+x.origem+'/'+x.ufOrigem+' → '+x.destino+'/'+x.ufDestino+' | Marvel: '+(String(x.moeda||x.moedaMarvel||'').toUpperCase()==='USD'?'US$ '+Number(x.freteMarvel).toLocaleString('pt-BR',{minimumFractionDigits:2}):moneyBR(x.freteMarvel))+' | '+(tabela||'Tabela não identificada')+' | Aguardando gravação na base';
            views.encontrados.appendChild(row);return row;
          }
          loadSaved().catch(e=>{status.textContent='Conferência concluída, mas a leitura da base falhou: '+e.message;});
          // Guarda todas as PCs não resolvidas na fila persistente.
          if(!restored)pending.forEach(async x=>{try{await marvelApi('pending',x);}catch(e){console.warn('Marvel: pendência não persistida',x.pv||x.id,e.message);}});
          if(!found.length)views.encontrados.textContent='Nenhuma tarifa encontrada aguardando cadastro nesta conferência.';
          // Tarifa inequívoca da Marvel: cadastro/atualização automática, sem confirmação manual.
          // Somente registros completos, em BRL ou USD e com vínculo conhecido podem ser gravados.
          const eligibleTariff=x=>{
            const tabela=String(x.tabelaMarvel||x.nomeMarvel||x.tabela||'').trim();
            const moeda=String(x.moeda||x.moedaMarvel||'').toUpperCase();
            return Boolean(x.id&&x.pagador&&x.origem&&x.destino&&x.ufOrigem&&x.ufDestino
              &&tabela&&Number(x.freteMarvel)>0&&['BRL','USD'].includes(moeda)
              &&['Cadastrar','Atualizar','Correto','USD — requer conversão'].includes(String(x.estado))
              &&!x.ambiguo&&!x.semVinculo);
          };
          // Uma consulta/gravação por cliente e rota, nunca por caminhão ou PV.
          const routeKey=x=>[x.pagador,x.origem,x.ufOrigem,x.destino,x.ufDestino].map(v=>String(v||'').normalize('NFD').replace(/[\\u0300-\\u036f]/g,'').replace(/[^a-z0-9]/gi,'').toUpperCase()).join('|');
          const routeGroups=new Map();
          for(const x of found.filter(eligibleTariff)){
            const key=routeKey(x);
            if(!routeGroups.has(key))routeGroups.set(key,[]);
            routeGroups.get(key).push(x);
          }
          const toSync=Array.from(routeGroups.values(),g=>g[0]);
          const outcomes={novas:0,atualizadas:0,validadas:0,naoGravadas:found.filter(x=>!eligibleTariff(x)).length};
          const outcomeLabel=()=> 'Novas: '+outcomes.novas+' | Atualizadas: '+outcomes.atualizadas+' | Validadas: '+outcomes.validadas+' | PCs não elegíveis: '+outcomes.naoGravadas;
          const classifyRoute=x=>{
            const t=(savedMarvelData.tarifas||[]).find(t=>t.ativo!==false&&routeMatches(x,t));
            if(!t)return 'novas';
            const usd=String(x.moeda||x.moedaMarvel||'').toUpperCase()==='USD';
            const old=usd?t.frete_original:t.frete;
            const adv=x.advPercentual??x.adv_percentual;
            return Number(old)!==Number(x.freteMarvel)||(adv!=null&&(t.adv_percentual==null||Number(adv)!==Number(t.adv_percentual)))?'atualizadas':'validadas';
          };
          const classifications=new Map(toSync.map(x=>[routeKey(x),classifyRoute(x)]));

          const syncConcurrency=3;
          let syncIndex=0,syncSuccess=0,syncErrors=0;
          const syncDetails=document.createElement('div');
          syncDetails.setAttribute('role','status');
          syncDetails.style.cssText='padding:8px 12px;margin:8px 0;border:1px solid #38517b;border-radius:8px;color:#c7e3ff;font-size:12px;';
          syncDetails.textContent='Tarifas elegíveis para sincronização: '+toSync.length+' de '+found.length+'. O total em "Tarifas cadastradas" inclui tarifas anteriores; spots são exibidos separadamente.';
          views.encontrados.prepend(syncDetails);
          found.forEach(x=>{
            const tabela=String(x.tabelaMarvel||x.nomeMarvel||x.tabela||'').trim();
            const row=appendTariff(x,tabela);
            const moeda=String(x.moeda||x.moedaMarvel||'').toUpperCase();
            const diag=document.createElement('small');diag.style.cssText='display:block;margin:6px 0;color:#b9d7f6;';
            diag.textContent='Tabela: '+(tabela||'não identificada')+' | Moeda: '+(moeda||'não informada')+' | ADV: '+(x.advPercentual??x.adv_percentual??'não informado')+' | Identificador: '+(x.id||'ausente');
            row.appendChild(diag);
            if(!eligibleTariff(x)){
              if(row.firstChild?.nodeType===3)row.firstChild.nodeValue=row.firstChild.nodeValue.replace('Aguardando gravação na base','Não elegível para gravação automática');
              const reason=document.createElement('small');reason.style.cssText='display:block;color:#ffd69c;';
              const motivos=[];
              if(!(x.id||x.pv))motivos.push('PC ausente');
              if(!x.pagador)motivos.push('cliente ausente');
              if(!x.origem||!x.destino||!x.ufOrigem||!x.ufDestino)motivos.push('rota incompleta');
              if(!tabela)motivos.push('tabela Marvel ausente');
              if(!(Number(x.freteMarvel)>0))motivos.push('frete inválido');
              if(!['BRL','USD'].includes(moeda))motivos.push('moeda não informada ou inválida');
              if(!['Cadastrar','Atualizar','Correto','USD — requer conversão'].includes(String(x.estado)))motivos.push('estado: '+String(x.estado||'ausente'));
              if(x.ambiguo)motivos.push('tarifa ambígua');
              if(x.semVinculo)motivos.push('vínculo com cliente não confirmado');
              reason.textContent='Não gravado: '+(motivos.join('; ')||'validação não atendida')+'.';
              row.appendChild(reason);
            }else{
              row.dataset.syncStatus='queued';
              row.dataset.syncRoute=routeKey(x);
              const info=document.createElement('small');info.style.display='block';info.dataset.syncMessage='1';info.textContent='Sincronização automática aguardando...';row.appendChild(info);
            }
          });
          async function syncWorker(){
            while(syncIndex<toSync.length){
              const x=toSync[syncIndex++];
              const tabela=String(x.tabelaMarvel||x.nomeMarvel||x.tabela||'').trim();
              const rows=Array.from(views.encontrados.children).filter(el=>el.dataset.syncRoute===routeKey(x));
              if(rows.length&&rows.every(row=>row.dataset.syncStatus==='saved'))continue;
              rows.forEach(row=>row.dataset.syncStatus='saving');
              try{
                await persistTariff(x,tabela);
                syncSuccess++;
                outcomes[classifications.get(routeKey(x))]++;
                syncDetails.textContent='Sincronização confirmada: '+syncSuccess+' gravação(ões), '+syncErrors+' falha(s). Gravações podem atualizar tarifas já existentes, sem aumentar o total cadastrado.';
                for(const row of rows){
                  row.dataset.syncStatus='saved';
                  if(row.firstChild?.nodeType===3)row.firstChild.nodeValue=row.firstChild.nodeValue.replace('Aguardando gravação na base','Tarifa da rota confirmada no Supabase');
                  const msg=row.querySelector('[data-sync-message]');if(msg)msg.textContent='Sincronização confirmada.';
                }
                for(const member of routeGroups.get(routeKey(x))||[x])moveToFound(member,tabela);
              }catch(e){
                syncErrors++;
                syncDetails.textContent='Sincronização: '+syncSuccess+' gravação(ões), '+syncErrors+' falha(s). Consulte o motivo na linha da tarifa.';
                for(const row of rows){row.dataset.syncStatus='error';const msg=row.querySelector('[data-sync-message]');if(msg)msg.textContent='Falha ao salvar: '+e.message;}
              }
              status.textContent='Sincronização Marvel: '+syncSuccess+' salva(s), '+syncErrors+' falha(s), '+(toSync.length-syncIndex)+' aguardando.';
            }
          }
          if(!restored&&extensionOwnsSync){
            await loadSaved();
            const s=extensionSummary||{};
            status.textContent='Extensão: '+(s.rotas??0)+' rotas | Novas: '+(s.novas??0)+' | Atualizadas: '+(s.atualizadas??0)+' | Validadas: '+(s.validadas??0)+' | Sem confirmação: '+(s.semConfirmacao??0)+' | Falhas: '+(s.falhas??0);
            views.encontrados.replaceChildren();
            const conferenceRoutes=new Map();
            for(const x of fullConference){
              const key=routeKey(x);
              const old=conferenceRoutes.get(key);
              if(!old||(!old.gravadoSupabase&&x.gravadoSupabase))conferenceRoutes.set(key,x);
            }
            for(const [key,x] of conferenceRoutes){
              const row=document.createElement('div');row.dataset.marvelRoute=key;
              row.style.cssText='padding:12px;margin:9px 0;border:1px solid #38517b;border-radius:9px;';
              row.textContent=[x.pagador,(x.origem||'')+' → '+(x.destino||''),x.estado||'Sem confirmação',Number(x.freteMarvel)>0?(String(x.moeda||x.moedaMarvel||'').toUpperCase()==='USD'?'US$ '+Number(x.freteMarvel).toLocaleString('pt-BR'):moneyBR(x.freteMarvel)):'',x.tabelaMarvel||x.nomeMarvel||'',x.gravadoSupabase?'Gravação confirmada':''].filter(Boolean).join(' | ');
              views.encontrados.appendChild(row);
            }
            refreshCounts();
          }
          if(!restored&&!extensionOwnsSync&&toSync.length)Promise.all(Array.from({length:Math.min(syncConcurrency,toSync.length)},()=>syncWorker()))
            .then(async()=>{
              status.textContent='Sincronização concluída: '+syncSuccess+' gravação(ões) confirmada(s), '+syncErrors+' falha(s). Atualizando totais da base...';
              try{
                await loadSaved();
                status.textContent='Sincronização concluída: '+syncSuccess+' gravação(ões) confirmada(s), '+syncErrors+' falha(s). Contadores atualizados a partir do Supabase. '+outcomeLabel();
              }catch(e){
                status.textContent='Sincronização: '+syncSuccess+' gravação(ões), '+syncErrors+' falha(s). Não foi possível atualizar os totais: '+e.message;
              }
            }).catch(e=>{status.textContent='Falha ao finalizar sincronização: '+e.message;});
          else if(!restored&&!extensionOwnsSync&&found.length){
            status.textContent='Conferência recebida: '+found.length+' tarifa(s) encontrada(s), nenhuma elegível para gravação automática. Consulte os motivos em Resultados Marvel.';
          }
          const groups=new Map();
          pending.forEach(x=>{const key=[x.pagador,x.origem,x.ufOrigem,x.destino,x.ufDestino].join('|');if(!groups.has(key))groups.set(key,[]);groups.get(key).push(x)});
          for(const group of groups.values()){
            const first=group[0],section=document.createElement('section');
            section.dataset.pendingGroup='1';
            section.style.cssText='background:#192643;border:1px solid #d79c45;border-left:5px solid #f3b451;border-radius:10px;padding:15px;margin:12px 0;color:#f5f7ff;';
            const heading=document.createElement('strong');
            heading.style.color='#ffd28a';heading.textContent=first.pagador+' — '+first.origem+'/'+first.ufOrigem+' → '+first.destino+'/'+first.ufDestino;
            section.appendChild(heading);
            const summary=document.createElement('div');
            summary.style.cssText='display:flex;justify-content:space-between;align-items:center;gap:12px;flex-wrap:wrap;margin-top:8px;';
            const desc=document.createElement('p');desc.style.margin='0';desc.textContent=group.length+' PC(s) para revisão';summary.appendChild(desc);
            const reveal=document.createElement('button');reveal.type='button';reveal.textContent='Revelar PCs ('+group.length+')';
            reveal.setAttribute('aria-expanded','false');
            reveal.style.cssText='padding:7px 12px;border:1px solid #5377b3;border-radius:7px;background:#243c68;color:#fff;cursor:pointer;font-weight:600;';
            summary.appendChild(reveal);section.appendChild(summary);
            const details=document.createElement('div');details.hidden=true;details.style.cssText='margin-top:9px;max-height:280px;overflow:auto;';
            group.forEach(x=>{
              const row=document.createElement('div');row.dataset.pendingPc=pcKey(x);row.style.cssText='padding:7px 0;border-top:1px solid #38517b;';
              row.textContent='PC '+(x.pv||x.id||'—')+' | Pedido: '+(x.referencia||'—')+' | Cavalo: '+(x.cavalo||'—')+' | '+x.estado+(x.freteMarvel!=null?' | Marvel: '+Number(x.freteMarvel).toLocaleString('pt-BR',{style:'currency',currency:'BRL'}):'');
              details.appendChild(row);
            });
            section.appendChild(details);
            reveal.addEventListener('click',()=>{details.hidden=!details.hidden;reveal.setAttribute('aria-expanded',String(!details.hidden));reveal.textContent=(details.hidden?'Revelar':'Ocultar')+' PCs ('+group.length+')';});
            const controls=document.createElement('div');controls.style.cssText='display:flex;flex-wrap:wrap;gap:10px;align-items:end;margin-top:12px;';
            function field(label,type,placeholder){
              const wrap=document.createElement('label');wrap.style.cssText='display:grid;gap:5px;min-width:190px;flex:1;';
              const title=document.createElement('span');title.textContent=label;wrap.appendChild(title);
              const input=document.createElement('input');input.type=type;input.placeholder=placeholder;input.style.cssText='padding:9px;border:1px solid #46618d;border-radius:7px;background:#101f43;color:white;width:100%;';wrap.appendChild(input);controls.appendChild(wrap);return input;
            }
            const table=field('Tabela Marvel utilizada pelo cliente','text','Ex.: GARDEN');
            const routeButton=document.createElement('button');routeButton.type='button';routeButton.textContent='↻ Reprocessar esta rota';routeButton.style.cssText='padding:11px 15px;border-radius:8px;background:#0f766e;color:white;border:1px solid #5eead4;font-weight:700;';controls.appendChild(routeButton);
            const spot=field('Frete spot (R$) para toda a rota','text','Ex.: 29000,00');
            spot.inputMode='decimal';
            const checkWrap=document.createElement('div');checkWrap.style.cssText='display:flex;flex-wrap:wrap;gap:12px;width:100%;';
            const checks=group.map(x=>{
              const label=document.createElement('label');label.style.cssText='display:flex;gap:6px;align-items:center;';
              const check=document.createElement('input');check.type='checkbox';check.checked=true;
              label.append(check,document.createTextNode('PC '+(x.pv||x.id||'—')));checkWrap.appendChild(label);return {check,x};
            });controls.appendChild(checkWrap);
            const draftKey='marvel-test-decision:'+encodeURIComponent([first.pagador,first.origem,first.ufOrigem,first.destino,first.ufDestino].join('|'));
            const normMarvel=v=>String(v||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/[^a-z0-9]/gi,'').toUpperCase();
            const sameRoute=x=>[x.pagador,x.municipio_origem,x.uf_origem,x.municipio_destino,x.uf_destino].every((v,i)=>normMarvel(v)===normMarvel([first.pagador,first.origem,first.ufOrigem,first.destino,first.ufDestino][i]));
            const fixed=(savedMarvelData.vinculosTomadores||[]).find(x=>normMarvel(x.pagador)===normMarvel(first.pagador))||(savedMarvelData.vinculos||[]).find(sameRoute)||(savedMarvelData.vinculos||[]).find(x=>normMarvel(x.pagador)===normMarvel(first.pagador))||(savedMarvelData.tarifas||[]).find(sameRoute);
            const confirmedTariff=(savedMarvelData.tarifas||[]).find(x=>sameRoute(x)&&x.ativo!==false&&Number(x.frete)>0);
            if(confirmedTariff){const info=document.createElement('small');info.style.cssText='display:block;color:#70e3bd;margin:8px 0;';info.textContent='Tarifa já salva na base: '+moneyBR(confirmedTariff.frete)+' — '+(confirmedTariff.nome_marvel||'Marvel')+'. Não é necessário cadastrar spot; confira a integração operacional.';section.appendChild(info);}
            if(fixed){table.value=fixed.tabela_marvel||fixed.nome_marvel||'';table.title='Regra do tomador. A alteração será aplicada a todas as rotas deste cliente.';}
            const existingSpots=(savedMarvelData.spotsRotas||[]).filter(sameRoute);
            if(existingSpots.length){
              const distinct=[...new Set(existingSpots.map(x=>Number(x.frete)))];
              if(distinct.length===1){spot.value=distinct[0].toLocaleString('pt-BR',{minimumFractionDigits:2,maximumFractionDigits:2});}
              const note=document.createElement('small');note.textContent='Spot da rota: '+moneyBR(existingSpots[0].frete)+'. Altere na aba Spots quando houver renegociação.';note.style.cssText='display:block;color:#b9d7f6;margin-top:5px;';controls.appendChild(note);
            }
            try{const previous=JSON.parse(localStorage.getItem(draftKey)||'null');if(previous){if(!table.value)table.value=previous.tabela||'';if(!spot.value)spot.value=previous.spot||'';if(previous.pcs?.length)checks.forEach(({check,x})=>check.checked=previous.pcs.includes(String(x.pv||x.id)));}}catch(_){}
            table.addEventListener('change',()=>{feedback.textContent='Nome alterado. Reprocesse para salvar a regra em todas as rotas do tomador.';});
            const resetTable=document.createElement('button');resetTable.type='button';resetTable.textContent='Restaurar nome original';resetTable.style.cssText='padding:9px;border:1px solid #46618d;border-radius:7px;';controls.appendChild(resetTable);resetTable.addEventListener('click',()=>{table.value=first.pagador||'';localStorage.removeItem(draftKey);feedback.textContent='Nome original restaurado. Reprocesse para substituir a regra do tomador.';});
            spot.addEventListener('change',()=>{localStorage.setItem(draftKey,JSON.stringify({tabela:table.value,spot:spot.value,pcs:checks.filter(v=>v.check.checked).map(v=>String(v.x.pv||v.x.id))}));});
            const save=document.createElement('button');save.type='button';save.textContent='Salvar spot da rota';save.style.cssText='padding:10px 14px;border-radius:8px;background:#31548a;color:#fff;border:1px solid #679be3;font-weight:700;';controls.appendChild(save);
            const feedback=document.createElement('small');feedback.style.cssText='display:block;margin-top:8px;';feedback.textContent='Rascunho local: ainda não salva no Supabase nem atualiza fretes.';section.append(controls,feedback);
            routeButton.addEventListener('click',()=>{
              const selected=checks.filter(v=>v.check.checked);
              if(!table.value.trim()){feedback.textContent='Informe o nome da tabela Marvel antes de reprocessar.';return;}
              if(!selected.length){feedback.textContent='Selecione pelo menos uma PC.';return;}
              // O vínculo precisa estar persistido ANTES da nova pesquisa, não em paralelo.
              // O pedido de reprocessamento é enviado após a confirmação do Supabase.
              const requestId='marvel-route-'+Date.now()+'-'+Math.random().toString(36).slice(2);
              routeButton.disabled=true;
              const routeProgress=document.createElement('div');routeProgress.style.cssText='height:9px;background:#35516b;border-radius:8px;overflow:hidden;margin-top:8px;';
              const routeFill=document.createElement('div');routeFill.style.cssText='height:100%;width:0%;background:#29b6a6;transition:width .25s;';routeProgress.appendChild(routeFill);feedback.after(routeProgress);
              function routeProgressEvent(ev){if(ev.source!==window||ev.origin!==location.origin)return;const m=ev.data;if(m?.source!=='marvel-frete-ext'||m.type!=='marvel-frete-902-progress-v1'||m.requestId!==requestId||!m.route)return;const pct=m.total>0?Math.floor(Math.max(0,Math.min(m.done,m.total))/m.total*100):0;routeFill.style.width=pct+'%';feedback.textContent='Reprocessamento: '+pct+'% — '+(m.stage||'consultando Marvel');}
              window.addEventListener('message',routeProgressEvent);
              feedback.textContent='Consultando a Marvel com a tabela '+table.value.trim()+' para a PC '+(selected[0].x.pv||selected[0].x.id)+'...';
              const timeout=setTimeout(()=>done('Tempo limite da consulta. Verifique se a Marvel está aberta.'),120000);
              function done(msg){clearTimeout(timeout);window.removeEventListener('message',handle);window.removeEventListener('message',routeProgressEvent);routeButton.disabled=false;feedback.textContent=msg;routeProgress.remove();}
              function handle(ev){
                if(ev.source!==window||ev.origin!==location.origin)return;
                const d=ev.data;
                if(d?.source!=='marvel-frete-ext'||d.type!=='marvel-frete-902-route-response-v1'||d.requestId!==requestId)return;
                if(!d.ok){done('Erro na consulta: '+(d.erro||'sem detalhes'));return;}
                const found=(d.casos||[]).find(x=>Number(x.freteMarvel)>0);
                if(found){
                  const x={...found,pagador:first.pagador,origem:first.origem,ufOrigem:first.ufOrigem,destino:first.destino,ufDestino:first.ufDestino};
                  const pc=pcKey(x),amount=Number(x.freteMarvel);
                  const row=appendTariff(x,table.value.trim());
                  // Havendo várias tarifas, a extensão deve enviar a primeira linha na ordem Marvel.
                  // O painel jamais grava sem confirmação explícita do usuário.
                  const moeda=String(x.moeda||x.moedaMarvel||'').toUpperCase();
                  if(moeda==='USD'){row.textContent+=' | USD: requer conversão';done('Tarifa em USD. Não foi salva.');return;}
                  // Reprocessamento de rota com vínculo confirmado também sincroniza automaticamente.
                  feedback.textContent='Tarifa confirmada. Salvando no Supabase...';
                  persistTariff(x,table.value.trim()).then(()=>{
                    row.textContent=row.textContent.replace('Aguardando gravação na base','Salvo na base');
                    moveToFound(x,table.value.trim());
                    const index=checks.findIndex(v=>pcKey(v.x)===pc);
                    if(index>=0){checks[index].check.disabled=true;checks[index].check.closest('label')?.remove();}
                    desc.textContent=checks.filter(v=>!v.check.disabled).length+' PC(s) para revisão';
                    done('PC '+pc+': tarifa '+moneyBR(amount)+' salva no Supabase e removida das pendências.');
                  }).catch(e=>{row.textContent+=' | ERRO: '+e.message;done('PC '+pc+' permanece pendente: '+e.message);});
                }else done('Consulta concluída, mas não encontrou tarifa única para esta rota. Verifique tabela e cidades.');
              }
              window.addEventListener('message',handle);
              (async()=>{
                try{
                  await marvelApi('alias',{...first,tabelaMarvel:table.value.trim()});
                  window.postMessage({source:'painel-902',type:'marvel-frete-902-route-request-v1',requestId,route:{pcId:String(selected[0].x.id||selected[0].x.pv),tabela:table.value.trim()}},location.origin);
                }catch(e){done('Não foi possível confirmar o vínculo no Supabase: '+e.message);}
              })();
            });
            save.addEventListener('click',async()=>{
              const chosen=checks.filter(v=>v.check.checked&&!v.check.disabled).map(v=>v.x);
              const raw=spot.value.trim().replace(/[^\d,.-]/g,'').replace(/\./g,'').replace(',','.');
              const value=Number(raw);
              if(!raw||!Number.isFinite(value)||value<=0||!chosen.length){feedback.textContent='Confira o valor spot ('+spot.value+') e as PCs marcadas ('+chosen.length+').';return;}
              if(!confirm('Salvar '+moneyBR(value)+' como spot da rota '+first.origem+'/'+first.ufOrigem+' → '+first.destino+'/'+first.ufDestino+'? O valor será aplicado a todas as PCs ativas dessa rota.'))return;
              save.disabled=true;feedback.textContent='Salvando spot por rota...';
              try{
                const result=await marvelApi('spot_route',{...first,frete:value});
                feedback.textContent='Spot salvo por rota. PCs ativas atualizadas: '+result.pcs_atualizadas+'.';chosen.forEach(x=>{pending=pending.filter(y=>pcKey(y)!==pcKey(x));section.querySelector('[data-pending-pc="'+pcKey(x)+'"]')?.remove();const selectedCheck=checks.find(v=>pcKey(v.x)===pcKey(x));if(selectedCheck){selectedCheck.check.disabled=true;selectedCheck.check.closest('label')?.remove();}});if(!section.querySelector('[data-pending-pc]'))section.remove();refreshCounts();await loadSaved();
              }catch(e){feedback.textContent='Falha ao salvar: '+e.message;}finally{save.disabled=false;}
            });
            // Tarifa compacta: apenas o título visível; controles originais permanecem intactos.
            const expandedBody=document.createElement('div');
            expandedBody.hidden=true;
            expandedBody.id='tarifa-rota-'+Math.random().toString(36).slice(2);
            while(heading.nextSibling)expandedBody.appendChild(heading.nextSibling);
            section.appendChild(expandedBody);
            heading.setAttribute('role','button');
            heading.setAttribute('tabindex','0');
            heading.setAttribute('aria-expanded','false');
            heading.setAttribute('aria-controls',expandedBody.id);
            heading.style.cssText='color:#ffd28a;display:block;cursor:pointer;padding:10px 12px;line-height:1.45;';
            section.style.cssText='background:#192643;border:1px solid #d79c45;border-left:5px solid #f3b451;border-radius:10px;padding:0;margin:7px 0;color:#f5f7ff;overflow:hidden;';
            expandedBody.style.cssText='padding:0 12px 12px;';
            const toggleRoute=()=>{
              expandedBody.hidden=!expandedBody.hidden;
              heading.setAttribute('aria-expanded',String(!expandedBody.hidden));
            };
            heading.addEventListener('click',toggleRoute);
            heading.addEventListener('keydown',ev=>{if(ev.key==='Enter'||ev.key===' '){ev.preventDefault();toggleRoute();}});
            views.pendentes.appendChild(section);
          }
          if(!groups.size)views.pendentes.textContent='Nenhuma pendência identificada nesta conferência.';
        }
      }
      window.addEventListener('message',receive);
      if(restored){
        const casos=(restored.pendencias||[]).map(p=>({id:p.pc_id,pv:String(p.pc_id||'').split('|').pop(),pagador:p.pagador,origem:p.municipio_origem,ufOrigem:p.uf_origem,destino:p.municipio_destino,ufDestino:p.uf_destino,estado:p.estado||'Não encontrado',referencia:p.referencia,cavalo:p.cavalo}));
        receive({source:window,origin:location.origin,data:{source:'marvel-frete-ext',type:'marvel-frete-902-test-response-v1',requestId,ok:true,casos,total:casos.length}});
      }else window.postMessage({source:'painel-902',type:'marvel-frete-902-test-request-v1',requestId,modo:requestedMode,escopo:'importacao',somenteLeitura:true,campos:['frete','adv_percentual','seguro_ativo','moeda']},location.origin);
      requestedMode='sem-tarifa';
    });
  }
  async function restoreMarvelSaved(){
    const button=document.getElementById('marvelTestRun');
    const status=document.getElementById('marvelTestStatus');
    if(!button||!status)return;
    try{
      // A autenticação do Menu Olive é mantida no projeto de login, distinto do Painel 902.
      const authKey='sb-rqwmhywgckuwhbidqves-auth-token';
      let token='';
      try{token=JSON.parse(localStorage.getItem(authKey)||'null')?.access_token||'';}catch(_){}
      if(!token){
        const authClient=window.supabase.createClient('https://rqwmhywgckuwhbidqves.supabase.co','sb_publishable_r4Ftl_7kEjwZVTOlY04pKg_Jp03aBH1',{auth:{persistSession:true,autoRefreshToken:true,detectSessionInUrl:false}});
        const {data}=await authClient.auth.getSession();
        token=data?.session?.access_token||'';
      }
      if(!token)throw Error('Faça login no Menu Olive e reabra o Painel 902 para consultar os dados salvos.');
      const res=await fetch('https://amuhvmvgwigihgzougwz.supabase.co/functions/v1/marvel-frete-registros',{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+token,apikey:SUPABASE_ANON_KEY},body:JSON.stringify({action:'list'})});
      const data=await res.json();
      if(!res.ok||data.error)throw Error(data.error||'HTTP '+res.status);
      button.dispatchEvent(new CustomEvent('click',{detail:{restoreData:data}}));
    }catch(e){status.textContent='Não foi possível restaurar pendências e histórico: '+e.message;}
  }
  function bootMarvel(){initMarvelTest();restoreMarvelSaved();}
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',bootMarvel,{once:true});else bootMarvel();
})();

// A lista mensal deve incluir competências existentes no banco mesmo que não
// apareçam nos cards atuais. Consulta somente leitura ao abrir a tela.
(function(){const b=document.querySelector('.navbtn[data-tab="config"]');if(b)b.addEventListener('click',()=>{setTimeout(carregarMesesSupabase902,250);});})();
