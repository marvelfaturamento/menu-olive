/*
  Refaturamento v14 - Base modular segura
  - Mantém toda a lógica validada em app.js.
  - Adiciona estrutura js/modules/ para separação progressiva.
  - Não altera os cálculos, Supabase ou fluxo operacional.
*/



/* ===== OTIMIZAÇÃO REFATURAMENTO V1 - PAGINAÇÃO E RENDER SOB DEMANDA ===== */
const __PAG_REF = { registros: 1, size: 50 };
function __getActiveViewId(){
  const active = document.querySelector('.view.active');
  return active ? active.id : 'dashboard';
}
function __ensurePager(containerId, total, page, size, onChange){
  let pager = document.getElementById(containerId + '_pager');
  const host = document.getElementById(containerId);
  if(!host || !host.parentElement) return;
  if(!pager){
    pager = document.createElement('div');
    pager.id = containerId + '_pager';
    pager.className = 'summaryLine';
    pager.style.marginTop = '10px';
    host.parentElement.appendChild(pager);
  }
  const pages = Math.max(1, Math.ceil(total / size));
  page = Math.min(Math.max(1, page), pages);
  pager.innerHTML = `
    <button class="btn small secondary" type="button" data-pg="prev">Anterior</button>
    <span class="muted">Página ${page} de ${pages} • ${total} registros</span>
    <button class="btn small secondary" type="button" data-pg="next">Próxima</button>
  `;
  pager.querySelector('[data-pg="prev"]').disabled = page <= 1;
  pager.querySelector('[data-pg="next"]').disabled = page >= pages;
  pager.querySelector('[data-pg="prev"]').onclick = () => onChange(page - 1);
  pager.querySelector('[data-pg="next"]').onclick = () => onChange(page + 1);
}
function renderCurrentView(){
  const view = __getActiveViewId();
  renderTopInfo?.();
  if(view === 'dashboard'){
    renderKPIs?.(); renderSummaryBoxes?.(); renderDashboardCharts?.();
  }else if(view === 'registros'){
    renderRecordsTable?.();
  }else if(view === 'conciliacao'){
    renderConciliationTables?.();
  }else if(view === 'motivos'){
    renderMotivosView?.();
  }else if(view === 'usuarios'){
    renderUsuariosView?.();
  }else if(view === 'performance'){
    renderPerformanceView?.();
  }else if(view === 'performanceAnual'){
    // v36: chama o wrapper anual que primeiro carrega TODOS os meses da Supabase.
    // Antes chamava a função lexical antiga e ignorava completamente o carregador v33-v35.
    window.renderPerformanceAnualView?.();
  }else if(view === 'clientes'){
    renderClientesView?.();
  }else if(view === 'setores'){
    renderSetoresView?.();
  }else if(view === 'anual'){
    renderAnnualView?.();
  }else if(view === 'cadastro'){
    renderManualTable?.();
  }else if(view === 'config'){
    renderManualTable?.();
  }
}

const { createClient } = supabase;

 const params = new URLSearchParams(window.location.search);

const perfil = params.get("perfil") || "admin";
const usuario = params.get("usuario") || "Tiago";
const usuarioRef = params.get("usuarioRef") || "tiago.carniel";

const DEFAULT_REASONS = [
  'valor incorreto na tabela','valor incorreto','filial incorreta','CNPJ incorreto','CNPJ invertido','série incorreta','pagador incorreto',
  'observação incorreta','emissão indevida','imposto incorreto','remetente incorreto','destinatário incorreto',
  'nota fiscal indevida','nota fiscal de pallet','falta de nota fiscal','advalorem','pedágio incorreto','pis/cofins',
  'rateio incorreto','carga de rechaço','carga cancelada','tipo de cte incorreto','CT-e base incorreto','valor incorreto e emissão indevida'
];

const SUPABASE_URL = "https://bcchonskglushqbnwcni.supabase.co";
const SUPABASE_ANON_KEY = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImJjY2hvbnNrZ2x1c2hxYm53Y25pIiwicm9sZSI6ImFub24iLCJpYXQiOjE3NzU3NDkxNDUsImV4cCI6MjA5MTMyNTE0NX0.M-yWHlHMFHLE9T5DlJ6nDzutYjRjavHEGvZCH9o2AXg";
const AUTO_SYNC_ON_SAVE = false;

state = {
  sheets: [],
  substitutos: [],
  refaturados: [],
  setores: [],
  prodRows: [],
  live: { sheets: [], substitutos: [], refaturados: [], setores: [], prodRows: [] },
  selectedMonthKey: '',
  charts: {},
  supabase: null,
  manual: readStorage('painel_ref_manual_v30', {}),
  reasons: readStorage('painel_ref_reasons_v30', DEFAULT_REASONS.slice()),
  annual: readStorage('painel_ref_annual_v32', {}),
  annualProd: readStorage('painel_ref_annual_prod_v36', {}),
  remoteMonths: []
};

function readStorage(key, fallback){
  try{
    const raw = localStorage.getItem(key);
    if(!raw) return fallback;
    const parsed = JSON.parse(raw);
    return parsed == null ? fallback : parsed;
  }catch(err){ return fallback; }
}
function writeStorage(key, value){ localStorage.setItem(key, JSON.stringify(value)); }
function cloneMonthlySnapshot(){
  return JSON.parse(JSON.stringify({
    sheets: state.sheets,
    substitutos: state.substitutos,
    refaturados: state.refaturados,
    setores: state.setores,
    prodRows: state.prodRows
  }));
}

function snapshotFilteredByMonth(snapshot, key){
  if(!snapshot || !key || !/^\d{4}-\d{2}$/.test(key)) return snapshot;
  const cp = JSON.parse(JSON.stringify({
    sheets: snapshot.sheets || [],
    substitutos: snapshot.substitutos || [],
    refaturados: snapshot.refaturados || [],
    setores: snapshot.setores || [],
    prodRows: snapshot.prodRows || []
  }));

  const sameMonth = (v) => {
    const mk = monthKey(v);
    return mk === key;
  };

  cp.refaturados = (cp.refaturados || []).filter(r =>
    sameMonth(r.dataRefaturado || r.data_baixa || r.baixa || r.data || '')
  );

  cp.substitutos = (cp.substitutos || []).filter(r =>
    sameMonth(r.dataSubstituto || r.data_baixa || r.baixa || r.data || '')
  );

  cp.setores = (cp.setores || []).filter(r =>
    sameMonth(r.data || r.data_baixa || r.baixa || '')
  );

  return cp;
}
function snapshotHasMonthlyData(snapshot){
  return !!(
    snapshot &&
    (
      (snapshot.refaturados && snapshot.refaturados.length) ||
      (snapshot.substitutos && snapshot.substitutos.length) ||
      (snapshot.setores && snapshot.setores.length)
    )
  );
}
function applySnapshot(snapshot){
  if(!snapshot) return;
  state.sheets = JSON.parse(JSON.stringify(snapshot.sheets || []));
  state.substitutos = JSON.parse(JSON.stringify(snapshot.substitutos || []));
  state.refaturados = JSON.parse(JSON.stringify(snapshot.refaturados || []));
  state.setores = JSON.parse(JSON.stringify(snapshot.setores || []));
  state.prodRows = JSON.parse(JSON.stringify(snapshot.prodRows || []));
}
function refreshMonthViewSelect(){
  const select = document.getElementById('monthViewSelect');
  if(!select) return;
  const keys = Array.from(new Set([...(Object.keys(state.annual || {})), ...((state.remoteMonths || []))])).sort();
  let html = '<option value="">Último importado</option>';
  html += keys.map(k => `<option value="${esc(k)}">${monthLabel(k)}</option>`).join('');
  select.innerHTML = html;
  select.value = state.selectedMonthKey || '';
}
async function applyMonthViewSelection(){
  const select = document.getElementById('monthViewSelect');
  if(!select) return;
  const key = select.value || '';

  if(!key){
    state.selectedMonthKey = '';
    applySnapshot(state.live);
    renderAll();
    return;
  }

  // Supabase é a fonte oficial para competências salvas. Evita divergências
  // entre computadores/navegadores e snapshots antigos no localStorage.
  if(ensureSupabaseConnected()){
    const loaded = await loadMonthFromSupabase(key);
    if(loaded) return;
    alert('Não foi possível consultar a competência na Supabase. Os dados locais não serão usados como se fossem oficiais.');
    return;
  }
  const entry = state.annual[key];
  if(entry?.snapshot){
    state.selectedMonthKey = key;
    applySnapshot(entry.snapshot);
    renderAll();
    return;
  }
  alert('Competência não disponível.');
}

const TRACKED_USERS = [
  'ademir.fernandes','angelita.santos','carolina.pasquali','elisangela.vieira','geovana.silva','jhonatan.ghizzi','jonatan.balestrin','josete.gabriel','karllin','karoline.romanini','multisoft.service','tiago.carniel','matheus.devise','adenilson.filho','angelica.lucca','leia.mattos'
];
function monitoredProdUsers(){
  const users=new Set(TRACKED_USERS);
  try{
    const stored=JSON.parse(localStorage.getItem('refaturamento_prod_usuarios_monitorados_v1')||'null');
    if(Array.isArray(stored))stored.forEach(u=>{
      if(u&&u.ativo!==false&&u.nome)users.add(prodNorm(u.nome));
    });
  }catch(e){console.warn('Cadastro local de produtividade indisponível',e);}
  return [...users];
}
const DOC_TYPES = ['ctrc','manifesto','nf.fat','ost'];
function prodNorm(v){
  return normalizeText(v)
    .replace(/\s+/g,' ')
    .replace(/nf\.?\s*fat/g,'nf.fat')
    .replace(/nf fat/g,'nf.fat')
    .replace(/ordem de servico/g,'ost')
    .replace(/ordem de serviço/g,'ost')
    .trim();
}
function normalizeDocType(v){
  const s = prodNorm(v);
  if(!s) return '';
  if(s.includes('manifest')) return 'manifesto';
  if(s.includes('nf')) return 'nf.fat';
  if(s == 'ost' || s.includes('ordem de servico') || s.includes('ordem de serviço')) return 'ost';
  if(s.includes('ctrc')) return 'ctrc';
  return '';
}
function parseProdWorkbook(workbook){
  const ws = workbook.Sheets[workbook.SheetNames[0]];
  const rows = XLSX.utils.sheet_to_json(ws, { header:1, raw:true, defval:'' });
  const out = [];

  const headerRowIndex = rows.findIndex(r => {
    const row = Array.isArray(r) ? r : [];
    const normalized = row.map(prodNorm);
    const hasUserCol = normalized.some(v => v === 'usuario' || v === 'operador');
    const hasCtrc = normalized.includes('ctrc');
    return hasUserCol && hasCtrc;
  });
  if(headerRowIndex < 0) return out;

  const rawHeader = rows[headerRowIndex] || [];
  const normalizedHeader = rawHeader.map(prodNorm);
  const userCol = normalizedHeader.findIndex(v => v === 'usuario' || v === 'operador');
  const docCols = [];
  for(let c = 0; c < rawHeader.length; c++){
    const tipo = normalizeDocType(rawHeader[c]);
    if(DOC_TYPES.includes(tipo)) docCols.push({ c, tipo });
  }
  if(userCol < 0 || !docCols.length) return out;

  for(let i = headerRowIndex + 1; i < rows.length; i++){
    const row = Array.isArray(rows[i]) ? rows[i] : [];
    const usuario = prodNorm(row[userCol]);
    if(!usuario) continue;
    if(usuario.includes('total setor')) continue;

    let rowHasAny = false;
    for(const {c, tipo} of docCols){
      const quantidade = parseNumber(row[c]);
      if(!Number.isFinite(quantidade) || quantidade <= 0) continue;
      rowHasAny = true;
      out.push({ usuario, tipo, quantidade });
    }

    if(!rowHasAny) continue;
  }

  return out; // Preserva operadores cadastrados manualmente e novos usuários do relatório.
}

function impactoTotal(v){
  return (
    Number(v.debit || 0) +
    Number(v.freteSubstituto || 0)
  );
}

function aggregateProd(){
  const map = new Map();
  monitoredProdUsers().forEach(u => map.set(u, { usuario:u, 'ctrc':0, 'manifesto':0, 'nf.fat':0, 'ost':0, erros:0, performance:null, totalDocs:0 }));
  (state.prodRows || []).forEach(r => {
    const u = prodNorm(r.usuario); const t = normalizeDocType(r.tipo);
    if(!u || !DOC_TYPES.includes(t)) return;
    if(!map.has(u)) map.set(u, { usuario:u, 'ctrc':0, 'manifesto':0, 'nf.fat':0, 'ost':0, erros:0, performance:null, totalDocs:0 });
    map.get(u)[t] = (map.get(u)[t] || 0) + Number(r.quantidade || 0);
  });
  (state.setores || []).filter(s => s.setor === 'FATURAMENTO').forEach(s => {
    const u = prodNorm(s.usuario || '');
    if(!u) return;
    if(!map.has(u)) map.set(u, { usuario:u, 'ctrc':0, 'manifesto':0, 'nf.fat':0, 'ost':0, erros:0, performance:null, totalDocs:0 });
    map.get(u).erros += 1;
  });
  return Array.from(map.values()).map(x => {
    x.totalDocs = Number(x['ctrc']||0) + Number(x['manifesto']||0) + Number(x['nf.fat']||0) + Number(x['ost']||0);
    const base = Number(x['ctrc']||0) + Number(x['ost']||0);
    const perf = base ? (100 - ((Number(x.erros||0) * 100) / base)) : null;
    x.performance = perf === null ? null : Math.max(0, Math.min(100, perf));
    return x;
  });
}
function ensureSupabaseConnected(){
  if(state.supabase) return true;
  if(!SUPABASE_URL || !SUPABASE_ANON_KEY) return false;
  state.supabase = window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY);
  return true;
}
function supabaseSetupMessage(){
  return 'Crie as tabelas no Supabase em SQL Editor usando a estrutura já existente do seu projeto e depois atualize a página.';
}
function showSupabaseSetupNeeded(detail=''){
  const base = supabaseSetupMessage();
  document.getElementById('syncStatus').textContent = detail ? `${base} Detalhe: ${detail}` : base;
}

async function __insertChunks(table, rows, chunkSize=200){
  for(let i=0; i<rows.length; i+=chunkSize){
    const chunk = rows.slice(i, i + chunkSize);
    if(!chunk.length) continue;
    const res = await state.supabase.from(table).insert(chunk);
    if(res.error) return res.error;
  }
  return null;
}

async function __deleteRefDocs(rows){
  const docs = [...new Set((rows || []).map(r => String(r.documento || '').trim()).filter(Boolean))];
  for(let i=0; i<docs.length; i+=200){
    const chunk = docs.slice(i, i + 200);
    if(!chunk.length) continue;
    const res = await state.supabase.from('refaturamento_importado').delete().in('documento', chunk);
    if(res.error) return res.error;
  }
  return null;
}

async function __deleteProdOperators(rows){
  const opsByMonth = new Map();
  (rows || []).forEach(r => {
    const key = `${r.mes}|${r.ano}`;
    if(!opsByMonth.has(key)) opsByMonth.set(key, { mes:r.mes, ano:r.ano, ops:new Set() });
    if(r.operador) opsByMonth.get(key).ops.add(String(r.operador));
  });
  for(const group of opsByMonth.values()){
    const ops = [...group.ops];
    for(let i=0; i<ops.length; i+=200){
      const chunk = ops.slice(i, i + 200);
      if(!chunk.length) continue;
      const res = await state.supabase
        .from('produtividade_usuarios')
        .delete()
        .eq('mes', group.mes)
        .eq('ano', group.ano)
        .in('operador', chunk);
      if(res.error) return res.error;
    }
  }
  return null;
}

async function __replaceMesImportado(row){
  const del = await state.supabase.from('meses_importados').delete().eq('mes', row.mes).eq('ano', row.ano);
  if(del.error) return del.error;
  const ins = await state.supabase.from('meses_importados').insert([row]);
  return ins.error || null;
}

function isMissingTableError(error){
  const msg = String(error?.message || error || '');
  return msg.includes('Could not find the table') || msg.includes('404');
}
function connectSupabase(){
  if(!ensureSupabaseConnected()){
    document.getElementById('syncStatus').textContent = 'Preencha SUPABASE_URL e SUPABASE_ANON_KEY dentro do HTML.';
    return;
  }
  document.getElementById('syncStatus').textContent = 'Supabase pronta para sincronizar.';
}
function normalizeRowValue(v){
  if(v == null) return '';
  if(typeof v === 'number') return String(Number(v.toFixed(6)));
  return String(v).trim();
}
function buildSetorDocumentoKey(s){
  return [
    'SETOR',
    s.data || '',
    s.docto || '',
    clientGroup(s.cliente || ''),
    sectorNormalize(s.setor || ''),
    prodNorm(s.usuario || ''),
    normalizeRowValue(parseNumber(s.debit || 0))
  ].join('|');
}
function buildRefRowsForSync(mes, ano){
  const rows = [];
  (state.refaturados || []).forEach(r => {
    const documento = String(r.refaturado || '').trim();
    if(!documento) return;
    rows.push({
      mes, ano, tipo: 'refaturado',
      documento,
      documento_original: String(r.original || '').trim(),
      cte: documento,
      setor: String(r.setorLancamento || r.reduzido || '').trim(),
      cliente: String(r.tomadorRefaturado || '').trim(),
      operador: String(r.userSetor || r.operadorOriginal || '').trim().toUpperCase(),
      debito: parseNumber(r.debit || 0),
      frete_original: parseNumber(r.freteOriginal || 0),
      frete_refaturado: parseNumber(r.freteRefaturado || 0),
      frete_substituto: 0,
      reduzido: String(r.reduzido || '').trim(),
      motivo_baixa: String(r.motivoBaixa || '').trim(),
      data_baixa: toInputDate(r.dataRefaturado) || null
    });
  });
  (state.substitutos || []).forEach(r => {
    const documento = String(r.substituto || '').trim();
    if(!documento) return;
    rows.push({
      mes, ano, tipo: 'substituto',
      documento,
      documento_original: String(r.original || '').trim(),
      cte: documento,
      setor: String(r.reduzido || '').trim(),
      cliente: String(r.tomadorSubstituto || '').trim(),
      operador: String(r.operadorOriginal || '').trim().toUpperCase(),
      debito: 0,
      frete_original: parseNumber(r.freteOriginal || 0),
      frete_refaturado: 0,
      frete_substituto: parseNumber(r.freteSubstituto || 0),
      reduzido: String(r.reduzido || '').trim(),
      motivo_baixa: String(r.motivoBaixa || '').trim(),
      data_baixa: toInputDate(r.dataSubstituto) || null
    });
  });
  (state.setores || []).forEach(s => {
    rows.push({
      mes, ano, tipo: 'setor',
      documento: buildSetorDocumentoKey(s),
      documento_original: String((s.documentos || []).join(',') || '').trim(),
      cte: '',
      setor: String(s.setor || '').trim(),
      cliente: String(s.cliente || '').trim(),
      operador: String(s.usuario || '').trim().toUpperCase(),
      debito: parseNumber(s.debit || 0),
      frete_original: 0,
      frete_refaturado: 0,
      frete_substituto: 0,
      reduzido: '',
      motivo_baixa: '',
      data_baixa: null
    });
  });
  return rows;
}
function buildProdRowsForSync(mes, ano){
  const prodMap = new Map();
  (state.prodRows || []).forEach(r => {
    const operador = String(r.usuario || r.operador || '').trim().toUpperCase();
    const tipo = normalizeDocType(r.tipo || r.tipo_doc || '');
    const qtd = parseNumber(r.quantidade || 0);
    if(!operador || !tipo || qtd <= 0) return;
    const key = `${mes}|${ano}|${operador}`;
    if(!prodMap.has(key)){
      prodMap.set(key, { mes, ano, operador, ctrc:0, manifesto:0, ost:0, nf_fat:0, total_docs:0, docs_performance:0 });
    }
    const row = prodMap.get(key);
    if(tipo === 'ctrc') row.ctrc += qtd;
    else if(tipo === 'manifesto') row.manifesto += qtd;
    else if(tipo === 'ost') row.ost += qtd;
    else if(tipo === 'nf.fat') row.nf_fat += qtd;
    row.total_docs = row.ctrc + row.manifesto + row.ost + row.nf_fat;
    row.docs_performance = row.ctrc + row.ost;
  });
  return Array.from(prodMap.values());
}
function mapByKey(rows, keyFn){
  const map = new Map();
  rows.forEach(row => map.set(keyFn(row), row));
  return map;
}
function sameRefRow(a, b){
  return normalizeRowValue(a.documento_original) === normalizeRowValue(b.documento_original)
    && normalizeRowValue(a.cte) === normalizeRowValue(b.cte)
    && normalizeRowValue(a.cliente) === normalizeRowValue(b.cliente)
    && normalizeRowValue(a.operador) === normalizeRowValue(b.operador)
    && normalizeRowValue(a.setor) === normalizeRowValue(b.setor)
    && normalizeRowValue(a.reduzido) === normalizeRowValue(b.reduzido)
    && normalizeRowValue(a.motivo_baixa) === normalizeRowValue(b.motivo_baixa)
    && normalizeRowValue(a.data_baixa) === normalizeRowValue(b.data_baixa)
    && normalizeRowValue(parseNumber(a.debito || 0)) === normalizeRowValue(parseNumber(b.debito || 0))
    && normalizeRowValue(parseNumber(a.frete_refaturado || 0)) === normalizeRowValue(parseNumber(b.frete_refaturado || 0))
    && normalizeRowValue(parseNumber(a.frete_substituto || 0)) === normalizeRowValue(parseNumber(b.frete_substituto || 0))
    && normalizeRowValue(parseNumber(a.frete_original || 0)) === normalizeRowValue(parseNumber(b.frete_original || 0));
}
function sameProdRow(a, b){
  return normalizeRowValue(a.operador) === normalizeRowValue(b.operador)
    && normalizeRowValue(parseNumber(a.ctrc || 0)) === normalizeRowValue(parseNumber(b.ctrc || 0))
    && normalizeRowValue(parseNumber(a.manifesto || 0)) === normalizeRowValue(parseNumber(b.manifesto || 0))
    && normalizeRowValue(parseNumber(a.ost || 0)) === normalizeRowValue(parseNumber(b.ost || 0))
    && normalizeRowValue(parseNumber(a.nf_fat || 0)) === normalizeRowValue(parseNumber(b.nf_fat || 0))
    && normalizeRowValue(parseNumber(a.total_docs || 0)) === normalizeRowValue(parseNumber(b.total_docs || 0))
    && normalizeRowValue(parseNumber(a.docs_performance || 0)) === normalizeRowValue(parseNumber(b.docs_performance || 0));
}
async function fetchRemoteMonthKeys(){
  if(!ensureSupabaseConnected()) return [];
  const { data, error } = await state.supabase
    .from('meses_importados')
    .select('mes,ano')
    .order('ano', { ascending: true })
    .order('mes', { ascending: true });
  if(error){
    console.error('Erro buscando meses importados:', error);
    if(isMissingTableError(error)) showSupabaseSetupNeeded(error.message);
    return [];
  }
  const keys = Array.from(new Set((data || []).map(r => `${r.ano}-${String(r.mes).padStart(2,'0')}`))).sort();
  state.remoteMonths = keys;
  refreshMonthViewSelect();
  return keys;
}
async function loadMonthFromSupabase(monthKey){
  if(!ensureSupabaseConnected()) return false;
  if(!monthKey || !/^\d{4}-\d{2}$/.test(monthKey)) return false;
  const [ano, mes] = monthKey.split('-');
  const [{ data: refData, error: refError }, { data: prodData, error: prodError }] = await Promise.all([
    state.supabase.from('refaturamento_importado').select('*').eq('ano', ano).eq('mes', mes),
    state.supabase.from('produtividade_usuarios').select('*').eq('ano', ano).eq('mes', mes)
  ]);
  if(refError){
    console.error(refError);
    if(isMissingTableError(refError)) showSupabaseSetupNeeded(refError.message);
    else document.getElementById('syncStatus').textContent = 'Erro ao carregar refaturamento: ' + refError.message;
    return false;
  }
  if(prodError){
    console.error(prodError);
    if(isMissingTableError(prodError)) showSupabaseSetupNeeded(prodError.message);
    else document.getElementById('syncStatus').textContent = 'Erro ao carregar produtividade: ' + prodError.message;
    return false;
  }

  // Correções manuais persistidas separadamente, preservadas nas reimportações.
  const {data: corrections, error: correctionError} = await state.supabase.from('refaturamento_correcoes').select('documento,setor,operador');
  if(correctionError) console.warn('Correções não carregadas:', correctionError);
  const correctionsMap = new Map((corrections||[]).map(x=>[String(x.documento||'').trim(),x]));
  for(const row of (refData||[])){
    const fix=correctionsMap.get(String(row.documento||'').trim());
    if(fix){if(fix.setor!==null && fix.setor!==undefined)row.setor=fix.setor;if(fix.operador!==null && fix.operador!==undefined)row.operador=fix.operador;}
  }
  const allRef = (refData || []).slice().sort((a,b) => String(a.documento || '').localeCompare(String(b.documento || '')));
  const allProd = (prodData || []).slice().sort((a,b) => String(a.operador || a.usuario || '').localeCompare(String(b.operador || b.usuario || '')));
  const refRows = allRef.filter(r => r.tipo === 'refaturado');
  const subRows = allRef.filter(r => r.tipo === 'substituto');
  const setorRows = allRef.filter(r => r.tipo === 'setor');

  state.sheets = ['supabase'];
  state.refaturados = refRows.map(r => ({
    dataRefaturado: r.data_baixa || '',
    tomadorRefaturado: r.cliente || '',
    refaturado: r.documento || '',
    freteRefaturado: parseNumber(r.frete_refaturado || 0),
    dataOriginal: '',
    operadorOriginal: r.operador || r.usuario || '',
    tomadorOriginal: r.cliente || '',
    original: r.documento_original || r.original_doc || '',
    freteOriginal: parseNumber(r.frete_original || 0),
    diferenca: 0,
    reduzido: sectorNormalize(r.reduzido || r.setor || ''),
    motivoBaixa: r.motivo_baixa || '',
    clientGroup: clientGroup(r.cliente || ''),
    originalTail: (tailDigits(r.documento_original || r.original_doc || '') || '').replace(/^0+/,'') || '0',
    debit: parseNumber(r.debito || 0),
    userSetor: r.operador || r.usuario || '',
    setorLancamento: r.setor || ''
  }));
  state.substitutos = subRows.map(r => ({
    dataSubstituto: r.data_baixa || '',
    tomadorSubstituto: r.cliente || '',
    substituto: r.documento || '',
    freteSubstituto: parseNumber(r.frete_substituto || 0),
    dataOriginal: '',
    operadorOriginal: r.operador || r.usuario || '',
    tomadorOriginal: r.cliente || '',
    original: r.documento_original || r.original_doc || '',
    freteOriginal: parseNumber(r.frete_original || 0),
    diferenca: 0,
    reduzido: sectorNormalize(r.reduzido || r.setor || ''),
    motivoBaixa: r.motivo_baixa || '',
    clientGroup: clientGroup(r.cliente || ''),
    originalTail: (tailDigits(r.documento_original || r.original_doc || '') || '').replace(/^0+/,'') || '0',
    debit: 0
  }));
  // A linha de setor tem identificador sintético (SETOR|...), diferente do CT-e.
  // Vincular correções ao CT-e real referenciado, sem alterar registros não relacionados.
  const correctedSectorRows = setorRows.map(r => {
    const reference = String(r.documento_original || r.original_doc || '').trim();
    const direct = correctionsMap.get(reference);
    const matches = [...reference.matchAll(/(?:^|[^0-9])(\\d+)-(80|81)-(\\d+)(?=$|[^0-9])/g)]
      .map(m => correctionsMap.get(m[1]+'-'+m[2]+'-'+m[3])).filter(Boolean);
    const fix = direct || (matches.length === 1 ? matches[0] : null);
    return fix ? {...r, setor: fix.setor ?? r.setor, operador: fix.operador ?? r.operador} : r;
  });
  state.setores = correctedSectorRows.map(r => ({
    data: (String(r.documento || '').split('|')[1] || ''),
    docto: (String(r.documento || '').split('|')[2] || ''),
    cliente: r.cliente || '',
    debit: parseNumber(r.debito || 0),
    documentos: docTokens(r.documento_original || r.original_doc || ''),
    usuario: r.operador || r.usuario || '',
    setor: r.setor || 'NÃO IDENTIFICADO',
    clientGroup: clientGroup(r.cliente || '')
  }));
  state.prodRows = [];
  allProd.forEach(r => {
    const usuario = prodNorm(r.operador || r.usuario || '');
    const pushRow = (tipo, quantidade) => {
      const q = parseNumber(quantidade || 0);
      if(q > 0) state.prodRows.push({ usuario, tipo, quantidade: q });
    };
    pushRow('ctrc', r.ctrc);
    pushRow('manifesto', r.manifesto);
    pushRow('ost', r.ost);
    pushRow('nf.fat', r.nf_fat);
  });

  let snapshot = cloneMonthlySnapshot();
  const filteredSnapshot = snapshotFilteredByMonth(snapshot, monthKey);
  if(snapshotHasMonthlyData(filteredSnapshot)){
    snapshot = filteredSnapshot;
    applySnapshot(snapshot);
  }
  state.annual[monthKey] = { ...currentAnnualSummary(), snapshot };
  writeStorage('painel_ref_annual_v32', state.annual);
  state.annualProd[monthKey] = {
    documentos: (state.prodRows || []).filter(x => ['ctrc','ost'].includes(normalizeDocType(x.tipo))).reduce((s,x)=>s+Number(x.quantidade||0),0),
    rows: JSON.parse(JSON.stringify(state.prodRows || []))
  };
  writeStorage('painel_ref_annual_prod_v36', state.annualProd);

  state.selectedMonthKey = monthKey;
  applySnapshot(snapshot);
  await fetchRemoteMonthKeys();
  refreshMonthViewSelect();
  const monthSel = document.getElementById('monthViewSelect');
  if(monthSel) monthSel.value = monthKey;
  document.getElementById('syncStatus').textContent = `Mês ${mes}/${ano} carregado da Supabase.`;
  renderAll();
  return true;
}
async function loadLatestMonthFromSupabase(){
  const keys = await fetchRemoteMonthKeys();
  if(!keys.length) return false;
  const targetKey = state.selectedMonthKey && keys.includes(state.selectedMonthKey)
    ? state.selectedMonthKey
    : keys[keys.length - 1];
  return loadMonthFromSupabase(targetKey);
}
async function syncSupabase(){
  if(!ensureSupabaseConnected()){ alert('Configure a Supabase no HTML primeiro.'); return; }

  const refAno = String(document.getElementById('annualYear')?.value || '').trim();
  const refMes = String(document.getElementById('annualMonth')?.value || '').padStart(2,'0');
  const prodAno = String(document.getElementById('prodYear')?.value || '').trim();
  const prodMes = String(document.getElementById('prodMonth')?.value || '').padStart(2,'0');

  const refKey = /^\d{4}-\d{2}$/.test(`${refAno}-${refMes}`) ? `${refAno}-${refMes}` : '';
  const prodKey = /^\d{4}-\d{2}$/.test(`${prodAno}-${prodMes}`) ? `${prodAno}-${prodMes}` : '';

  const refRows = refKey ? buildRefRowsForSync(refMes, refAno) : [];
  const prodRows = prodKey ? buildProdRowsForSync(prodMes, prodAno) : [];

  if(!refRows.length && !prodRows.length){
    alert('Importe o Excel do mês e/ou o Excel de produtividade antes de sincronizar.');
    return;
  }

  document.getElementById('syncStatus').textContent = 'Comparando Excel com Supabase...';

  let remoteRef = [];
  let remoteProd = [];
  let remoteRefError = null;
  let remoteProdError = null;

  if(refRows.length){
    const res = await state.supabase.from('refaturamento_importado').select('*').eq('ano', refAno).eq('mes', refMes);
    remoteRef = res.data || [];
    remoteRefError = res.error || null;
  }
  if(prodRows.length){
    const res = await state.supabase.from('produtividade_usuarios').select('*').eq('ano', prodAno).eq('mes', prodMes);
    remoteProd = res.data || [];
    remoteProdError = res.error || null;
  }

  if(remoteRefError || remoteProdError){
    const err = remoteRefError || remoteProdError;
    const msg = err?.message || 'Erro ao consultar a Supabase.';
    if(isMissingTableError(err)) showSupabaseSetupNeeded(msg);
    else document.getElementById('syncStatus').textContent = 'Erro: ' + msg;
    return;
  }

  const refKeyFn = row => `${row.tipo}|${row.documento}`;
  const prodKeyFn = row => `${row.operador}`;
  const remoteRefMap = mapByKey(remoteRef || [], refKeyFn);
  const remoteProdMap = mapByKey(remoteProd || [], prodKeyFn);

  const refToUpsert = refRows.filter(row => {
    const prev = remoteRefMap.get(refKeyFn(row));
    return !prev || !sameRefRow(row, prev);
  });
  const prodToUpsert = prodRows.filter(row => {
    const prev = remoteProdMap.get(prodKeyFn(row));
    return !prev || !sameProdRow(row, prev);
  });

  const refUniqueMap = new Map();
  refToUpsert.forEach(row => {
    const keyUnique = `${row.tipo}|${row.documento}|${row.mes}|${row.ano}`;
    if(!refUniqueMap.has(keyUnique)) refUniqueMap.set(keyUnique, row);
  });
  const refFinal = Array.from(refUniqueMap.values());

  const prodUniqueMap = new Map();
  prodToUpsert.forEach(row => {
    const keyUnique = `${row.operador}|${row.mes}|${row.ano}`;
    if(!prodUniqueMap.has(keyUnique)) prodUniqueMap.set(keyUnique, row);
  });
  const prodFinal = Array.from(prodUniqueMap.values());

  let refError = null;
  let prodError = null;

  if(refFinal.length){
    refError = await __deleteRefDocs(refFinal) || await __insertChunks('refaturamento_importado', refFinal);
  }
  if(prodFinal.length){
    prodError = await __deleteProdOperators(prodFinal) || await __insertChunks('produtividade_usuarios', prodFinal);
  }

  if(refError || prodError){
    const err = refError || prodError;
    const msg = err?.message || 'Erro na gravação da Supabase.';
    if(isMissingTableError(err)) showSupabaseSetupNeeded(msg);
    else document.getElementById('syncStatus').textContent = `Erro: ${msg}`;
    return;
  }

  const monthMap = new Map();
  if(refKey){
    monthMap.set(refKey, { mes: refMes, ano: refAno, tem_refaturamento: refRows.length > 0, tem_produtividade: false });
  }
  if(prodKey){
    const prevMonth = monthMap.get(prodKey) || { mes: prodMes, ano: prodAno, tem_refaturamento: false, tem_produtividade: false };
    prevMonth.tem_produtividade = prodRows.length > 0 || prevMonth.tem_produtividade;
    monthMap.set(prodKey, prevMonth);
  }

  for(const row of monthMap.values()){
    const prev = await state.supabase
      .from('meses_importados')
      .select('tem_refaturamento,tem_produtividade')
      .eq('mes', row.mes)
      .eq('ano', row.ano)
      .maybeSingle();

    const merged = {
      mes: row.mes,
      ano: row.ano,
      tem_refaturamento: !!row.tem_refaturamento || !!prev.data?.tem_refaturamento,
      tem_produtividade: !!row.tem_produtividade || !!prev.data?.tem_produtividade
    };

    const monthError = await __replaceMesImportado(merged);
    if(monthError){
      document.getElementById('syncStatus').textContent = `Erro: ${monthError.message}`;
      return;
    }
  }

  if(refKey && refRows.length){
    state.annual[refKey] = { ...currentAnnualSummary(), snapshot: cloneMonthlySnapshot() };
    writeStorage('painel_ref_annual_v32', state.annual);
  }
  if(prodKey && prodRows.length){
    state.annualProd[prodKey] = {
      documentos: (state.prodRows || []).filter(x => ['ctrc','ost'].includes(normalizeDocType(x.tipo))).reduce((s,x)=>s+Number(x.quantidade||0),0),
      rows: JSON.parse(JSON.stringify(state.prodRows || []))
    };
    writeStorage('painel_ref_annual_prod_v36', state.annualProd);
  }

  await fetchRemoteMonthKeys();

  const refsMsg = refKey ? `Ref ${refFinal.length} (${monthLabel(refKey)})` : 'Ref 0';
  const prodMsg = prodKey ? `Prod ${prodFinal.length} (${monthLabel(prodKey)})` : 'Prod 0';
  document.getElementById('syncStatus').textContent = `Sincronização concluída. Novos/alterados: ${refsMsg} | ${prodMsg}`;
}

async function replaceSelectedMonthInSupabase(){
  if(!ensureSupabaseConnected()){
    alert('Configure a Supabase primeiro.');
    return;
  }

  const ano = String(document.getElementById('annualYear')?.value || '').trim();
  const mes = String(document.getElementById('annualMonth')?.value || '').padStart(2,'0');
  const key = /^\d{4}-\d{2}$/.test(`${ano}-${mes}`) ? `${ano}-${mes}` : '';

  if(!key){
    alert('Informe mês e ano válidos antes de substituir a Supabase.');
    return;
  }

  const refRows = buildRefRowsForSync(mes, ano);
  if(!refRows.length){
    alert('Importe o Excel correto deste mês antes de substituir a Supabase.');
    return;
  }

  const msg = `ATENÇÃO:\n\nIsso vai apagar somente o mês ${mes}/${ano} da tabela refaturamento_importado na Supabase e gravar novamente com base no Excel carregado agora.\n\nNão apaga outros meses.\n\nDeseja continuar?`;
  if(!confirm(msg)) return;

  const statusEl = document.getElementById('syncStatus');
  if(statusEl) statusEl.textContent = `Substituindo ${mes}/${ano} na Supabase...`;

  try{
    const del = await state.supabase
      .from('refaturamento_importado')
      .delete()
      .eq('ano', ano)
      .eq('mes', mes);

    if(del.error){
      const err = del.error;
      if(isMissingTableError(err)) showSupabaseSetupNeeded(err.message);
      else if(statusEl) statusEl.textContent = 'Erro ao apagar mês: ' + err.message;
      alert('Erro ao apagar o mês na Supabase: ' + err.message);
      return;
    }

    const uniqueMap = new Map();
    refRows.forEach(row => {
      row.data_baixa = toInputDate(row.data_baixa || '') || null;
      row.ano = ano;
      row.mes = mes;
      row.tipo = String(row.tipo || '').trim();
      row.documento = String(row.documento || '').trim();
      const k = `${row.ano}|${row.mes}|${row.tipo}|${row.documento}`;
      // A regra única correta na Supabase é (ano, mes, tipo, documento).
      // Portanto, removemos duplicados internos do Excel pela mesma chave.
      if(row.tipo && row.documento && !uniqueMap.has(k)) uniqueMap.set(k, row);
    });
    const finalRows = Array.from(uniqueMap.values());

    const chunkSize = 400;

    for(let i=0; i<finalRows.length; i+=chunkSize){
      const chunk = finalRows.slice(i, i + chunkSize);

      // Depois que o índice antigo refaturamento_importado_uk foi removido,
      // a constraint correta refaturamento_importado_unique aceita este upsert.
      // Isso protege contra registros do mesmo mês que não tenham sido apagados por RLS/cache
      // e contra reprocessamento do mesmo arquivo.
      const ins = await state.supabase
        .from('refaturamento_importado')
        .upsert(chunk, { onConflict:'ano,mes,tipo,documento' });

      if(ins.error){
        if(statusEl) statusEl.textContent = 'Erro ao gravar mês: ' + ins.error.message;
        alert('Erro ao gravar o mês na Supabase: ' + ins.error.message);
        return;
      }
    }

    const prev = await state.supabase
      .from('meses_importados')
      .select('tem_refaturamento,tem_produtividade')
      .eq('mes', mes)
      .eq('ano', ano)
      .maybeSingle();

    await __replaceMesImportado({
      mes,
      ano,
      tem_refaturamento: true,
      tem_produtividade: !!prev.data?.tem_produtividade
    });

    state.annual[key] = { ...currentAnnualSummary(), snapshot: cloneMonthlySnapshot() };
    writeStorage('painel_ref_annual_v32', state.annual);
    state.selectedMonthKey = key;
    const sel = document.getElementById('monthViewSelect');
    if(sel) sel.value = key;
    await fetchRemoteMonthKeys();
    refreshMonthViewSelect();
    renderAll();

    if(statusEl) statusEl.textContent = `Mês ${mes}/${ano} substituído na Supabase com ${finalRows.length} registro(s).`;
    alert(`Mês ${mes}/${ano} substituído na Supabase com sucesso.\nRegistros gravados: ${finalRows.length}`);
  }catch(err){
    console.error(err);
    if(statusEl) statusEl.textContent = 'Erro ao substituir mês: ' + (err.message || err);
    alert('Erro ao substituir mês na Supabase. Veja o console.');
  }
}

function esc(v){ return String(v ?? '').replace(/[&<>"']/g, m => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[m])); }
function fmtMoney(v){ return Number(v || 0).toLocaleString('pt-BR',{minimumFractionDigits:2,maximumFractionDigits:2}); }
function parseDateCell(v){
  if(v instanceof Date && !isNaN(v)) return v.toISOString().slice(0,10);
  const m = String(v || '').match(/(\d{2})\/(\d{2})\/(\d{2,4})/);
  if(!m) return '';
  const y = m[3].length === 2 ? '20' + m[3] : m[3];
  return `${y}-${m[2]}-${m[1]}`;
}
function displayDate(v){ if(!v) return '-'; const p = String(v).split('-'); return p.length === 3 ? `${p[2]}/${p[1]}/${p[0]}` : v; }
function parseNumber(v){
  if(v == null || v === '') return 0;
  if(typeof v === 'number') return v;
  let s = String(v).trim().replace(/\s/g,'');
  if(s.includes('.') && s.includes(',')) s = s.replace(/\./g,'').replace(',','.');
  else if(s.includes(',')) s = s.replace(',','.');
  const n = Number(s);
  return Number.isFinite(n) ? n : 0;
}
function toInputDate(v){
  const s = String(v || '').trim();
  if(!s) return '';
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
  const m = s.match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
  if (m) return `${m[3]}-${m[2]}-${m[1]}`;
  return '';
}
function monthKey(v){
  const iso = toInputDate(v);
  return iso ? iso.slice(0,7) : '';
}
function classifyStatus(reqDate, baixaDate){
  const req = toInputDate(reqDate);
  const baixa = toInputDate(baixaDate);

  // Sem data de solicitação = continua sendo "sem solicitação".
  if(!req) return 'empty';

  // Se a baixa ainda não veio do Excel/Supabase, NÃO marcar como mês diferente.
  // Antes isso virava falso positivo, porque comparava solicitação preenchida com baixa vazia.
  if(!baixa) return 'ok';

  return req.slice(0,7) === baixa.slice(0,7) ? 'ok' : 'bad';
}
function statusTag(status){
  if(status === 'ok') return '<span class="tag ok">Mês correto</span>';
  if(status === 'bad') return '<span class="tag bad">Mês diferente</span>';
  return '<span class="tag neutral">Sem solicitação</span>';
}
function normalizeText(v){ return String(v || '').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().trim(); }
function upper(v){ return normalizeText(v).toUpperCase(); }
function isSerie80(cte){ const t = String(cte || '').replace(/\s/g,''); return t.includes('-80-') || t.includes('-81-'); }
function tailDigits(v){ const m = String(v || '').match(/(\d+)$/); return m ? m[1] : ''; }
function docTokens(v){
  return (String(v || '').match(/\d+/g) || [])
    .map(x => String(x).trim())
    .filter(Boolean)
    .map(x => x.replace(/^0+/,'') || '0');
}
function sectorNormalize(v){
  const parts = parseReducedSectors(v);
  return parts.length ? parts.join('/') : 'NÃO IDENTIFICADO';
}
function parseReducedSectors(v){
  const s = upper(v).replace(/%/g,' ').replace(/E/g,'/').replace(/,/g,'/');
  const chunks = s.split('/').map(x => x.trim()).filter(Boolean);
  const sectors = [];
  for(let part of chunks){
    part = part.replace(/\d+/g,' ').replace(/\s+/g,' ').trim();
    if(!part) continue;
    if(part.includes('CLIENTES')) part = part.replace('CLIENTES','CLIENTE');
    if(part.includes('FATURAMENTO')) sectors.push('FATURAMENTO');
    else if(part.includes('COMERCIAL')) sectors.push('COMERCIAL');
    else if(part.includes('FINANCEIRO')) sectors.push('FINANCEIRO');
    else if(part.includes('CLIENTE')) sectors.push('CLIENTE');
    else if(part.includes('PCO')) sectors.push('PCO');
    else if(part.includes('RODOPAR')) sectors.push('RODOPAR');
  }
  return [...new Set(sectors)];
}
function sectorFromTitle(text){
  const u = upper(text);
  const idx = u.indexOf('FRETES REFATURADOS');
  if(idx < 0) return '';
  let name = u.slice(idx + 'FRETES REFATURADOS'.length).trim();
  name = name.replace(/^[\-:\.\s]+/, '').trim();
  if(name.startsWith('CLIENTES')) name = 'CLIENTE';
  if(name.startsWith('CLIENTE')) name = 'CLIENTE';
  return name || '';
}
function allSectorNames(){
  const set = new Set();
  state.setores.forEach(s => s.setor && set.add(s.setor));
  state.refaturados.forEach(r => parseReducedSectors(r.reduzido).forEach(x => set.add(x)));
  state.substitutos.forEach(r => parseReducedSectors(r.reduzido).forEach(x => set.add(x)));
  return Array.from(set).filter(Boolean).sort();
}
function clientGroup(name){
  let s = upper(name || '');
  if(!s) return 'SEM CLIENTE';
  s = s.replace(/\bLTDA\b/g,'').replace(/\bS\/A\b/g,'').replace(/\bSA\b/g,'').replace(/\bEIRELI\b/g,'').replace(/\bINDUSTRIA\b/g,'').replace(/\bCOMERCIO\b/g,'').replace(/\bALIMENTOS\b/g,'').replace(/\bDO BRASIL\b/g,' BRASIL ').replace(/\d+/g,'').replace(/\s+/g,' ').trim();
  if(s.includes('NESTLE')) return 'NESTLE';
  if(s.includes('GAROTO')) return 'GAROTO';
  if(s.includes('MARS')) return 'MARS';
  if(s.includes('SEARA')) return 'SEARA';
  if(s.includes('STELLA D ORO')) return 'STELLA D ORO';
  if(s.includes('MCCAIN')) return 'MCCAIN';
  if(s.includes('NEUGEBAUER')) return 'NEUGEBAUER';
  if(s.includes('COLGATE')) return 'COLGATE';
  if(s.includes('NISSIN')) return 'NISSIN';
  if(s.includes('JBS')) return 'JBS';
  if(s.includes('AURORA')) return 'AURORA';
  if(s.includes('MINERVA')) return 'MINERVA';
  if(s.includes('FRIMESA')) return 'FRIMESA';
  return s || 'SEM CLIENTE';
}
// Normaliza rótulos históricos sem alterar a observação original.
function canonicalRefReason(value){
  const raw=String(value||'').trim();
  const n=normalizeText(raw);
  if(['valor incorreto na tabela','valor incorreto','valor incorreto cliente','frete minimo','frete incorreto','erro de valor - cliente'].includes(n))return 'Frete incorreto';
  if(['alteracao no transporte','observacao incorreta'].includes(n))return 'observação incorreta';
  if(['cnpj incorreto','cnpj invertido','remetente incorreto'].includes(n))return 'remetente incorreto';
  return raw;
}
function inferReasonFromText(text){
  const original = String(text || '').trim();
  const t = normalizeText(original);
  if(!t) return '';

  // O relatório costuma trazer primeiro a referência do documento e, no final,
  // o erro efetivo. Ex.: "NF DE PALLET ... SUBSTITUÍDO DO CTE ... - SOMOU ICMS".
  // Por isso, a justificativa final deve ter prioridade sobre palavras presentes
  // apenas na descrição da nota relacionada.
  const explicitParts = [];
  const afterSubstituido = original.match(/(?:substitu[ií]d[oa]|substituto)\s+(?:do\s+)?ct-?e[^-–—:]*[-–—:]\s*(.+)$/i);
  if(afterSubstituido?.[1]) explicitParts.push(afterSubstituido[1]);

  const separators = original.split(/\s[-–—:]\s/).map(v => v.trim()).filter(Boolean);
  if(separators.length > 1) explicitParts.push(separators[separators.length - 1]);

  function classify(value, allowDocumentContext = true){
    const valueNorm = normalizeText(value);
    if(!valueNorm) return '';

    // Prioriza a causa explícita e os motivos padronizados antes de termos genéricos.
    if(/(?:alteracao|erro|incorrecao) (?:na|da|de) observacao|observacao (?:incorreta|errada)|alteracao no transporte/.test(valueNorm))return 'observação incorreta';
    if(/(?:cnpj (?:incorreto|errado|invertido)|cnpj do remetente|remetente (?:incorreto|errado))/.test(valueNorm))return 'remetente incorreto';
    if(/(?:frete minimo|valor minimo de frete|tabela de frete|valor (?:incorreto|errado|divergente)|frete (?:incorreto|errado|divergente)|erro (?:no|de) frete)/.test(valueNorm))return 'Frete incorreto';

    // Quando o texto informa dois erros, mantém a causa composta em vez de
    // deixar a referência à NF capturar o registro como nota fiscal indevida.
    const hasValorError = /\bvalor\b/.test(valueNorm) && /(incorret|errad|divergent)/.test(valueNorm);
    const hasEmissionError = /emissao/.test(valueNorm) && /(incorret|errad|indevid)/.test(valueNorm);
    if(hasValorError && hasEmissionError) return 'valor incorreto e emissão indevida';

    // Regras mais específicas e conclusivas devem vir antes das referências
    // documentais (pallet, NF etc.).
    const priorityRules = [
      { reason:'cliente cancelou a nota fiscal', terms:['cliente cancelou a nota','cliente cancelou nota','cliente cancelou a nf','cliente cancelou nf','cancelamento da nota pelo cliente','nota cancelada pelo cliente'] },
      { reason:'alteração do CT-e base', terms:['alteracao do cte base','alteracao do ct-e base','alterar o cte base','alterar o ct-e base','motivo de alteracao do cte base','motivo de alteracao do ct-e base'] },
      { reason:'falta de notas fiscais', terms:['faltou nota','faltou notas','faltaram notas','faltou 1 nota','falta de nota','falta de notas','notas faltantes','nf faltante','nfs faltantes'] },
      { reason:'imposto incorreto', terms:['somou icms indevidamente','icms indevido','icms incorreto','icms errado','icms calculado indevidamente','imposto indevido','imposto incorreto','cst incorreto','cst incorreta','cst errado','cst errada','cst divergente'] },
      // Motivos efetivos têm prioridade sobre referências documentais como "NF pallet 397133".
      { reason:'valor incorreto', terms:['valor incorreto','valor errado','valor divergente'] },
      { reason:'nota fiscal de pallet', terms:['nota fiscal de pallet incorreta','nf de pallet incorreta','erro nf pallet','erro nota pallet','motivo nota fiscal de pallet','motivo nf pallet'] },
      { reason:'nota fiscal indevida', terms:['nota incorreta','nf incorreta','nota fiscal incorreta','nota fiscal indevida','nf indevida','nota indevida','documento fiscal indevido'] },
      { reason:'pagador incorreto', terms:['pagador incorreto','pagador errado','tomador incorreto','tomador errado','tomador divergente'] },
      { reason:'valor incorreto na tabela', terms:['valor incorreto na tabela','valor de tabela incorreto','tabela incorreta','tarifa incorreta','valor tabela'] },
      { reason:'peso incorreto', terms:['peso incorreto','peso divergente','peso errado'] },
      { reason:'filial incorreta', terms:['filial incorreta','filial errada','filial divergente'] },
      { reason:'CNPJ incorreto', terms:['cnpj incorreto','cnpj errado','cnpj divergente','cnpj invalido','cnpj inválido'] },
      { reason:'pedágio incorreto', terms:['pedagio incorreto','pedagio errado','valor de pedagio','referente a pedagio','referente ao pedagio','pedagio','pedágio'] },
      { reason:'pis/cofins', terms:['pis/cofins','pis / cofins','pis /cofins','pis/ cofins','pis cofins','pis e cofins','cofins'] },
      { reason:'advalorem', terms:['advalorem','ad valorem'] },
      { reason:'CT-e base incorreto', terms:['cte base errado','ct-e base errado','cte base incorreto','ct-e base incorreto','vinculado ao cte base errado','vinculado ao ct-e base errado','vinculado ao cte errado'] },
      { reason:'valor incorreto e emissão indevida', terms:['valor e emissao incorretos','valor e emissao incorreto','valor e emissao errados','valor e tipo de emissao incorretos'] },
      { reason:'sem preenchimento', terms:['sem preenchimento','nao preenchido','faltou preenchimento','campo em branco'] }
    ];

    for(const rule of priorityRules){
      if(rule.terms.some(term => valueNorm.includes(normalizeText(term)))) return canonicalRefReason(rule.reason);
    }

    // Só considera a palavra pallet isoladamente quando estamos analisando o
    // texto completo e não existe uma justificativa final mais específica.
    if(allowDocumentContext && (valueNorm.includes('pallet') || valueNorm.includes('palete'))){
      const palletIsExplicitError = /(?:pallet|palete).{0,35}(?:incorret|indevid|errad|divergent)/.test(valueNorm) || /(?:incorret|indevid|errad|divergent).{0,35}(?:pallet|palete)/.test(valueNorm);
      if(palletIsExplicitError) return 'nota fiscal de pallet';
    }

    // Motivos cadastrados continuam sendo reconhecidos, mas somente após as
    // regras conclusivas acima para não capturar uma referência incidental.
    for(const item of (state.reasons || [])){
      const n = normalizeText(item);
      if(n && valueNorm.includes(n)) return canonicalRefReason(item);
    }

    if(/\bpis\b/.test(valueNorm) || /\bcofins\b/.test(valueNorm)) return 'pis/cofins';
    if(/\bcst\b/.test(valueNorm) && /(incorret|errad|divergent)/.test(valueNorm)) return 'imposto incorreto';
    if(valueNorm.includes('tomador') || valueNorm.includes('pagador')) return 'pagador incorreto';
    if(valueNorm.includes('icms') || valueNorm.includes('imposto')) return 'imposto incorreto';
    if(valueNorm.includes('nf') || valueNorm.includes('nota fiscal')) return 'nota fiscal indevida';
    return '';
  }

  // Primeiro lê apenas o trecho que descreve o erro efetivo.
  for(const part of explicitParts){
    const result = classify(part, false);
    if(result) return result;
  }

  // Se não houver justificativa conclusiva no final, analisa o texto completo.
  return classify(original, true);
}

// Diferencia ausência real de observação de texto preenchido ainda não reconhecido.
function resolveReason(text, manualReason = ''){
  // O motivo salvo/validado prevalece sobre qualquer sugestão automática.
  const manual = String(manualReason || '').trim();
  if(manual) return canonicalRefReason(manual);
  const automaticReason = inferReasonFromText(text);
  if(automaticReason) return canonicalRefReason(automaticReason);

  return String(text || '').trim() ? 'Não identificado' : 'Sem preenchimento';
}
function getManual(cte){ return state.manual[cte] || {}; }
function saveManual(cte, payload){
  state.manual[cte] = { ...(state.manual[cte] || {}), ...(payload || {}) };
  writeStorage('painel_ref_manual_v30', state.manual);
}

function toSqlDate(brDate){
  const v = String(brDate || '').trim();
  if(!v) return null;
  if(/^\d{4}-\d{2}-\d{2}$/.test(v)) return v;
  const m = v.match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
  if(m) return `${m[3]}-${m[2]}-${m[1]}`;
  return null;
}

function mapManualRowFromSupabase(row){
  if(!row) return null;
  const cte = String(row.documento || row.cte || '').trim();
  if(!cte) return null;

  return {
    cte,
    payload: {
      requestDate: toInputDate(row.solicitacao || ''),
      reason: row.motivo || '',
      detail: row.detalhamento || '',
      audit: String(row.auditoria || 'nao').toLowerCase() === 'sim' ? 'sim' : 'nao'
    }
  };
}

async function loadManualFromSupabase(){
  if(!ensureSupabaseConnected()) return false;
  const { data, error } = await state.supabase
    .from('refaturamento_manual')
    .select('*');

  if(error){
    console.error('Erro carregando refaturamento_manual:', error);
    return false;
  }

  (data || []).forEach(row => {
    const mapped = mapManualRowFromSupabase(row);
    if(mapped) saveManual(mapped.cte, mapped.payload);
  });

  return true;
}

async function saveManualToSupabase(cte, payload){
  if(!ensureSupabaseConnected()){
    return { ok:false, message:'Supabase não configurada.' };
  }

  const solicitacaoSql = toInputDate(payload.requestDate) || null;

  const row = {
    documento: String(cte || '').trim(),
    solicitacao: solicitacaoSql,
    motivo: String(payload.reason || '').trim(),
    detalhamento: String(payload.detail || '').trim(),
    auditoria: String(payload.audit || 'nao').toLowerCase() === 'sim' ? 'sim' : 'nao'
  };

  // A coluna documento tem UNIQUE no Supabase. Atualiza ou cria atomicamente,
  // sem excluir o registro anterior caso a escrita falhe.
  const { error } = await state.supabase
    .from('refaturamento_manual')
    .upsert([row], { onConflict:'documento' });

  if(error){
    console.error('Erro salvando refaturamento_manual:', error);
    return { ok:false, message:error.message || 'Erro ao salvar na Supabase.' };
  }

  return { ok:true };
}
function destroyChart(name){ if(state.charts[name]) state.charts[name].destroy(); }
function makeBarChart(id, labels, data, horizontal=false, label='Valor'){
  destroyChart(id);
  const ctx = document.getElementById(id);
  if(!ctx) return;
  const safeLabels = labels.map(l => {
    const s = String(l);
    return horizontal && s.length > 18 ? s.slice(0,18) + '…' : s;
  });
  state.charts[id] = new Chart(ctx, {
    type:'bar',
    data:{ labels:safeLabels, datasets:[{ label, data }] },
    options:{
      indexAxis: horizontal ? 'y' : 'x',
      responsive:true, maintainAspectRatio:false,
      layout:{ padding: horizontal ? { right: 70 } : { top: 10 } },
      plugins:{
        legend:{ labels:{ color:'#fff' } },
        tooltip:{
          callbacks:{
            title:(items)=>{
              if(!items.length) return '';
              return String(labels[items[0].dataIndex] ?? '');
            },
            label:(ctx)=> `${label}: ${label === 'Quantidade' ? ctx.raw : fmtMoney(ctx.raw)}`
          }
        },
        datalabels:{
          color:'#ffffff',
          backgroundColor: horizontal ? 'rgba(8,16,29,.88)' : 'transparent',
          borderRadius: horizontal ? 4 : 0,
          padding: horizontal ? {top:2,right:4,bottom:2,left:4} : 0,
          clamp:false,
          clip:false,
          anchor: horizontal ? 'end' : 'center',
          align: horizontal ? 'right' : 'center',
          offset: horizontal ? 8 : 0,
          textAlign: horizontal ? 'left' : 'center',
          formatter:v => label === 'Quantidade' ? v : fmtMoney(v),
          display: horizontal ? true : (labels.length <= 6 && labels.every(l => String(l).length <= 16))
        }
      },
      scales:{
        x:{ ticks:{ color:'#cfe0ff' }, grid:{ color:'rgba(255,255,255,.05)' } },
        y:{ ticks:{ color:'#cfe0ff' }, grid:{ color:'rgba(255,255,255,.05)' } }
      }
    }
  });
}

function makePieChart(id, labels, data, label='Quantidade'){
  destroyChart(id);
  const ctx = document.getElementById(id);
  if(!ctx) return;
  const values = (data || []).map(v => Number(v || 0));
  const total = values.reduce((a,b)=>a+b,0);
  state.charts[id] = new Chart(ctx, {
    type:'doughnut',
    data:{
      labels:(labels || []).map(x => String(x)),
      datasets:[{ label, data:values }]
    },
    options:{
      responsive:true,
      maintainAspectRatio:false,
      plugins:{
        legend:{ labels:{ color:'#fff' }, position:'bottom' },
        tooltip:{
          callbacks:{
            label:(ctx)=> {
              const val = Number(ctx.raw || 0);
              const pct = total ? ((val * 100) / total).toFixed(1).replace('.', ',') : '0,0';
              return `${ctx.label}: ${label === 'Valor' ? fmtMoney(val) : val} (${pct}%)`;
            }
          }
        },
        datalabels:{
          color:'#fff',
          formatter:(v)=> total ? `${((Number(v||0)*100)/total).toFixed(0)}%` : '',
          display:(ctx)=> total && Number(ctx.dataset.data[ctx.dataIndex] || 0) > 0
        }
      }
    }
  });
}

function normalizeHeader(value){
  return upper(value)
    .replace(/\s+/g,' ')
    .replace(/[_\-]/g,' ')
    .trim();
}
function rowHasText(row, txt){
  return row.some(v => normalizeHeader(v).includes(txt));
}
function findHeaderMap(row){
  const map = {};
  row.forEach((cell, idx) => {
    const h = normalizeHeader(cell);
    if(!h) return;
    map[h] = idx;
  });
  return map;
}
function getByMap(row, map, candidates){
  for(const c of candidates){
    for(const key of Object.keys(map)){
      if(key === c || key.includes(c)){
        return row[map[key]];
      }
    }
  }
  return '';
}


function parseWorkbook(workbook){
  state.sheets = workbook.sheetNames ? workbook.sheetNames : workbook.SheetNames;
  state.substitutos = [];
  state.refaturados = [];
  state.setores = [];

  const sheetName = state.sheets[0];
  const ws = workbook.Sheets[sheetName];
  const rows = XLSX.utils.sheet_to_json(ws, { header:1, raw:true, defval:'' });

  let mode = '';
  let currentSector = '';
  
  for(let i=0; i<rows.length; i++){
    const row = rows[i] || [];
    const rowText = row.map(v => String(v ?? '')).join(' ');
    const rowUp = upper(rowText);
    const first = normalizeHeader(row[0]);

    if(first === 'DOCUMENTOS SUBSTITUTOS'){ mode = 'SUBSTITUTOS'; currentSector=''; continue; }
    if(first === 'DOCUMENTOS REFATURADOS'){ mode = 'REFATURADOS'; currentSector=''; continue; }
    if(rowUp.includes('DESCONTOS EM FATURAS')){ mode = 'SETORES'; currentSector=''; continue; }
    if(rowUp.includes('FRETES REFATURADOS')){ mode = 'SETORES'; currentSector = sectorFromTitle(rowText); continue; }

    if(mode === 'SUBSTITUTOS'){
      if(rowUp.includes('DATA_SUBST') || rowUp.includes('DATA SUBST') || rowUp.includes('DATA_SUBSTITUTO')) continue;
      const substituto = String(row[2] || '').trim();
      if(!/^\d+-\d+-\d+$/.test(substituto)) continue;

      const tomSub = String(row[1] || '').trim();
      const original = String(row[7] || '').trim();
      const tomOrig = String(row[6] || '').trim();

      state.substitutos.push({
        dataSubstituto: parseDateCell(row[0]),
        tomadorSubstituto: tomSub,
        substituto,
        freteSubstituto: parseNumber(row[3]),
        dataOriginal: parseDateCell(row[4]),
        operadorOriginal: String(row[5] || '').trim(),
        tomadorOriginal: tomOrig,
        original,
        freteOriginal: parseNumber(row[8]),
        diferenca: parseNumber(row[9]),
        reduzido: sectorNormalize(row[10]),
        motivoBaixa: String(row[11] || '').trim(),
        clientGroup: clientGroup(tomSub || tomOrig),
        originalTail: (tailDigits(original) || '').replace(/^0+/,'') || '0',
        debit: 0
      });
      continue;
    }

    if(mode === 'REFATURADOS'){
      if(rowUp.includes('DATA_REFAT') || rowUp.includes('DATA REFAT') || rowUp.includes('DATA_REFATURADO')) continue;
      const refaturado = String(row[2] || '').trim();
      if(!/^\d+-\d+-\d+$/.test(refaturado)) continue;

      const tomRef = String(row[1] || '').trim();
      const original = String(row[7] || '').trim();
      const tomOrig = String(row[6] || '').trim();

      state.refaturados.push({
        dataRefaturado: parseDateCell(row[0]),
        tomadorRefaturado: tomRef,
        refaturado,
        freteRefaturado: parseNumber(row[3]),
        dataOriginal: parseDateCell(row[4]),
        operadorOriginal: String(row[5] || '').trim(),
        tomadorOriginal: tomOrig,
        original,
        freteOriginal: parseNumber(row[8]),
        diferenca: parseNumber(row[9]),
        reduzido: sectorNormalize(row[10]),
        motivoBaixa: String(row[11] || '').trim(),
        clientGroup: clientGroup(tomRef || tomOrig),
        originalTail: (tailDigits(original) || '').replace(/^0+/,'') || '0',
        debit: 0,
        userSetor: '',
        setorLancamento: ''
      });
      continue;
    }

    if(mode === 'SETORES'){
      if(rowUp.includes('FRETES REFATURADOS')){
        currentSector = sectorFromTitle(rowText);
        continue;
      }

      if(!currentSector) continue;
      if(rowUp.includes('DATA DOCTO CLIENTE DEBITO')) continue;

      const date = parseDateCell(row[0]);
      const docto = String(row[1] || '').trim();
      const cliente = String(row[2] || '').replace(/\s*-\s*AVISO:.*/i,'').replace(/\s+CONF\..*/i,'').trim();
      const debit = parseNumber(row[3]);
      // Nos blocos válidos (a 2ª ocorrência), o layout é:
      // Data | Docto | Cliente | Débito | Crédito | Documento | Usuário
      const documentosPadrao = docTokens(row[5]);
      const documentos = documentosPadrao.length ? documentosPadrao : (/^\s*\d+(?:-\d+)+\s*$/.test(String(row[4] ?? '')) ? docTokens(row[4]) : []);
      const usuario = String(row[6] || '').trim();

      if(!date || !docto || !cliente) continue;
      if(!documentos || !documentos.length) continue;
      if(debit === 0) continue;

      state.setores.push({
        data: date,
        docto,
        cliente,
        debit,
        documentos,
        usuario,
        setor: currentSector,
        clientGroup: clientGroup(cliente)
      });
    }
  }

  const setorIndex = new Map();
  for(const s of state.setores){
    for(const d of s.documentos){
      const key = (String(d).replace(/^0+/,'') || '0');
      if(!setorIndex.has(key)) setorIndex.set(key, []);
      setorIndex.get(key).push(s);
    }
  }

  for(const r of state.refaturados){
    const key = (r.originalTail || '').replace(/^0+/,'') || '0';
    let hits = setorIndex.get(key) || [];
    if(!hits.length){
      hits = [];
      for(const [doc, rows] of setorIndex.entries()){
        if(String(doc).endsWith(key) || key.endsWith(String(doc))){
          hits.push(...rows);
        }
      }
    }
    if(hits.length){
      const hit = hits[0];
      r.debit = hit.debit;
      r.userSetor = hit.usuario;
      r.setorLancamento = hit.setor;
      if(r.reduzido === 'NÃO IDENTIFICADO') r.reduzido = hit.setor;
    }
  }
}

function setorDebitoRows(){
  const m = new Map();
  for(const s of state.setores) m.set(s.setor, (m.get(s.setor) || 0) + Number(s.debit || 0));
  return Array.from(m.entries()).map(([setor, valor])=>({setor, valor})).sort((a,b)=>b.valor-a.valor);
}


function renderTopInfo(){
  const totalDebito = state.setores.reduce((s,x)=>s+Number(x.debit||0),0);
  document.getElementById('chipSheets').textContent = `${state.sheets.length} abas`;
  document.getElementById('chipRef').textContent = `${state.refaturados.length} refaturados`;
  document.getElementById('chipSub').textContent = `${state.substitutos.length} substitutos`;
  const firstSector = allSectorNames()[0] || 'setor';
  document.getElementById('chipFat').textContent = `${state.setores.filter(s => s.setor === firstSector).length} ${firstSector.toLowerCase()}`;
  document.getElementById('chipTotal').textContent = fmtMoney(totalDebito);
  document.getElementById('subtitle').textContent = state.sheets.length
    ? `Excel carregado com ${state.sheets.length} aba(s). Refaturados: ${state.refaturados.length}. Substitutos: ${state.substitutos.length}.`
    : 'Importe o Excel para iniciar a leitura.';
}

function renderKPIs(){
  const totalRefaturado = state.setores.reduce((s,x)=>s+Number(x.debit||0),0);
  const totalSub = state.substitutos.reduce((s,x)=>s+Number(x.freteSubstituto||0),0);
  const totalGeral = totalRefaturado + totalSub;
  const noReq = state.refaturados.filter(r => !getManual(r.refaturado).requestDate).length;
  const badMonth = state.refaturados.filter(r => classifyStatus(getManual(r.refaturado).requestDate || '', r.dataRefaturado) === 'bad').length;

  document.getElementById('kpiGrid').innerHTML = `
    <div class="kpi"><div class="label">Refaturado total</div><div class="value">${fmtMoney(totalRefaturado)}</div><div class="hint">Soma do campo Débito dos blocos FRETES REFATURADOS</div></div>
    <div class="kpi"><div class="label">Valor total</div><div class="value">${fmtMoney(totalGeral)}</div><div class="hint">Refaturado + substituto</div></div>
    <div class="kpi"><div class="label">Frete substituto total</div><div class="value">${fmtMoney(totalSub)}</div><div class="hint">Soma do campo FRETE_SUBSTITUTO</div></div>
    <div class="kpi"><div class="label">Mês diferente</div><div class="value">${badMonth}</div><div class="hint">Solicitação x baixa</div></div>
  `;
}

function renderSummaryBoxes(){
  if(!state.sheets.length){
    document.getElementById('resumoBox').textContent = 'Nenhum arquivo importado ainda.';
    document.getElementById('alertasBox').textContent = 'Sem análise enquanto nenhum arquivo foi importado.';
    document.getElementById('tbodyDashSetor').innerHTML = `<tr><td colspan="2" class="center muted">Sem dados</td></tr>`;
    return;
  }

  const totalRef = state.setores.reduce((s,x)=>s+Number(x.debit||0),0);
  const totalSub = state.substitutos.reduce((s,x)=>s+Number(x.freteSubstituto||0),0);
  const totalGeral = totalRef + totalSub;

  document.getElementById('resumoBox').innerHTML = `
    Refaturado total: <strong>${fmtMoney(totalRef)}</strong><br>
    Valor total: <strong>${fmtMoney(totalGeral)}</strong><br>
    Frete substituto total: <strong>${fmtMoney(totalSub)}</strong><br>
    Fórmula: <strong>refaturado + substituto</strong>
  `;

  document.getElementById('alertasBox').innerHTML = `
    Série 80/81 sem solicitação: <strong>${state.refaturados.filter(r => !getManual(r.refaturado).requestDate).length}</strong><br>
    Baixas em mês diferente: <strong>${state.refaturados.filter(r => classifyStatus(getManual(r.refaturado).requestDate || '', r.dataRefaturado) === 'bad').length}</strong><br>
    Faturamento: <strong>${state.setores.filter(s => s.setor === 'FATURAMENTO').length}</strong> linhas<br>
    Demais setores: <strong>${state.setores.filter(s => s.setor !== 'FATURAMENTO').length}</strong> linhas
  `;

  const setores = setorDebitoRows();
  document.getElementById('tbodyDashSetor').innerHTML = setores.length
    ? setores.map(x => `<tr><td>${esc(x.setor)}</td><td>${fmtMoney(x.valor)}</td></tr>`).join('')
    : `<tr><td colspan="2" class="center muted">Sem dados</td></tr>`;
}

function currentRowsFiltered(){
  const search = normalizeText(document.getElementById('filterSearch').value || '');
  const type = document.getElementById('filterTipo').value;
  const status = document.getElementById('filterStatus').value;
  const only80 = document.getElementById('filterSerie80').value === 'sim';

  let rows = [];
  if(type === 'substituto') rows = state.substitutos.map(r => ({...r, kind:'substituto', cte:r.substituto, date:r.dataSubstituto, client:r.tomadorSubstituto}));
  else if(type === 'refaturado') rows = state.refaturados.map(r => ({...r, kind:'refaturado', cte:r.refaturado, date:r.dataRefaturado, client:r.tomadorRefaturado}));
  else rows = [
    ...state.refaturados.map(r => ({...r, kind:'refaturado', cte:r.refaturado, date:r.dataRefaturado, client:r.tomadorRefaturado})),
    ...state.substitutos.map(r => ({...r, kind:'substituto', cte:r.substituto, date:r.dataSubstituto, client:r.tomadorSubstituto}))
  ];

  return rows.filter(r => {
    const req = getManual(r.cte).requestDate || '';
    const st = classifyStatus(req, r.date);
    const mSearch = !search || normalizeText(r.cte).includes(search) || normalizeText(r.client).includes(search) || normalizeText(r.operadorOriginal || r.userSetor).includes(search) || normalizeText(r.motivoBaixa).includes(search);
    const mStatus = status === 'todos' || st === status;
    const m80 = !only80 || isSerie80(r.cte);
    return mSearch && mStatus && m80;
  });
}

function renderRecordsTable(){
  const rows = currentRowsFiltered();
  const size = __PAG_REF.size;
  const pages = Math.max(1, Math.ceil(rows.length / size));
  __PAG_REF.registros = Math.min(Math.max(1, __PAG_REF.registros || 1), pages);
  const start = (__PAG_REF.registros - 1) * size;
  const pageRows = rows.slice(start, start + size);
  document.getElementById('tbodyRegistros').innerHTML = pageRows.length ? pageRows.map(r => {
    const req = getManual(r.cte).requestDate || '';
    const st = classifyStatus(req, r.date);
    return `
      <tr>
        <td>${esc(r.kind)}</td>
        <td><strong>${esc(r.cte)}</strong></td>
        <td>${esc(r.original || '-')}</td>
        <td>${esc(r.client || '-')}</td>
        <td>${esc(r.userSetor || r.operadorOriginal || '-')}</td>
        <td>${esc(r.setorLancamento || r.reduzido || '-')}</td>
        <td>${displayDate(r.date)}</td>
        <td>${fmtMoney(r.debit || 0)}</td>
        <td>${fmtMoney(r.freteOriginal || 0)}</td>
        <td>${fmtMoney(r.freteRefaturado || 0)}</td>
        <td>${fmtMoney(r.freteSubstituto || 0)}</td>
        <td>${esc(r.motivoBaixa || '-')}</td>
      </tr>
    `;
  }).join('') : `<tr><td colspan="12" class="center muted">Sem registros</td></tr>`;
  __ensurePager('tbodyRegistros', rows.length, __PAG_REF.registros, size, (p)=>{ __PAG_REF.registros = p; renderRecordsTable(); });
}

function renderConciliationTables(){
  const withoutReq = state.refaturados.filter(r => !getManual(r.refaturado).requestDate);
  const badMonth = state.refaturados.filter(r => classifyStatus(getManual(r.refaturado).requestDate || '', r.dataRefaturado) === 'bad');

  document.getElementById('tbodySemSolicitacao').innerHTML = withoutReq.length
    ? withoutReq.map(r => `<tr><td>${esc(r.refaturado)}</td><td>${esc(r.tomadorRefaturado || '-')}</td><td>${displayDate(r.dataRefaturado)}</td><td>${fmtMoney(r.debit || 0)}</td></tr>`).join('')
    : `<tr><td colspan="4" class="center muted">Nenhum registro</td></tr>`;

  document.getElementById('tbodyMesDiferente').innerHTML = badMonth.length
    ? badMonth.map(r => `<tr><td>${esc(r.refaturado)}</td><td>${esc(r.tomadorRefaturado || '-')}</td><td>${displayDate(getManual(r.refaturado).requestDate || '')}</td><td>${displayDate(r.dataRefaturado)}</td><td>${statusTag('bad')}</td></tr>`).join('')
    : `<tr><td colspan="5" class="center muted">Nenhum registro</td></tr>`;
}

function motivoFinal(rec){
  const manual = getManual(rec.refaturado || rec.substituto);
  return resolveReason(rec.motivoBaixa, manual.reason);
}

function motivosAggregate(){
  const map = new Map();
  const ensure = motivo => {
    const key = canonicalRefReason(motivo || 'Sem preenchimento') || 'Sem preenchimento';
    if(!map.has(key)) map.set(key, {
      motivo:key,
      qtdRef:0,
      qtdSub:0,
      qtd:0,
      ref:0,
      sub:0,
      impacto:0
    });
    return map.get(key);
  };

  for(const r of (state.refaturados || [])){
    const item = ensure(motivoFinal(r));
    item.qtdRef += 1;
    item.ref += Number(r.freteRefaturado || 0);
  }

  for(const r of (state.substitutos || [])){
    const manual = getManual(r.substituto || r.cte || r.documento);
    const motivo = resolveReason(r.motivoBaixa, manual.reason);
    const item = ensure(motivo);
    item.qtdSub += 1;
    item.sub += Number(r.freteSubstituto || 0);
  }

  for(const item of map.values()){
    item.qtd = item.qtdRef + item.qtdSub;
    item.impacto = item.ref + item.sub;
  }

  return Array.from(map.values()).sort((a,b)=>
    b.impacto-a.impacto || b.qtd-a.qtd || a.motivo.localeCompare(b.motivo,'pt-BR')
  );
}

function renderMotivosView(){
  const motivos = motivosAggregate();
  const totalRefaturado = motivos.reduce((s,x)=>s+x.ref,0);
  const totalSubstituto = motivos.reduce((s,x)=>s+x.sub,0);

  makeBarChart('chartOriginalRefSubs',
    ['Total','Refaturado','Substituto'],
    [totalRefaturado + totalSubstituto, totalRefaturado, totalSubstituto]
  );

  const porQtd = motivos.slice().sort((a,b)=>b.qtd-a.qtd || b.impacto-a.impacto);
  const porValor = motivos.slice().sort((a,b)=>b.impacto-a.impacto || b.qtd-a.qtd);
  makeBarChart('chartMotivosQtd', porQtd.slice(0,10).map(x=>x.motivo), porQtd.slice(0,10).map(x=>x.qtd), true, 'Quantidade');
  makeBarChart('chartMotivosValor', porValor.slice(0,10).map(x=>x.motivo), porValor.slice(0,10).map(x=>x.impacto), true, 'Impacto total');

  document.getElementById('tbodyMotivos').innerHTML = motivos.length
    ? motivos.map(x => `<tr>
        <td>${esc(x.motivo)}</td>
        <td>${x.qtdRef}</td>
        <td>${fmtMoney(x.ref)}</td>
        <td>${x.qtdSub}</td>
        <td>${fmtMoney(x.sub)}</td>
        <td>${fmtMoney(x.impacto)}</td>
      </tr>`).join('')
    : `<tr><td colspan="7" class="center muted">Sem dados</td></tr>`;
}


function usuariosErroAggregate(){

  const map = new Map();
  const usados = new Set();

  const rows = getUsuariosReasonDetailRows('TODOS') || [];

  rows.forEach(r => {

    const user = prodNorm(r.usuario || '');
    if(!user) return;

    const tipo = String(r.tipo || '').toLowerCase().includes('sub')
      ? 'sub'
      : 'ref';

    const cte = String(r.cte || '').trim();

    const key = `${user}|${tipo}|${cte}`;
    if(usados.has(key)) return;
    usados.add(key);

    if(!map.has(user)){
      map.set(user,{
        user,
        qtdRef:0,
        qtdSub:0,
        qty:0,
        refaturado:0,
        substituto:0,
        total:0
      });
    }

    const item = map.get(user);
    const valor = Number(r.valor || 0);

    if(tipo === 'sub'){
      item.qtdSub += 1;
      item.substituto += valor;
    }else{
      item.qtdRef += 1;
      item.refaturado += valor;
    }

    item.qty = item.qtdRef + item.qtdSub;
    item.total = item.refaturado + item.substituto;

  });

  // Incluir usuários da produtividade e do cadastro, mesmo sem erros no período.
  const registrados=new Set();
  monitoredProdUsers().forEach(u=>registrados.add(prodNorm(u)));
  (state.prodRows||[]).forEach(r=>registrados.add(prodNorm(r.usuario)));
  registrados.forEach(user=>{
    if(!user||map.has(user))return;
    map.set(user,{user,qtdRef:0,qtdSub:0,qty:0,refaturado:0,substituto:0,total:0});
  });
  return Array.from(map.values())
    .sort((a,b)=>b.total-a.total||a.user.localeCompare(b.user,'pt-BR'));
}function reduzidoDemaisSetoresAggregate(){
  const setores = allSectorNames().filter(s => s !== 'FATURAMENTO');
  return setores.map(setor => {
    const rows = state.setores.filter(s => s.setor === setor);
    return { setor, qty: rows.length, value: rows.reduce((s,r)=>s+Number(r.debit || 0),0) };
  });
}

function renderUsuariosView(){

  const users = usuariosErroAggregate();

  makeBarChart(
    'chartUsuariosErroQtd',
    users.map(x=>x.user),
    users.map(x=>x.qty),
    true,
    'Quantidade'
  );

  makeBarChart(
    'chartUsuariosErroValor',
    users.map(x=>x.user),
    users.map(x=>x.total),
    true,
    'Valor'
  );

  document.getElementById('tbodyUsuarios').innerHTML = users.length
  ? users.map(x => `
<tr>
<td>${esc(x.user)}</td>
<td>${x.qtdRef || 0}</td>
<td>${x.qtdSub || 0}</td>
<td>${x.qty || 0}</td>
<td>${fmtMoney(x.refaturado || 0)}</td>
<td>${fmtMoney(x.substituto || 0)}</td>
<td>${fmtMoney(x.total || 0)}</td>
</tr>
`).join('')
  : `<tr><td colspan="7" class="center muted">Sem dados</td></tr>`;
}

function clientesAggregate(){
  const map = new Map();
  for(const r of state.refaturados){
    const key = r.clientGroup || 'SEM CLIENTE';
    if(!map.has(key)) map.set(key, { client:key, qty:0, value:0, reasons:{} });
    const item = map.get(key);
    item.qty += 1;
    item.value += Number(r.freteRefaturado || r.debit || 0);
    const motivo = motivoFinal(r);
    item.reasons[motivo] = (item.reasons[motivo] || 0) + Number(r.debit || 0);
  }
  return Array.from(map.values()).map(item => {
    const principal = Object.entries(item.reasons).sort((a,b)=>b[1]-a[1])[0];
    return { client:item.client, qty:item.qty, value:item.value, topReason:principal ? principal[0] : 'Sem preenchimento' };
  }).sort((a,b)=>b.value-a.value);
}

function renderClientesView(){
  const clients = clientesAggregate();
  const top10 = clients.slice(0,10);
  makeBarChart('chartClienteQtd', top10.map(x=>x.client), top10.map(x=>x.qty), true, 'Quantidade');
  makeBarChart('chartClienteValor', top10.map(x=>x.client), top10.map(x=>x.value), true, 'Valor');

  destroyChart('chartClienteMotivo');
  state.charts.chartClienteMotivo = new Chart(document.getElementById('chartClienteMotivo'), {
    type:'bar',
    data:{ labels: top10.map(x=>x.client), datasets:[{ label:'Quantidade', data: top10.map(x=>x.qty) }] },
    options:{
      responsive:true, maintainAspectRatio:false,
      plugins:{
        legend:{ labels:{ color:'#fff' } },
        tooltip:{ callbacks:{ afterLabel: ctx => 'Principal motivo: ' + (top10[ctx.dataIndex].topReason || 'Sem preenchimento') } },
        datalabels:{ display:false }
      },
      scales:{
        x:{ ticks:{color:'#cfe0ff'}, grid:{color:'rgba(255,255,255,.05)'} },
        y:{ ticks:{color:'#cfe0ff'}, grid:{color:'rgba(255,255,255,.05)'} }
      }
    }
  });

  document.getElementById('tbodyClientes').innerHTML = clients.length
    ? clients.map(x => `<tr><td>${esc(x.client)}</td><td>${x.qty}</td><td>${fmtMoney(x.total)}</td><td>${esc(x.topReason)}</td></tr>`).join('')
    : `<tr><td colspan="4" class="center muted">Sem dados</td></tr>`;
}

function renderDashboardCharts(){
  const mapRef = new Map();
  for(const r of state.refaturados) mapRef.set(r.clientGroup, (mapRef.get(r.clientGroup) || 0) + Number(r.freteRefaturado || 0));
  const topRef = Array.from(mapRef.entries()).map(([client, value])=>({client, value})).sort((a,b)=>b.value-a.value).slice(0,10);
  makeBarChart('chartTopClienteRef', topRef.map(x=>x.client), topRef.map(x=>x.value), true, 'Valor');

  const mapSub = new Map();
  for(const s of state.substitutos) mapSub.set(s.clientGroup, (mapSub.get(s.clientGroup) || 0) + Number(s.freteSubstituto || 0));
  const topSub = Array.from(mapSub.entries()).map(([client, value])=>({client, value})).sort((a,b)=>b.value-a.value).slice(0,10);
  makeBarChart('chartTopClienteSub', topSub.map(x=>x.client), topSub.map(x=>x.value), true, 'Valor');

  const setoresDeb = setorDebitoRows();
  makeBarChart('chartSetoresDebito', setoresDeb.map(x=>x.setor), setoresDeb.map(x=>x.valor), false, 'Valor');
}

function aggregateReducedQuantities(){
  // Consolidado quantitativo: mesma origem dos dois gráficos de quantidade
  // acima. Não misturar state.refaturados com state.setores, pois representam
  // classificações diferentes e geram contagens inconsistentes.
  return setoresAggregate().map(({setor, refQty, subQty}) => ({
    setor, qty: refQty + subQty
  }));
}

function setoresAggregate(){
  const sectors = allSectorNames();
  return sectors.map(setor => {
    const refRows = state.setores.filter(s => s.setor === setor);
    const subRows = state.substitutos.filter(r => parseReducedSectors(r.reduzido).includes(setor));
    const refValue = refRows.reduce((s,r)=>s+Number(r.debit || 0),0);
    const subValue = subRows.reduce((s,r)=>{
      const parts = parseReducedSectors(r.reduzido);
      const divisor = parts.length || 1;
      return s + Number(r.freteSubstituto || 0) / divisor;
    },0);
    const totalValue = refValue + subValue;
    return { setor, refQty: refRows.length, refValue, subQty: subRows.length, subValue, totalValue };
  });
}

function renderSetoresView(){
  const setores = setoresAggregate();
  makeBarChart('chartSetorRef', setores.map(x=>x.setor), setores.map(x=>x.refValue), false, 'Valor');
  makeBarChart('chartSetorSub', setores.map(x=>x.setor), setores.map(x=>x.subValue), false, 'Valor');
  makeBarChart('chartSetorTotal', setores.map(x=>x.setor), setores.map(x=>x.totalValue), false, 'Valor');

  const reduzidos = aggregateReducedQuantities();
  makeBarChart('chartReduzidoQtdSetor', reduzidos.map(x=>x.setor), reduzidos.map(x=>x.qty), false, 'Quantidade');
  makeBarChart('chartRefQtySetor', setores.map(x=>x.setor), setores.map(x=>x.refQty), false, 'Quantidade');
  makeBarChart('chartSubQtySetor', setores.map(x=>x.setor), setores.map(x=>x.subQty), false, 'Quantidade');

  document.getElementById('tbodySetores').innerHTML = setores.length
    ? setores.map(x => `<tr><td>${esc(x.setor)}</td><td>${x.refQty}</td><td>${fmtMoney(x.refValue)}</td><td>${x.subQty}</td><td>${fmtMoney(x.subValue)}</td><td>${fmtMoney(x.totalValue)}</td></tr>`).join('')
    : `<tr><td colspan="6" class="center muted">Sem dados</td></tr>`;
}

function renderManualTable(){
  // Casos que o robô não identificou ficam no topo. Os demais continuam visíveis
  // já com motivo e texto de Motivo da Baixa espelhados para conferência.
  const rows = [...state.refaturados].sort((a,b) => {
    const aAuto = Boolean(inferReasonFromText(a.motivoBaixa));
    const bAuto = Boolean(inferReasonFromText(b.motivoBaixa));
    return Number(aAuto) - Number(bAuto);
  });

  document.getElementById('tbodyCadastro').innerHTML = rows.length ? rows.map(r => {
    const manual = getManual(r.refaturado);
    const motivoAutomatico = inferReasonFromText(r.motivoBaixa);
    const motivo = canonicalRefReason(manual.reason || motivoAutomatico || '');
    const detalhamento = manual.detail || r.motivoBaixa || '';

    // Garante que uma classificação automática nova apareça no select mesmo
    // quando ainda não estiver cadastrada na lista fixa de motivos.
    const motivosDisponiveis = Array.from(new Set([
      ...state.reasons,
      ...(motivo ? [motivo] : [])
    ]));
    const options = ['<option value="">Selecione</option>']
      .concat(motivosDisponiveis.map(item => `<option value="${esc(item)}" ${item === motivo ? 'selected' : ''}>${esc(item)}</option>`))
      .join('');

    const statusLeitura = motivoAutomatico
      ? '<span class="tag good">Robô identificou</span>'
      : '<span class="tag warn">Preencher manualmente</span>';

    return `
      <tr>
        <td><strong>${esc(r.refaturado)}</strong><div style="margin-top:5px">${statusLeitura}</div></td>
        <td>${esc(r.tomadorRefaturado || '-')}</td>
        <td>${displayDate(r.dataRefaturado)}</td>
        <td><input type="date" class="manual-input" data-cte="${esc(r.refaturado)}" data-field="requestDate" value="${esc(toInputDate(manual.requestDate || ''))}"></td>
        <td><select class="manual-input" data-cte="${esc(r.refaturado)}" data-field="reason">${options}</select></td>
        <td><input class="manual-input" data-cte="${esc(r.refaturado)}" data-field="detail" value="${esc(detalhamento)}" placeholder="Motivo da Baixa / detalhamento"></td>
        <td><select class="manual-input" data-cte="${esc(r.refaturado)}" data-field="audit"><option value="nao" ${manual.audit === 'nao' || !manual.audit ? 'selected' : ''}>Não</option><option value="sim" ${manual.audit === 'sim' ? 'selected' : ''}>Sim</option></select></td>
        <td><button class="btn small btn-save-manual" data-cte="${esc(r.refaturado)}">Salvar</button></td>
      </tr>
    `;
  }).join('') : `<tr><td colspan="7" class="center muted">Nenhum refaturado identificado</td></tr>`;
}


function renderTopInfo(){
  const totalDebito = state.setores.reduce((s,x)=>s+Number(x.debit||0),0);
  document.getElementById('chipSheets').textContent = `${state.sheets.length} abas`;
  document.getElementById('chipRef').textContent = `${state.refaturados.length} refaturados`;
  document.getElementById('chipSub').textContent = `${state.substitutos.length} substitutos`;
  const firstSector = allSectorNames()[0] || 'setor';
  document.getElementById('chipFat').textContent = `${state.setores.filter(s => s.setor === firstSector).length} ${firstSector.toLowerCase()}`;
  document.getElementById('chipTotal').textContent = fmtMoney(totalDebito);

  document.getElementById('subtitle').textContent = state.sheets.length
    ? `Excel carregado com ${state.sheets.length} aba(s). Refaturados: ${state.refaturados.length}. Substitutos: ${state.substitutos.length}.`
    : 'Importe o Excel para iniciar a leitura.';
}


function currentAnnualSummary(){
  const setores = setoresAggregate();
  const refaturado = state.setores.reduce((s,x)=>s+Number(x.debit||0),0);
  const substituto = state.substitutos.reduce((s,x)=>s+Number(x.freteSubstituto||0),0);
  const total = refaturado + substituto;
  const sectors = {};
  setores.forEach(s => { sectors[s.setor] = { refaturado:s.refValue, substituto:s.subValue, total:s.totalValue }; });
  const produtividade = (state.prodRows || []).filter(x => ['ctrc','ost'].includes(normalizeDocType(x.tipo))).reduce((s,x)=>s+Number(x.quantidade||0),0);
  return { refaturado, substituto, total, produtividade, sectors };
}
function monthLabel(key){ const [y,m]=key.split('-'); const names=['Jan','Fev','Mar','Abr','Mai','Jun','Jul','Ago','Set','Out','Nov','Dez']; return `${names[Number(m)-1]||m}/${y}`; }
function saveCurrentMonthToAnnual(){
  if(!state.sheets.length){ alert('Importe um Excel antes.'); return; }
  const month = document.getElementById('annualMonth').value;
  const year = document.getElementById('annualYear').value || new Date().getFullYear();
  const key = `${year}-${month}`;
  state.annual[key] = { ...currentAnnualSummary(), snapshot: cloneMonthlySnapshot() };
  writeStorage('painel_ref_annual_v32', state.annual);
  refreshMonthViewSelect();
  renderAnnualView();
  if(AUTO_SYNC_ON_SAVE) syncSupabase().catch(console.error);
  alert('Mês salvo na base anual.');
}
function saveCurrentProdMonth(){
  if(!(state.prodRows || []).length){ alert('Importe o relatório do sistema ou um Excel de produtividade antes.'); return; }
  const month = document.getElementById('prodMonth').value;
  const year = document.getElementById('prodYear').value || new Date().getFullYear();
  const key = `${year}-${month}`;
  const docs = (state.prodRows || []).filter(x => ['ctrc','ost'].includes(normalizeDocType(x.tipo))).reduce((s,x)=>s+Number(x.quantidade||0),0);
  state.annualProd[key] = { documentos: docs, rows: JSON.parse(JSON.stringify(state.prodRows || [])) };
  writeStorage('painel_ref_annual_prod_v36', state.annualProd);
  renderAnnualView();
  alert(`Produtividade de ${month}/${year} salva/substituída na base anual.`);
}
function renderAnnualView(){
  // A visão anual deve atualizar a partir da mesma base remota da Performance Anual.
  // O carregador evita chamadas duplicadas durante uma consulta em andamento.
  if(typeof window.__refAnnualDbRefresh === 'function'){
    window.__refAnnualDbRefresh();
  }
  const keys = Object.keys(state.annual).sort();
  const labels = keys.map(monthLabel);
  const ref = keys.map(k => Number(state.annual[k].refaturado||0));
  const sub = keys.map(k => Number(state.annual[k].substituto||0));
  const tot = keys.map(k => Number(state.annual[k].total||0));
  const lineOpts = {
    responsive:true, maintainAspectRatio:false,
    plugins:{
      legend:{ labels:{ color:'#fff' } },
      datalabels:{ color:'#fff', align:'top', anchor:'end', offset:4, formatter:v => fmtMoney(v), display:true, backgroundColor:'rgba(8,16,29,.88)', borderRadius:4, padding:3 }
    },
    scales:{ x:{ ticks:{color:'#cfe0ff'}, grid:{color:'rgba(255,255,255,.05)'} }, y:{ ticks:{color:'#cfe0ff'}, grid:{color:'rgba(255,255,255,.05)'} } }
  };
  destroyChart('chartAnnualTotals');
  const ctx1 = document.getElementById('chartAnnualTotals');
  if(ctx1){
    state.charts.chartAnnualTotals = new Chart(ctx1,{ type:'bar', data:{ labels, datasets:[{label:'Refaturado', data:ref},{label:'Substituto', data:sub},{label:'Total', data:tot}] }, options:lineOpts });
  }
  const select = document.getElementById('annualSectorSelect');
  if(select){
    const sectorNames = Array.from(new Set(keys.flatMap(k => Object.keys(state.annual[k].sectors || {})))).sort();
    const cur = select.value;
    select.innerHTML = sectorNames.map(s => `<option value="${esc(s)}">${esc(s)}</option>`).join('');
    if(sectorNames.includes(cur)) select.value = cur;
    const sector = select.value || sectorNames[0] || '';
    const sref = keys.map(k => Number(((state.annual[k].sectors||{})[sector]||{}).refaturado||0));
    const ssub = keys.map(k => Number(((state.annual[k].sectors||{})[sector]||{}).substituto||0));
    const stot = keys.map(k => Number(((state.annual[k].sectors||{})[sector]||{}).total||0));
    destroyChart('chartAnnualSector');
    const ctx2 = document.getElementById('chartAnnualSector');
    if(ctx2){
      state.charts.chartAnnualSector = new Chart(ctx2,{ type:'bar', data:{ labels, datasets:[{label:'Refaturado', data:sref},{label:'Substituto', data:ssub},{label:'Total', data:stot}] }, options:lineOpts });
    }
  }
  const prod = keys.map(k => Number((state.annualProd[k]||{}).documentos||0));
  destroyChart('chartAnnualProd');
  const ctx3 = document.getElementById('chartAnnualProd');
  if(ctx3){
    state.charts.chartAnnualProd = new Chart(ctx3,{ type:'bar', data:{ labels, datasets:[{label:'Documentos', data:prod}] }, options:{
      responsive:true, maintainAspectRatio:false,
      plugins:{ legend:{ labels:{ color:'#fff' } }, datalabels:{ color:'#fff', align:'top', anchor:'end', offset:4, formatter:v => v, display:true, backgroundColor:'rgba(8,16,29,.88)', borderRadius:4, padding:3 } },
      scales:{ x:{ ticks:{color:'#cfe0ff'}, grid:{color:'rgba(255,255,255,.05)'} }, y:{ ticks:{color:'#cfe0ff'}, grid:{color:'rgba(255,255,255,.05)'} } }
    } });
  }

  document.getElementById('tbodyAnnualMonths').innerHTML = keys.length
    ? keys.map(k => `<tr><td>${esc(monthLabel(k))}</td><td>${fmtMoney(state.annual[k].refaturado||0)}</td><td>${fmtMoney(state.annual[k].substituto||0)}</td><td>${fmtMoney(state.annual[k].total||0)}</td><td>${Number((state.annualProd[k]||{}).documentos||0)}</td><td style="display:flex; gap:6px; flex-wrap:wrap;"><button class="btn small btn-load-annual" data-key="${esc(k)}">Consultar</button><button class="btn small btn-remove-annual" data-key="${esc(k)}">Remover</button></td></tr>`).join('')
    : `<tr><td colspan="6" class="center muted">Nenhum mês salvo</td></tr>`;
}function renderSummaryBoxes(){
  if(!state.sheets.length){
    document.getElementById('resumoBox').textContent = 'Nenhum arquivo importado ainda.';
    document.getElementById('alertasBox').textContent = 'Sem análise enquanto nenhum arquivo foi importado.';
    document.getElementById('tbodyDashSetor').innerHTML = `<tr><td colspan="2" class="center muted">Sem dados</td></tr>`;
    return;
  }

  const totalRef = state.setores.reduce((s,x)=>s+Number(x.debit||0),0);
  const totalSub = state.substitutos.reduce((s,x)=>s+Number(x.freteSubstituto||0),0);
  const totalGeral = totalRef + totalSub;

  document.getElementById('resumoBox').innerHTML = `
    Refaturado total: <strong>${fmtMoney(totalRef)}</strong><br>
    Valor total: <strong>${fmtMoney(totalGeral)}</strong><br>
    Frete substituto total: <strong>${fmtMoney(totalSub)}</strong><br>
    Fórmula: <strong>refaturado + substituto</strong>
  `;

  document.getElementById('alertasBox').innerHTML = `
    Série 80/81 sem solicitação: <strong>${state.refaturados.filter(r => !getManual(r.refaturado).requestDate).length}</strong><br>
    Baixas em mês diferente: <strong>${state.refaturados.filter(r => classifyStatus(getManual(r.refaturado).requestDate || '', r.dataRefaturado) === 'bad').length}</strong><br>
    Faturamento: <strong>${state.setores.filter(s => s.setor === 'FATURAMENTO').length}</strong> linhas<br>
    Demais setores: <strong>${state.setores.filter(s => s.setor !== 'FATURAMENTO').length}</strong> linhas
  `;

  const setores = setorDebitoRows();
  document.getElementById('tbodyDashSetor').innerHTML = setores.length
    ? setores.map(x => `<tr><td>${esc(x.setor)}</td><td>${fmtMoney(x.valor)}</td></tr>`).join('')
    : `<tr><td colspan="2" class="center muted">Sem dados</td></tr>`;
}

function currentRowsFiltered(){
  const search = normalizeText(document.getElementById('filterSearch').value || '');
  const type = document.getElementById('filterTipo').value;
  const status = document.getElementById('filterStatus').value;
  const only80 = document.getElementById('filterSerie80').value === 'sim';

  let rows = [];
  if(type === 'substituto') rows = state.substitutos.map(r => ({...r, kind:'substituto', cte:r.substituto, date:r.dataSubstituto, client:r.tomadorSubstituto}));
  else if(type === 'refaturado') rows = state.refaturados.map(r => ({...r, kind:'refaturado', cte:r.refaturado, date:r.dataRefaturado, client:r.tomadorRefaturado}));
  else rows = [
    ...state.refaturados.map(r => ({...r, kind:'refaturado', cte:r.refaturado, date:r.dataRefaturado, client:r.tomadorRefaturado})),
    ...state.substitutos.map(r => ({...r, kind:'substituto', cte:r.substituto, date:r.dataSubstituto, client:r.tomadorSubstituto}))
  ];

  return rows.filter(r => {
    const req = getManual(r.cte).requestDate || '';
    const st = classifyStatus(req, r.date);
    const mSearch = !search || normalizeText(r.cte).includes(search) || normalizeText(r.client).includes(search) || normalizeText(r.operadorOriginal || r.userSetor).includes(search) || normalizeText(r.motivoBaixa).includes(search);
    const mStatus = status === 'todos' || st === status;
    const m80 = !only80 || isSerie80(r.cte);
    return mSearch && mStatus && m80;
  });
}

function renderRecordsTable(){
  const rows = currentRowsFiltered();
  document.getElementById('tbodyRegistros').innerHTML = rows.length ? rows.map(r => {
    const req = getManual(r.cte).requestDate || '';
    const st = classifyStatus(req, r.date);
    return `
      <tr>
        <td>${esc(r.kind)}</td>
        <td><strong>${esc(r.cte)}</strong></td>
        <td>${esc(r.original || '-')}</td>
        <td>${esc(r.client || '-')}</td>
        <td>${esc(r.userSetor || r.operadorOriginal || '-')}</td>
        <td>${esc(r.setorLancamento || r.reduzido || '-')}</td>
        <td>${displayDate(r.date)}</td>
        <td>${fmtMoney(r.debit || 0)}</td>
        <td>${fmtMoney(r.freteOriginal || 0)}</td>
        <td>${fmtMoney(r.freteRefaturado || 0)}</td>
        <td>${fmtMoney(r.freteSubstituto || 0)}</td>
        <td>${esc(r.motivoBaixa || '-')}</td>
      </tr>
    `;
  }).join('') : `<tr><td colspan="12" class="center muted">Sem registros</td></tr>`;
}

function renderConciliationTables(){
  const withoutReq = state.refaturados.filter(r => !getManual(r.refaturado).requestDate);
  const badMonth = state.refaturados.filter(r => classifyStatus(getManual(r.refaturado).requestDate || '', r.dataRefaturado) === 'bad');

  document.getElementById('tbodySemSolicitacao').innerHTML = withoutReq.length
    ? withoutReq.map(r => `<tr><td>${esc(r.refaturado)}</td><td>${esc(r.tomadorRefaturado || '-')}</td><td>${displayDate(r.dataRefaturado)}</td><td>${fmtMoney(r.debit || 0)}</td></tr>`).join('')
    : `<tr><td colspan="4" class="center muted">Nenhum registro</td></tr>`;

  document.getElementById('tbodyMesDiferente').innerHTML = badMonth.length
    ? badMonth.map(r => `<tr><td>${esc(r.refaturado)}</td><td>${esc(r.tomadorRefaturado || '-')}</td><td>${displayDate(getManual(r.refaturado).requestDate || '')}</td><td>${displayDate(r.dataRefaturado)}</td><td>${statusTag('bad')}</td></tr>`).join('')
    : `<tr><td colspan="5" class="center muted">Nenhum registro</td></tr>`;
}

function motivoFinal(rec){
  const manual = getManual(rec.refaturado || rec.substituto);
  return resolveReason(rec.motivoBaixa, manual.reason);
}

function motivosAggregate(){
  const map = new Map();
  const ensure = motivo => {
    const key = String(motivo || 'Sem preenchimento').trim() || 'Sem preenchimento';
    if(!map.has(key)) map.set(key, {
      motivo:key,
      qtdRef:0,
      qtdSub:0,
      qtd:0,
      ref:0,
      sub:0,
      impacto:0
    });
    return map.get(key);
  };

  for(const r of (state.refaturados || [])){
    const item = ensure(motivoFinal(r));
    item.qtdRef += 1;
    item.ref += Number(r.freteRefaturado || 0);
  }

  for(const r of (state.substitutos || [])){
    const manual = getManual(r.substituto || r.cte || r.documento);
    const motivo = resolveReason(r.motivoBaixa, manual.reason);
    const item = ensure(motivo);
    item.qtdSub += 1;
    item.sub += Number(r.freteSubstituto || 0);
  }

  for(const item of map.values()){
    item.qtd = item.qtdRef + item.qtdSub;
    item.impacto = item.ref + item.sub;
  }

  return Array.from(map.values()).sort((a,b)=>
    b.impacto-a.impacto || b.qtd-a.qtd || a.motivo.localeCompare(b.motivo,'pt-BR')
  );
}

function renderMotivosView(){
  const motivos = motivosAggregate();
  const totalRefaturado = motivos.reduce((s,x)=>s+x.ref,0);
  const totalSubstituto = motivos.reduce((s,x)=>s+x.sub,0);

  makeBarChart('chartOriginalRefSubs',
    ['Total','Refaturado','Substituto'],
    [totalRefaturado + totalSubstituto, totalRefaturado, totalSubstituto]
  );

  const porQtd = motivos.slice().sort((a,b)=>b.qtd-a.qtd || b.impacto-a.impacto);
  const porValor = motivos.slice().sort((a,b)=>b.impacto-a.impacto || b.qtd-a.qtd);
  makeBarChart('chartMotivosQtd', porQtd.slice(0,10).map(x=>x.motivo), porQtd.slice(0,10).map(x=>x.qtd), true, 'Quantidade');
  makeBarChart('chartMotivosValor', porValor.slice(0,10).map(x=>x.motivo), porValor.slice(0,10).map(x=>x.impacto), true, 'Impacto total');

  document.getElementById('tbodyMotivos').innerHTML = motivos.length
    ? motivos.map(x => `<tr>
        <td>${esc(x.motivo)}</td>
        <td>${x.qtdRef}</td>
        <td>${fmtMoney(x.ref)}</td>
        <td>${x.qtdSub}</td>
        <td>${fmtMoney(x.sub)}</td>
        <td>${fmtMoney(x.impacto)}</td>
      </tr>`).join('')
    : `<tr><td colspan="7" class="center muted">Sem dados</td></tr>`;
}


function usuariosErroAggregate(){

  const map = new Map();

  (state.setores || []).forEach(s => {

    const setor = upper(s.setor || '');

    if(setor !== 'FATURAMENTO') return;

    const user = prodNorm(
      s.usuario || s.userSetor || ''
    );

    if(!user) return;

    if(!map.has(user)){

      map.set(user, {
  user,
  qtdRef:0,
  qtdSub:0,
  qty:0,
  refaturado:0,
  substituto:0,
  total:0
});

    }

    const item = map.get(user);

    const ref = Number(s.debit || 0);

    item.qty += 1;

item.refaturado += ref;

(state.substitutos || []).forEach(subRow => {

  const subUser = prodNorm(
    subRow.userSetor ||
    subRow.operadorOriginal ||
    ''
  );

  if(subUser !== user) return;

  const subValor = Number(
    subRow.freteSubstituto || 0
  );

  if(subValor > 0){

    item.qtdSub += 1;
    item.substituto += subValor;

  }

});

item.total =
  item.refaturado +
  item.substituto;

  });

  return Array
    .from(map.values())
    .sort((a,b)=> b.total - a.total);

}


function reduzidoDemaisSetoresAggregate(){
  const setores = allSectorNames().filter(s => s !== 'FATURAMENTO');
  return setores.map(setor => {
    const rows = state.setores.filter(s => s.setor === setor);
    return { setor, qty: rows.length, value: rows.reduce((s,r)=>s+Number(r.debit || 0),0) };
  });
}

function renderUsuariosView(){
  const users = usuariosErroAggregate().slice(0,10);
  makeBarChart('chartUsuariosErroQtd', users.map(x=>x.user), users.map(x=>x.qty), true, 'Quantidade');
  makeBarChart('chartUsuariosErroValor', users.map(x=>x.user), users.map(x=>x.total), true, 'Valor');

document.getElementById('tbodyUsuarios').innerHTML = users.length
  ? users.map(x => `
<tr>
<td>${esc(x.user)}</td>
<td>${x.qtdRef || 0}</td>
<td>${x.qtdSub || 0}</td>
<td>${x.qty || 0}</td>
<td>${fmtMoney(x.refaturado || 0)}</td>
<td>${fmtMoney(x.substituto || 0)}</td>
<td>${fmtMoney(x.total || 0)}</td>
</tr>
`).join('')
  : `<tr><td colspan="7" class="center muted">Sem dados</td></tr>`;
}

function clientesAggregate(){
  const map = new Map();
  for(const r of state.refaturados){
    const key = r.clientGroup || 'SEM CLIENTE';
    if(!map.has(key)) map.set(key, { client:key, qty:0, value:0, reasons:{} });
    const item = map.get(key);
    item.qty += 1;
    item.value += Number(r.freteRefaturado || r.debit || 0);
    const motivo = motivoFinal(r);
    item.reasons[motivo] = (item.reasons[motivo] || 0) + Number(r.debit || 0);
  }
  return Array.from(map.values()).map(item => {
    const principal = Object.entries(item.reasons).sort((a,b)=>b[1]-a[1])[0];
    return { client:item.client, qty:item.qty, value:item.value, topReason:principal ? principal[0] : 'Sem preenchimento' };
  }).sort((a,b)=>b.value-a.value);
}

function renderClientesView(){
  const clients = clientesAggregate();
  const top10 = clients.slice(0,10);
  makeBarChart('chartClienteQtd', top10.map(x=>x.client), top10.map(x=>x.qty), true, 'Quantidade');
  makeBarChart('chartClienteValor', top10.map(x=>x.client), top10.map(x=>x.value), true, 'Valor');

  destroyChart('chartClienteMotivo');
  state.charts.chartClienteMotivo = new Chart(document.getElementById('chartClienteMotivo'), {
    type:'bar',
    data:{ labels: top10.map(x=>x.client), datasets:[{ label:'Quantidade', data: top10.map(x=>x.qty) }] },
    options:{
      responsive:true, maintainAspectRatio:false,
      plugins:{
        legend:{ labels:{ color:'#fff' } },
        tooltip:{ callbacks:{ afterLabel: ctx => 'Principal motivo: ' + (top10[ctx.dataIndex].topReason || 'Sem preenchimento') } },
        datalabels:{ display:false }
      },
      scales:{
        x:{ ticks:{color:'#cfe0ff'}, grid:{color:'rgba(255,255,255,.05)'} },
        y:{ ticks:{color:'#cfe0ff'}, grid:{color:'rgba(255,255,255,.05)'} }
      }
    }
  });

  document.getElementById('tbodyClientes').innerHTML = clients.length
    ? clients.map(x => `<tr><td>${esc(x.client)}</td><td>${x.qty}</td><td>${fmtMoney(x.total)}</td><td>${esc(x.topReason)}</td></tr>`).join('')
    : `<tr><td colspan="4" class="center muted">Sem dados</td></tr>`;
}

function renderDashboardCharts(){
  const mapRef = new Map();
  for(const r of state.refaturados) mapRef.set(r.clientGroup, (mapRef.get(r.clientGroup) || 0) + Number(r.freteRefaturado || 0));
  const topRef = Array.from(mapRef.entries()).map(([client, value])=>({client, value})).sort((a,b)=>b.value-a.value).slice(0,10);
  makeBarChart('chartTopClienteRef', topRef.map(x=>x.client), topRef.map(x=>x.value), true, 'Valor');

  const mapSub = new Map();
  for(const s of state.substitutos) mapSub.set(s.clientGroup, (mapSub.get(s.clientGroup) || 0) + Number(s.freteSubstituto || 0));
  const topSub = Array.from(mapSub.entries()).map(([client, value])=>({client, value})).sort((a,b)=>b.value-a.value).slice(0,10);
  makeBarChart('chartTopClienteSub', topSub.map(x=>x.client), topSub.map(x=>x.value), true, 'Valor');

  const setoresDeb = setorDebitoRows();
  makeBarChart('chartSetoresDebito', setoresDeb.map(x=>x.setor), setoresDeb.map(x=>x.valor), false, 'Valor');
}

function aggregateReducedQuantities(){
  // Mesma base dos gráficos de refaturados e substitutos por setor.
  return setoresAggregate().map(({setor, refQty, subQty}) => ({setor, qty: refQty + subQty}));
}

function setoresAggregate(){
  const sectors = allSectorNames();
  return sectors.map(setor => {
    const refRows = state.setores.filter(s => s.setor === setor);
    const subRows = state.substitutos.filter(r => parseReducedSectors(r.reduzido).includes(setor));
    const refValue = refRows.reduce((s,r)=>s+Number(r.debit || 0),0);
    const subValue = subRows.reduce((s,r)=>{
      const parts = parseReducedSectors(r.reduzido);
      const divisor = parts.length || 1;
      return s + Number(r.freteSubstituto || 0) / divisor;
    },0);
    const totalValue = refValue + subValue;
    return { setor, refQty: refRows.length, refValue, subQty: subRows.length, subValue, totalValue };
  });
}

function renderSetoresView(){
  const setores = setoresAggregate();
  makeBarChart('chartSetorRef', setores.map(x=>x.setor), setores.map(x=>x.refValue), false, 'Valor');
  makeBarChart('chartSetorSub', setores.map(x=>x.setor), setores.map(x=>x.subValue), false, 'Valor');
  makeBarChart('chartSetorTotal', setores.map(x=>x.setor), setores.map(x=>x.totalValue), false, 'Valor');

  const reduzidos = aggregateReducedQuantities();
  makeBarChart('chartReduzidoQtdSetor', reduzidos.map(x=>x.setor), reduzidos.map(x=>x.qty), false, 'Quantidade');
  makeBarChart('chartRefQtySetor', setores.map(x=>x.setor), setores.map(x=>x.refQty), false, 'Quantidade');
  makeBarChart('chartSubQtySetor', setores.map(x=>x.setor), setores.map(x=>x.subQty), false, 'Quantidade');

  document.getElementById('tbodySetores').innerHTML = setores.length
    ? setores.map(x => `<tr><td>${esc(x.setor)}</td><td>${x.refQty}</td><td>${fmtMoney(x.refValue)}</td><td>${x.subQty}</td><td>${fmtMoney(x.subValue)}</td><td>${fmtMoney(x.totalValue)}</td></tr>`).join('')
    : `<tr><td colspan="6" class="center muted">Sem dados</td></tr>`;
}

function renderManualTable(){
  // Casos que o robô não identificou ficam no topo. Os demais continuam visíveis
  // já com motivo e texto de Motivo da Baixa espelhados para conferência.
  const rows = [...state.refaturados].sort((a,b) => {
    const aAuto = Boolean(inferReasonFromText(a.motivoBaixa));
    const bAuto = Boolean(inferReasonFromText(b.motivoBaixa));
    return Number(aAuto) - Number(bAuto);
  });

  document.getElementById('tbodyCadastro').innerHTML = rows.length ? rows.map(r => {
    const manual = getManual(r.refaturado);
    const motivoAutomatico = inferReasonFromText(r.motivoBaixa);
    const motivo = manual.reason || motivoAutomatico || '';
    const detalhamento = manual.detail || r.motivoBaixa || '';

    // Garante que uma classificação automática nova apareça no select mesmo
    // quando ainda não estiver cadastrada na lista fixa de motivos.
    const motivosDisponiveis = Array.from(new Set([
      ...state.reasons,
      ...(motivo ? [motivo] : [])
    ]));
    const options = ['<option value="">Selecione</option>']
      .concat(motivosDisponiveis.map(item => `<option value="${esc(item)}" ${item === motivo ? 'selected' : ''}>${esc(item)}</option>`))
      .join('');

    const statusLeitura = motivoAutomatico
      ? '<span class="tag good">Robô identificou</span>'
      : '<span class="tag warn">Preencher manualmente</span>';

    return `
      <tr>
        <td><strong>${esc(r.refaturado)}</strong><div style="margin-top:5px">${statusLeitura}</div></td>
        <td>${esc(r.tomadorRefaturado || '-')}</td>
        <td>${displayDate(r.dataRefaturado)}</td>
        <td><input type="date" class="manual-input" data-cte="${esc(r.refaturado)}" data-field="requestDate" value="${esc(toInputDate(manual.requestDate || ''))}"></td>
        <td><select class="manual-input" data-cte="${esc(r.refaturado)}" data-field="reason">${options}</select></td>
        <td><input class="manual-input" data-cte="${esc(r.refaturado)}" data-field="detail" value="${esc(detalhamento)}" placeholder="Motivo da Baixa / detalhamento"></td>
        <td><select class="manual-input" data-cte="${esc(r.refaturado)}" data-field="audit"><option value="nao" ${manual.audit === 'nao' || !manual.audit ? 'selected' : ''}>Não</option><option value="sim" ${manual.audit === 'sim' ? 'selected' : ''}>Sim</option></select></td>
        <td><button class="btn small btn-save-manual" data-cte="${esc(r.refaturado)}">Salvar</button></td>
      </tr>
    `;
  }).join('') : `<tr><td colspan="7" class="center muted">Nenhum refaturado identificado</td></tr>`;
}


function renderTopInfo(){
  const totalDebito = state.setores.reduce((s,x)=>s+Number(x.debit||0),0);
  document.getElementById('chipSheets').textContent = `${state.sheets.length} abas`;
  document.getElementById('chipRef').textContent = `${state.refaturados.length} refaturados`;
  document.getElementById('chipSub').textContent = `${state.substitutos.length} substitutos`;
  const firstSector = allSectorNames()[0] || 'setor';
  document.getElementById('chipFat').textContent = `${state.setores.filter(s => s.setor === firstSector).length} ${firstSector.toLowerCase()}`;
  document.getElementById('chipTotal').textContent = fmtMoney(totalDebito);

  document.getElementById('subtitle').textContent = state.sheets.length
    ? `Excel carregado com ${state.sheets.length} aba(s). Refaturados: ${state.refaturados.length}. Substitutos: ${state.substitutos.length}.`
    : 'Importe o Excel para iniciar a leitura.';
}


function currentAnnualSummary(){
  const setores = setoresAggregate();
  const refaturado = state.setores.reduce((s,x)=>s+Number(x.debit||0),0);
  const substituto = state.substitutos.reduce((s,x)=>s+Number(x.freteSubstituto||0),0);
  const total = refaturado + substituto;
  const sectors = {};
  setores.forEach(s => { sectors[s.setor] = { refaturado:s.refValue, substituto:s.subValue, total:s.totalValue }; });
  const produtividade = (state.prodRows || []).filter(x => ['ctrc','ost'].includes(normalizeDocType(x.tipo))).reduce((s,x)=>s+Number(x.quantidade||0),0);
  return { refaturado, substituto, total, produtividade, sectors };
}
function monthLabel(key){ const [y,m]=key.split('-'); const names=['Jan','Fev','Mar','Abr','Mai','Jun','Jul','Ago','Set','Out','Nov','Dez']; return `${names[Number(m)-1]||m}/${y}`; }
function saveCurrentMonthToAnnual(){
  if(!state.sheets.length){ alert('Importe um Excel antes.'); return; }
  const month = document.getElementById('annualMonth').value;
  const year = document.getElementById('annualYear').value || new Date().getFullYear();
  const key = `${year}-${month}`;
  state.annual[key] = { ...currentAnnualSummary(), snapshot: cloneMonthlySnapshot() };
  writeStorage('painel_ref_annual_v32', state.annual);
  refreshMonthViewSelect();
  renderAnnualView();
  if(AUTO_SYNC_ON_SAVE) syncSupabase().catch(console.error);
  alert('Mês salvo na base anual.');
}
function saveCurrentProdMonth(){
  if(!(state.prodRows || []).length){ alert('Importe um Excel de produtividade antes.'); return; }
  const month = document.getElementById('prodMonth').value;
  const year = document.getElementById('prodYear').value || new Date().getFullYear();
  const key = `${year}-${month}`;
  const docs = (state.prodRows || []).filter(x => ['ctrc','ost'].includes(normalizeDocType(x.tipo))).reduce((s,x)=>s+Number(x.quantidade||0),0);
  state.annualProd[key] = { documentos: docs, rows: JSON.parse(JSON.stringify(state.prodRows || [])) };
  writeStorage('painel_ref_annual_prod_v36', state.annualProd);
  renderAnnualView();
  alert('Documentos do mês salvos na base anual.');
}
function renderAnnualView(){
  const keys = Object.keys(state.annual).sort();
  const labels = keys.map(monthLabel);
  const ref = keys.map(k => Number(state.annual[k].refaturado||0));
  const sub = keys.map(k => Number(state.annual[k].substituto||0));
  const tot = keys.map(k => Number(state.annual[k].total||0));
  destroyChart('chartAnnualTotals');
  const ctx1 = document.getElementById('chartAnnualTotals');
  if(ctx1){
    state.charts.chartAnnualTotals = new Chart(ctx1,{ type:'bar', data:{ labels, datasets:[{label:'Refaturado', data:ref},{label:'Substituto', data:sub},{label:'Total', data:tot}] }, options:{ responsive:true, maintainAspectRatio:false, plugins:{ legend:{ labels:{ color:'#fff' } }, datalabels:{ display:false } }, scales:{ x:{ ticks:{color:'#cfe0ff'}, grid:{color:'rgba(255,255,255,.05)'} }, y:{ ticks:{color:'#cfe0ff'}, grid:{color:'rgba(255,255,255,.05)'} } } } });
  }
  const select = document.getElementById('annualSectorSelect');
  if(select){
    const sectorNames = Array.from(new Set(keys.flatMap(k => Object.keys(state.annual[k].sectors || {})))).sort();
    const cur = select.value;
    select.innerHTML = sectorNames.map(s => `<option value="${esc(s)}">${esc(s)}</option>`).join('');
    if(sectorNames.includes(cur)) select.value = cur;
    const sector = select.value || sectorNames[0] || '';
    const sref = keys.map(k => Number(((state.annual[k].sectors||{})[sector]||{}).refaturado||0));
    const ssub = keys.map(k => Number(((state.annual[k].sectors||{})[sector]||{}).substituto||0));
    const stot = keys.map(k => Number(((state.annual[k].sectors||{})[sector]||{}).total||0));
    destroyChart('chartAnnualSector');
    const ctx2 = document.getElementById('chartAnnualSector');
    if(ctx2){
      state.charts.chartAnnualSector = new Chart(ctx2,{ type:'bar', data:{ labels, datasets:[{label:'Refaturado', data:sref},{label:'Substituto', data:ssub},{label:'Total', data:stot}] }, options:{ responsive:true, maintainAspectRatio:false, plugins:{ legend:{ labels:{ color:'#fff' } }, datalabels:{ display:false } }, scales:{ x:{ ticks:{color:'#cfe0ff'}, grid:{color:'rgba(255,255,255,.05)'} }, y:{ ticks:{color:'#cfe0ff'}, grid:{color:'rgba(255,255,255,.05)'} } } } });
    }
  }
  const prod = keys.map(k => Number((state.annualProd[k]||{}).documentos||0));
  destroyChart('chartAnnualProd');
  const ctx3 = document.getElementById('chartAnnualProd');
  if(ctx3){
    state.charts.chartAnnualProd = new Chart(ctx3,{ type:'bar', data:{ labels, datasets:[{label:'Documentos', data:prod}] }, options:{ responsive:true, maintainAspectRatio:false, plugins:{ legend:{ labels:{ color:'#fff' } }, datalabels:{ display:false } }, scales:{ x:{ ticks:{color:'#cfe0ff'}, grid:{color:'rgba(255,255,255,.05)'} }, y:{ ticks:{color:'#cfe0ff'}, grid:{color:'rgba(255,255,255,.05)'} } } } });
  }
  const tbody = document.getElementById('tbodyAnnualMonths');
  if(tbody){
    tbody.innerHTML = keys.length ? keys.map(k => `<tr><td>${monthLabel(k)}</td><td>${fmtMoney(state.annual[k].refaturado)}</td><td>${fmtMoney(state.annual[k].substituto)}</td><td>${fmtMoney(state.annual[k].total)}</td><td>${Number((state.annualProd[k]||{}).documentos||0)}</td><td style="display:flex; gap:6px; flex-wrap:wrap;"><button class="btn small btn-load-annual" data-key="${esc(k)}">Consultar</button><button class="btn small btn-remove-annual" data-key="${esc(k)}">Remover</button></td></tr>`).join('') : `<tr><td colspan="6" class="center muted">Nenhum mês salvo</td></tr>`;
  }
}


/* Visão anual: leitura paginada e exclusiva da Supabase, sem mostrar cache como dado atual. */
(function(){
  let busy=null, loaded=false;
  window.__refAnnualDbReady=false;
  async function allRows(table, columns, ano, mes){
    const pageSize=500, result=[];
    for(let offset=0;offset<1000000;offset+=pageSize){
      let query=state.supabase.from(table).select(columns).eq('ano',ano).eq('mes',mes).range(offset,offset+pageSize-1);
      const response=await query;
      if(response.error) throw response.error;
      const rows=response.data||[];
      result.push(...rows);
      if(rows.length<pageSize) return result;
    }
    throw new Error('Limite de segurança de paginação excedido em '+table+' '+ano+'-'+mes);
  }
  window.__refAnnualDbRefresh=function(force=false){
    if(busy) return busy;
    if(loaded&&!force) return Promise.resolve();
    const tbody=document.getElementById('tbodyAnnualMonths');
    if(tbody) tbody.innerHTML='<tr><td colspan="6">Consultando dados atualizados da Supabase...</td></tr>';
    busy=(async()=>{
      try{
        if(!ensureSupabaseConnected()) throw new Error('Conexão Supabase indisponível');
        const months=await state.supabase.from('meses_importados').select('mes,ano');
        if(months.error) throw months.error;
        const keys=[...new Set((months.data||[]).map(x=>`${x.ano}-${String(x.mes).padStart(2,'0')}`))].filter(k=>/^\d{4}-(0[1-9]|1[0-2])$/.test(k)).sort();
        if(!keys.length) throw new Error('Nenhuma competência encontrada em meses_importados');
        const nextAnnual={},nextProd={};
        for(const key of keys){
          const [ano,mes]=key.split('-');
          const [refRows,prodRows]=await Promise.all([
            allRows('refaturamento_importado','tipo,debito,frete_substituto',ano,mes),
            allRows('produtividade_usuarios','ctrc,ost',ano,mes)
          ]);
          const refaturado=refRows.filter(x=>x.tipo==='setor').reduce((n,x)=>n+Number(x.debito||0),0);
          const substituto=refRows.filter(x=>x.tipo==='substituto').reduce((n,x)=>n+Number(x.frete_substituto||0),0);
          const documentos=prodRows.reduce((n,x)=>n+Number(x.ctrc||0)+Number(x.ost||0),0);
          nextAnnual[key]={...(state.annual[key]||{}),refaturado,substituto,total:refaturado+substituto,__dbAuthoritative:true};
          nextProd[key]={...(state.annualProd[key]||{}),documentos};
        }
        state.annual=nextAnnual;
        state.annualProd=nextProd;
        loaded=true;
        window.__refAnnualDbReady=true;
        writeStorage('painel_ref_annual_v32',state.annual);
        writeStorage('painel_ref_annual_prod_v36',state.annualProd);
        renderAnnualView();
      }catch(e){
        console.error('Falha na consulta anual Supabase:',e);
        window.__refAnnualDbReady=false;
        const el=document.getElementById('tbodyAnnualMonths');
        if(el) el.innerHTML='<tr><td colspan="6">Não foi possível validar os dados na Supabase. Os valores locais foram ocultados. Consulte o console para detalhes.</td></tr>';
      }finally{busy=null;}
    })();
    return busy;
  };
})();
function renderPerformanceView(){
  const perfilSessao = __getPerfilRefFinal();
  const isOperador = perfilSessao.perfil !== 'admin';
  const usuarioAtual = prodNorm(perfilSessao.usuarioRef || '');
  const allRows = aggregateProd().filter(x => x.totalDocs > 0 || x.erros > 0);
  const rows = isOperador ? allRows.filter(x => prodNorm(x.usuario) === usuarioAtual) : allRows;
  const select = document.getElementById('performanceUserSelect');
  if(select){
    const cur = select.value || 'TODOS';
    if(isOperador){
      select.innerHTML = rows.map(x => `<option value="${esc(x.usuario)}">${esc(x.usuario)}</option>`).join('');
      if(rows[0]) select.value = rows[0].usuario;
      select.disabled = true;
    }else{
      select.disabled = false;
      select.innerHTML = '<option value="TODOS">Todos</option>' + rows.map(x => `<option value="${esc(x.usuario)}">${esc(x.usuario)}</option>`).join('');
      select.value = rows.some(x => x.usuario === cur) || cur === 'TODOS' ? cur : 'TODOS';
    }
  }
  const selectedUser = select?.value || 'TODOS';
  const selected = selectedUser === 'TODOS' ? null : (rows.find(x => x.usuario === selectedUser) || null);
  const sourceRows = selected ? [selected] : rows;

  makeBarChart('chartProdUsuarioMes', sourceRows.map(x => x.usuario), sourceRows.map(x => x.totalDocs), true, 'Quantidade');
  const docs = ['ctrc','manifesto','nf.fat','ost'];
  if(selected){
    makeBarChart('chartProdTiposMes', docs.map(d => d.toUpperCase()), docs.map(d => Number(selected[d]||0)), false, 'Quantidade');
  } else {
    const sums = Object.fromEntries(docs.map(d => [d,0]));
    rows.forEach(r => docs.forEach(d => sums[d] += Number(r[d]||0)));
    makeBarChart('chartProdTiposMes', docs.map(d => d.toUpperCase()), docs.map(d => sums[d]), false, 'Quantidade');
  }

  destroyChart('chartPerformance');
  const ctx = document.getElementById('chartPerformance');
  if(ctx){
    // Mesmo padrão visual do Ranking anual de performance.
    const chartBox = ctx.closest('.chart-box');
    if(chartBox) chartBox.style.height = `${Math.max(300, sourceRows.length * 24 + 72)}px`;
    const fullLabels = sourceRows.map(x => String(x.usuario || ''));
    state.charts.chartPerformance = new Chart(ctx, {
      type:'bar',
      data:{
        labels: fullLabels.map(l => l.length > 18 ? l.slice(0,18)+'…' : l),
        datasets:[{
          label:'Performance %',
          data: sourceRows.map(x => Number(x.performance || 0)),
          backgroundColor: sourceRows.map(x => __perfAnualPerfColor(x.performance)),
          borderColor: sourceRows.map(x => __perfAnualPerfColor(x.performance)),
          borderWidth:1,
          borderRadius:6,
          barPercentage:0.78,
          categoryPercentage:0.86,
          maxBarThickness:18
        }]
      },
      options:{
        indexAxis:'y',
        responsive:true,
        maintainAspectRatio:false,
        layout:{ padding:{ left:6, right:72 } },
        plugins:{
          legend:{ labels:{ color:'#fff' } },
          tooltip:{
            callbacks:{
              title:(items)=> items.length ? String(fullLabels[items[0].dataIndex] || '') : '',
              label:(item)=> `${Number(item.raw).toFixed(2)}% - ${__perfAnualPerfClass(item.raw)}`
            }
          },
          datalabels:{
            color:'#fff',
            anchor:'end',
            align:'right',
            clamp:false,
            clip:false,
            offset:8,
            formatter:v => `${Number(v).toFixed(2)}%`,
            backgroundColor:'rgba(8,16,29,.82)',
            borderRadius:4,
            padding:{left:6,right:6,top:2,bottom:2},
            display:true
          }
        },
        scales:{
          x:{ min:90, max:100, ticks:{ color:'#cfe0ff', callback:v=>v+'%' }, grid:{ color:'rgba(255,255,255,.05)' } },
          y:{ ticks:{ color:'#cfe0ff', autoSkip:false, maxRotation:0, minRotation:0, font:{size:10}, padding:3 }, grid:{ color:'rgba(255,255,255,.05)' } }
        }
      }
    });
  }

  const counts = { otimo:0, regular:0, ruim:0 };
  sourceRows.forEach(x => {
    const p = Number(x.performance || 0);
    if(p >= 99.51) counts.otimo += 1;
    else if(p >= 97) counts.regular += 1;
    else counts.ruim += 1;
  });
  destroyChart('chartPerformancePie');
  const ctx2 = document.getElementById('chartPerformancePie');
  if(ctx2){
    state.charts.chartPerformancePie = new Chart(ctx2, {
      type:'doughnut',
      data:{
        labels:['ÓTIMO 99,51 – 100','REGULAR 97 – 99,50','RUIM 90 – 96,9'],
        datasets:[{ data:[counts.otimo, counts.regular, counts.ruim], backgroundColor:['#12c97a','#f4c20d','#ef4444'] }]
      },
      options:{
        responsive:true, maintainAspectRatio:false,
        plugins:{ legend:{ labels:{ color:'#fff' } }, datalabels:{ color:'#fff', formatter:v => v || '', display:true } }
      }
    });
  }
}function renderAnnualView(){
  const keys = Object.keys(state.annual).sort();
  const labels = keys.map(monthLabel);
  const ref = keys.map(k => Number(state.annual[k].refaturado||0));
  const sub = keys.map(k => Number(state.annual[k].substituto||0));
  const tot = keys.map(k => Number(state.annual[k].total||0));
  destroyChart('chartAnnualTotals');
  const ctx1 = document.getElementById('chartAnnualTotals');
  if(ctx1){
    state.charts.chartAnnualTotals = new Chart(ctx1,{ type:'bar', data:{ labels, datasets:[{label:'Refaturado', data:ref},{label:'Substituto', data:sub},{label:'Total', data:tot}] }, options:{ responsive:true, maintainAspectRatio:false, plugins:{ legend:{ labels:{ color:'#fff' } }, datalabels:{ display:false } }, scales:{ x:{ ticks:{color:'#cfe0ff'}, grid:{color:'rgba(255,255,255,.05)'} }, y:{ ticks:{color:'#cfe0ff'}, grid:{color:'rgba(255,255,255,.05)'} } } } });
  }
  const select = document.getElementById('annualSectorSelect');
  if(select){
    const sectorNames = Array.from(new Set(keys.flatMap(k => Object.keys(state.annual[k].sectors || {})))).sort();
    const cur = select.value;
    select.innerHTML = sectorNames.map(s => `<option value="${esc(s)}">${esc(s)}</option>`).join('');
    if(sectorNames.includes(cur)) select.value = cur;
    const sector = select.value || sectorNames[0] || '';
    const sref = keys.map(k => Number(((state.annual[k].sectors||{})[sector]||{}).refaturado||0));
    const ssub = keys.map(k => Number(((state.annual[k].sectors||{})[sector]||{}).substituto||0));
    const stot = keys.map(k => Number(((state.annual[k].sectors||{})[sector]||{}).total||0));
    destroyChart('chartAnnualSector');
    const ctx2 = document.getElementById('chartAnnualSector');
    if(ctx2){
      state.charts.chartAnnualSector = new Chart(ctx2,{ type:'bar', data:{ labels, datasets:[{label:'Refaturado', data:sref},{label:'Substituto', data:ssub},{label:'Total', data:stot}] }, options:{ responsive:true, maintainAspectRatio:false, plugins:{ legend:{ labels:{ color:'#fff' } }, datalabels:{ display:false } }, scales:{ x:{ ticks:{color:'#cfe0ff'}, grid:{color:'rgba(255,255,255,.05)'} }, y:{ ticks:{color:'#cfe0ff'}, grid:{color:'rgba(255,255,255,.05)'} } } } });
    }
  }
  const prod = keys.map(k => Number((state.annualProd[k]||{}).documentos||0));
  destroyChart('chartAnnualProd');
  const ctx3 = document.getElementById('chartAnnualProd');
  if(ctx3){
    state.charts.chartAnnualProd = new Chart(ctx3,{ type:'bar', data:{ labels, datasets:[{label:'Documentos', data:prod}] }, options:{ responsive:true, maintainAspectRatio:false, plugins:{ legend:{ labels:{ color:'#fff' } }, datalabels:{ display:false } }, scales:{ x:{ ticks:{color:'#cfe0ff'}, grid:{color:'rgba(255,255,255,.05)'} }, y:{ ticks:{color:'#cfe0ff'}, grid:{color:'rgba(255,255,255,.05)'} } } } });
  }
  const tbody = document.getElementById('tbodyAnnualMonths');
  if(tbody){
    tbody.innerHTML = keys.length ? keys.map(k => `<tr><td>${monthLabel(k)}</td><td>${fmtMoney(state.annual[k].refaturado)}</td><td>${fmtMoney(state.annual[k].substituto)}</td><td>${fmtMoney(state.annual[k].total)}</td><td>${Number((state.annualProd[k]||{}).documentos||0)}</td><td style="display:flex; gap:6px; flex-wrap:wrap;"><button class="btn small btn-load-annual" data-key="${esc(k)}">Consultar</button><button class="btn small btn-remove-annual" data-key="${esc(k)}">Remover</button></td></tr>`).join('') : `<tr><td colspan="6" class="center muted">Nenhum mês salvo</td></tr>`;
  }
}


function renderPerformanceView(){
  const rows = aggregateProd();
  const select = document.getElementById('performanceUserSelect');
  if(select){
    const cur = select.value;
    select.innerHTML = rows.filter(x => x.totalDocs > 0 || x.erros > 0).map(x => `<option value="${esc(x.usuario)}">${esc(x.usuario)}</option>`).join('');
    if(rows.some(x => x.usuario === cur)) select.value = cur;
  }
  const selectedUser = select?.value || (rows.find(x => x.totalDocs > 0 || x.erros > 0)?.usuario || rows[0]?.usuario || '');
  const selected = rows.find(x => x.usuario === selectedUser) || null;

  makeBarChart('chartProdUsuarioMes', selected ? [selected.usuario] : ['Sem dados'], [selected ? selected.totalDocs : 0], true, 'Quantidade');
  const docs = ['ctrc','manifesto','nf.fat','ost'];
  makeBarChart('chartProdTiposMes', docs.map(x => x.toUpperCase()), selected ? docs.map(t => Number(selected[t]||0)) : [0,0,0,0], false, 'Quantidade');

  const perfRows = rows.filter(x => x.performance !== null && x.totalDocs > 0).sort((a,b) => b.performance - a.performance);
  destroyChart('chartPerformance');
  const ctxPerf = document.getElementById('chartPerformance');
  if(ctxPerf){
    state.charts.chartPerformance = new Chart(ctxPerf, {
      type:'bar',
      data:{
        labels: perfRows.map(x => x.usuario),
        datasets:[{
          label:'Performance',
          data: perfRows.map(x => x.performance),
          backgroundColor: perfRows.map(x => x.performance >= 99 ? 'rgba(34,197,94,0.85)' : (x.performance >= 98 ? 'rgba(245,158,11,0.85)' : 'rgba(239,68,68,0.85)')),
          borderWidth:1
        }]
      },
      options:{
        indexAxis:'y', responsive:true, maintainAspectRatio:false, layout:{ padding:{ left:6, right:60 } },
        plugins:{
          legend:{ labels:{ color:'#fff' } },
          tooltip:{ callbacks:{ label: ctx => `${Number(ctx.raw).toFixed(2)}%` } },
          datalabels:{ color:'#fff', anchor:'end', align:'right', clamp:false, clip:false, offset:8, formatter:v => `${Number(v).toFixed(2)}%`, backgroundColor:'rgba(8,16,29,0.78)', borderRadius:4, padding:{left:6,right:6,top:2,bottom:2} }
        },
        scales:{
          x:{ ticks:{ color:'#cfe0ff', callback:v => `${v}%` }, grid:{ color:'rgba(255,255,255,.05)' } },
          y:{ ticks:{ color:'#cfe0ff', callback:(v,idx) => { const label = perfRows[idx]?.usuario || ''; return label.length > 18 ? label.slice(0,18)+'…' : label; } }, grid:{ color:'rgba(255,255,255,.05)' } }
        }
      }
    });
  }

  destroyChart('chartPerformancePie');
  const ctxPie = document.getElementById('chartPerformancePie');
  if(ctxPie){
    const otimo = perfRows.filter(x => x.performance >= 99).length;
    const regular = perfRows.filter(x => x.performance >= 98 && x.performance < 99).length;
    const baixo = perfRows.filter(x => x.performance < 98).length;
    state.charts.chartPerformancePie = new Chart(ctxPie, {
      type:'pie',
      data:{ labels:['Ótimo','Regular','Baixo'], datasets:[{ data:[otimo, regular, baixo], backgroundColor:['rgba(34,197,94,0.85)','rgba(245,158,11,0.85)','rgba(239,68,68,0.85)'] }] },
      options:{ responsive:true, maintainAspectRatio:false, plugins:{ legend:{ labels:{ color:'#fff' } }, datalabels:{ color:'#fff', formatter:v => v || '' } } }
    });
  }
}


function updateMonthConsultVisibility(){
  const active = __getActiveViewId();
  const box = document.getElementById('monthConsultWrapper');
  if(!box) return;
  // A análise anual e a performance anual são fixas/consolidadas;
  // não devem exibir o seletor global de mês consultado.
  box.style.display = (active === 'anual' || active === 'performanceAnual') ? 'none' : '';
}

function renderAll(){
  renderCurrentView();
  updateMonthConsultVisibility();
}

function bindMenu(){
  document.querySelectorAll('.menu button').forEach(btn => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('.menu button').forEach(b => b.classList.remove('active'));
      document.querySelectorAll('.view').forEach(v => v.classList.remove('active'));
      btn.classList.add('active');
      const target = document.getElementById(btn.dataset.view);
      if(target) target.classList.add('active');
      updateMonthConsultVisibility();
      renderCurrentView();
      window.scrollTo({ top: 0, left: 0, behavior: 'auto' });
      document.documentElement.scrollTop = 0;
      document.body.scrollTop = 0;
      const mainArea = document.querySelector('.main');
      if(mainArea) mainArea.scrollTop = 0;
      try { parent.postMessage({ type: 'marvel:reset-module-scroll' }, '*'); } catch (_) {}
    });
  });
}
function bindFilters(){
  ['filterSearch','filterTipo','filterStatus','filterSerie80'].forEach(id => {
    const el = document.getElementById(id);
    el.addEventListener('input', renderRecordsTable);
    el.addEventListener('change', renderRecordsTable);
  });
}
function bindManualSave(){
  document.addEventListener('click', async function(e){
    const btn = e.target.closest('.btn-save-manual');
    if(!btn) return;
    const cte = btn.getAttribute('data-cte');
    const fields = Array.from(document.querySelectorAll(`.manual-input[data-cte="${cte}"]`));
    const payload = {};
    fields.forEach(field => { payload[field.getAttribute('data-field')] = field.value; });

    saveManual(cte, payload);
    const result = await saveManualToSupabase(cte, payload);
    renderAll();

    if(result.ok){
      alert('Cadastro salvo com sucesso.');
    }else{
      alert('Salvou localmente, mas não conseguiu salvar na Supabase: ' + result.message);
    }
  });
}

async function clearAnnualMonthEverywhere(key){
  if(!key || !/^\d{4}-\d{2}$/.test(key)) return false;

  const [ano, mes] = key.split('-');
  const monthSelect = document.getElementById('monthViewSelect');
  const isCurrentView = state.selectedMonthKey === key || (monthSelect && monthSelect.value === key);

  // 1) Remove do armazenamento local anual.
  delete state.annual[key];
  delete state.annualProd[key];
  writeStorage('painel_ref_annual_v32', state.annual);
  writeStorage('painel_ref_annual_prod_v36', state.annualProd);

  // 2) Remove da Supabase também; caso contrário o mês volta após F5/consulta.
  if(ensureSupabaseConnected()){
    const refDel = await state.supabase
      .from('refaturamento_importado')
      .delete()
      .eq('ano', ano)
      .eq('mes', mes);

    if(refDel.error){
      console.error(refDel.error);
      alert('Erro ao apagar refaturamento na Supabase: ' + refDel.error.message);
      return false;
    }

    const prodDel = await state.supabase
      .from('produtividade_usuarios')
      .delete()
      .eq('ano', ano)
      .eq('mes', mes);

    if(prodDel.error){
      console.error(prodDel.error);
      alert('Erro ao apagar produtividade na Supabase: ' + prodDel.error.message);
      return false;
    }

    const mesDel = await state.supabase
      .from('meses_importados')
      .delete()
      .eq('ano', ano)
      .eq('mes', mes);

    if(mesDel.error){
      console.error(mesDel.error);
      alert('Erro ao apagar mês importado na Supabase: ' + mesDel.error.message);
      return false;
    }
  }

  // 3) Se o mês removido estiver carregado na tela, limpa a visão atual.
  if(isCurrentView){
    state.selectedMonthKey = '';
    state.sheets = [];
    state.refaturados = [];
    state.substitutos = [];
    state.setores = [];
    state.prodRows = [];
    state.live = { sheets: [], substitutos: [], refaturados: [], setores: [], prodRows: [] };
    if(monthSelect) monthSelect.value = '';
  }

  state.remoteMonths = (state.remoteMonths || []).filter(k => k !== key);
  refreshMonthViewSelect();
  renderAll();
  await fetchRemoteMonthKeys();
  refreshMonthViewSelect();
  renderAll();
  return true;
}

async function carregarMotivosCompartilhados(){
  if(!ensureSupabaseConnected())return false;
  const {data,error}=await state.supabase.from('refaturamento_motivos_config').select('motivos').eq('id','padrao').maybeSingle();
  if(error){console.error('Falha ao carregar motivos compartilhados:',error);return false;}
  if(data&&Array.isArray(data.motivos)&&data.motivos.length){
    state.reasons=Array.from(new Set(data.motivos.map(canonicalRefReason)));
    writeStorage('painel_ref_reasons_v30',state.reasons);
    const box=document.getElementById('reasonBox');
    if(box)box.value=state.reasons.join('\n');
    return true;
  }
  return false;
}
async function salvarMotivosCompartilhados(rows){
  if(!ensureSupabaseConnected())throw new Error('Supabase não conectada');
  const {error}=await state.supabase.from('refaturamento_motivos_config').upsert({
    id:'padrao',motivos:rows,atualizado_em:new Date().toISOString()
  },{onConflict:'id'});
  if(error)throw error;
  state.reasons=rows;
  writeStorage('painel_ref_reasons_v30',rows);
  document.getElementById('reasonBox').value=rows.join('\n');
  renderAll();
}
function bindConfigActions(){
  document.getElementById('btnExportJson').addEventListener('click', function(){
    const blob = new Blob([JSON.stringify(state.manual, null, 2)], { type:'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = 'cadastro_manual_baixas.json'; a.click();
    URL.revokeObjectURL(url);
  });

  document.getElementById('btnClearManual').addEventListener('click', function(){
    if(!confirm('Limpar todo o cadastro manual?')) return;
    state.manual = {};
    writeStorage('painel_ref_manual_v30', state.manual);
    renderAll();
  });

  document.getElementById('btnSaveReasons').addEventListener('click',async function(){
    const box=document.getElementById('reasonBox'),button=this;
    const rows=[...new Map(box.value.split(/\r?\n/).map(x=>x.trim()).filter(Boolean).map(x=>[x.toLocaleLowerCase('pt-BR'),x])).values()];
    if(!rows.length){alert('Informe pelo menos um motivo.');return;}
    button.disabled=true;button.textContent='Salvando na base...';
    try{
      await salvarMotivosCompartilhados(rows);
      button.textContent='✓ Salvo na base';
      setTimeout(()=>{button.textContent='Salvar motivos';button.disabled=false;},2200);
    }catch(error){
      console.error('Falha ao salvar motivos na base:',error);
      button.textContent='Salvar motivos';button.disabled=false;
      alert('Não foi possível salvar no Supabase: '+(error.message||error));
    }
  });
  document.getElementById('btnResetReasons').addEventListener('click',async function(){
    if(!confirm('Restaurar os motivos padrão para todos os usuários?'))return;
    const button=this;button.disabled=true;button.textContent='Restaurando...';
    try{
      await salvarMotivosCompartilhados(DEFAULT_REASONS.slice());
      button.textContent='Restaurar padrão';
    }catch(error){
      console.error('Falha ao restaurar motivos:',error);
      alert('Não foi possível restaurar os motivos na base: '+(error.message||error));
      button.textContent='Restaurar padrão';
    }finally{button.disabled=false;}
  });
  document.getElementById('btnSaveCurrentMonth')?.addEventListener('click', saveCurrentMonthToAnnual);
  document.getElementById('btnSaveProdMonth')?.addEventListener('click', saveCurrentProdMonth);
  document.getElementById('btnClearAnnual')?.addEventListener('click', async function(){
    const month = String(document.getElementById('annualMonth')?.value || '').padStart(2,'0');
    const year = String(document.getElementById('annualYear')?.value || '').trim();
    const key = /^\d{4}$/.test(year) && /^\d{2}$/.test(month) ? `${year}-${month}` : '';

    if(!key){
      alert('Selecione um mês e ano válidos para limpar.');
      return;
    }

    if(!confirm(`Limpar somente ${monthLabel(key)} da base anual?`)) return;

    const ok = await clearAnnualMonthEverywhere(key);
    if(ok){
      alert(`${monthLabel(key)} removido da base anual.`);
    }
  });
  document.getElementById('annualSectorSelect')?.addEventListener('change', renderAnnualView);
  document.getElementById('btnApplyMonthView')?.addEventListener('click', applyMonthViewSelection);
  document.getElementById('monthViewSelect')?.addEventListener('change', applyMonthViewSelection);
  document.getElementById('performanceUserSelect')?.addEventListener('change', renderPerformanceView);
  document.getElementById('btnSyncSupabase')?.addEventListener('click', syncSupabase);
  document.getElementById('btnReplaceMonthSupabase')?.addEventListener('click', replaceSelectedMonthInSupabase);
  document.addEventListener('click', function(e){
    const loadBtn = e.target.closest('.btn-load-annual');
    if(loadBtn){
      const select = document.getElementById('monthViewSelect');
      if(select){ select.value = loadBtn.dataset.key; }
      applyMonthViewSelection();
      return;
    }
    const btn = e.target.closest('[data-remove-key], .btn-remove-annual');
    if(!btn) return;

    const key = btn.getAttribute('data-remove-key') || btn.dataset.key;
    if(!key) return;

    if(!confirm(`Remover ${monthLabel(key)} da base anual?`)) return;
    clearAnnualMonthEverywhere(key);
  });
}
function logBox(text){ document.getElementById('logBox').value = text; }
function bindExcelImport(){
  document.getElementById('excelUpload').addEventListener('change', function(e){
    const file = e.target.files && e.target.files[0];
    if(!file) return;
    const reader = new FileReader();
    reader.onload = function(evt){
      try{
        const workbook = XLSX.read(evt.target.result, { type:'binary', cellDates:true });
        parseWorkbook(workbook);
        state.live = cloneMonthlySnapshot();
        state.__ultimoExcelRefaturamento = cloneMonthlySnapshot();
        state.__ultimoExcelRefaturamentoEm = new Date().toISOString();
        document.getElementById('importMsg').innerHTML = `
          Excel importado com sucesso.<br>
          Abas encontradas: <strong>${state.sheets.length}</strong><br>
          Refaturados: <strong>${state.refaturados.length}</strong><br>
          Substitutos: <strong>${state.substitutos.length}</strong><br>
          Linhas de setor: <strong>${state.setores.length}</strong>
        `;
        logBox(
          'Abas encontradas:\n- ' + state.sheets.join('\n- ') +
          '\n\nRefaturados: ' + state.refaturados.length +
          '\nSubstitutos: ' + state.substitutos.length +
          '\nLinhas de setor: ' + state.setores.length
        );
        renderAll();
      }catch(err){
        console.error(err);
        document.getElementById('importMsg').textContent = 'Erro ao importar o Excel.';
        logBox('Erro ao importar: ' + err.message);
        alert('Erro ao importar o Excel. Veja o console.');
      }
    };
    reader.readAsBinaryString(file);
  });
}

function bindProdExcelImport(){
  document.getElementById('prodExcelUpload')?.addEventListener('change', function(e){
    const file = e.target.files && e.target.files[0];
    if(!file) return;
    const reader = new FileReader();
    reader.onload = function(evt){
      try{
        const workbook = XLSX.read(evt.target.result, { type:'binary', cellDates:true });
        state.prodRows = parseProdWorkbook(workbook);
        state.live.prodRows = JSON.parse(JSON.stringify(state.prodRows));
        state.__ultimoExcelProdutividade = JSON.parse(JSON.stringify(state.prodRows || []));
        state.__ultimoExcelProdutividadeEm = new Date().toISOString();
        document.getElementById('prodImportMsg').textContent = `Excel de produtividade carregado. Registros: ${state.prodRows.length}`;
        renderAll();
      }catch(err){
        console.error(err);
        document.getElementById('prodImportMsg').textContent = 'Erro ao importar o Excel de produtividade.';
      }
    };
    reader.readAsBinaryString(file);
  });
}

async function bootstrap(){
  document.getElementById('reasonBox').value = state.reasons.join('\n');
  connectSupabase();
  await loadManualFromSupabase();
  await carregarMotivosCompartilhados();
  renderAll();
  // A opção vazia "Último importado" representa o snapshot da sessão,
  // que está vazio após recarregar. Carregar efetivamente o mês remoto.
  const loaded = await loadLatestMonthFromSupabase();
  if(!loaded) {
    await fetchRemoteMonthKeys();
    refreshMonthViewSelect();
  }
}
window.addEventListener('DOMContentLoaded', function(){
  bindMenu();
  bindFilters();
  bindManualSave();
  bindConfigActions();
  bindExcelImport();
  bindProdExcelImport();
  const permissoesRefaturamento = {
  admin: [
    "dashboard",
    "registros",
    "conciliacao",
    "motivos",
    "usuarios",
    "clientes",
    "setores",
    "performance",
    "performanceAnual",
    "anual",
    "cadastro",
    "config"
  ],
  operacional: [
    "dashboard",
    "registros",
    "conciliacao",
    "motivos",
    "usuarios",
    "clientes",
    "setores",
    "performance",
    "performanceAnual",
    "anual",
    "cadastro",
    "config"
  ],
  consulta: [
    "dashboard",
    "registros",
    "conciliacao",
    "motivos",
    "usuarios",
    "clientes",
    "setores",
    "performance",
    "anual"
  ]
};

const liberadas = permissoesRefaturamento[perfil] || [];

document.querySelectorAll("[data-view]").forEach(btn => {
  const view = btn.getAttribute("data-view");
  if (!liberadas.includes(view)) {
    btn.style.display = "none";
  }
});

const viewAtiva = document.querySelector(".view.active");
if (viewAtiva && !liberadas.includes(viewAtiva.id)) {
  const primeiraPermitida = liberadas[0];
  document.querySelectorAll(".view").forEach(v => v.classList.remove("active"));
  document.querySelectorAll("[data-view]").forEach(b => b.classList.remove("active"));

  const viewEl = document.getElementById(primeiraPermitida || "dashboard");
  const btnEl = document.querySelector(`[data-view="${primeiraPermitida || "dashboard"}"]`);

  if (viewEl) viewEl.classList.add("active");
  if (btnEl) btnEl.classList.add("active");
}
  updateMonthConsultVisibility();
  bootstrap();
});



// --- v39 overrides ---
function getErroPorOperadorMap(){
  const map = new Map();
  (state.setores || []).forEach(s => {
    const setor = upper(s.setor || '');
    if(!setor.includes('FATURAMENTO')) return;
    const u = prodNorm(s.usuario || '');
    if(!u) return;
    const prev = map.get(u) || {
  qtdRef:0,
  qtdSub:0,
  qtdTotal:0,
  valorRef:0,
  valorSub:0,
  impacto:0
};

const valorRef = Number(s.debit || 0);
const valorSub = Number(s.freteSubstituto || 0);

if(valorRef > 0){
  prev.qtdRef++;
}

if(valorSub > 0){
  prev.qtdSub++;
}

prev.qtdTotal++;

prev.valorRef += valorRef;
prev.valorSub += valorSub;
prev.impacto += valorRef + valorSub;
    prev.qty += 1;
    prev.value += Number(s.debit || 0);
    map.set(u, prev);
  });
  (state.substitutos || []).forEach(s => {
    const sectors = parseReducedSectors(s.reduzido || '');
    if(!sectors.includes('FATURAMENTO')) return;
    const u = prodNorm(s.operadorOriginal || s.usuario || '');
    if(!u) return;
    const prev = map.get(u) || { qty:0, value:0 };
    map.set(u, prev);
  });
  return map;
}


function usuariosErroAggregate(){

  const map = new Map();
  const usados = new Set();

  (getUsuariosReasonDetailRows('TODOS') || []).forEach(r => {

    const user = prodNorm(r.usuario || '');
    if(!user) return;

    const tipo = String(r.tipo || '').toLowerCase().includes('sub')
      ? 'sub'
      : 'ref';

    const cte = String(r.cte || '').trim();
    const key = `${user}|${tipo}|${cte}`;

    if(usados.has(key)) return;
    usados.add(key);

    if(!map.has(user)){
      map.set(user,{
        user,
        qtdRef:0,
        qtdSub:0,
        qty:0,
        refaturado:0,
        substituto:0,
        total:0
      });
    }

    const item = map.get(user);
    const valor = Number(r.valor || 0);

    if(tipo === 'sub'){
      item.qtdSub += 1;
      item.substituto += valor;
    }else{
      item.qtdRef += 1;
      item.refaturado += valor;
    }

    item.qty = item.qtdRef + item.qtdSub;
    item.total = item.refaturado + item.substituto;

  });

  return Array.from(map.values()).sort((a,b)=>b.total-a.total);
}

function impactoTotal(v){
  return (
    Number(v.debit || 0) +
    Number(v.freteSubstituto || 0)
  );
}

function aggregateProd(){
  const map = new Map();
  monitoredProdUsers().forEach(u => map.set(u, { usuario:u, 'ctrc':0, 'manifesto':0, 'nf.fat':0, 'ost':0, erros:0, erroValor:0, performance:null, totalDocs:0 }));
  (state.prodRows || []).forEach(r => {
    const u = prodNorm(r.usuario); const t = normalizeDocType(r.tipo);
    if(!u || !DOC_TYPES.includes(t)) return;
    if(!map.has(u)) map.set(u, { usuario:u, 'ctrc':0, 'manifesto':0, 'nf.fat':0, 'ost':0, erros:0, erroValor:0, performance:null, totalDocs:0 });
    map.get(u)[t] = (map.get(u)[t] || 0) + Number(r.quantidade || 0);
  });
  const errMap = getErroPorOperadorMap();
  errMap.forEach((obj,u)=>{
    if(!map.has(u)) map.set(u, { usuario:u, 'ctrc':0, 'manifesto':0, 'nf.fat':0, 'ost':0, erros:0, erroValor:0, performance:null, totalDocs:0 });
    map.get(u).erros = Number(obj.qty||0);
    map.get(u).erroValor = Number(obj.value||0);
  });
  return Array.from(map.values()).map(x => {
    x.totalDocs = Number(x['ctrc']||0) + Number(x['manifesto']||0) + Number(x['nf.fat']||0) + Number(x['ost']||0);
    const base = Number(x['ctrc']||0) + Number(x['ost']||0);
    const perf = base ? (100 - ((Number(x.erros||0) * 100) / base)) : null;
    x.performance = perf === null ? null : Math.max(0, Math.min(100, perf));
    return x;
  });
}

function renderUsuariosView(){
  const users = usuariosErroAggregate().slice(0,10);
  makeBarChart('chartUsuariosErroQtd', users.map(x=>x.user), users.map(x=>x.qty), true, 'Quantidade');
  makeBarChart('chartUsuariosErroValor', users.map(x=>x.user), users.map(x=>x.total), true, 'Valor');
  document.getElementById('tbodyUsuarios').innerHTML = users.length
    ? users.map(x => `
<tr>
<td>${esc(x.user)}</td>
<td>${x.qtdRef || 0}</td>
<td>${x.qtdSub || 0}</td>
<td>${x.qty}</td>
<td>${fmtMoney(x.refaturado)}</td>
<td>${fmtMoney(x.substituto)}</td>
<td>${fmtMoney(x.total)}</td>
</tr>
`).join('')
    : `<tr><td colspan="7" class="center muted">Sem dados</td></tr>`;
}

function renderPerformanceView(){
  const rows = aggregateProd().filter(x => x.totalDocs > 0 || x.erros > 0);
  const select = document.getElementById('performanceUserSelect');
  let selectedUser = 'TODOS';
  if(select){
    const cur = select.value || 'TODOS';
    select.innerHTML = '<option value="TODOS">Todos</option>' + rows.map(x => `<option value="${esc(x.usuario)}">${esc(x.usuario)}</option>`).join('');
    if(cur !== 'TODOS' && rows.some(x => x.usuario === cur)) select.value = cur;
    else select.value = 'TODOS';
    selectedUser = select.value;
  }

  const sourceRows = selectedUser === 'TODOS'
    ? rows
    : rows.filter(x => x.usuario === selectedUser);

  makeBarChart('chartProdUsuarioMes', sourceRows.map(x => x.usuario), sourceRows.map(x => x.totalDocs), true, 'Quantidade');

  const docs = ['ctrc','manifesto','nf.fat','ost'];
  if(sourceRows.length === 1){
    const selected = sourceRows[0];
    makeBarChart('chartProdTiposMes', docs.map(d => d.toUpperCase()), docs.map(d => Number(selected[d]||0)), false, 'Quantidade');
  } else {
    const sums = Object.fromEntries(docs.map(d => [d,0]));
    sourceRows.forEach(r => docs.forEach(d => sums[d] += Number(r[d]||0)));
    makeBarChart('chartProdTiposMes', docs.map(d => d.toUpperCase()), docs.map(d => sums[d]), false, 'Quantidade');
  }

  const perfRows = sourceRows.filter(x => x.performance !== null && (x.totalDocs > 0 || x.erros > 0)).sort((a,b) => b.performance - a.performance);
  destroyChart('chartPerformance');
  const ctxPerf = document.getElementById('chartPerformance');
  if(ctxPerf){
    state.charts.chartPerformance = new Chart(ctxPerf, {
      type:'bar',
      data:{
        labels: perfRows.map(x => x.usuario),
        datasets:[{
          label:'Performance',
          data: perfRows.map(x => x.performance),
          backgroundColor: perfRows.map(x => x.performance >= 99.51 ? '#12c97a' : (x.performance >= 97 ? '#f4c20d' : '#ef4444')),
          borderWidth:1
        }]
      },
      options:{
        indexAxis:'y', responsive:true, maintainAspectRatio:false, layout:{ padding:{ left:6, right:60 } },
        plugins:{
          legend:{ labels:{ color:'#fff' } },
          tooltip:{ callbacks:{ label: ctx => `${Number(ctx.raw).toFixed(2)}%` } },
          datalabels:{ color:'#fff', anchor:'end', align:'right', clamp:false, clip:false, offset:8, formatter:v => `${Number(v).toFixed(2)}%`, backgroundColor:'rgba(8,16,29,0.78)', borderRadius:4, padding:{left:6,right:6,top:2,bottom:2} }
        },
        scales:{
          x:{ min:90, max:100, ticks:{ color:'#cfe0ff', callback:v => `${v}%` }, grid:{ color:'rgba(255,255,255,.05)' } },
          y:{ ticks:{ color:'#cfe0ff', callback:(v,idx) => { const label = perfRows[idx]?.usuario || ''; return label.length > 18 ? label.slice(0,18)+'…' : label; } }, grid:{ color:'rgba(255,255,255,.05)' } }
        }
      }
    });
  }

  destroyChart('chartPerformancePie');
  const ctxPie = document.getElementById('chartPerformancePie');
  if(ctxPie){
    let data, labels;
    if(perfRows.length === 1){
      const p = perfRows[0].performance;
      labels = ['ÓTIMO 99,51 – 100','REGULAR 97 – 99,50','RUIM 90 – 96,9'];
      data = [p >= 99.51 ? 1 : 0, p >= 97 && p < 99.51 ? 1 : 0, p < 97 ? 1 : 0];
    } else {
      const otimo = perfRows.filter(x => x.performance >= 99.51).length;
      const regular = perfRows.filter(x => x.performance >= 97 && x.performance < 99.51).length;
      const ruim = perfRows.filter(x => x.performance < 97).length;
      labels = ['ÓTIMO 99,51 – 100','REGULAR 97 – 99,50','RUIM 90 – 96,9'];
      data = [otimo, regular, ruim];
    }
    state.charts.chartPerformancePie = new Chart(ctxPie, {
      type:'doughnut',
      data:{ labels, datasets:[{ data, backgroundColor:['#12c97a','#f4c20d','#ef4444'] }] },
      options:{ responsive:true, maintainAspectRatio:false, plugins:{ legend:{ labels:{ color:'#fff' } }, datalabels:{ color:'#fff', formatter:v => v || '', display:true } } }
    });
  }
}



// --- v8 sector-locked overrides ---
function refaturadoTotalBySetor(){
  return (state.setores || []).reduce((s,x) => s + Number(x.debit || 0), 0);
}
function substitutoTotalSafe(){
  return (state.substitutos || []).reduce((s,x) => s + Number(x.freteSubstituto || 0), 0);
}
function annualSummaryFromSnapshot(snapshot){
  const setores = (snapshot?.setores || []).map(s => ({...s, debit:Number(s.debit||0)}));
  const subs = (snapshot?.substitutos || []).map(s => ({...s, freteSubstituto:Number(s.freteSubstituto||0)}));
  const prodRows = snapshot?.prodRows || [];
  return {
    refaturado: setores.reduce((s,x)=>s+Number(x.debit||0),0),
    substituto: subs.reduce((s,x)=>s+Number(x.freteSubstituto||0),0),
    total: setores.reduce((s,x)=>s+Number(x.debit||0),0) + subs.reduce((s,x)=>s+Number(x.freteSubstituto||0),0),
    docs: prodRows.filter(x => ['ctrc','ost'].includes(normalizeDocType(x.tipo))).reduce((s,x)=>s+Number(x.quantidade||0),0)
  };
}
function currentAnnualSummary(){
  const refaturado = refaturadoTotalBySetor();
  const substituto = substitutoTotalSafe();
  const total = refaturado + substituto;
  const docs = (state.prodRows || []).filter(x => ['ctrc','ost'].includes(normalizeDocType(x.tipo))).reduce((s,x)=>s+Number(x.quantidade||0),0);
  const sectors = {};
  allSectorNames().forEach(name => { sectors[name] = { refaturado:0, substituto:0, total:0 }; });
  (state.setores || []).forEach(s => {
    const setor = s.setor || 'NÃO IDENTIFICADO';
    if(!sectors[setor]) sectors[setor] = { refaturado:0, substituto:0, total:0 };
    sectors[setor].refaturado += Number(s.debit || 0);
    sectors[setor].total += Number(s.debit || 0);
  });
  (state.substitutos || []).forEach(r => {
    const setores = parseReducedSectors(r.reduzido || '');
    if(!setores.length) return;
    const value = Number(r.freteSubstituto || 0) / setores.length;
    setores.forEach(setor => {
      if(!sectors[setor]) sectors[setor] = { refaturado:0, substituto:0, total:0 };
      sectors[setor].substituto += value;
      sectors[setor].total += value;
    });
  });
  return { refaturado, substituto, total, docs, sectors };
}
function syncCurrentAnnualEntrySectorLocked(key){
  if(!key) return;
  state.annual[key] = { ...(state.annual[key] || {}), ...currentAnnualSummary(), snapshot: cloneMonthlySnapshot() };
  writeStorage('painel_ref_annual_v32', state.annual);
}
function renderTopInfo(){
  const totalDebito = refaturadoTotalBySetor();
  document.getElementById('chipSheets').textContent = `${state.sheets.length} abas`;
  document.getElementById('chipRef').textContent = `${state.refaturados.length} refaturados`;
  document.getElementById('chipSub').textContent = `${state.substitutos.length} substitutos`;
  const fatCount = (state.setores || []).filter(s => upper(s.setor || '') === 'FATURAMENTO').length;
  document.getElementById('chipFat').textContent = `${fatCount} faturamento`;
  document.getElementById('chipTotal').textContent = fmtMoney(totalDebito);
  document.getElementById('subtitle').textContent = state.sheets.length
    ? `Excel carregado com ${state.sheets.length} aba(s). Refaturados: ${state.refaturados.length}. Substitutos: ${state.substitutos.length}.`
    : 'Importe o Excel para iniciar a leitura.';
}
function renderKPIs(){
  const totalRefaturado = refaturadoTotalBySetor();
  const totalSub = substitutoTotalSafe();
  const totalGeral = totalRefaturado + totalSub;
  const badMonth = state.refaturados.filter(r => classifyStatus(getManual(r.refaturado).requestDate || '', r.dataRefaturado) === 'bad').length;
  document.getElementById('kpiGrid').innerHTML = `
    <div class="kpi"><div class="label">Refaturado total</div><div class="value">${fmtMoney(totalRefaturado)}</div><div class="hint">Soma do campo Débito dos blocos FRETES REFATURADOS</div></div>
    <div class="kpi"><div class="label">Valor total</div><div class="value">${fmtMoney(totalGeral)}</div><div class="hint">Refaturado + substituto</div></div>
    <div class="kpi"><div class="label">Frete substituto total</div><div class="value">${fmtMoney(totalSub)}</div><div class="hint">Soma do campo FRETE_SUBSTITUTO</div></div>
    <div class="kpi"><div class="label">Mês diferente</div><div class="value">${badMonth}</div><div class="hint">Solicitação x baixa</div></div>
  `;
}
function renderSummaryBoxes(){
  if(!state.sheets.length){
    document.getElementById('resumoBox').textContent = 'Nenhum arquivo importado ainda.';
    document.getElementById('alertasBox').textContent = 'Sem análise enquanto nenhum arquivo foi importado.';
    const tbody = document.getElementById('tbodyDashSetor');
    if(tbody) tbody.innerHTML = `<tr><td colspan="2" class="center muted">Sem dados</td></tr>`;
    return;
  }
  const totalRef = refaturadoTotalBySetor();
  const totalSub = substitutoTotalSafe();
  const totalGeral = totalRef + totalSub;
  document.getElementById('resumoBox').innerHTML = `
    Refaturado total: <strong>${fmtMoney(totalRef)}</strong><br>
    Valor total: <strong>${fmtMoney(totalGeral)}</strong><br>
    Frete substituto total: <strong>${fmtMoney(totalSub)}</strong><br>
    Fórmula: <strong>refaturado + substituto</strong>
  `;
  document.getElementById('alertasBox').innerHTML = `
    Série 80/81 sem solicitação: <strong>${state.refaturados.filter(r => !getManual(r.refaturado).requestDate).length}</strong><br>
    Baixas em mês diferente: <strong>${state.refaturados.filter(r => classifyStatus(getManual(r.refaturado).requestDate || '', r.dataRefaturado) === 'bad').length}</strong><br>
    Faturamento: <strong>${(state.setores || []).filter(s => upper(s.setor || '') === 'FATURAMENTO').length}</strong> linhas<br>
    Demais setores: <strong>${(state.setores || []).filter(s => upper(s.setor || '') !== 'FATURAMENTO').length}</strong> linhas
  `;
  const setores = setorDebitoRows();
  const tbody = document.getElementById('tbodyDashSetor');
  if(tbody){
    tbody.innerHTML = setores.length
      ? setores.map(x => `<tr><td>${esc(x.setor)}</td><td>${fmtMoney(x.valor)}</td></tr>`).join('')
      : `<tr><td colspan="2" class="center muted">Sem dados</td></tr>`;
  }
}
async function loadMonthFromSupabase(monthKey){
  if(!ensureSupabaseConnected()) return false;
  if(!monthKey || !/^\d{4}-\d{2}$/.test(monthKey)) return false;
  const [ano, mes] = monthKey.split('-');
  const [{ data: refData, error: refError }, { data: prodData, error: prodError }] = await Promise.all([
    state.supabase.from('refaturamento_importado').select('*').eq('ano', ano).eq('mes', mes),
    state.supabase.from('produtividade_usuarios').select('*').eq('ano', ano).eq('mes', mes)
  ]);
  if(refError){ document.getElementById('syncStatus').textContent = 'Erro ao carregar refaturamento: ' + refError.message; return false; }
  if(prodError){ document.getElementById('syncStatus').textContent = 'Erro ao carregar produtividade: ' + prodError.message; return false; }
  const allRef = refData || [];
  const refRows = allRef.filter(r => r.tipo === 'refaturado');
  const subRows = allRef.filter(r => r.tipo === 'substituto');
  const setorRows = allRef.filter(r => r.tipo === 'setor');
  state.sheets = ['supabase'];
  state.refaturados = refRows.map(r => ({
    dataRefaturado: r.data_baixa || '', tomadorRefaturado: r.cliente || '', refaturado: r.documento || '',
    freteRefaturado: parseNumber(r.frete_refaturado || 0), dataOriginal: '', operadorOriginal: r.operador || r.usuario || '',
    tomadorOriginal: r.cliente || '', original: r.documento_original || r.original_doc || '', freteOriginal: parseNumber(r.frete_original || 0),
    diferenca: 0, reduzido: sectorNormalize(r.reduzido || r.setor || ''), motivoBaixa: r.motivo_baixa || '',
    clientGroup: clientGroup(r.cliente || ''), originalTail: (tailDigits(r.documento_original || r.original_doc || '') || '').replace(/^0+/,'') || '0',
    debit: parseNumber(r.debito || 0), userSetor: r.operador || r.usuario || '', setorLancamento: r.setor || ''
  }));
  state.substitutos = subRows.map(r => ({
    dataSubstituto: r.data_baixa || '', tomadorSubstituto: r.cliente || '', substituto: r.documento || '',
    freteSubstituto: parseNumber(r.frete_substituto || 0), dataOriginal: '', operadorOriginal: r.operador || r.usuario || '',
    tomadorOriginal: r.cliente || '', original: r.documento_original || r.original_doc || '', freteOriginal: parseNumber(r.frete_original || 0),
    diferenca: 0, reduzido: sectorNormalize(r.reduzido || r.setor || ''), motivoBaixa: r.motivo_baixa || '',
    clientGroup: clientGroup(r.cliente || ''), originalTail: (tailDigits(r.documento_original || r.original_doc || '') || '').replace(/^0+/,'') || '0',

userSetor: r.operador || r.usuario || '',
setorLancamento: r.setor || '',

debit: 0
  }));
  state.setores = setorRows.map(r => ({
    data: '', docto: '', cliente: r.cliente || '', debit: parseNumber(r.debito || 0),
    documentos: docTokens(r.documento_original || r.original_doc || ''), usuario: r.operador || r.usuario || '',
    setor: r.setor || 'NÃO IDENTIFICADO', clientGroup: clientGroup(r.cliente || '')
  }));
  state.prodRows = [];
  (prodData || []).forEach(r => {
    const usuario = prodNorm(r.operador || r.usuario || '');
    const push = (tipo, quantidade) => { const q = Number(quantidade || 0); if(q > 0) state.prodRows.push({ usuario, tipo, quantidade:q }); };
    push('ctrc', r.ctrc); push('manifesto', r.manifesto); push('ost', r.ost); push('nf.fat', r.nf_fat);
  });
  state.selectedMonthKey = monthKey;
  const snapshot = cloneMonthlySnapshot();
  state.annual[monthKey] = { ...currentAnnualSummary(), snapshot };
  writeStorage('painel_ref_annual_v32', state.annual);
  const sel = document.getElementById('monthViewSelect'); if(sel) sel.value = monthKey;
  document.getElementById('syncStatus').textContent = `Mês ${mes}/${ano} carregado da Supabase.`;
  renderAll();
  return true;
}
async function applyMonthViewSelection(){
  const select = document.getElementById('monthViewSelect');
  if(!select) return;
  const key = select.value || '';
  if(!key){
    state.selectedMonthKey = '';
    applySnapshot(state.live);
    renderAll();
    return;
  }
  const remoteKeys = await fetchRemoteMonthKeys();
  if(remoteKeys.includes(key)){
    await loadMonthFromSupabase(key);
    return;
  }
  const entry = state.annual[key];
  if(entry && entry.snapshot){
    state.selectedMonthKey = key;
    applySnapshot(entry.snapshot);
    syncCurrentAnnualEntrySectorLocked(key);
    renderAll();
    return;
  }
  alert('Esse mês não está salvo localmente e não foi possível carregar da Supabase.');
}
function renderAnnualView(){
  if(!window.__refAnnualDbReady){
    if(typeof window.__refAnnualDbRefresh === 'function') window.__refAnnualDbRefresh();
    return;
  }
  const sectorSelect = document.getElementById('annualSectorSelect');
  const sectorNames = Array.from(new Set(Object.values(state.annual || {}).flatMap(entry => Object.keys(entry.sectors || {})))).sort();
  if(sectorSelect){
    const cur = sectorSelect.value || '';
    sectorSelect.innerHTML = '<option value="">Todos</option>' + sectorNames.map(s => `<option value="${esc(s)}">${esc(s)}</option>`).join('');
    if(cur && sectorNames.includes(cur)) sectorSelect.value = cur;
  }
  const selectedSector = sectorSelect?.value || '';
  const keys = Object.keys(state.annual).sort();
  const normalized = keys.map(key => {
    const entry = state.annual[key] || {};
    const calc = entry.__dbAuthoritative ? {
      refaturado:Number(entry.refaturado||0),
      substituto:Number(entry.substituto||0),
      total:Number(entry.total||0),
      docs:Number(state.annualProd?.[key]?.documentos||0)
    } : entry.snapshot ? annualSummaryFromSnapshot(entry.snapshot) : {
      refaturado:Number(entry.refaturado||0), substituto:Number(entry.substituto||0), total:Number(entry.total||0), docs:Number(entry.produtividade || entry.docs || 0)
    };
    const sectors = entry.snapshot ? (function(){
      const fakeState = { setores: entry.snapshot.setores || [], substitutos: entry.snapshot.substitutos || [] };
      const map = {};
      (fakeState.setores || []).forEach(s => { const setor = s.setor || 'NÃO IDENTIFICADO'; if(!map[setor]) map[setor] = { refaturado:0, substituto:0, total:0 }; map[setor].refaturado += Number(s.debit||0); map[setor].total += Number(s.debit||0); });
      (fakeState.substitutos || []).forEach(r => { const setores = parseReducedSectors(r.reduzido || ''); if(!setores.length) return; const val = Number(r.freteSubstituto||0)/setores.length; setores.forEach(setor => { if(!map[setor]) map[setor] = { refaturado:0, substituto:0, total:0 }; map[setor].substituto += val; map[setor].total += val; }); });
      return map;
    })() : (entry.sectors || {});
    const docsCorretos = Number(
  (state.annualProd?.[key]?.documentos) ??
  calc.produtividade ??
  calc.docs ??
  0
);

return { key, ...calc, docs: docsCorretos, sectors };
  });
  const labels = normalized.map(x => monthLabel(x.key));
  const totalAnualData = normalized.map(x => Number(x.total || 0));

let totalSetorData = normalized.map(x => Number(x.total || 0));

if(selectedSector){
  totalSetorData = normalized.map(x =>
    Number(x.sectors?.[selectedSector]?.total || 0)
  );
}

destroyChart('chartAnnualTotals');

const ctxAnnual = document.getElementById('chartAnnualTotals');

if(ctxAnnual){
  state.charts.chartAnnualTotals = new Chart(ctxAnnual, {
    type:'line',
data:{
  labels,
  datasets:[
    {
      label:'Total',
      data: totalAnualData,
      tension:0.35,
      fill:false
    },
    {
      label:'Refaturado',
      data: normalized.map(x => Number(x.refaturado || 0)),
      tension:0.35,
      fill:false
    },
    {
      label:'Substituto',
      data: normalized.map(x => Number(x.substituto || 0)),
      tension:0.35,
      fill:false
    }
  ]
},
options:{
      responsive:true,
      maintainAspectRatio:false,
      plugins:{
        legend:{ labels:{ color:'#fff' } },
        datalabels:{
          color:'#fff',
          align:'top',
          anchor:'end',
          formatter:v => fmtMoney(v),
          display:true
        }
      },
      scales:{
        x:{ ticks:{ color:'#cfe0ff' }, grid:{ color:'rgba(255,255,255,.05)' } },
        y:{ ticks:{ color:'#cfe0ff' }, grid:{ color:'rgba(255,255,255,.05)' } }
      }
    }
  });
}
makeBarChart('chartAnnualSector', labels, totalSetorData, false, 'Valor');
  makeBarChart('chartAnnualProd', labels, normalized.map(x => Number(x.docs || 0)), false, 'Quantidade');
  const tbody = document.getElementById('tbodyAnnualMonths');
  if(tbody){
    tbody.innerHTML = normalized.length ? normalized.map(x => `
      <tr>
        <td>${esc(monthLabel(x.key))}</td>
        <td>${fmtMoney(x.refaturado)}</td>
        <td>${fmtMoney(x.substituto)}</td>
        <td>${fmtMoney(x.total)}</td>
        <td>${Number(x.docs || 0)}</td>
        <td><button class="btn small secondary" data-key="${esc(x.key)}">Consultar</button> <button class="btn small secondary" data-remove-key="${esc(x.key)}">Remover</button></td>
      </tr>`).join('') : `<tr><td colspan="6" class="center muted">Nenhum mês salvo</td></tr>`;
  }
}




function getSingleResponsibleUser(record){
  const setorUser = String(record?.userSetor || '').trim();
  const originalUser = String(record?.operadorOriginal || '').trim();
  const splitOne = value => String(value || '').split(/[,;|\/]+/).map(v=>v.trim()).filter(Boolean)[0] || '';
  if(setorUser && !/[,;|\/]/.test(setorUser)) return prodNorm(setorUser);
  if(originalUser && !/[,;|\/]/.test(originalUser)) return prodNorm(originalUser);
  return prodNorm(splitOne(setorUser || originalUser));
}

function getUsuariosReasonDetailRows(selectedUser){

  const refRows = (state.refaturados || []).filter(r => {
    const user = getSingleResponsibleUser(r);
    if(!user) return false;

    const setores = parseReducedSectors(r.reduzido || '').map(x => upper(x));

    // Regra operacional: erro de usuário só entra quando o campo REDUZIDO
    // do próprio lançamento estiver classificado como FATURAMENTO.
    if(!setores.includes('FATURAMENTO')) return false;
    if(selectedUser && selectedUser !== 'TODOS' && user !== selectedUser) return false;

    return true;
  }).map(r => ({
    tipo: 'Refaturado',
    cte: String(r.refaturado || '').trim(),
    cliente: String(r.tomadorRefaturado || r.tomadorOriginal || '').trim(),
    usuario: getSingleResponsibleUser(r),
    motivo: motivoFinal(r) || 'Sem preenchimento',
    observacao: String(r.motivoBaixa || '').trim(),
    origemMotivo: inferReasonFromText(r.motivoBaixa) ? 'Identificado automaticamente' : (getManual(r.refaturado).reason ? 'Preenchimento manual' : 'Não identificado'),
    valor: Number(r.debit || r.freteRefaturado || 0),
    setor: String(r.setorLancamento || r.reduzido || '').trim() || 'FATURAMENTO'
  }));

  const subRows = (state.substitutos || []).filter(r => {
    const user = getSingleResponsibleUser(r);
    if(!user) return false;

    const setores = parseReducedSectors(r.reduzido || '').map(x => upper(x));

    if(!setores.includes('FATURAMENTO')) return false;
    if(selectedUser && selectedUser !== 'TODOS' && user !== selectedUser) return false;

    return true;
  }).map(r => ({
    tipo: 'Substituto',
    cte: String(r.substituto || '').trim(),
    cliente: String(r.tomadorSubstituto || r.tomadorOriginal || '').trim(),
    usuario: getSingleResponsibleUser(r),
    motivo: motivoFinal(r) || 'Sem preenchimento',
    observacao: String(r.motivoBaixa || '').trim(),
    origemMotivo: inferReasonFromText(r.motivoBaixa) ? 'Identificado automaticamente' : (getManual(r.substituto).reason ? 'Preenchimento manual' : 'Não identificado'),
    valor: Number(r.freteSubstituto || 0),
    setor: String(r.reduzido || r.setorLancamento || '').trim() || 'FATURAMENTO'
  }));

  const rowsMap = new Map();

[...refRows, ...subRows].forEach(r => {
  const key = [
    r.usuario,
    r.tipo,
    r.cte
  ].join('|');

  if(!rowsMap.has(key)){
    rowsMap.set(key, r);
  }
});

const rows = Array.from(rowsMap.values());

rows.sort((a,b) =>
    b.valor - a.valor ||
    a.tipo.localeCompare(b.tipo) ||
    a.motivo.localeCompare(b.motivo) ||
    a.cte.localeCompare(b.cte)
  );

  return rows;
}

function aggregateUserReasons(rows){
  const map = new Map();
  rows.forEach(r => {
    const key = canonicalRefReason(r.motivo || 'Sem preenchimento');
    if(!map.has(key)) map.set(key, { motivo:key, qty:0, value:0 });
    const item = map.get(key);
    item.qty += 1;
    item.value += Number(r.valor || 0);
  });
  return Array.from(map.values()).sort((a,b) => b.qty - a.qty || b.value - a.value || a.motivo.localeCompare(b.motivo));
}

function renderUsuariosView(){
  const users = usuariosErroAggregate().slice(0,10);
  makeBarChart('chartUsuariosErroQtd', users.map(x=>x.user), users.map(x=>x.qty), true, 'Quantidade');
  makeBarChart('chartUsuariosErroValor', users.map(x=>x.user), users.map(x=>x.total), true, 'Valor');
  document.getElementById('tbodyUsuarios').innerHTML = users.length
    ? users.map(x => `
<tr>
<td>${esc(x.user)}</td>
<td>${x.qtdRef || 0}</td>
<td>${x.qtdSub || 0}</td>
<td>${x.qty || 0}</td>
<td>${fmtMoney(x.refaturado || 0)}</td>
<td>${fmtMoney(x.substituto || 0)}</td>
<td>${fmtMoney(x.total || 0)}</td>
</tr>
`).join('')
    : `<tr><td colspan="7" class="center muted">Sem dados</td></tr>`;

  const select = document.getElementById('usuariosReasonSelect');
  const allUsers = usuariosErroAggregate().map(x => x.user);
  let selectedUser = 'TODOS';
  if(select){
    const current = select.value || 'TODOS';
    select.innerHTML = '<option value="TODOS">Todos</option>' + allUsers.map(u => `<option value="${esc(u)}">${esc(u)}</option>`).join('');
    if(current !== 'TODOS' && allUsers.includes(current)) select.value = current;
    else select.value = 'TODOS';
    selectedUser = select.value;
  }

  const detailRows = getUsuariosReasonDetailRows(selectedUser);
  const reasonAgg = aggregateUserReasons(detailRows).slice(0,12);
  makeBarChart('chartUsuarioMotivosQtd', reasonAgg.map(x=>x.motivo), reasonAgg.map(x=>x.qty), true, 'Quantidade');
  makeBarChart('chartUsuarioMotivosValor', reasonAgg.map(x=>x.motivo), reasonAgg.map(x=>x.value), true, 'Valor');

  document.getElementById('tbodyUsuariosMotivos').innerHTML = detailRows.length
    ? detailRows.map(r => `<tr><td><strong>${esc(r.cte)}</strong></td><td>${esc(r.cliente || '-')}</td><td>${esc(r.usuario)}</td><td>${esc(r.motivo)}</td><td>${fmtMoney(r.valor)}</td><td>${esc(r.setor)}</td></tr>`).join('')
    : `<tr><td colspan="6" class="center muted">Sem dados para o usuário selecionado</td></tr>`;
}

function getSetorReasonDetailRows(selectedSetor){
  const rows = (state.refaturados || []).flatMap(r => {
    const setores = Array.from(new Set([
      upper(r.setorLancamento || ''),
      ...parseReducedSectors(r.reduzido || '').map(x => upper(x))
    ].filter(Boolean)));
    if(!setores.length) return [];
    const motivo = motivoFinal(r) || 'Sem preenchimento';
    const valorBase = Number(r.debit || 0);
    const valorPorSetor = setores.length ? (valorBase / setores.length) : valorBase;
    return setores
      .filter(setor => !selectedSetor || selectedSetor === 'TODOS' || setor === selectedSetor)
      .map(setor => ({
        cte: String(r.refaturado || '').trim(),
        cliente: String(r.tomadorRefaturado || r.tomadorOriginal || '').trim(),
        setor,
        motivo,
        observacao: String(r.motivoBaixa || '').trim(),
        origemMotivo: inferReasonFromText(r.motivoBaixa) ? 'Identificado automaticamente' : (getManual(r.refaturado).reason ? 'Preenchimento manual' : 'Não identificado'),
        valor: valorPorSetor,
        usuario: getSingleResponsibleUser(r)
      }));
  });
  rows.sort((a,b) => b.valor - a.valor || a.motivo.localeCompare(b.motivo) || a.cte.localeCompare(b.cte));
  return rows;
}

function aggregateSetorReasons(rows){
  const map = new Map();
  rows.forEach(r => {
    const key = r.motivo || 'Sem preenchimento';
    if(!map.has(key)) map.set(key, { motivo:key, qty:0, value:0 });
    const item = map.get(key);
    item.qty += 1;
    item.value += Number(r.valor || 0);
  });
  return Array.from(map.values()).sort((a,b) => b.qty - a.qty || b.value - a.value || a.motivo.localeCompare(b.motivo));
}

const __origRenderSetoresView = typeof renderSetoresView === 'function' ? renderSetoresView : null;
renderSetoresView = function(){
  if(__origRenderSetoresView) __origRenderSetoresView();

  const select = document.getElementById('setorReasonSelect');
  const setoresDisponiveis = allSectorNames().map(x => upper(x)).filter(Boolean);
  let selectedSetor = 'TODOS';
  if(select){
    const current = select.value || 'TODOS';
    select.innerHTML = '<option value="TODOS">Todos</option>' + setoresDisponiveis.map(s => `<option value="${esc(s)}">${esc(s)}</option>`).join('');
    if(current !== 'TODOS' && setoresDisponiveis.includes(current)) select.value = current;
    else select.value = 'TODOS';
    selectedSetor = select.value;
  }

  const detailRows = getSetorReasonDetailRows(selectedSetor);
  const reasonAgg = aggregateSetorReasons(detailRows).slice(0,12);
  makeBarChart('chartSetorMotivosQtd', reasonAgg.map(x=>x.motivo), reasonAgg.map(x=>x.qty), true, 'Quantidade');
  makeBarChart('chartSetorMotivosValor', reasonAgg.map(x=>x.motivo), reasonAgg.map(x=>x.value), true, 'Valor');

  const tbody = document.getElementById('tbodySetoresMotivos');
  if(tbody){
    tbody.innerHTML = detailRows.length
      ? detailRows.map(r => `<tr><td><strong>${esc(r.cte)}</strong></td><td>${esc(r.cliente || '-')}</td><td>${esc(r.setor)}</td><td>${esc(r.motivo)}</td><td>${fmtMoney(r.valor)}</td><td>${esc(r.usuario || '-')}</td></tr>`).join('')
      : `<tr><td colspan="6" class="center muted">Sem dados para o setor selecionado</td></tr>`;
  }
}


function exportPainelExcel(){
  try{
    const wb = XLSX.utils.book_new();
    const monthLabelValue = (() => {
      const sel = document.getElementById('monthViewSelect');
      if(sel && sel.value) return sel.value;
      return state.selectedMonthKey || '';
    })();

    const totalRef = (state.setores || []).reduce((s,x)=>s+Number(x.debit||0),0);
    const totalSub = (state.substitutos || []).reduce((s,x)=>s+Number(x.freteSubstituto||0),0);
    const totalGeral = totalRef + totalSub;
    const badMonth = (state.refaturados || []).filter(r => classifyStatus(getManual(r.refaturado).requestDate || '', r.dataRefaturado) === 'bad').length;
    const semSolic = (state.refaturados || []).filter(r => !getManual(r.refaturado).requestDate).length;

    const dashboardRows = [
      { indicador:'Mês consultado', valor: monthLabelValue || 'Atual' },
      { indicador:'Abas importadas', valor: state.sheets.length },
      { indicador:'Qtd. refaturados', valor: state.refaturados.length },
      { indicador:'Qtd. substitutos', valor: state.substitutos.length },
      { indicador:'Qtd. linhas setor', valor: state.setores.length },
      { indicador:'Refaturado total', valor: totalRef },
      { indicador:'Frete substituto total', valor: totalSub },
      { indicador:'Valor total', valor: totalGeral },
      { indicador:'Série 80/81 sem solicitação', valor: semSolic },
      { indicador:'Baixas em mês diferente', valor: badMonth }
    ];
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(dashboardRows), 'Dashboard');

    const registrosRows = currentRowsFiltered().map(r => ({
      tipo: r.kind,
      cte: r.cte,
      original: r.original || '',
      cliente: r.client || '',
      usuario_original: r.userSetor || r.operadorOriginal || '',
      setor: r.setorLancamento || r.reduzido || '',
      baixa: r.date || '',
      debito: Number(r.debit || 0),
      frete_original: Number(r.freteOriginal || 0),
      frete_refaturado: Number(r.freteRefaturado || 0),
      frete_substituto: Number(r.freteSubstituto || 0),
      motivo: r.motivoBaixa || ''
    }));
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(registrosRows), 'Registros');

    const motivosRows = motivosAggregate().map(x => ({
      motivo: x.motivo,
      quantidade: x.qtd,
      valor_original: Number(x.original || 0),
      valor_refaturado: Number(x.ref || 0),
      valor_substituto: Number(x.sub || 0),
      debito: Number(x.debito || 0)
    }));
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(motivosRows), 'Motivos');

    const usuariosRows = aggregateProd().filter(x => x.totalDocs > 0 || x.erros > 0).map(x => ({
      usuario: x.usuario,
      ctrc: Number(x['ctrc'] || 0),
      manifesto: Number(x['manifesto'] || 0),
      nf_fat: Number(x['nf.fat'] || 0),
      ost: Number(x['ost'] || 0),
      total_docs: Number(x.totalDocs || 0),
      erros: Number(x.erros || 0),
      performance: x.performance == null ? '' : Number(x.performance.toFixed(2))
    }));
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(usuariosRows), 'Usuarios');

    const userSelect = document.getElementById('usuariosReasonSelect');
    const selectedUser = userSelect ? (userSelect.value || 'TODOS') : 'TODOS';
    const usuarioMotivosRows = getUsuariosReasonDetailRows(selectedUser).map(r => ({
      cte: r.cte,
      cliente: r.cliente || '',
      usuario: r.usuario || '',
      motivo: r.motivo || '',
      valor: Number(r.valor || 0),
      setor: r.setor || ''
    }));
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(usuarioMotivosRows), 'Usu_Motivos');

    const setoresRows = setoresAggregate().map(x => ({
      setor: x.setor,
      qtd_refaturados: Number(x.refQty || 0),
      valor_refaturado: Number(x.refValue || 0),
      qtd_substitutos: Number(x.subQty || 0),
      valor_substituto: Number(x.subValue || 0),
      valor_total: Number(x.totalValue || 0)
    }));
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(setoresRows), 'Setores');

    const setorSelect = document.getElementById('setorReasonSelect');
    const selectedSetor = setorSelect ? (setorSelect.value || 'TODOS') : 'TODOS';
    const setorMotivosRows = getSetorReasonDetailRows(selectedSetor).map(r => ({
      cte: r.cte,
      cliente: r.cliente || '',
      setor: r.setor || '',
      motivo: r.motivo || '',
      valor: Number(r.valor || 0),
      usuario: r.usuario || ''
    }));
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(setorMotivosRows), 'Setor_Motivos');

    const produtividadeRows = (state.prodRows || []).map(r => ({
      usuario: r.usuario || '',
      tipo: r.tipo || '',
      quantidade: Number(r.quantidade || 0)
    }));
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(produtividadeRows), 'Produtividade');

    const annualRows = Object.keys(state.annual || {}).sort().map(key => {
      const row = state.annual[key] || {};
      return {
        mes: key,
        refaturado: Number(row.refaturado || 0),
        substituto: Number(row.substituto || 0),
        total: Number(row.total || 0),
        documentos: Number(row.docs || 0)
      };
    });
    if(annualRows.length){
      XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(annualRows), 'Anual');
    }

    const safeMonth = (monthLabelValue || 'atual').replace(/[^\dA-Za-z_-]+/g, '_');
    XLSX.writeFile(wb, `painel_refaturamento_${safeMonth}.xlsx`);
  }catch(err){
    console.error(err);
    alert('Erro ao exportar Excel: ' + (err?.message || err));
  }
}

document.addEventListener('DOMContentLoaded', function(){
  document.getElementById('usuariosReasonSelect')?.addEventListener('change', renderUsuariosView);
  document.getElementById('setorReasonSelect')?.addEventListener('change', renderSetoresView);

  const syncBtn = document.getElementById('btnSyncSupabase');
  const host = syncBtn?.parentElement;
  if(host && !document.getElementById('btnExportExcel')){
    const btn = document.createElement('button');
    btn.className = 'btn secondary';
    btn.id = 'btnExportExcel';
    btn.type = 'button';
    btn.textContent = 'Extrair Excel';
    host.appendChild(btn);
  }
  document.getElementById('btnExportExcel')?.addEventListener('click', exportPainelExcel);
});


/* =========================================================
   PATCH FINAL LIMPO - ACESSO + DEDUPE/UPDATE SUPABASE
   - não altera layout base, mês, parser ou cálculos do Excel
   - corrige leitura duplicada da Supabase
   - limpa registros antigos do mesmo mês que não existem mais no Excel
   - operacional/consulta veem usuários/performance travados no usuarioRef
========================================================= */
function __usuarioCanonicoMarvel(v){
  const raw = prodNorm(v || '').replace(/@.*$/, '');
  if(['karllin.oliveira','karlin.oliveira','karlin','karllin'].includes(raw)) return 'karllin';
  return raw;
}
function __getPerfilRefFinal(){
  const url = new URLSearchParams(window.location.search);
  return {
    perfil: (url.get('perfil') || '').toLowerCase(),
    usuarioRef: __usuarioCanonicoMarvel(url.get('usuarioRef') || url.get('usuario') || '')
  };
}
function __isRestritoUsuarioFinal(){
  return ['operacional','consulta'].includes(__getPerfilRefFinal().perfil);
}
function __usuarioPermitidoFinal(){ return __getPerfilRefFinal().usuarioRef; }
function __normalizeUserFinal(v){ return __usuarioCanonicoMarvel(v); }
function __filterByUsuarioRefFinal(rows, getter){
  if(!__isRestritoUsuarioFinal()) return rows;
  const allowed = __usuarioPermitidoFinal();
  if(!allowed) return [];
  return (rows || []).filter(x => __normalizeUserFinal(getter(x)) === allowed);
}
function __enableAccessMenusFinal(){
  const restricted = __isRestritoUsuarioFinal();
  ['config','cadastro'].forEach(view => {
    const btn = document.querySelector(`.menu button[data-view="${view}"]`);
    if(btn) { btn.hidden = restricted; btn.style.display = restricted ? 'none' : ''; }
  });
  if(restricted){
    ['usuarios','performance'].forEach(view => {
      const btn = document.querySelector(`.menu button[data-view="${view}"]`);
      if(btn) btn.style.display = '';
    });
    const active = document.querySelector('.menu button.active');
    if(active && ['config','cadastro'].includes(active.dataset.view)){
      document.querySelector('.menu button[data-view="usuarios"]')?.click();
    }
  }
}
function __ensureUsuarioTopFilterFinal(){
  const section = document.getElementById('usuarios');
  if(!section || document.getElementById('filtroUsuarioTop')) return;
  const wrap = document.createElement('div');
  wrap.className = 'card';
  wrap.style.marginBottom = '16px';
  wrap.innerHTML = `
    <div style="display:flex;justify-content:space-between;align-items:flex-end;gap:12px;flex-wrap:wrap;">
      <div>
        <h3>Filtro da análise</h3>
        <div class="sub">Controla os gráficos e a tabela principal desta aba.</div>
      </div>
      <div class="field" style="max-width:280px;min-width:200px;">
        <label>Usuário</label>
        <select id="filtroUsuarioTop"></select>
      </div>
    </div>`;
  section.insertBefore(wrap, section.firstChild);
  document.getElementById('filtroUsuarioTop')?.addEventListener('change', renderUsuariosView);
}
function __setOptionsPreserveFinal(select, values, defaultLabel){
  if(!select) return 'TODOS';
  const current = select.value || 'TODOS';
  const opts = ['<option value="TODOS">'+(defaultLabel || 'Todos')+'</option>'].concat(values.map(v => `<option value="${esc(v)}">${esc(v)}</option>`));
  select.innerHTML = opts.join('');
  if(current !== 'TODOS' && values.includes(current)) select.value = current;
  else select.value = 'TODOS';
  return select.value;
}
function __applyUsuarioLockFinal(select){
  if(!select) return;
  if(__isRestritoUsuarioFinal()){
    const allowed = __usuarioPermitidoFinal();
    if(allowed){
      if(!Array.from(select.options).some(o => o.value === allowed)){
        select.insertAdjacentHTML('beforeend', `<option value="${esc(allowed)}">${esc(allowed)}</option>`);
      }
      select.value = allowed;
    }
    select.disabled = true;
  }else{
    select.disabled = false;
  }
}
function __remoteRefKeyFinal(row){
  return `${row.tipo || ''}|${row.documento || ''}`;
}
function __remoteSetorNaturalKeyFinal(row){
  return [
    'setor',
    upper(row.setor || ''),
    upper(row.cliente || ''),
    prodNorm(row.operador || row.usuario || ''),
    String(row.documento_original || row.original_doc || '').trim(),
    normalizeRowValue(parseNumber(row.debito || 0))
  ].join('|');
}
function __dedupeRemoteRefRowsFinal(rows){
  const map = new Map();
  (rows || []).forEach(row => {
    const baseKey = row.tipo === 'setor' ? __remoteSetorNaturalKeyFinal(row) : __remoteRefKeyFinal(row);
    const prev = map.get(baseKey);
    if(!prev){ map.set(baseKey, row); return; }
    const prevHasDate = !!prev.data_baixa;
    const rowHasDate = !!row.data_baixa;
    const prevUpdated = String(prev.updated_at || prev.created_at || '');
    const rowUpdated = String(row.updated_at || row.created_at || '');
    if((rowHasDate && !prevHasDate) || (rowHasDate === prevHasDate && rowUpdated > prevUpdated)) map.set(baseKey, row);
  });
  return Array.from(map.values());
}
async function __deleteByIdsFinal(table, ids){
  const clean = (ids || []).filter(Boolean);
  for(let i = 0; i < clean.length; i += 100){
    const chunk = clean.slice(i, i + 100);
    const res = await state.supabase.from(table).delete().in('id', chunk);
    if(res.error) return res.error;
  }
  return null;
}
async function loadMonthFromSupabase(monthKey){
  if(!ensureSupabaseConnected()) return false;
  if(!monthKey || !/^\d{4}-\d{2}$/.test(monthKey)) return false;
  const [ano, mes] = monthKey.split('-');
  const [{ data: refData, error: refError }, { data: prodData, error: prodError }] = await Promise.all([
    state.supabase.from('refaturamento_importado').select('*').eq('ano', ano).eq('mes', mes),
    state.supabase.from('produtividade_usuarios').select('*').eq('ano', ano).eq('mes', mes)
  ]);
  if(refError){ document.getElementById('syncStatus').textContent = 'Erro ao carregar refaturamento: ' + refError.message; console.error(refError); return false; }
  if(prodError){ document.getElementById('syncStatus').textContent = 'Erro ao carregar produtividade: ' + prodError.message; console.error(prodError); return false; }

  // A consulta mensal efetiva deve respeitar as correções manuais persistidas.
  const {data: sectorFixes, error: sectorFixError} = await state.supabase
    .from('refaturamento_correcoes').select('documento,setor,operador');
  if(sectorFixError) console.warn('Correções não disponíveis:', sectorFixError);
  const sectorFixMap = new Map((sectorFixes || []).map(f => [String(f.documento || '').trim(), f]));
  const correctedRows = (refData || []).map(row => {
    const fix = sectorFixMap.get(String(row.documento || '').trim());
    if(!fix) return row;
    const setor = String(fix.setor || '').trim();
    const operador = String(fix.operador || '').trim();
    return {...row, ...(setor ? {setor, reduzido:setor} : {}), ...(operador ? {operador} : {})};
  });
  const allRef = __dedupeRemoteRefRowsFinal(correctedRows).sort((a,b) => String(a.documento || '').localeCompare(String(b.documento || '')));
  const prodMap = new Map();

(prodData || []).forEach(r => {
  const op = prodNorm(r.operador || r.usuario || '');
  if(!op) return;

  prodMap.set(op, {
    ...r,
    operador: op,
    ctrc: parseNumber(r.ctrc || 0),
    manifesto: parseNumber(r.manifesto || 0),
    ost: parseNumber(r.ost || 0),
    nf_fat: parseNumber(r.nf_fat || 0)
  });
});

const allProd = Array.from(prodMap.values())
  .sort((a,b) => String(a.operador || a.usuario || '').localeCompare(String(b.operador || b.usuario || '')));
  const refRows = allRef.filter(r => r.tipo === 'refaturado');
  const subRows = allRef.filter(r => r.tipo === 'substituto');
  const setorRows = allRef.filter(r => r.tipo === 'setor');

  state.sheets = ['supabase'];
  state.refaturados = refRows.map(r => ({
    dataRefaturado: toInputDate(r.data_baixa || ''),
    tomadorRefaturado: r.cliente || '',
    refaturado: r.documento || '',
    freteRefaturado: parseNumber(r.frete_refaturado || 0),
    dataOriginal: '',
    operadorOriginal: r.operador || r.usuario || '',
    tomadorOriginal: r.cliente || '',
    original: r.documento_original || r.original_doc || '',
    freteOriginal: parseNumber(r.frete_original || 0),
    diferenca: 0,
    reduzido: r.reduzido || r.setor || '',
    motivoBaixa: r.motivo_baixa || '',
    clientGroup: clientGroup(r.cliente || ''),
    originalTail: (tailDigits(r.documento_original || r.original_doc || '') || '').replace(/^0+/,'') || '0',
    debit: parseNumber(r.debito || 0),
    userSetor: r.operador || r.usuario || '',
    setorLancamento: r.setor || ''
  }));
  state.substitutos = subRows.map(r => ({
    dataSubstituto: toInputDate(r.data_baixa || ''),
    tomadorSubstituto: r.cliente || '',
    substituto: r.documento || '',
    freteSubstituto: parseNumber(r.frete_substituto || 0),
    dataOriginal: '',
    operadorOriginal: r.operador || r.usuario || '',
    tomadorOriginal: r.cliente || '',
    original: r.documento_original || r.original_doc || '',
    freteOriginal: parseNumber(r.frete_original || 0),
    diferenca: 0,
    reduzido: r.reduzido || r.setor || '',
    motivoBaixa: r.motivo_baixa || '',
    clientGroup: clientGroup(r.cliente || ''),
    originalTail: (tailDigits(r.documento_original || r.original_doc || '') || '').replace(/^0+/,'') || '0',
    debit: 0
  }));
  state.setores = setorRows.map(r => ({
    data: toInputDate(r.data_baixa || ''),
    docto: String(r.documento || '').split('|')[2] || '',
    cliente: r.cliente || '',
    debit: parseNumber(r.debito || 0),
    documentos: docTokens(r.documento_original || r.original_doc || ''),
    usuario: r.operador || r.usuario || '',
    setor: r.setor || 'NÃO IDENTIFICADO',
    clientGroup: clientGroup(r.cliente || '')
  }));
  state.prodRows = [];
  allProd.forEach(r => {
    const usuario = prodNorm(r.operador || r.usuario || '');
    const pushRow = (tipo, quantidade) => { const q = parseNumber(quantidade || 0); if(q > 0) state.prodRows.push({ usuario, tipo, quantidade:q }); };
    pushRow('ctrc', r.ctrc); pushRow('manifesto', r.manifesto); pushRow('ost', r.ost); pushRow('nf.fat', r.nf_fat);
  });

  const snapshot = cloneMonthlySnapshot();
  state.annual[monthKey] = { ...currentAnnualSummary(), snapshot };
  writeStorage('painel_ref_annual_v32', state.annual);
  state.annualProd[monthKey] = {
    documentos: (state.prodRows || []).filter(x => ['ctrc','ost'].includes(normalizeDocType(x.tipo))).reduce((s,x)=>s+Number(x.quantidade||0),0),
    rows: JSON.parse(JSON.stringify(state.prodRows || []))
  };
  writeStorage('painel_ref_annual_prod_v36', state.annualProd);
  state.selectedMonthKey = monthKey;
  applySnapshot(snapshot);
  refreshMonthViewSelect();
  const monthSel = document.getElementById('monthViewSelect'); if(monthSel) monthSel.value = monthKey;
  const ignored = (refData || []).length - allRef.length;
  const msgIgnored = ignored > 0 ? ` (${ignored} duplicado(s) ignorado(s) na leitura)` : '';
  document.getElementById('syncStatus').textContent = `Mês ${mes}/${ano} carregado da Supabase${msgIgnored}.`;
  renderAll();
  return true;
}
async function syncSupabase(){
  if(!ensureSupabaseConnected()){ alert('Configure a Supabase no HTML primeiro.'); return; }
  const refAno = String(document.getElementById('annualYear')?.value || '').trim();
  const refMes = String(document.getElementById('annualMonth')?.value || '').padStart(2,'0');
  const prodAno = String(document.getElementById('prodYear')?.value || '').trim();
  const prodMes = String(document.getElementById('prodMonth')?.value || '').padStart(2,'0');
  const refKey = /^\d{4}-\d{2}$/.test(`${refAno}-${refMes}`) ? `${refAno}-${refMes}` : '';
  const prodKey = /^\d{4}-\d{2}$/.test(`${prodAno}-${prodMes}`) ? `${prodAno}-${prodMes}` : '';
  const refRowsRaw = refKey ? buildRefRowsForSync(refMes, refAno) : [];
  const prodRowsRaw = prodKey ? buildProdRowsForSync(prodMes, prodAno) : [];
  const refMapLocal = new Map();
  refRowsRaw.forEach(row => {
    row.data_baixa = toInputDate(row.data_baixa || '') || null;
    const k = `${row.tipo}|${row.documento}|${row.mes}|${row.ano}`;
    if(!refMapLocal.has(k)) refMapLocal.set(k, row);
  });
  const prodMapLocal = new Map();
  prodRowsRaw.forEach(row => {
    const k = `${row.operador}|${row.mes}|${row.ano}`;
    if(!prodMapLocal.has(k)) prodMapLocal.set(k, row);
  });
  const refRows = Array.from(refMapLocal.values());
  const prodRows = Array.from(prodMapLocal.values());
  if(!refRows.length && !prodRows.length){ alert('Importe o Excel do mês e/ou o Excel de produtividade antes de sincronizar.'); return; }
  document.getElementById('syncStatus').textContent = 'Comparando Excel com Supabase...';

  let remoteRef = [], remoteProd = [];
  if(refRows.length){
    const res = await state.supabase.from('refaturamento_importado').select('*').eq('ano', refAno).eq('mes', refMes);
    if(res.error){ document.getElementById('syncStatus').textContent = 'Erro: ' + res.error.message; console.error(res.error); return; }
    remoteRef = res.data || [];
  }
  if(prodRows.length){
    const res = await state.supabase.from('produtividade_usuarios').select('*').eq('ano', prodAno).eq('mes', prodMes);
    if(res.error){ document.getElementById('syncStatus').textContent = 'Erro: ' + res.error.message; console.error(res.error); return; }
    remoteProd = res.data || [];
  }

  // Limpa sobras antigas do mesmo mês: registros que estão no banco, mas não existem no Excel atual.
  if(refRows.length && remoteRef.length){
    const localKeys = new Set(refRows.map(row => `${row.tipo}|${row.documento}`));
    const staleIds = remoteRef.filter(row => !localKeys.has(`${row.tipo}|${row.documento}`)).map(row => row.id).filter(Boolean);
    const err = await __deleteByIdsFinal('refaturamento_importado', staleIds);
    if(err){ document.getElementById('syncStatus').textContent = 'Erro limpando duplicados antigos: ' + err.message; console.error(err); return; }
    remoteRef = remoteRef.filter(row => localKeys.has(`${row.tipo}|${row.documento}`));
  }
  if(prodRows.length && remoteProd.length){
    const localUsers = new Set(prodRows.map(row => String(row.operador || '')));
    const staleIds = remoteProd.filter(row => !localUsers.has(String(row.operador || ''))).map(row => row.id).filter(Boolean);
    const err = await __deleteByIdsFinal('produtividade_usuarios', staleIds);
    if(err){ document.getElementById('syncStatus').textContent = 'Erro limpando produtividade antiga: ' + err.message; console.error(err); return; }
    remoteProd = remoteProd.filter(row => localUsers.has(String(row.operador || '')));
  }

  const remoteRefMap = mapByKey(remoteRef || [], row => `${row.tipo}|${row.documento}`);
  const remoteProdMap = mapByKey(remoteProd || [], row => `${row.operador}`);
  const refFinal = refRows.filter(row => { const prev = remoteRefMap.get(`${row.tipo}|${row.documento}`); return !prev || !sameRefRow(row, prev); });
  const prodFinal = prodRows.filter(row => { const prev = remoteProdMap.get(`${row.operador}`); return !prev || !sameProdRow(row, prev); });

  let refError = null, prodError = null;
  if(refFinal.length){
    refError = await __deleteRefDocs(refFinal) || await __insertChunks('refaturamento_importado', refFinal);
  }
  if(prodFinal.length){
    prodError = await __deleteProdOperators(prodFinal) || await __insertChunks('produtividade_usuarios', prodFinal);
  }
  if(refError || prodError){ const err = refError || prodError; document.getElementById('syncStatus').textContent = `Erro: ${err.message}`; console.error(err); return; }

  const monthMap = new Map();
  if(refKey) monthMap.set(refKey, { mes: refMes, ano: refAno, tem_refaturamento: refRows.length > 0, tem_produtividade: false });
  if(prodKey){
    const prevMonth = monthMap.get(prodKey) || { mes: prodMes, ano: prodAno, tem_refaturamento: false, tem_produtividade: false };
    prevMonth.tem_produtividade = prodRows.length > 0 || prevMonth.tem_produtividade;
    monthMap.set(prodKey, prevMonth);
  }
  for(const row of monthMap.values()){
    const prev = await state.supabase.from('meses_importados').select('tem_refaturamento,tem_produtividade').eq('mes', row.mes).eq('ano', row.ano).maybeSingle();
    const merged = { mes: row.mes, ano: row.ano, tem_refaturamento: !!row.tem_refaturamento || !!prev.data?.tem_refaturamento, tem_produtividade: !!row.tem_produtividade || !!prev.data?.tem_produtividade };
    const monthError = await __replaceMesImportado(merged);
    if(monthError){ document.getElementById('syncStatus').textContent = `Erro: ${monthError.message}`; return; }
  }
  if(refKey && refRows.length){ state.annual[refKey] = { ...currentAnnualSummary(), snapshot: cloneMonthlySnapshot() }; writeStorage('painel_ref_annual_v32', state.annual); }
  if(prodKey && prodRows.length){ state.annualProd[prodKey] = { documentos: (state.prodRows || []).filter(x => ['ctrc','ost'].includes(normalizeDocType(x.tipo))).reduce((s,x)=>s+Number(x.quantidade||0),0), rows: JSON.parse(JSON.stringify(state.prodRows || [])) }; writeStorage('painel_ref_annual_prod_v36', state.annualProd); }
  await fetchRemoteMonthKeys();
  const refsMsg = refKey ? `Ref ${refFinal.length} (${monthLabel(refKey)})` : 'Ref 0';
  const prodMsg = prodKey ? `Prod ${prodFinal.length} (${monthLabel(prodKey)})` : 'Prod 0';
  document.getElementById('syncStatus').textContent = `Sincronização concluída. Novos/alterados: ${refsMsg} | ${prodMsg}`;
}
function renderUsuariosView(){
console.log('RENDER USUARIOS ATIVA - FINAL');
  __ensureUsuarioTopFilterFinal();
  const allUsersAgg = usuariosErroAggregate();
console.log('USERS AGG FINAL', allUsersAgg);
  const allUsers = allUsersAgg.map(x => x.user);
  const topSelect = document.getElementById('filtroUsuarioTop');
  let selectedTop = __setOptionsPreserveFinal(topSelect, allUsers, 'Todos');
  __applyUsuarioLockFinal(topSelect);
  selectedTop = topSelect ? (topSelect.value || 'TODOS') : 'TODOS';
  let users = allUsersAgg;
  if(selectedTop !== 'TODOS') users = users.filter(x => __normalizeUserFinal(x.user) === __normalizeUserFinal(selectedTop));
  users = users.slice(0,10);
  makeBarChart('chartUsuariosErroQtd', users.map(x=>x.user), users.map(x=>x.qty), true, 'Quantidade');
  makeBarChart('chartUsuariosErroValor', users.map(x=>x.user), users.map(x=>x.total), true, 'Valor');
  document.getElementById('tbodyUsuarios').innerHTML = users.length
  ? users.map(x => `
<tr>
<td>${esc(x.user)}</td>
<td>${x.qtdRef || 0}</td>
<td>${x.qtdSub || 0}</td>
<td>${x.qty || 0}</td>
<td>${fmtMoney(x.refaturado || 0)}</td>
<td>${fmtMoney(x.substituto || 0)}</td>
<td>${fmtMoney(x.total || 0)}</td>
</tr>
`).join('')
  : `<tr><td colspan="7" class="center muted">Sem dados</td></tr>`;

  const select = document.getElementById('usuariosReasonSelect');
  let selectedUser = __setOptionsPreserveFinal(select, allUsers, 'Todos');
  __applyUsuarioLockFinal(select);
  selectedUser = select ? (select.value || 'TODOS') : 'TODOS';
  const detailRows = getUsuariosReasonDetailRows(selectedUser);
  const reasonAgg = aggregateUserReasons(detailRows).slice(0,12);
  makeBarChart('chartUsuarioMotivosQtd', reasonAgg.map(x=>x.motivo), reasonAgg.map(x=>x.qty), true, 'Quantidade');
  makeBarChart('chartUsuarioMotivosValor', reasonAgg.map(x=>x.motivo), reasonAgg.map(x=>x.value), true, 'Valor');
  document.getElementById('tbodyUsuariosMotivos').innerHTML = detailRows.length
    ? detailRows.map(r => `<tr><td><strong>${esc(r.cte)}</strong></td><td>${esc(r.cliente || '-')}</td><td>${esc(r.usuario)}</td><td>${esc(r.motivo)}</td><td>${fmtMoney(r.valor)}</td><td>${esc(r.setor)}</td></tr>`).join('')
    : `<tr><td colspan="6" class="center muted">Sem dados para o usuário selecionado</td></tr>`;
}
function renderPerformanceView(){
  const select = document.getElementById('performanceUserSelect');
  const rowsOriginais = aggregateProd();
  const rowsAll = __filterByUsuarioRefFinal(rowsOriginais, x => x.usuario);
  const allUsers = rowsAll.map(x => x.usuario).filter(Boolean);
  let selected = __setOptionsPreserveFinal(select, allUsers, 'Todos');
  __applyUsuarioLockFinal(select);
  selected = select ? (select.value || 'TODOS') : 'TODOS';
  let rows = rowsAll;
  if(selected !== 'TODOS') rows = rows.filter(x => __normalizeUserFinal(x.usuario) === __normalizeUserFinal(selected));
  const docsLabels = rows.map(x => x.usuario);
  const docsData = rows.map(x => x.totalDocs || 0);
  makeBarChart('chartProdUsuarioMes', docsLabels, docsData, true, 'Documentos');
  const typeTotals = DOC_TYPES.map(tipo => rows.reduce((s,x)=>s+Number(x[tipo]||0),0));
  makeBarChart('chartProdTiposMes', ['CTRC','MANIFESTO','NF.FAT','OST'], typeTotals, false, 'Quantidade');
  const perfRows = rows.filter(x => x.performance != null);
  makeBarChart('chartPerformance', perfRows.map(x=>x.usuario), perfRows.map(x=>Number((x.performance||0).toFixed(2))), true, 'Performance');
  const buckets = { 'ÓTIMO 99,51 – 100':0, 'REGULAR 97 – 99,50':0, 'RUIM 90 – 96,9':0 };
  perfRows.forEach(x => {
    const p = Number(x.performance || 0);
    if(p >= 99.51) buckets['ÓTIMO 99,51 – 100']++;
    else if(p >= 97) buckets['REGULAR 97 – 99,50']++;
    else buckets['RUIM 90 – 96,9']++;
  });
  makePieChart('chartPerformancePie', Object.keys(buckets), Object.values(buckets));
}
document.addEventListener('DOMContentLoaded', function(){
  __enableAccessMenusFinal();
  __ensureUsuarioTopFilterFinal();
  document.getElementById('filtroUsuarioTop')?.addEventListener('change', renderUsuariosView);
  document.getElementById('usuariosReasonSelect')?.addEventListener('change', renderUsuariosView);
  document.getElementById('performanceUserSelect')?.addEventListener('change', renderPerformanceView);
});




/* ===== PATCH FINAL PRODUTIVIDADE - NÃO ALTERA MESES/SUPABASE ===== */
(function(){
  function keyUser(v){
    return String(v || '')
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g,'')
      .toLowerCase()
      .replace(/\s+/g,'')
      .trim();
  }
  function displayUser(v){ return String(v || '').trim().toLowerCase(); }
  function sameUser(a,b){ return keyUser(a) === keyUser(b); }
  function validUser(v){
    const s = String(v || '').trim();
    if(!s) return false;
    const k = keyUser(s);
    if(!k || k === 'todos') return false;
    if(k.includes('total')) return false;
    if(/[;,/|]/.test(s)) return false;
    return /^[a-zA-ZÀ-ÿ0-9_.-]+$/.test(s);
  }
  function sortDesc(rows, field){ return (rows || []).slice().sort((a,b)=>Number(b[field]||0)-Number(a[field]||0)); }
  function uniqueUsers(rows){
    const map = new Map();
    (rows || []).forEach(r => {
      const u = displayUser(r.usuario || r.operador || '');
      if(!validUser(u)) return;
      const k = keyUser(u);
      if(!map.has(k)) map.set(k, u);
    });
    return Array.from(map.values()).sort((a,b)=>a.localeCompare(b,'pt-BR'));
  }
  function colorPerformance(p){
    p = Number(p || 0);
    if(p >= 99.51) return '#12c97a';
    if(p >= 97) return '#f4c20d';
    return '#ef4444';
  }

  window.__prodValidUserFinal = validUser;
  window.__prodSameUserFinal = sameUser;

  window.parseProdWorkbook = function(workbook){
    const ws = workbook.Sheets[workbook.SheetNames[0]];
    const rows = XLSX.utils.sheet_to_json(ws, { header:1, raw:true, defval:'' });
    const out = [];
    const headerRowIndex = rows.findIndex(r => {
      const norm = (Array.isArray(r) ? r : []).map(prodNorm);
      return norm.some(v => v === 'operador' || v === 'usuario') && norm.includes('ctrc');
    });
    if(headerRowIndex < 0) return out;
    const header = rows[headerRowIndex] || [];
    const norm = header.map(prodNorm);
    const userCol = norm.findIndex(v => v === 'operador' || v === 'usuario');
    const findCol = (names) => norm.findIndex(v => names.some(n => v === n || v.replace(/\s+/g,'') === n.replace(/\s+/g,'')));
    const cols = [
      { c: findCol(['ctrc']), tipo:'ctrc' },
      { c: findCol(['manifesto']), tipo:'manifesto' },
      { c: findCol(['ost']), tipo:'ost' },
      { c: findCol(['nf.fat','nffat','nf fat']), tipo:'nf.fat' }
    ].filter(x => x.c >= 0);
    if(userCol < 0) return out;

    for(let i=headerRowIndex+1; i<rows.length; i++){
      const row = Array.isArray(rows[i]) ? rows[i] : [];
      const usuario = displayUser(row[userCol]);
      if(!validUser(usuario)) continue;
      cols.forEach(({c,tipo}) => {
        const quantidade = parseNumber(row[c]);
        if(Number.isFinite(quantidade) && quantidade > 0){
          out.push({ usuario, tipo, quantidade });
        }
      });
    }
    return out;
  };

  window.aggregateProd = function(){
    const map = new Map();
    function ensure(usuarioRaw){
      const usuario = displayUser(usuarioRaw);
      if(!validUser(usuario)) return null;
      const k = keyUser(usuario);
      if(!map.has(k)){
        map.set(k, { usuario, usuarioKey:k, 'ctrc':0, 'manifesto':0, 'nf.fat':0, 'ost':0, erros:0, erroValor:0, performance:null, totalDocs:0 });
      }
      return map.get(k);
    }
    (state.prodRows || []).forEach(r => {
      const item = ensure(r.usuario || r.operador || '');
      if(!item) return;
      const tipo = normalizeDocType(r.tipo || r.tipo_doc || '');
      const qtd = Number(r.quantidade || 0);
      if(!DOC_TYPES.includes(tipo) || qtd <= 0) return;
      item[tipo] = Number(item[tipo] || 0) + qtd;
    });
   (usuariosErroAggregate() || []).forEach(u => {
  const item = ensure(u.user || '');
  if(!item) return;

  item.erros += Number(u.qty || 0);
  item.erroValor += Number(u.total || 0);
});
    return Array.from(map.values()).map(x => {
      x.totalDocs = Number(x['ctrc']||0) + Number(x['manifesto']||0) + Number(x['nf.fat']||0) + Number(x['ost']||0);
      const base = Number(x['ctrc']||0) + Number(x['ost']||0);
      const perf = base ? (100 - ((Number(x.erros||0) * 100) / base)) : null;
      x.performance = perf === null ? null : Math.max(0, Math.min(100, perf));
      return x;
    });
  };

  window.buildProdRowsForSync = function(mes, ano){
    const map = new Map();
    (state.prodRows || []).forEach(r => {
      const operador = displayUser(r.usuario || r.operador || '');
      const tipo = normalizeDocType(r.tipo || r.tipo_doc || '');
      const qtd = parseNumber(r.quantidade || 0);
      if(!validUser(operador) || !tipo || qtd <= 0) return;
      const key = `${mes}|${ano}|${keyUser(operador)}`;
      if(!map.has(key)) map.set(key, { mes, ano, operador, ctrc:0, manifesto:0, ost:0, nf_fat:0, total_docs:0, docs_performance:0 });
      const row = map.get(key);
      if(tipo === 'ctrc') row.ctrc += qtd;
      else if(tipo === 'manifesto') row.manifesto += qtd;
      else if(tipo === 'ost') row.ost += qtd;
      else if(tipo === 'nf.fat') row.nf_fat += qtd;
      row.total_docs = row.ctrc + row.manifesto + row.ost + row.nf_fat;
      row.docs_performance = row.ctrc + row.ost;
    });
    return Array.from(map.values());
  };

  window.renderPerformanceView = function(){
    const select = document.getElementById('performanceUserSelect');
    const allProdRows = aggregateProd().filter(x => validUser(x.usuario) && (x.totalDocs > 0 || x.erros > 0));
    const rowsAll = typeof __isRestritoUsuarioFinal === 'function' && __isRestritoUsuarioFinal()
      ? allProdRows.filter(x => sameUser(x.usuario, __usuarioPermitidoFinal()))
      : allProdRows;
    const users = uniqueUsers(rowsAll);

    if(select){
      const current = select.value || 'TODOS';
      select.innerHTML = '<option value="TODOS">Todos</option>' + users.map(u => `<option value="${esc(u)}">${esc(u)}</option>`).join('');
      const found = users.find(u => sameUser(u, current));
      select.value = current === 'TODOS' ? 'TODOS' : (found || 'TODOS');
      if(typeof __isRestritoUsuarioFinal === 'function' && __isRestritoUsuarioFinal()){
        const allowed = typeof __usuarioPermitidoFinal === 'function' ? __usuarioPermitidoFinal() : '';
        const allowedFound = users.find(u => sameUser(u, allowed));
        if(allowedFound) select.value = allowedFound;
        else if(validUser(allowed)){
          const val = displayUser(allowed);
          select.insertAdjacentHTML('beforeend', `<option value="${esc(val)}">${esc(val)}</option>`);
          select.value = val;
        }
        select.disabled = true;
      }else{
        select.disabled = false;
      }
    }

    const selected = select ? (select.value || 'TODOS') : 'TODOS';
    let rows = rowsAll;
    if(selected !== 'TODOS') rows = rows.filter(x => sameUser(x.usuario, selected));

    const docsRows = sortDesc(rows, 'totalDocs');
    makeBarChart('chartProdUsuarioMes', docsRows.map(x=>x.usuario), docsRows.map(x=>Number(x.totalDocs || 0)), true, 'Documentos');

    const typeTotals = DOC_TYPES.map(tipo => rows.reduce((s,x)=>s+Number(x[tipo]||0),0));
    makeBarChart('chartProdTiposMes', ['CTRC','MANIFESTO','NF.FAT','OST'], typeTotals, false, 'Quantidade');

    const perfRows = sortDesc(rows.filter(x => x.performance != null), 'performance');
    const perfLabels = perfRows.map(x => x.usuario);
    const perfValues = perfRows.map(x => Number((x.performance || 0).toFixed(2)));
    const perfColors = perfValues.map(colorPerformance);

    destroyChart('chartPerformance');
    const ctxPerf = document.getElementById('chartPerformance');
    if(ctxPerf){
      // Mesmo padrão visual e dimensional do Ranking anual de performance.
      const chartBox = ctxPerf.closest('.chart-box');
      if(chartBox) chartBox.style.height = `${Math.max(300, perfRows.length * 24 + 72)}px`;
      state.charts.chartPerformance = new Chart(ctxPerf, {
        type:'bar',
        data:{
          labels: perfLabels.map(l => String(l).length > 18 ? String(l).slice(0,18)+'…' : String(l)),
          datasets:[{
            label:'Performance %',
            data: perfValues,
            backgroundColor: perfColors,
            borderColor: perfColors,
            borderWidth:1,
            borderRadius:6,
            barPercentage:0.78,
            categoryPercentage:0.86,
            maxBarThickness:18
          }]
        },
        options:{
          indexAxis:'y', responsive:true, maintainAspectRatio:false,
          layout:{ padding:{ left:6, right:72 } },
          plugins:{
            legend:{ labels:{ color:'#fff' } },
            tooltip:{ callbacks:{ title:(items)=> items.length ? String(perfLabels[items[0].dataIndex] || '') : '', label:(ctx)=> `${Number(ctx.raw || 0).toFixed(2)}% - ${__perfAnualPerfClass(ctx.raw)}` } },
            datalabels:{ color:'#fff', backgroundColor:'rgba(8,16,29,.82)', borderRadius:4, padding:{left:6,right:6,top:2,bottom:2}, anchor:'end', align:'right', offset:8, clamp:false, clip:false, formatter:v => `${Number(v || 0).toFixed(2)}%`, display:true }
          },
          scales:{
            x:{ min:0, max:100, ticks:{ color:'#cfe0ff', callback:(v)=>`${v}%` }, grid:{ color:'rgba(255,255,255,.05)' } },
            y:{ ticks:{ color:'#cfe0ff', autoSkip:false, maxRotation:0, minRotation:0, font:{size:10}, padding:3 }, grid:{ color:'rgba(255,255,255,.05)' } }
          }
        }
      });
    }

    const buckets = { 'ÓTIMO 99,51 – 100':0, 'REGULAR 97 – 99,50':0, 'RUIM 90 – 96,9':0 };
    perfRows.forEach(x => { const p=Number(x.performance||0); if(p>=99.51) buckets['ÓTIMO 99,51 – 100']++; else if(p>=97) buckets['REGULAR 97 – 99,50']++; else buckets['RUIM 90 – 96,9']++; });
    destroyChart('chartPerformancePie');
    const ctxPie = document.getElementById('chartPerformancePie');
    if(ctxPie){
      state.charts.chartPerformancePie = new Chart(ctxPie, { type:'doughnut', data:{ labels:Object.keys(buckets), datasets:[{ data:Object.values(buckets), backgroundColor:['#12c97a','#f4c20d','#ef4444'], borderColor:['#12c97a','#f4c20d','#ef4444'], borderWidth:1 }] }, options:{ responsive:true, maintainAspectRatio:false, plugins:{ legend:{ labels:{ color:'#fff' }, position:'bottom' }, datalabels:{ color:'#fff', formatter:v=>v||'', display:true } } } });
    }
  };
})();


document.addEventListener('DOMContentLoaded', function(){
  ['filterSearch','filterTipo','filterStatus','filterSerie80'].forEach(id=>{
    const el=document.getElementById(id);
    if(el) el.addEventListener('input',()=>{ __PAG_REF.registros=1; });
    if(el) el.addEventListener('change',()=>{ __PAG_REF.registros=1; });
  });
});


window.replaceMesSupabase = replaceSelectedMonthInSupabase;
window.substituirMesNaSupabase = replaceSelectedMonthInSupabase;
window.substituirMesSupabase = replaceSelectedMonthInSupabase;


/* =========================================================
   PATCH v12 - Reimportar mês seguro
   Limpa as 3 tabelas do mês selecionado, confirma que zerou,
   e só depois sincroniza o Excel que está carregado na tela.
   ========================================================= */

function padMesV12(v){
  const s = String(v ?? '').trim();
  if(!s) return '';
  if(/^\d+$/.test(s)) return String(Number(s)).padStart(2,'0');
  const mapa = {
    'janeiro':'01','jan':'01','jan/':'01',
    'fevereiro':'02','fev':'02',
    'março':'03','marco':'03','mar':'03',
    'abril':'04','abr':'04',
    'maio':'05','mai':'05',
    'junho':'06','jun':'06',
    'julho':'07','jul':'07',
    'agosto':'08','ago':'08',
    'setembro':'09','set':'09',
    'outubro':'10','out':'10',
    'novembro':'11','nov':'11',
    'dezembro':'12','dez':'12'
  };
  return mapa[s.toLowerCase()] || s;
}

function getMesAnoConfigV12(){
  let mes = '';
  let ano = '';

  const monthView = document.getElementById('monthViewSelect')?.value || '';
  if(monthView && monthView.includes('-')){
    const parts = monthView.split('-');
    ano = parts[0];
    mes = padMesV12(parts[1]);
  }

  const mesCfg = document.getElementById('monthSelect') || document.getElementById('mesSelect') || document.getElementById('importMonth') || document.querySelector('select[id*="mes" i]');
  const anoCfg = document.getElementById('yearInput') || document.getElementById('anoInput') || document.getElementById('importYear') || document.querySelector('input[id*="ano" i]');

  if(mesCfg && mesCfg.value) mes = padMesV12(mesCfg.value);
  if(anoCfg && anoCfg.value) ano = String(anoCfg.value).trim();

  if(!ano) ano = '2026';

  return { mes, ano };
}

async function countTabelaMesV12(tabela, ano, mes){
  const res = await state.supabase
    .from(tabela)
    .select('id', { count:'exact', head:true })
    .eq('ano', String(ano))
    .eq('mes', String(mes));
  if(res.error) throw res.error;
  return res.count || 0;
}

async function deleteTabelaMesV12(tabela, ano, mes){
  const res = await state.supabase
    .from(tabela)
    .delete()
    .eq('ano', String(ano))
    .eq('mes', String(mes));
  if(res.error) throw res.error;
}

async function reimportarMesSeguroV12(){
  if(!state || !state.supabase){
    alert('Supabase não conectada.');
    return;
  }

  const { mes, ano } = getMesAnoConfigV12();

  if(!mes || !ano){
    alert('Selecione o mês e ano antes de reimportar.');
    return;
  }

  const temRef = Array.isArray(state.refRows) && state.refRows.length > 0;
  const temProd = Array.isArray(state.prodRows) && state.prodRows.length > 0;

  if(!temRef && !temProd){
    alert('Importe o Excel de refaturamento e/ou produtividade antes de reimportar o mês.');
    return;
  }

  const ok = confirm(
    'Reimportar mês ' + mes + '/' + ano + '?\n\n' +
    'Esta ação vai apagar da Supabase:\n' +
    '- refaturamento_importado\n' +
    '- produtividade_usuarios\n' +
    '- meses_importados\n\n' +
    'Depois vai gravar novamente o Excel carregado na tela.'
  );

  if(!ok) return;

  const statusEl = document.getElementById('syncStatus') || document.getElementById('importStatus');

  try{
    if(statusEl) statusEl.textContent = 'Limpando mês ' + mes + '/' + ano + ' na Supabase...';

    await deleteTabelaMesV12('refaturamento_importado', ano, mes);
    await deleteTabelaMesV12('produtividade_usuarios', ano, mes);
    await deleteTabelaMesV12('meses_importados', ano, mes);

    const cRef = await countTabelaMesV12('refaturamento_importado', ano, mes);
    const cProd = await countTabelaMesV12('produtividade_usuarios', ano, mes);
    const cMes = await countTabelaMesV12('meses_importados', ano, mes);

    if(cRef || cProd || cMes){
      alert(
        'Não foi possível limpar o mês completamente.\n\n' +
        'refaturamento_importado: ' + cRef + '\n' +
        'produtividade_usuarios: ' + cProd + '\n' +
        'meses_importados: ' + cMes + '\n\n' +
        'Nada será gravado para evitar duplicidade.'
      );
      return;
    }

    if(statusEl) statusEl.textContent = 'Mês limpo. Sincronizando dados carregados...';

    if(typeof syncSupabase === 'function'){
      await syncSupabase();
    }else if(typeof sincronizarSupabase === 'function'){
      await sincronizarSupabase();
    }else if(typeof salvarMesSupabase === 'function'){
      await salvarMesSupabase();
    }else{
      alert('Não encontrei a função de sincronização no app.js.');
      return;
    }

    if(statusEl) statusEl.textContent = 'Reimportação segura concluída para ' + mes + '/' + ano + '.';

    alert('Mês ' + mes + '/' + ano + ' reimportado com segurança.\n\nAgora clique em Consultar para validar os valores.');

  }catch(err){
    console.error('Erro na reimportação segura:', err);
    alert('Erro ao reimportar mês: ' + (err?.message || err));
  }
}

window.reimportarMesSeguroV12 = reimportarMesSeguroV12;

function ligarBotaoReimportarMesSeguroV12(){
  const btn = document.getElementById('btnReimportarMesSeguro');
  if(!btn) return;
  btn.onclick = function(e){
    e.preventDefault();
    reimportarMesSeguroV12();
  };
}

if(document.readyState === 'loading'){
  document.addEventListener('DOMContentLoaded', ligarBotaoReimportarMesSeguroV12);
}else{
  ligarBotaoReimportarMesSeguroV12();
}


/* PATCH v15 - Exibir NÃO IDENTIFICADO na Análise por Setor */
(function(){
  function norm(v){
    return String(v || '').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toUpperCase().trim();
  }

  if(typeof window.parseReducedSectors === 'function' && !window.__patchNaoIdentificadoV15){
    const oldParse = window.parseReducedSectors;
    window.parseReducedSectors = function(v){
      const n = norm(v);
      if(n.includes('NAO IDENTIFICADO')) return ['NÃO IDENTIFICADO'];
      const r = oldParse(v) || [];
      return r.length ? r : [];
    };
  }

  if(typeof window.allSectorNames === 'function' && !window.__patchNaoIdentificadoV15){
    const oldAll = window.allSectorNames;
    window.allSectorNames = function(){
      const set = new Set(oldAll() || []);
      const rows = []
        .concat(window.state?.substitutos || [])
        .concat(window.state?.subRows || [])
        .concat(window.state?.records || []);
      if(rows.some(r => norm(r?.reduzido || r?.setor).includes('NAO IDENTIFICADO'))){
        set.add('NÃO IDENTIFICADO');
      }
      return Array.from(set);
    };
  }

  window.__patchNaoIdentificadoV15 = true;
})();


/* =========================================================
   PATCH FINAL - Reimportar mês usando o Excel recém-carregado
   Corrige o caso em que o painel consultava a Supabase e perdia
   o arquivo novo antes de apagar/gravar o mês.
   ========================================================= */
function __cloneFinalRefV15(obj){
  return JSON.parse(JSON.stringify(obj || null));
}

function __getMesAnoReimportFinalV15(){
  let ano = String(document.getElementById('annualYear')?.value || '').trim();
  let mes = String(document.getElementById('annualMonth')?.value || '').trim();

  if(!ano || !mes){
    const key = String(state?.selectedMonthKey || document.getElementById('monthViewSelect')?.value || '').trim();
    if(/^\d{4}-\d{2}$/.test(key)){
      const parts = key.split('-');
      ano = ano || parts[0];
      mes = mes || parts[1];
    }
  }

  mes = padMesV12(mes);
  return { mes, ano };
}

function __buildRefRowsFromSnapshotFinalV15(snapshot, mes, ano){
  if(!snapshotHasMonthlyData(snapshot)) return [];
  const atual = cloneMonthlySnapshot();
  try{
    applySnapshot(snapshot);
    const rows = buildRefRowsForSync(mes, ano) || [];
    return rows.map(r => ({ ...r, mes, ano, data_baixa: toInputDate(r.data_baixa || '') || null }));
  }finally{
    applySnapshot(atual);
  }
}

function __buildProdRowsFromCacheFinalV15(mes, ano){
  const prod = Array.isArray(state.__ultimoExcelProdutividade)
    ? JSON.parse(JSON.stringify(state.__ultimoExcelProdutividade))
    : [];
  if(!prod.length) return [];
  const atual = state.prodRows;
  try{
    state.prodRows = prod;
    return (buildProdRowsForSync(mes, ano) || []).map(r => ({ ...r, mes, ano }));
  }finally{
    state.prodRows = atual;
  }
}

function __uniqueRefRowsFinalV15(rows){
  const map = new Map();
  (rows || []).forEach(row => {
    const r = { ...row };
    r.tipo = String(r.tipo || '').trim();
    r.documento = String(r.documento || '').trim();
    const k = `${r.ano}|${r.mes}|${r.tipo}|${r.documento}`;
    if(r.tipo && r.documento && !map.has(k)) map.set(k, r);
  });
  return Array.from(map.values());
}

async function __countTabelaMesFinalV15(tabela, ano, mes){
  const res = await state.supabase
    .from(tabela)
    .select('*', { count:'exact', head:true })
    .eq('ano', String(ano))
    .eq('mes', String(mes));
  if(res.error) throw res.error;
  return res.count || 0;
}

async function __deleteMesTabelaFinalV15(tabela, ano, mes){
  const res = await state.supabase
    .from(tabela)
    .delete()
    .eq('ano', String(ano))
    .eq('mes', String(mes));
  if(res.error) throw res.error;
}

async function __insertOrUpsertRefFinalV15(rows){
  if(!rows.length) return null;
  const chunkSize = 400;
  for(let i=0; i<rows.length; i+=chunkSize){
    const chunk = rows.slice(i, i + chunkSize);
    let res = await state.supabase.from('refaturamento_importado').insert(chunk);
    if(res.error){
      res = await state.supabase.from('refaturamento_importado').upsert(chunk, { onConflict:'ano,mes,tipo,documento' });
      if(res.error) return res.error;
    }
  }
  return null;
}

async function __insertOrUpsertProdFinalV15(rows){
  if(!rows.length) return null;
  const chunkSize = 400;
  for(let i=0; i<rows.length; i+=chunkSize){
    const chunk = rows.slice(i, i + chunkSize);
    let res = await state.supabase.from('produtividade_usuarios').insert(chunk);
    if(res.error){
      res = await state.supabase.from('produtividade_usuarios').upsert(chunk, { onConflict:'ano,mes,operador' });
      if(res.error) return res.error;
    }
  }
  return null;
}

async function reimportarMesSeguroV12(){
  if(!state || !state.supabase){
    alert('Supabase não conectada.');
    return;
  }

  // Proteção: rotina legada apaga ambas as tabelas mesmo quando apenas um arquivo foi importado.
  // Bloqueada até substituição por operações independentes e transacionais.
  alert('Reimportação conjunta desativada para proteger os dados. Use as importações individuais de Refaturamento e Produtividade.');
  return;

  const { mes, ano } = __getMesAnoReimportFinalV15();
  if(!mes || !ano){
    alert('Selecione o mês e ano antes de reimportar.');
    return;
  }

  const snapshotRef = state.__ultimoExcelRefaturamento;
  const refRows = __uniqueRefRowsFinalV15(__buildRefRowsFromSnapshotFinalV15(snapshotRef, mes, ano));
  const prodRows = __buildProdRowsFromCacheFinalV15(mes, ano);

  if(!refRows.length && !prodRows.length){
    alert('Importe o Excel de refaturamento e/ou produtividade antes de reimportar o mês.\n\nImportante: selecione o arquivo Excel novamente e depois clique em Reimportar mês seguro.');
    return;
  }

  const ok = confirm(
    'Reimportar mês ' + mes + '/' + ano + '?\n\n' +
    'Esta ação vai apagar da Supabase os registros deste mês e gravar somente o Excel carregado agora.\n\n' +
    'Refaturamento novo: ' + refRows.length + ' linha(s)\n' +
    'Produtividade nova: ' + prodRows.length + ' linha(s)\n\n' +
    'Deseja continuar?'
  );
  if(!ok) return;

  const statusEl = document.getElementById('syncStatus') || document.getElementById('importStatus');

  try{
    if(statusEl) statusEl.textContent = 'Apagando mês ' + mes + '/' + ano + ' na Supabase...';

    await __deleteMesTabelaFinalV15('refaturamento_importado', ano, mes);
    await __deleteMesTabelaFinalV15('produtividade_usuarios', ano, mes);
    await __deleteMesTabelaFinalV15('meses_importados', ano, mes);

    const cRef = await __countTabelaMesFinalV15('refaturamento_importado', ano, mes);
    const cProd = await __countTabelaMesFinalV15('produtividade_usuarios', ano, mes);
    const cMes = await __countTabelaMesFinalV15('meses_importados', ano, mes);

    if(cRef || cProd || cMes){
      alert(
        'Não foi possível limpar o mês completamente. Nada será gravado para evitar duplicidade.\n\n' +
        'refaturamento_importado: ' + cRef + '\n' +
        'produtividade_usuarios: ' + cProd + '\n' +
        'meses_importados: ' + cMes
      );
      if(statusEl) statusEl.textContent = 'Reimportação bloqueada: mês não foi limpo completamente.';
      return;
    }

    if(statusEl) statusEl.textContent = 'Mês limpo. Gravando Excel novo...';

    const refErr = await __insertOrUpsertRefFinalV15(refRows);
    if(refErr) throw refErr;

    const prodErr = await __insertOrUpsertProdFinalV15(prodRows);
    if(prodErr) throw prodErr;

    const monthError = await __replaceMesImportado({
      mes,
      ano,
      tem_refaturamento: refRows.length > 0,
      tem_produtividade: prodRows.length > 0
    });
    if(monthError) throw monthError;

    if(snapshotRef && refRows.length){
      const atual = cloneMonthlySnapshot();
      applySnapshot(snapshotRef);
      const key = `${ano}-${mes}`;
      state.annual[key] = { ...currentAnnualSummary(), snapshot: cloneMonthlySnapshot() };
      state.selectedMonthKey = key;
      writeStorage('painel_ref_annual_v32', state.annual);
      applySnapshot(atual);
    }

    if(prodRows.length){
      const key = `${ano}-${mes}`;
      state.annualProd[key] = {
        documentos: (state.__ultimoExcelProdutividade || []).filter(x => ['ctrc','ost'].includes(normalizeDocType(x.tipo))).reduce((s,x)=>s+Number(x.quantidade||0),0),
        rows: JSON.parse(JSON.stringify(state.__ultimoExcelProdutividade || []))
      };
      writeStorage('painel_ref_annual_prod_v36', state.annualProd);
    }

    await fetchRemoteMonthKeys();
    refreshMonthViewSelect();
    await loadMonthFromSupabase(`${ano}-${mes}`);
    renderAll();

    if(statusEl) statusEl.textContent = 'Reimportação concluída: ' + refRows.length + ' refaturamento(s) e ' + prodRows.length + ' produtividade(s).';
    alert('Mês ' + mes + '/' + ano + ' reimportado com segurança.\n\nRegistros de refaturamento gravados: ' + refRows.length + '\nRegistros de produtividade gravados: ' + prodRows.length);
  }catch(err){
    console.error('Erro na reimportação segura:', err);
    if(statusEl) statusEl.textContent = 'Erro ao reimportar mês: ' + (err?.message || err);
    alert('Erro ao reimportar mês: ' + (err?.message || err));
  }
}

window.reimportarMesSeguroV12 = reimportarMesSeguroV12;
window.replaceMesSupabase = reimportarMesSeguroV12;
window.substituirMesNaSupabase = reimportarMesSeguroV12;
window.substituirMesSupabase = reimportarMesSeguroV12;

function ligarBotaoReimportarMesSeguroV15Final(){
  const btn = document.getElementById('btnReimportarMesSeguro');
  if(!btn) return;
  btn.onclick = function(e){
    e.preventDefault();
    reimportarMesSeguroV12();
  };
}

if(document.readyState === 'loading'){
  document.addEventListener('DOMContentLoaded', ligarBotaoReimportarMesSeguroV15Final);
}else{
  ligarBotaoReimportarMesSeguroV15Final();
}


/* ===== Performance Anual de Usuários ===== */
function __perfAnualUserKey(usuario){
  // Canonicaliza identidades históricas do mesmo usuário. O Balestrin já teve
  // dois cadastros no painel; meses antigos podem estar gravados como Jonatan,
  // Jonathan, com ponto/espaço/_/- ou até e-mail. Todos devem cair na mesma série.
  let u = prodNorm(usuario || '')
    .replace(/@.*$/g, '')
    .replace(/[\s_-]+/g, '.')
    .replace(/\.{2,}/g, '.')
    .replace(/^\.|\.$/g, '');

  const compact = u.replace(/[^a-z0-9]/g, '');
  const aliases = {
    'jonatanbalestrin':'jonatan.balestrin',
    'jonathanbalestrin':'jonatan.balestrin',
    'jhonatanbalestrin':'jonatan.balestrin',
    'jhonathanbalestrin':'jonatan.balestrin',
    'balestrinjonatan':'jonatan.balestrin',
    'balestrinjonathan':'jonatan.balestrin'
  };
  if(aliases[compact]) return aliases[compact];
  // Segurança para o cadastro duplicado histórico: se o identificador contém
  // Balestrin e uma variação inequívoca de Jonatan/Jonathan, consolida no login atual.
  if(compact.includes('balestrin') && /^(j?h?onat(h)?an|jonat)/.test(compact)) return 'jonatan.balestrin';
  return u;
}
function __perfAnualEnsureUser(map, usuario){
  const u = __perfAnualUserKey(usuario || '');
  if(!u) return null;
  if(!map.has(u)){
    map.set(u, {
      usuario:u, ctrc:0, manifesto:0, nfFat:0, ost:0, totalDocs:0, baseDocs:0,
      erros:0, qtdRef:0, qtdSub:0, valorRef:0, valorSub:0, impacto:0,
      meses:{}, performance:null, erroPerc:null, docsErro:0
    });
  }
  return map.get(u);
}
function __perfAnualMonthItem(row, key){
  if(!row.meses[key]) row.meses[key] = { baseDocs:0, erros:0, impacto:0, performance:null };
  return row.meses[key];
}
function __perfAnualSplitUsers(value){
  const raw = String(value || '').trim();
  if(!raw) return [];
  return raw
    .split(/[,;|]+/g)
    .map(v => __perfAnualUserKey(v))
    .filter(Boolean)
    .filter((v, i, arr) => arr.indexOf(v) === i);
}

function __perfAnualIsUsuarioTecnico(usuario){
  const u = prodNorm(usuario || '');
  return u === 'integracao.xml' || u === 'integração.xml' || u === 'multisoft.service';
}
function __perfAnualSnapshots(){
  const keys = Array.from(new Set([
    ...Object.keys(state.annual || {}),
    ...Object.keys(state.annualProd || {})
  ])).filter(k => /^\d{4}-\d{2}$/.test(k)).sort();
  return keys.map(key => {
    const entry = (state.annual || {})[key] || {};
    const prodEntry = (state.annualProd || {})[key] || {};
    const snap = entry.snapshot || {};
    return {
      key,
      setores: snap.setores || [],
      substitutos: snap.substitutos || [],
      prodRows: prodEntry.rows || snap.prodRows || []
    };
  });
}
function __perfAnualAggregate(){
  const map = new Map();
  const usados = new Set();
  const months = __perfAnualSnapshots();

  months.forEach(month => {
    (month.prodRows || []).forEach(r => {
      const item = __perfAnualEnsureUser(map, r.usuario || r.operador || '');
      if(!item) return;
      const tipo = normalizeDocType(r.tipo || r.documento || '');
      const qtd = Number(r.quantidade || r.qtd || 0);
      if(!qtd) return;
      const m = __perfAnualMonthItem(item, month.key);
      if(tipo === 'ctrc') item.ctrc += qtd;
      else if(tipo === 'ost') item.ost += qtd;
      else if(tipo === 'manifesto') item.manifesto += qtd;
      else if(tipo === 'nf.fat') item.nfFat += qtd;
      item.totalDocs += qtd;
      if(tipo === 'ctrc' || tipo === 'ost'){
        item.baseDocs += qtd;
        m.baseDocs += qtd;
      }
    });

    (month.setores || []).forEach(s => {
      const setor = upper(s.setor || s.setorLancamento || '');
      if(setor !== 'FATURAMENTO') return;
      const usuarios = __perfAnualSplitUsers(s.usuario || s.userSetor || s.operador || '');
      if(!usuarios.length) return;

      // Contagem objetiva definida para a análise anual:
      // 1 lançamento de refaturamento = 1 documento com erro quando há um único usuário responsável.
      // Quando a linha possui usuários em lote, o valor financeiro continua rateado,
      // mas a quantidade NÃO é somada ao gráfico de documentos para não inflar o ranking por usuário.
      const qtdDocsErro = usuarios.length === 1 ? 1 : 0;
      const valorTotal = Number(s.debit || s.debito || 0);
      const pesoValor = 1 / usuarios.length;
      usuarios.forEach(usuario => {
        const item = __perfAnualEnsureUser(map, usuario);
        if(!item) return;
        const valor = valorTotal * pesoValor;
        const m = __perfAnualMonthItem(item, month.key);
        item.erros += qtdDocsErro; item.qtdRef += qtdDocsErro; item.valorRef += valor; item.impacto += valor;
        m.erros += qtdDocsErro; m.impacto += valor;
      });
    });

    (month.substitutos || []).forEach(s => {
      const setores = parseReducedSectors(s.reduzido || s.setor || s.setorLancamento || '');
      const isFat = setores.includes('FATURAMENTO') || upper(s.setorLancamento || '') === 'FATURAMENTO';
      if(!isFat) return;
      const usuarios = __perfAnualSplitUsers(s.userSetor || s.operadorOriginal || s.usuario || s.operador || '');
      if(!usuarios.length) return;

      // 1 lançamento de substituto = 1 documento com erro quando há um único usuário responsável.
      // Quando a linha possui usuários em lote, o valor financeiro continua rateado,
      // mas a quantidade NÃO é somada ao gráfico de documentos para não inflar o ranking por usuário.
      const qtdDocsErro = usuarios.length === 1 ? 1 : 0;
      const valorTotal = Number(s.freteSubstituto || s.frete_substituto || 0);
      const pesoValor = 1 / usuarios.length;
      usuarios.forEach(usuario => {
        const item = __perfAnualEnsureUser(map, usuario);
        if(!item) return;
        const valor = valorTotal * pesoValor;
        const m = __perfAnualMonthItem(item, month.key);
        item.erros += qtdDocsErro; item.qtdSub += qtdDocsErro; item.valorSub += valor; item.impacto += valor;
        m.erros += qtdDocsErro; m.impacto += valor;
      });
    });
  });

  const rows = Array.from(map.values()).map(r => {
    r.erroPerc = r.baseDocs ? (r.erros * 100 / r.baseDocs) : null;
    r.performance = r.baseDocs ? Math.max(0, Math.min(100, 100 - r.erroPerc)) : null;
    // Quantidade de documentos com erro: refaturados + substitutos por usuário.
    // Contagem objetiva: 1 documento errado para cada ocorrência vinculada ao usuário.
    r.docsErro = Number(r.qtdRef || 0) + Number(r.qtdSub || 0);
    Object.keys(r.meses).forEach(k => {
      const m = r.meses[k];
      m.performance = m.baseDocs ? Math.max(0, Math.min(100, 100 - ((m.erros * 100) / m.baseDocs))) : null;
    });
    return r;
  }).filter(r => r.baseDocs > 0 || r.erros > 0 || r.impacto > 0);

  return { months: months.map(m => m.key), rows };
}
function __perfAnualFmtQtd(v){
  const n = Number(v || 0);
  return n % 1 === 0 ? n.toLocaleString('pt-BR') : n.toLocaleString('pt-BR', { minimumFractionDigits:2, maximumFractionDigits:2 });
}

function __perfAnualPerfColor(value){
  const p = Number(value || 0);
  if(p >= 99.51) return '#12c97a';
  if(p >= 98.50) return '#76d66f';
  if(p >= 97.00) return '#f4c20d';
  if(p >= 95.00) return '#f97316';
  return '#ef4444';
}
function __perfAnualPerfClass(value){
  const p = Number(value || 0);
  if(p >= 99.51) return 'Ótimo';
  if(p >= 97.00) return 'Regular';
  return 'Atenção';
}
function __renderPerfAnualRankingChart(rows){
  destroyChart('chartPerfAnualRanking');
  const ctx = document.getElementById('chartPerfAnualRanking');
  if(!ctx) return;
  // A altura cresce conforme a quantidade de usuários para que nenhum nome
  // seja ocultado no eixo vertical.
  const chartBox = ctx.closest('.chart-box');
  if(chartBox) chartBox.style.height = `${Math.max(300, rows.length * 24 + 72)}px`;
  const labels = rows.map(r => r.usuario);
  state.charts.chartPerfAnualRanking = new Chart(ctx, {
    type:'bar',
    data:{
      labels: labels.map(l => String(l).length > 18 ? String(l).slice(0,18)+'…' : String(l)),
      datasets:[{
        label:'Performance %',
        data: rows.map(r => Number(r.performance || 0)),
        backgroundColor: rows.map(r => __perfAnualPerfColor(r.performance)),
        borderColor: rows.map(r => __perfAnualPerfColor(r.performance)),
        borderWidth:1,
        borderRadius:6,
        barPercentage:0.78, categoryPercentage:0.86, maxBarThickness:18
      }]
    },
    options:{
      indexAxis:'y', responsive:true, maintainAspectRatio:false, layout:{ padding:{ left:6, right:72 } },
      plugins:{
        legend:{ labels:{ color:'#fff' } },
        tooltip:{
          callbacks:{
            title:(items)=> items.length ? String(labels[items[0].dataIndex] || '') : '',
            label:(ctx)=> `${Number(ctx.raw).toFixed(2)}% - ${__perfAnualPerfClass(ctx.raw)}`
          }
        },
        datalabels:{
          color:'#fff', anchor:'end', align:'right', clamp:false, clip:false, offset:8,
          formatter:v => `${Number(v).toFixed(2)}%`,
          backgroundColor:'rgba(8,16,29,.82)', borderRadius:4, padding:{left:6,right:6,top:2,bottom:2}
        }
      },
      scales:{
        x:{ min:90, max:100, ticks:{ color:'#cfe0ff', callback:v=>v+'%' }, grid:{ color:'rgba(255,255,255,.05)' } },
        y:{ ticks:{ color:'#cfe0ff', autoSkip:false, maxRotation:0, minRotation:0, font:{size:10}, padding:3 }, grid:{ color:'rgba(255,255,255,.05)' } }
      }
    }
  });
}
function renderPerformanceAnualView(){
  const data = __perfAnualAggregate();
  const perfilSessao = __getPerfilRefFinal();
  const isOperador = perfilSessao.perfil !== 'admin';
  const usuarioAtual = prodNorm(perfilSessao.usuarioRef || '');
  const rows = isOperador ? data.rows.filter(r => prodNorm(r.usuario) === usuarioAtual) : data.rows;
  const totalDocs = rows.reduce((s,r)=>s+Number(r.baseDocs||0),0);
  const totalErros = rows.reduce((s,r)=>s+Number(r.erros||0),0);
  const impacto = rows.reduce((s,r)=>s+Number(r.impacto||0),0);
  const usuariosAnalisados = rows.filter(r => !__perfAnualIsUsuarioTecnico(r.usuario)).length;

  const kpi = document.getElementById('perfAnualKpis');
  if(kpi){
    kpi.innerHTML = `
      <div class="kpi"><div class="label">Base anual CTRC+OST</div><div class="value">${Number(totalDocs||0).toLocaleString('pt-BR')}</div><div class="hint">Documentos de performance</div></div>
      <div class="kpi"><div class="label">Docs incorretos</div><div class="value">${__perfAnualFmtQtd(totalErros)}</div><div class="hint">Refaturados + substitutos</div></div>
      <div class="kpi"><div class="label">Impacto financeiro</div><div class="value">${fmtMoney(impacto)}</div><div class="hint">Refaturado + substituto</div></div>
      <div class="kpi"><div class="label">Usuários analisados</div><div class="value">${usuariosAnalisados.toLocaleString('pt-BR')}</div><div class="hint">Desconsidera integrações automáticas</div></div>
    `;
  }

  const select = document.getElementById('perfAnualUsuarioSelect');
  if(select){
    const cur = select.value || 'TODOS';
    const sortedUsers = rows.slice().sort((a,b)=>a.usuario.localeCompare(b.usuario));
    if(isOperador){
      select.innerHTML = sortedUsers.map(r => `<option value="${esc(r.usuario)}">${esc(r.usuario)}</option>`).join('');
      if(sortedUsers[0]) select.value = sortedUsers[0].usuario;
      select.disabled = true;
    }else{
      select.disabled = false;
      select.innerHTML = '<option value="TODOS">Todos</option>' + sortedUsers.map(r => `<option value="${esc(r.usuario)}">${esc(r.usuario)}</option>`).join('');
      select.value = cur === 'TODOS' || rows.some(r => r.usuario === cur) ? cur : 'TODOS';
    }
  }
  const selected = select?.value || 'TODOS';
  const baseRows = selected === 'TODOS' ? rows : rows.filter(r => r.usuario === selected);
  const perfRows = baseRows
    .filter(r => r.performance !== null)
    .filter(r => !__perfAnualIsUsuarioTecnico(r.usuario))
    .sort((a,b)=>b.performance-a.performance || b.baseDocs-a.baseDocs);
  const valorRows = baseRows.filter(r => !__perfAnualIsUsuarioTecnico(r.usuario)).slice().sort((a,b)=>b.impacto-a.impacto).slice(0,12);
  const impactoDocRows = baseRows.filter(r => !__perfAnualIsUsuarioTecnico(r.usuario)).filter(r => Number(r.docsErro||0) > 0).sort((a,b)=>Number(b.docsErro||0)-Number(a.docsErro||0)).slice(0,12);

  __renderPerfAnualRankingChart(perfRows);
  makeBarChart('chartPerfAnualValor', valorRows.map(r=>r.usuario), valorRows.map(r=>Number(r.impacto||0)), true, 'Impacto');
  makeBarChart('chartPerfAnualImpactoDoc', impactoDocRows.map(r=>r.usuario), impactoDocRows.map(r=>Number(r.docsErro||0)), true, 'Docs com erro');

  const months = data.months;
  let labels = months.map(monthLabel);
  let datasets = [];
  if(selected === 'TODOS'){
    // Exibe TODOS os usuários operacionais que possuem performance em pelo menos um mês.
    // Não limita mais a evolução mensal aos 5 maiores impactos financeiros.
    const evolutionUsers = rows
      .filter(r => !__perfAnualIsUsuarioTecnico(r.usuario))
      .filter(r => months.some(k => (state.perfAnualMonthlyExact?.[k]?.[__perfAnualUserKey(r.usuario)]?.performance ?? r.meses[k]?.performance) != null))
      .slice()
      .sort((a,b) => String(a.usuario).localeCompare(String(b.usuario), 'pt-BR'));
    datasets = evolutionUsers.map(r => ({
      label:r.usuario,
      data: months.map(k => state.perfAnualMonthlyExact?.[k]?.[__perfAnualUserKey(r.usuario)]?.performance ?? r.meses[k]?.performance ?? null),
      tension:.35,
      fill:false,
      spanGaps:false,
      pointRadius:2.5,
      pointHoverRadius:5
    }));
  }else{
    const r = rows.find(x => x.usuario === selected);
    datasets = [{ label:selected, data: months.map(k => state.perfAnualMonthlyExact?.[k]?.[__perfAnualUserKey(selected)]?.performance ?? r?.meses[k]?.performance ?? null), tension:.35, fill:false }];
  }
  destroyChart('chartPerfAnualEvolucao');
  const ctx = document.getElementById('chartPerfAnualEvolucao');
  if(ctx){
    state.charts.chartPerfAnualEvolucao = new Chart(ctx, {
      type:'line', data:{ labels, datasets },
      options:{ responsive:true, maintainAspectRatio:false, plugins:{ legend:{ labels:{ color:'#fff' } }, datalabels:{ display:false }, tooltip:{ callbacks:{ label: c => `${c.dataset.label}: ${c.raw == null ? '-' : Number(c.raw).toFixed(2)+'%'}` } } }, scales:{ x:{ ticks:{ color:'#cfe0ff' }, grid:{ color:'rgba(255,255,255,.05)' } }, y:{ min:90, max:100, ticks:{ color:'#cfe0ff', callback:v=>v+'%' }, grid:{ color:'rgba(255,255,255,.05)' } } } }
    });
  }

  const tbody = document.getElementById('tbodyPerfAnualUsuarios');
  if(tbody){
    const tableRows = rows.slice().sort((a,b)=>{
      const pa = a.performance == null ? -1 : a.performance;
      const pb = b.performance == null ? -1 : b.performance;
      return pb-pa || b.impacto-a.impacto || b.baseDocs-a.baseDocs;
    });
    tbody.innerHTML = tableRows.length ? tableRows.map(r => `
      <tr>
        <td>${esc(r.usuario)}</td>
        <td>${Number(r.ctrc||0).toLocaleString('pt-BR')}</td>
        <td>${Number(r.ost||0).toLocaleString('pt-BR')}</td>
        <td>${Number(r.baseDocs||0).toLocaleString('pt-BR')}</td>
        <td>${__perfAnualFmtQtd(r.qtdRef||0)}</td>
        <td>${__perfAnualFmtQtd(r.qtdSub||0)}</td>
        <td>${__perfAnualFmtQtd((Number(r.qtdRef||0) + Number(r.qtdSub||0)))}</td>
        <td>${r.erroPerc == null ? '-' : r.erroPerc.toFixed(3)+'%'}</td>
        <td><strong style="color:${r.performance == null ? '#cfe0ff' : __perfAnualPerfColor(r.performance)}">${r.performance == null ? '-' : r.performance.toFixed(2)+'%'}</strong></td>
        <td>${fmtMoney(r.valorRef||0)}</td>
        <td>${fmtMoney(r.valorSub||0)}</td>
        <td>${fmtMoney(r.impacto||0)}</td>
      </tr>`).join('') : `<tr><td colspan="12" class="center muted">Sem meses salvos com produtividade/erros para consolidar.</td></tr>`;
  }
}
window.addEventListener('DOMContentLoaded', function(){
  document.getElementById('perfAnualUsuarioSelect')?.addEventListener('change', renderPerformanceAnualView);
});

/* ===== v29 - Performance Anual: quantidade usa a mesma base da Análise de Usuários ===== */
function __perfAnualSnapshots(){
  const keys = Array.from(new Set([
    ...Object.keys(state.annual || {}),
    ...Object.keys(state.annualProd || {})
  ])).filter(k => /^\d{4}-\d{2}$/.test(k)).sort();

  return keys.map(key => {
    const entry = (state.annual || {})[key] || {};
    const prodEntry = (state.annualProd || {})[key] || {};
    const snap = entry.snapshot || {};
    return {
      key,
      refaturados: snap.refaturados || [],
      substitutos: snap.substitutos || [],
      setores: snap.setores || [],
      prodRows: prodEntry.rows || snap.prodRows || []
    };
  });
}

function __perfAnualUsuariosAggregateFromSnapshot(month){
  const rowsMap = new Map();
  const add = (row) => {
    const usuario = prodNorm(row.usuario || '');
    const tipo = String(row.tipo || '').toLowerCase().includes('sub') ? 'sub' : 'ref';
    const cte = String(row.cte || '').trim();
    if(!usuario || !cte) return;
    const key = [usuario, tipo, cte].join('|');
    if(!rowsMap.has(key)) rowsMap.set(key, { ...row, usuario, tipo });
  };

  (month.refaturados || []).forEach(r => {
    const usuario = prodNorm(r.userSetor || r.operadorOriginal || '');
    if(!usuario) return;
    const setores = new Set([
      upper(r.setorLancamento || ''),
      ...parseReducedSectors(r.reduzido || '').map(x => upper(x))
    ]);
    if(!setores.has('FATURAMENTO')) return;
    add({
      tipo: 'ref',
      cte: String(r.refaturado || '').trim(),
      usuario,
      valor: Number(r.debit || r.freteRefaturado || 0)
    });
  });

  (month.substitutos || []).forEach(r => {
    const usuario = prodNorm(r.userSetor || r.operadorOriginal || '');
    if(!usuario) return;
    const setores = parseReducedSectors(r.reduzido || r.setorLancamento || '').map(x => upper(x));
    if(!setores.includes('FATURAMENTO')) return;
    add({
      tipo: 'sub',
      cte: String(r.substituto || '').trim(),
      usuario,
      valor: Number(r.freteSubstituto || 0)
    });
  });

  const map = new Map();
  Array.from(rowsMap.values()).forEach(r => {
    const user = prodNorm(r.usuario || '');
    if(!user) return;
    if(!map.has(user)){
      map.set(user, { user, qtdRef:0, qtdSub:0, qty:0, refaturado:0, substituto:0, total:0 });
    }
    const item = map.get(user);
    const valor = Number(r.valor || 0);
    if(String(r.tipo).toLowerCase().includes('sub')){
      item.qtdSub += 1;
      item.substituto += valor;
    }else{
      item.qtdRef += 1;
      item.refaturado += valor;
    }
    item.qty = item.qtdRef + item.qtdSub;
    item.total = item.refaturado + item.substituto;
  });
  return Array.from(map.values()).sort((a,b)=>b.total-a.total);
}

function __perfAnualAggregate(){
  const map = new Map();
  const months = __perfAnualSnapshots();

  months.forEach(month => {
    (month.prodRows || []).forEach(r => {
      const item = __perfAnualEnsureUser(map, r.usuario || r.operador || '');
      if(!item) return;
      const tipo = normalizeDocType(r.tipo || r.documento || '');
      const qtd = Number(r.quantidade || r.qtd || 0);
      if(!qtd) return;
      const m = __perfAnualMonthItem(item, month.key);
      if(tipo === 'ctrc') item.ctrc += qtd;
      else if(tipo === 'ost') item.ost += qtd;
      else if(tipo === 'manifesto') item.manifesto += qtd;
      else if(tipo === 'nf.fat') item.nfFat += qtd;
      item.totalDocs += qtd;
      if(tipo === 'ctrc' || tipo === 'ost'){
        item.baseDocs += qtd;
        m.baseDocs += qtd;
      }
    });

    // Mesma lógica da aba Análise de Usuários: soma Qtd Ref + Qtd Sub já consolidada por mês.
    (__perfAnualUsuariosAggregateFromSnapshot(month) || []).forEach(u => {
      const item = __perfAnualEnsureUser(map, u.user || '');
      if(!item) return;
      const m = __perfAnualMonthItem(item, month.key);
      const qtdRef = Number(u.qtdRef || 0);
      const qtdSub = Number(u.qtdSub || 0);
      const valorRef = Number(u.refaturado || 0);
      const valorSub = Number(u.substituto || 0);
      const qtdTotal = qtdRef + qtdSub;
      const impacto = valorRef + valorSub;

      item.qtdRef += qtdRef;
      item.qtdSub += qtdSub;
      item.erros += qtdTotal;
      item.valorRef += valorRef;
      item.valorSub += valorSub;
      item.impacto += impacto;
      m.erros += qtdTotal;
      m.impacto += impacto;
    });
  });

  const rows = Array.from(map.values()).map(r => {
    r.erroPerc = r.baseDocs ? (r.erros * 100 / r.baseDocs) : null;
    r.performance = r.baseDocs ? Math.max(0, Math.min(100, 100 - r.erroPerc)) : null;
    r.docsErro = Number(r.qtdRef || 0) + Number(r.qtdSub || 0);
    Object.keys(r.meses).forEach(k => {
      const m = r.meses[k];
      m.performance = m.baseDocs ? Math.max(0, Math.min(100, 100 - ((m.erros * 100) / m.baseDocs))) : null;
    });
    return r;
  }).filter(r => r.baseDocs > 0 || r.erros > 0 || r.impacto > 0);

  return { months: months.map(m => m.key), rows };
}

/* ===== v32 - Performance Anual usa exatamente a mesma lógica da aba Análise de Usuários ===== */
function __perfAnualSnapshots(){
  const keys = Array.from(new Set([
    ...Object.keys(state.annual || {}),
    ...Object.keys(state.annualProd || {})
  ])).filter(k => /^\d{4}-\d{2}$/.test(k)).sort();

  return keys.map(key => {
    const entry = (state.annual || {})[key] || {};
    const prodEntry = (state.annualProd || {})[key] || {};
    const snap = entry.snapshot || {};
    return {
      key,
      snapshot: snap,
      prodRows: prodEntry.rows || snap.prodRows || [],
      refaturados: snap.refaturados || [],
      substitutos: snap.substitutos || [],
      setores: snap.setores || []
    };
  });
}

function __perfAnualUsuariosDoMesPelaAnalise(month){
  const snapshot = month?.snapshot || {
    sheets: [],
    refaturados: month?.refaturados || [],
    substitutos: month?.substitutos || [],
    setores: month?.setores || [],
    prodRows: month?.prodRows || []
  };

  const backup = cloneMonthlySnapshot();
  try{
    applySnapshot(snapshot);
    // Esta é a mesma agregação usada na aba Análise de Usuários.
    return (usuariosErroAggregate() || []).map(u => ({
      user: prodNorm(u.user || ''),
      qtdRef: Number(u.qtdRef || 0),
      qtdSub: Number(u.qtdSub || 0),
      // Performance Anual usa a mesma regra da Performance por Usuário:
      // documentos com erro = refaturados + substitutos.
      qty: Number(u.qtdRef || 0) + Number(u.qtdSub || 0),
      refaturado: Number(u.refaturado || 0),
      substituto: Number(u.substituto || 0),
      total: Number(u.total || 0)
    })).filter(u => u.user);
  }catch(err){
    console.warn('Falha ao consolidar usuários do mês na Performance Anual', month?.key, err);
    return [];
  }finally{
    applySnapshot(backup);
  }
}

function __perfAnualAggregate(){
  const map = new Map();
  const months = __perfAnualSnapshots();

  months.forEach(month => {
    (month.prodRows || []).forEach(r => {
      const item = __perfAnualEnsureUser(map, r.usuario || r.operador || '');
      if(!item) return;
      const tipo = normalizeDocType(r.tipo || r.documento || '');
      const qtd = Number(r.quantidade || r.qtd || 0);
      if(!qtd) return;
      const m = __perfAnualMonthItem(item, month.key);
      if(tipo === 'ctrc') item.ctrc += qtd;
      else if(tipo === 'ost') item.ost += qtd;
      else if(tipo === 'manifesto') item.manifesto += qtd;
      else if(tipo === 'nf.fat') item.nfFat += qtd;
      item.totalDocs += qtd;
      if(tipo === 'ctrc' || tipo === 'ost'){
        item.baseDocs += qtd;
        m.baseDocs += qtd;
      }
    });

    const usuariosMes = __perfAnualUsuariosDoMesPelaAnalise(month);
    usuariosMes.forEach(u => {
      const item = __perfAnualEnsureUser(map, u.user || '');
      if(!item) return;
      const m = __perfAnualMonthItem(item, month.key);
      const qtdRef = Number(u.qtdRef || 0);
      const qtdSub = Number(u.qtdSub || 0);
      const qtdTotal = qtdRef + qtdSub;
      const valorRef = Number(u.refaturado || 0);
      const valorSub = Number(u.substituto || 0);
      const impacto = Number(u.total || (valorRef + valorSub));

      item.qtdRef += qtdRef;
      item.qtdSub += qtdSub;
      item.erros += qtdTotal;
      item.valorRef += valorRef;
      item.valorSub += valorSub;
      item.impacto += impacto;
      m.erros += qtdTotal;
      m.impacto += impacto;
    });
  });

  const rows = Array.from(map.values()).map(r => {
    r.erroPerc = r.baseDocs ? (Number(r.erros || 0) * 100 / r.baseDocs) : null;
    r.performance = r.baseDocs ? Math.max(0, Math.min(100, 100 - r.erroPerc)) : null;
    r.docsErro = Number(r.erros || 0);
    Object.keys(r.meses).forEach(k => {
      const m = r.meses[k];
      m.performance = m.baseDocs ? Math.max(0, Math.min(100, 100 - ((Number(m.erros || 0) * 100) / m.baseDocs))) : null;
    });
    return r;
  }).filter(r => r.baseDocs > 0 || r.erros > 0 || r.impacto > 0);

  return { months: months.map(m => m.key), rows };
}

/* ===== v33 - Performance Anual sempre consolida TODOS os meses salvos =====
   Correção: em ambiente novo (GitHub/Vercel), quando só um mês era consultado,
   a Performance Anual ficava limitada ao mês selecionado porque apenas esse mês
   existia no localStorage. Agora, ao abrir a Performance Anual, o painel busca
   todos os meses importados na Supabase, monta snapshots silenciosos e soma tudo.
*/
(function(){
  const oldRenderPerfAnual = window.renderPerformanceAnualView || (typeof renderPerformanceAnualView === 'function' ? renderPerformanceAnualView : null);
  let loadingAllMonths = null;
  let annualMonthsLoadedOnce = false;

  function v33MonthKeysFromRows(rows){
    return Array.from(new Set((rows || [])
      .map(r => `${r.ano}-${String(r.mes).padStart(2,'0')}`)
      .filter(k => /^\d{4}-\d{2}$/.test(k))
    )).sort();
  }

  function v33BuildSnapshotFromSupabase(refData, prodData, monthKey){
    const allRef = (refData || []).slice().sort((a,b) => String(a.documento || '').localeCompare(String(b.documento || '')));
    const allProd = (prodData || []).slice().sort((a,b) => String(a.operador || a.usuario || '').localeCompare(String(b.operador || b.usuario || '')));
    const refRows = allRef.filter(r => r.tipo === 'refaturado');
    const subRows = allRef.filter(r => r.tipo === 'substituto');
    const setorRows = allRef.filter(r => r.tipo === 'setor');

    const prodRows = [];
    allProd.forEach(r => {
      const usuario = prodNorm(r.operador || r.usuario || '');
      const pushRow = (tipo, quantidade) => {
        const q = parseNumber(quantidade || 0);
        if(q > 0) prodRows.push({ usuario, tipo, quantidade: q });
      };
      pushRow('ctrc', r.ctrc);
      pushRow('manifesto', r.manifesto);
      pushRow('ost', r.ost);
      pushRow('nf.fat', r.nf_fat);
    });

    let snapshot = {
      sheets: ['supabase'],
      refaturados: refRows.map(r => ({
        dataRefaturado: r.data_baixa || '',
        tomadorRefaturado: r.cliente || '',
        refaturado: r.documento || '',
        freteRefaturado: parseNumber(r.frete_refaturado || 0),
        dataOriginal: '',
        operadorOriginal: r.operador || r.usuario || '',
        tomadorOriginal: r.cliente || '',
        original: r.documento_original || r.original_doc || '',
        freteOriginal: parseNumber(r.frete_original || 0),
        diferenca: 0,
        reduzido: sectorNormalize(r.reduzido || r.setor || ''),
        motivoBaixa: r.motivo_baixa || '',
        clientGroup: clientGroup(r.cliente || ''),
        originalTail: (tailDigits(r.documento_original || r.original_doc || '') || '').replace(/^0+/,'') || '0',
        debit: parseNumber(r.debito || 0),
        userSetor: r.operador || r.usuario || '',
        setorLancamento: r.setor || ''
      })),
      substitutos: subRows.map(r => ({
        dataSubstituto: r.data_baixa || '',
        tomadorSubstituto: r.cliente || '',
        substituto: r.documento || '',
        freteSubstituto: parseNumber(r.frete_substituto || 0),
        dataOriginal: '',
        operadorOriginal: r.operador || r.usuario || '',
        tomadorOriginal: r.cliente || '',
        original: r.documento_original || r.original_doc || '',
        freteOriginal: parseNumber(r.frete_original || 0),
        diferenca: 0,
        reduzido: sectorNormalize(r.reduzido || r.setor || ''),
        motivoBaixa: r.motivo_baixa || '',
        clientGroup: clientGroup(r.cliente || ''),
        originalTail: (tailDigits(r.documento_original || r.original_doc || '') || '').replace(/^0+/,'') || '0',
        debit: 0
      })),
      setores: setorRows.map(r => ({
        data: (String(r.documento || '').split('|')[1] || ''),
        docto: (String(r.documento || '').split('|')[2] || ''),
        cliente: r.cliente || '',
        debit: parseNumber(r.debito || 0),
        documentos: docTokens(r.documento_original || r.original_doc || ''),
        usuario: r.operador || r.usuario || '',
        setor: r.setor || 'NÃO IDENTIFICADO',
        clientGroup: clientGroup(r.cliente || '')
      })),
      prodRows
    };

    // v35: NÃO filtrar novamente por data. A consulta Supabase acima já está
    // restrita por ano/mês. O filtro por data_baixa eliminava registros históricos
    // válidos (principalmente Jan/Fev/Mar) quando a data original estava vazia ou
    // em formato legado. É exatamente por isso que o mês individual mostrava o
    // usuário, mas a Performance Anual começava somente em abril.
    return snapshot;
  }

  function v33SummaryFromSnapshot(snapshot){
    const backup = cloneMonthlySnapshot();
    try{
      applySnapshot(snapshot);
      return { ...currentAnnualSummary(), snapshot: cloneMonthlySnapshot() };
    }finally{
      applySnapshot(backup);
    }
  }

  async function v33EnsureAllAnnualMonthsLoaded(){
    if(!ensureSupabaseConnected()) return;
    if(annualMonthsLoadedOnce) return;
    if(loadingAllMonths) return loadingAllMonths;

    loadingAllMonths = (async () => {
      try{
        // v37: preserva a leitura mensal que já existe no painel antes de recarregar
        // a Supabase. Isso é importante para históricos em que um cadastro duplicado
        // foi removido depois: o mês individual ainda possui o snapshot correto, mas a
        // tabela atual pode não ter mais a linha antiga daquele operador.
        const __cachedMonthlyExact = {};
        Object.keys(state.annual || {}).forEach(__key => {
          const __snap = state.annual?.[__key]?.snapshot;
          if(!__snap) return;
          const __backup = cloneMonthlySnapshot();
          try{
            applySnapshot(JSON.parse(JSON.stringify(__snap)));
            const __rows = (aggregateProd() || []).filter(x => x.totalDocs > 0 || x.erros > 0);
            __cachedMonthlyExact[__key] = {};
            __rows.forEach(x => {
              const __u = __perfAnualUserKey(x.usuario || '');
              if(!__u) return;
              __cachedMonthlyExact[__key][__u] = {
                performance: x.performance == null ? null : Number(x.performance),
                baseDocs: Number(x['ctrc'] || 0) + Number(x['ost'] || 0),
                erros: Number(x.erros || 0)
              };
            });
          } finally { applySnapshot(__backup); }
        });
        // IMPORTANTE: meses_importados foi criado depois dos primeiros imports e,
        // em bases antigas, pode não conter Jan/Fev/Mar mesmo existindo produtividade.
        // Por isso a Performance Anual descobre os meses pela UNIÃO do controle mensal
        // com os próprios registros de produtividade. Assim nenhum histórico antigo é cortado.
        const [{ data: mesesData, error: mesesError }, { data: prodMonthsData, error: prodMonthsError }] = await Promise.all([
          state.supabase.from('meses_importados').select('mes,ano'),
          state.supabase.from('produtividade_usuarios').select('mes,ano')
        ]);
        if(mesesError) console.warn('Performance Anual: falha ao listar meses_importados.', mesesError);
        if(prodMonthsError) console.warn('Performance Anual: falha ao listar meses da produtividade.', prodMonthsError);

        const keys = Array.from(new Set([
          ...v33MonthKeysFromRows(mesesData || []),
          ...v33MonthKeysFromRows(prodMonthsData || [])
        ])).sort();
        if(!keys.length){
          console.warn('Performance Anual: nenhum mês encontrado na base.');
          return;
        }
        state.remoteMonths = keys;

        for(const key of keys){
          // Sempre recarrega a produtividade mensal da Supabase para a Performance Anual.
          // Não reutiliza annualProd local antigo, pois ele podia estar incompleto e fazia
          // usuários (ex.: jonatan.balestrin) começarem apenas em meses mais recentes.
          const [ano, mes] = key.split('-');
          const [{ data: refData, error: refError }, { data: prodData, error: prodError }] = await Promise.all([
            state.supabase.from('refaturamento_importado').select('*').eq('ano', ano).eq('mes', mes),
            state.supabase.from('produtividade_usuarios').select('*').eq('ano', ano).eq('mes', mes)
          ]);
          if(refError || prodError){
            console.warn('Performance Anual: falha ao carregar mês', key, refError || prodError);
            continue;
          }

          const snapshot = v33BuildSnapshotFromSupabase(refData || [], prodData || [], key);

          // v34: calcula a performance do mês pela MESMA função usada na tela mensal.
          // Isso evita qualquer divergência entre o gráfico mensal e a Evolução Anual.
          state.perfAnualMonthlyExact = state.perfAnualMonthlyExact || {};
          const __backupPerfMonth = cloneMonthlySnapshot();
          try{
            applySnapshot(snapshot);
            const __monthRows = (aggregateProd() || []).filter(x => x.totalDocs > 0 || x.erros > 0);
            state.perfAnualMonthlyExact[key] = {};
            __monthRows.forEach(x => {
              const __u = __perfAnualUserKey(x.usuario || '');
              if(!__u) return;
              state.perfAnualMonthlyExact[key][__u] = {
                performance: x.performance == null ? null : Number(x.performance),
                baseDocs: Number(x['ctrc'] || 0) + Number(x['ost'] || 0),
                erros: Number(x.erros || 0)
              };
            });
            // Se o snapshot mensal histórico possui um usuário que já não existe na
            // linha atual da Supabase, mantém o resultado mensal real em vez de apagá-lo.
            Object.entries(__cachedMonthlyExact[key] || {}).forEach(([__u, __v]) => {
              if(!state.perfAnualMonthlyExact[key][__u] || state.perfAnualMonthlyExact[key][__u].performance == null){
                state.perfAnualMonthlyExact[key][__u] = __v;
              }
            });
          }finally{
            applySnapshot(__backupPerfMonth);
          }

          state.annual[key] = v33SummaryFromSnapshot(snapshot);
          state.annualProd[key] = {
            documentos: (snapshot.prodRows || [])
              .filter(x => ['ctrc','ost'].includes(normalizeDocType(x.tipo)))
              .reduce((s,x)=>s+Number(x.quantidade||0),0),
            rows: JSON.parse(JSON.stringify(snapshot.prodRows || []))
          };
        }

        writeStorage('painel_ref_annual_v32', state.annual);
        writeStorage('painel_ref_annual_prod_v36', state.annualProd);
        refreshMonthViewSelect?.();
        // v35: evita refazer dezenas de consultas toda vez que renderAll() roda.
        // Uma carga completa por sessão é suficiente; sincronizações/reload da página
        // renovam a base normalmente.
        annualMonthsLoadedOnce = true;
      }catch(err){
        console.warn('Performance Anual: erro ao consolidar todos os meses.', err);
      }finally{
        loadingAllMonths = null;
      }
    })();

    return loadingAllMonths;
  }

  window.__refAnnualRefresh = function(){
    if(annualMonthsLoadedOnce || loadingAllMonths) return;
    v33EnsureAllAnnualMonthsLoaded().then(()=>{
      if(annualMonthsLoadedOnce && document.getElementById('tbodyAnnualMonths')){
        renderAnnualView();
      }
    }).catch(err=>console.warn('Falha ao atualizar visão anual:',err));
  };

  window.renderPerformanceAnualView = async function(){
    const status = document.getElementById('syncStatus');
    const previousText = status?.textContent || '';
    const loader = document.getElementById('perfAnnualLoader');
    const loaderText = document.getElementById('perfAnnualLoaderText');
    const showLoader = (txt)=>{ if(loader){ loader.style.display='flex'; loader.setAttribute('aria-busy','true'); } if(loaderText) loaderText.textContent=txt; };
    const hideLoader = ()=>{ if(loader){ loader.style.display='none'; loader.setAttribute('aria-busy','false'); } };
    try{
      showLoader('Consultando produtividade dos meses…');
      if(status) status.textContent = 'Consolidando Performance Anual de todos os meses salvos...';
      await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
      await v33EnsureAllAnnualMonthsLoaded();
      showLoader('Calculando indicadores e preparando gráficos…');
      await new Promise(r=>setTimeout(r,0));
      const result = oldRenderPerfAnual ? oldRenderPerfAnual.apply(this, arguments) : undefined;
      showLoader('Finalizando Performance Anual…');
      await new Promise(r=>requestAnimationFrame(r));
      return result;
    } finally {
      hideLoader();
      if(status && previousText) status.textContent = previousText;
    }
  };
})();


/* ===== DETALHES CT-ES - REVISÃO ESTÁVEL V43 ===== */
(function(){
  /* Mantém os cálculos e gráficos originais. Esta camada apenas acrescenta
     detalhes, reorganiza o layout e evita que uma tela interfira na outra. */
  const stableRenderMotivos = typeof renderMotivosView === 'function' ? renderMotivosView : null;
  const stableRenderUsuarios = typeof renderUsuariosView === 'function' ? renderUsuariosView : null;
  const stableRenderClientes = typeof renderClientesView === 'function' ? renderClientesView : null;
  const stableRenderSetores = typeof renderSetoresView === 'function' ? renderSetoresView : null;

  const detailStore = new Map();
  const txt = v => String(v == null ? '' : v).trim();
  const norm = v => txt(v).normalize('NFD').replace(/[\u0300-\u036f]/g,'').toUpperCase();
  const rowKey = r => [norm(r.cte),norm(r.motivo),norm(r.setor),Number(r.valor||0).toFixed(2)].join('|');

  function singleOperator(value){
    const parts = txt(value).split(/[,;|\/]+/).map(v=>v.trim()).filter(Boolean);
    return parts[0] || '';
  }
  function resolveDetailOperator(row, original){
    const setorUser = txt(original?.userSetor);
    const originalUser = txt(original?.operadorOriginal);
    // userSetor é o responsável pelo bloco de débito. Quando veio concatenado
    // por dados antigos, usa o operador original individual em vez de exibir
    // vários responsáveis no mesmo CT-e.
    if(setorUser && !/[,;|\/]/.test(setorUser)) return setorUser;
    if(originalUser && !/[,;|\/]/.test(originalUser)) return originalUser;
    return singleOperator(row?.usuario || setorUser || originalUser);
  }

  function detailRows(){
    let rows=[];
    try { rows = getSetorReasonDetailRows('TODOS') || []; } catch(e) {}
    if(!rows.length){ try { rows = getUsuariosReasonDetailRows('TODOS') || []; } catch(e) {} }
    const seen=new Set();
    return rows.map(r=>{
      const cte = txt(r.cte || r.documento);
      const original = (state.refaturados || []).find(x => txt(x.refaturado) === cte)
        || (state.substitutos || []).find(x => txt(x.substituto) === cte);
      const motivoBaixa = txt(r.observacao || r.motivoBaixa || original?.motivoBaixa || '');
      const manual = getManual(cte);
      const autoReason = inferReasonFromText(motivoBaixa);
      return {
        tipo: txt(r.tipo || 'CT-e'), cte, cliente:txt(r.cliente),
        usuario:txt(resolveDetailOperator(r, original)), setor:txt(r.setor),
        motivo:txt(manual.reason || autoReason || r.motivo || (String(motivoBaixa || '').trim() ? 'Não identificado' : 'Sem preenchimento')),
        origemMotivo:txt(r.origemMotivo || (manual.reason ? 'Preenchimento manual' : (autoReason ? 'Identificado automaticamente' : 'Não identificado'))),
        observacao:motivoBaixa,
        valor:Number(r.valor||0)
      };
    }).filter(r=>{ const k=rowKey(r); if(seen.has(k)) return false; seen.add(k); return true; });
  }
  function setGroup(id, rows){ detailStore.set(id,(rows||[]).slice().sort((a,b)=>b.valor-a.valor)); return rows.length; }
  function button(id,count){ return `<button type="button" class="details-btn" data-detail-id="${esc(id)}">🔎 Ver detalhes (${count})</button>`; }
  function openDetails(id){
    const rows=detailStore.get(id)||[], modal=document.getElementById('detailsModal'); if(!modal)return;
    document.getElementById('detailsModalSubtitle').textContent=`${rows.length} ocorrência(s)`;
    document.getElementById('detailsModalBody').innerHTML=rows.length?`<div class="details-list">${rows.map(r=>`<div class="detail-item"><div class="detail-top"><span class="detail-cte">${esc(r.tipo||'CT-e')} · ${esc(r.cte||'-')}</span><span class="detail-value">${fmtMoney(r.valor||0)}</span></div><div class="detail-grid"><div class="detail-field"><strong>Cliente</strong>${esc(r.cliente||'-')}</div><div class="detail-field"><strong>Usuário</strong>${esc(r.usuario||'-')}</div><div class="detail-field"><strong>Setor</strong>${esc(r.setor||'-')}</div><div class="detail-field"><strong>Motivo identificado</strong>${esc(r.motivo||'-')}</div><div class="detail-field"><strong>Origem do motivo</strong>${esc(r.origemMotivo||'-')}</div><div class="detail-field detail-observation"><strong>Motivo da baixa / observação do CT-e</strong>${esc(r.observacao||'Sem motivo da baixa informado')}</div></div></div>`).join('')}</div>`:'<div class="center muted">Sem detalhes disponíveis.</div>';
    modal.classList.add('open'); modal.setAttribute('aria-hidden','false');
  }
  function closeDetails(){ const m=document.getElementById('detailsModal'); if(m){m.classList.remove('open');m.setAttribute('aria-hidden','true');} }

  function addDetailsToAggregateTable(tbodyId, matcher, prefix){
    const tbody=document.getElementById(tbodyId); if(!tbody)return;
    const all=detailRows();
    [...tbody.querySelectorAll('tr')].forEach((tr,i)=>{
      const cells=tr.querySelectorAll('td'); if(!cells.length || tr.querySelector('.details-btn'))return;
      const label=txt(cells[0].textContent); const rows=all.filter(r=>matcher(r,label));
      const id=`${prefix}-${i}`; setGroup(id,rows);
      const td=document.createElement('td'); td.innerHTML=button(id,rows.length); tr.appendChild(td);
    });
  }
  function summarizeReasonList(tbodyId, rows, prefix){
    const tbody=document.getElementById(tbodyId); if(!tbody)return;
    const map=new Map();
    rows.forEach(r=>{ const k=norm(r.motivo||'Sem preenchimento'); if(!map.has(k))map.set(k,{motivo:r.motivo||'Sem preenchimento',qty:0,value:0,rows:[]}); const x=map.get(k);x.qty++;x.value+=Number(r.valor||0);x.rows.push(r); });
    const list=[...map.values()].sort((a,b)=>b.qty-a.qty||b.value-a.value);
    tbody.innerHTML=list.length?list.map((x,i)=>{const id=`${prefix}-${i}`;setGroup(id,x.rows);return `<tr><td colspan="3"><strong>${esc(x.motivo)}</strong></td><td>${x.qty}</td><td>${fmtMoney(x.value)}</td><td>${button(id,x.rows.length)}</td></tr>`}).join(''):`<tr><td colspan="6" class="center muted">Sem dados</td></tr>`;
  }

  function motivosDetailRowsExact(){
    const rows = [];

    (state.refaturados || []).forEach(r => {
      const cte = txt(r.refaturado || r.cte || r.documento);
      const motivoBaixa = txt(r.motivoBaixa || '');
      const manual = getManual(cte);
      const autoReason = inferReasonFromText(motivoBaixa);
      rows.push({
        tipo:'Refaturado',
        cte,
        cliente:txt(r.tomadorRefaturado || r.tomadorOriginal || r.cliente),
        usuario:txt(getSingleResponsibleUser(r) || r.userSetor || r.operadorOriginal),
        setor:txt(r.reduzido || r.setorLancamento || '-'),
        motivo:canonicalRefReason(txt(manual.reason || autoReason || (String(motivoBaixa || '').trim() ? 'Não identificado' : 'Sem preenchimento'))),
        origemMotivo:txt(manual.reason ? 'Preenchimento manual' : (autoReason ? 'Identificado automaticamente' : 'Não identificado')),
        observacao:motivoBaixa,
        valor:Number(r.freteRefaturado || 0)
      });
    });

    (state.substitutos || []).forEach(r => {
      const cte = txt(r.substituto || r.cte || r.documento);
      const motivoBaixa = txt(r.motivoBaixa || '');
      const manual = getManual(cte);
      const autoReason = inferReasonFromText(motivoBaixa);
      rows.push({
        tipo:'Substituto',
        cte,
        cliente:txt(r.tomadorSubstituto || r.tomadorOriginal || r.cliente),
        usuario:txt(getSingleResponsibleUser(r) || r.userSetor || r.operadorOriginal),
        setor:txt(r.reduzido || r.setorLancamento || '-'),
        motivo:canonicalRefReason(txt(manual.reason || autoReason || (String(motivoBaixa || '').trim() ? 'Não identificado' : 'Sem preenchimento'))),
        origemMotivo:txt(manual.reason ? 'Preenchimento manual' : (autoReason ? 'Identificado automaticamente' : 'Não identificado')),
        observacao:motivoBaixa,
        valor:Number(r.freteSubstituto || 0)
      });
    });

    return rows;
  }

  function addExactMotivoDetails(){
    const tbody=document.getElementById('tbodyMotivos');
    if(!tbody)return;
    const allRows=motivosDetailRowsExact();
    [...tbody.querySelectorAll('tr')].forEach((tr,i)=>{
      const cells=tr.querySelectorAll('td');
      if(cells.length < 6)return;
      const motivo=txt(cells[0].textContent);
      const rows=allRows.filter(r=>norm(r.motivo)===norm(motivo));
      const refCount=rows.filter(r=>r.tipo==='Refaturado').length;
      const subCount=rows.filter(r=>r.tipo==='Substituto').length;
      // Quantidades e detalhes saem da mesma coleção.
      cells[1].textContent=String(refCount);
      cells[3].textContent=String(subCount);
      const id=`motivo-exato-${i}`;
      setGroup(id,rows);
      const td=document.createElement('td');
      td.innerHTML=`<button type="button" class="details-btn" data-detail-id="${esc(id)}">🔎 Ver detalhes (${refCount} ref. / ${subCount} sub.)</button>`;
      tr.appendChild(td);
    });
  }

  window.renderMotivosView=function(){
    // Quantidades, valores, graficos e detalhes precisam compartilhar a mesma
    // colecao de documentos e a mesma classificacao de motivo.
    stableRenderMotivos && stableRenderMotivos.apply(this,arguments);
    const groups=new Map();
    motivosDetailRowsExact().forEach(r=>{
      const motivo=txt(r.motivo)||'Sem preenchimento';
      const key=norm(motivo);
      if(!groups.has(key))groups.set(key,{motivo,refQty:0,subQty:0,refValue:0,subValue:0,rows:[]});
      const x=groups.get(key);
      const v=Number(r.valor)||0;
      if(r.tipo==='Refaturado'){x.refQty++;x.refValue+=v;}
      else if(r.tipo==='Substituto'){x.subQty++;x.subValue+=v;}
      x.rows.push(r);
    });
    const all=[...groups.values()];
    const byQty=all.slice().sort((a,b)=>(b.refQty+b.subQty)-(a.refQty+a.subQty));
    const byValue=all.slice().sort((a,b)=>(b.refValue+b.subValue)-(a.refValue+a.subValue));
    makeBarChart('chartMotivosQtd',byQty.slice(0,10).map(x=>x.motivo),byQty.slice(0,10).map(x=>x.refQty+x.subQty),true,'Quantidade');
    makeBarChart('chartMotivosValor',byValue.slice(0,10).map(x=>x.motivo),byValue.slice(0,10).map(x=>x.refValue+x.subValue),true,'Impacto total');
    const totalRef=all.reduce((v,x)=>v+x.refValue,0);
    const totalSub=all.reduce((v,x)=>v+x.subValue,0);
    makeBarChart('chartOriginalRefSubs',['Total','Refaturado','Substituto'],[totalRef+totalSub,totalRef,totalSub]);
    const tbody=document.getElementById('tbodyMotivos');
    if(tbody)tbody.innerHTML=byValue.length?byValue.map((x,i)=>{
      const id='motivo-unificado-'+i;
      setGroup(id,x.rows);
      return `<tr><td>${esc(x.motivo)}</td><td>${x.refQty}</td><td>${fmtMoney(x.refValue)}</td><td>${x.subQty}</td><td>${fmtMoney(x.subValue)}</td><td>${fmtMoney(x.refValue+x.subValue)}</td><td><button type="button" class="details-btn" data-detail-id="${esc(id)}">🔎 Ver detalhes (${x.refQty} ref. / ${x.subQty} sub.)</button></td></tr>`;
    }).join(''):'<tr><td colspan="7" class="center muted">Sem dados</td></tr>';
  };
  // Analise anual: leitura isolada do Supabase, sem trocar o mes do painel.
  const motivosAnnualCache=new Map();
  let motivosAnnualRequest=0;
  function motivosSelectedYear(){
    const key=String(state.selectedMonthKey||document.getElementById('monthViewSelect')?.value||'');
    return /^\d{4}/.test(key)?key.slice(0,4):String(new Date().getFullYear());
  }
  function motivosFillYears(){
    const select=document.getElementById('motivosAnoSelect');
    if(!select)return;
    const previous=select.value;
    const years=[...new Set([motivosSelectedYear(),...(state.remoteMonths||[]).map(k=>String(k).slice(0,4))])].filter(x=>/^\d{4}$/.test(x)).sort().reverse();
    select.innerHTML=years.map(y=>`<option value="${y}">${y}</option>`).join('');
    select.value=years.includes(previous)?previous:motivosSelectedYear();
  }
  async function motivosAnnualRows(year){
    if(motivosAnnualCache.has(year))return motivosAnnualCache.get(year);
    if(!state.supabase)throw new Error('Supabase não conectada');
    const months=(state.remoteMonths||[]).filter(k=>String(k).startsWith(year+'-'));
    const keys=months.length?months:Array.from({length:12},(_,i)=>year+'-'+String(i+1).padStart(2,'0'));
    const fixesResult=await state.supabase.from('refaturamento_correcoes').select('documento,setor,operador');
    if(fixesResult.error)console.warn('Correções anuais não carregadas',fixesResult.error);
    const all=[];
    for(const key of keys){
      const [ano,mes]=key.split('-');
      const monthRows=[];
      for(let from=0;;from+=1000){
        const res=await state.supabase.from('refaturamento_importado').select('*').eq('ano',ano).eq('mes',mes).range(from,from+999);
        if(res.error)throw res.error;
        monthRows.push(...(res.data||[]));
        if((res.data||[]).length<1000)break;
      }
      const deduped=__dedupeRemoteRefRowsFinal(monthRows);
      all.push(...deduped.filter(r=>r.tipo==='refaturado'||r.tipo==='substituto'));
    }
    const map=new Map();
    all.forEach(r=>{
      const cte=txt(r.documento);
      const manual=getManual(cte);
      const motivoBaixa=txt(r.motivo_baixa);
      const motivo=canonicalRefReason(txt(manual.reason||inferReasonFromText(motivoBaixa)||(motivoBaixa?'Não identificado':'Sem preenchimento')));
      const key=norm(motivo);
      if(!map.has(key))map.set(key,{motivo,refQty:0,subQty:0,refValue:0,subValue:0,details:[]});
      const x=map.get(key);
      x.details.push({
        tipo:r.tipo==='refaturado'?'Refaturado':'Substituto',
        cte, cliente:txt(r.cliente||r.tomador||r.tomador_refaturado||r.tomador_substituto),
        usuario:txt(r.operador||r.usuario||r.user_setor),
        setor:txt(r.setor), motivo,
        origemMotivo:manual.reason?'Preenchimento manual':'Identificado automaticamente',
        observacao:motivoBaixa,
        valor:parseNumber(r.tipo==='refaturado'?r.frete_refaturado:r.frete_substituto)
      });
      if(r.tipo==='refaturado'){x.refQty++;x.refValue+=parseNumber(r.frete_refaturado||0);}
      else{x.subQty++;x.subValue+=parseNumber(r.frete_substituto||0);}
    });
    const result=[...map.values()];
    motivosAnnualCache.set(year,result);
    return result;
  }
  async function renderMotivosAnual(){
    const year=document.getElementById('motivosAnoSelect')?.value||motivosSelectedYear();
    const status=document.getElementById('motivosAnualStatus');
    const request=++motivosAnnualRequest;
    if(status)status.textContent='Carregando motivos de '+year+'...';
    try{
      const all=await motivosAnnualRows(year);
      if(request!==motivosAnnualRequest)return;
      const qtd=all.slice().sort((a,b)=>(b.refQty+b.subQty)-(a.refQty+a.subQty));
      const valor=all.slice().sort((a,b)=>(b.refValue+b.subValue)-(a.refValue+a.subValue));
      makeBarChart('chartMotivosAnualQtd',qtd.slice(0,10).map(x=>x.motivo),qtd.slice(0,10).map(x=>x.refQty+x.subQty),true,'Quantidade');
      makeBarChart('chartMotivosAnualValor',valor.slice(0,10).map(x=>x.motivo),valor.slice(0,10).map(x=>x.refValue+x.subValue),true,'Impacto total');
      const tbody=document.getElementById('tbodyMotivosAnual');
      if(tbody)tbody.innerHTML=valor.length?valor.map((x,i)=>{const id='motivo-anual-'+year+'-'+i;setGroup(id,x.details||[]);return `<tr><td>${esc(x.motivo)}</td><td>${x.refQty}</td><td>${fmtMoney(x.refValue)}</td><td>${x.subQty}</td><td>${fmtMoney(x.subValue)}</td><td>${fmtMoney(x.refValue+x.subValue)}</td><td>${button(id,(x.details||[]).length)}</td></tr>`;}).join(''):'<tr><td colspan="7" class="center muted">Sem registros para este ano</td></tr>';
      if(status)status.textContent=year+' • '+all.reduce((n,x)=>n+x.refQty+x.subQty,0)+' documentos • '+fmtMoney(all.reduce((n,x)=>n+x.refValue+x.subValue,0));
    }catch(err){
      console.error('Falha na análise anual de motivos',err);
      if(status)status.textContent='Erro ao carregar ano: '+(err.message||err);
    }
  }
  document.addEventListener('click',event=>{
    const btn=event.target.closest('[data-motivo-periodo]');
    if(!btn)return;
    const period=btn.dataset.motivoPeriodo;
    document.querySelectorAll('[data-motivo-periodo]').forEach(el=>{const active=el===btn;el.classList.toggle('active',active);el.setAttribute('aria-selected',String(active));});
    document.querySelectorAll('[data-motivo-painel]').forEach(el=>{el.hidden=el.dataset.motivoPainel!==period;});
    if(period==='anual'){motivosFillYears();renderMotivosAnual();}
    else window.renderMotivosView?.();
  });
  document.addEventListener('change',event=>{
    if(event.target?.id==='motivosAnoSelect')renderMotivosAnual();
  });

  // Consolidação anual de setores: mesmas fontes e regra de rateio do mensal.
  const setorAnnualCache=new Map();
  let setorAnnualRequest=0;
  function setorAnnualYears(){
    const select=document.getElementById('setoresAnoSelect');
    if(!select)return;
    const current=select.value;
    const selected=motivosSelectedYear();
    const years=[...new Set([selected,...(state.remoteMonths||[]).map(k=>String(k).slice(0,4))])].filter(y=>/^\d{4}$/.test(y)).sort().reverse();
    select.innerHTML=years.map(y=>`<option value="${y}">${y}</option>`).join('');
    select.value=years.includes(current)?current:selected;
  }
  async function setorAnnualData(year){
    if(setorAnnualCache.has(year))return setorAnnualCache.get(year);
    if(!state.supabase)throw new Error('Supabase não conectada');
    const keys=(state.remoteMonths||[]).filter(k=>String(k).startsWith(year+'-'));
    const months=keys.length?keys:Array.from({length:12},(_,i)=>year+'-'+String(i+1).padStart(2,'0'));
    // O anual deve respeitar as correções já salvas, como a tela de Pendências.
    const {data:correcoes,error:erroCorrecoes}=await state.supabase
      .from('refaturamento_correcoes').select('documento,setor,operador');
    if(erroCorrecoes)throw erroCorrecoes;
    const mapaCorrecoes=new Map((correcoes||[]).map(x=>[String(x.documento||'').trim(),x]));
    const result=new Map();
    const ensure=setor=>{if(!result.has(setor))result.set(setor,{setor,refQty:0,refValue:0,subQty:0,subValue:0});return result.get(setor);};
    for(const key of months){
      const [ano,mes]=key.split('-');
      const rows=[];
      for(let from=0;;from+=1000){
        const response=await state.supabase.from('refaturamento_importado').select('*').eq('ano',ano).eq('mes',mes).range(from,from+999);
        if(response.error)throw response.error;
        rows.push(...(response.data||[]));
        if((response.data||[]).length<1000)break;
      }
      __dedupeRemoteRefRowsFinal(rows).forEach(r=>{
        const correcao=mapaCorrecoes.get(String(r.documento||'').trim());
        const setorCorrigido=String(correcao?.setor||'').trim();
        const setorEfetivo=setorCorrigido||String(r.setor||'').trim();
        if(r.tipo==='setor'){
          const setor=sectorNormalize(setorEfetivo||'NÃO IDENTIFICADO');
          const item=ensure(setor);
          item.refQty++;
          item.refValue+=parseNumber(r.debito||0);
        }else if(r.tipo==='substituto'){
          const sectors=parseReducedSectors(setorCorrigido||r.reduzido||setorEfetivo||'');
          const targets=sectors.length?sectors:['NÃO IDENTIFICADO'];
          const value=parseNumber(r.frete_substituto||0)/targets.length;
          targets.forEach(setor=>{const item=ensure(setor);item.subQty++;item.subValue+=value;});
        }
      });
    }
    const data=[...result.values()].map(x=>({...x,totalValue:x.refValue+x.subValue}));
    setorAnnualCache.set(year,data);
    return data;
  }
  // Motivos anuais por setor: mesmos filtros do card mensal, com leitura isolada do ano.
  const setorMotivosAnnualCache=new Map();
  async function setorMotivosAnnualData(year){
    if(setorMotivosAnnualCache.has(year))return setorMotivosAnnualCache.get(year);
    if(!state.supabase)throw new Error('Supabase não conectada');
    const months=(state.remoteMonths||[]).filter(k=>String(k).startsWith(year+'-'));
    const keys=months.length?months:Array.from({length:12},(_,i)=>year+'-'+String(i+1).padStart(2,'0'));
    const [manualRes,fixesRes]=await Promise.all([
      state.supabase.from('refaturamento_manual').select('documento,motivo'),
      state.supabase.from('refaturamento_correcoes').select('documento,setor')
    ]);
    if(manualRes.error)throw manualRes.error;
    if(fixesRes.error)throw fixesRes.error;
    const manuals=new Map((manualRes.data||[]).map(r=>[String(r.documento||'').trim(),r.motivo]));
    const fixes=new Map((fixesRes.data||[]).map(r=>[String(r.documento||'').trim(),r.setor]));
    const grouped=new Map();
    for(const key of keys){
      const [ano,mes]=key.split('-');
      const monthRows=[];
      for(let from=0;;from+=1000){
        const res=await state.supabase.from('refaturamento_importado').select('*').eq('ano',ano).eq('mes',mes).range(from,from+999);
        if(res.error)throw res.error;
        monthRows.push(...(res.data||[]));
        if((res.data||[]).length<1000)break;
      }
      __dedupeRemoteRefRowsFinal(monthRows).forEach(r=>{
        if(r.tipo!=='refaturado'&&r.tipo!=='substituto')return;
        const cte=String(r.documento||'').trim();
        const raw=String(r.motivo_baixa||'').trim();
        const motivo=canonicalRefReason(manuals.get(cte)||inferReasonFromText(raw)||(raw?'Não identificado':'Sem preenchimento'));
        const override=String(fixes.get(cte)||'').trim();
        const setores=Array.from(new Set(parseReducedSectors(override||r.reduzido||r.setor||'').map(x=>upper(x)).filter(Boolean)));
        const targets=setores.length?setores:['NÃO IDENTIFICADO'];
        const value=parseNumber((r.tipo==='refaturado'?r.frete_refaturado:r.frete_substituto)||0)/targets.length;
        targets.forEach(setor=>{
          const id=setor+'|'+motivo;
          if(!grouped.has(id))grouped.set(id,{setor,motivo,qty:0,value:0,details:[]});
          const item=grouped.get(id);
          item.qty++;item.value+=value;
          item.details.push({
            tipo:(r.tipo==='substituto'?'Substituto':'Refaturado')+' · '+key,
            cte,cliente:String(r.cliente||'').trim(),usuario:String(r.operador||'').trim(),
            setor,motivo,observacao:raw,
            origemMotivo:manuals.get(cte)?'Preenchimento manual':'Identificado automaticamente',
            valor:value
          });
        });
      });
    }
    const rows=[...grouped.values()];
    setorMotivosAnnualCache.set(year,rows);
    return rows;
  }
  function renderSetorMotivosAnnualCharts(rows){
    const select=document.getElementById('setorMotivosAnualSelect');
    if(!select)return;
    const current=select.value||'TODOS';
    const sectors=[...new Set(rows.map(x=>x.setor))].sort();
    select.innerHTML='<option value="TODOS">Todos</option>'+sectors.map(x=>'<option value="'+esc(x)+'">'+esc(x)+'</option>').join('');
    select.value=sectors.includes(current)?current:'TODOS';
    const filtered=rows.filter(x=>select.value==='TODOS'||x.setor===select.value);
    const map=new Map();
    filtered.forEach(x=>{
      if(!map.has(x.motivo))map.set(x.motivo,{motivo:x.motivo,qty:0,value:0,details:[]});
      const a=map.get(x.motivo);a.qty+=x.qty;a.value+=x.value;a.details.push(...(x.details||[]));
    });
    const all=[...map.values()];
    const byQty=all.slice().sort((a,b)=>b.qty-a.qty);
    const byValue=all.slice().sort((a,b)=>b.value-a.value);
    makeBarChart('chartSetorMotivosAnualQtd',byQty.slice(0,12).map(x=>x.motivo),byQty.slice(0,12).map(x=>x.qty),true,'Quantidade');
    makeBarChart('chartSetorMotivosAnualValor',byValue.slice(0,12).map(x=>x.motivo),byValue.slice(0,12).map(x=>x.value),true,'Valor');
    const tbody=document.getElementById('tbodySetorMotivosAnual');
    if(tbody){
      tbody.innerHTML=byValue.length?byValue.map((x,i)=>{
        const id='setor-motivos-anual-'+i;
        setGroup(id,x.details);
        const ref=x.details.filter(d=>d.tipo.startsWith('Refaturado')).length;
        const sub=x.details.length-ref;
        return '<tr><td>'+esc(x.motivo)+'</td><td>'+x.qty+' <small title="Refaturados e substitutos">('+ref+' ref. + '+sub+' sub.)</small></td><td>'+fmtMoney(x.value)+'</td><td><button type="button" class="details-btn" data-detail-id="'+id+'" title="Ver documentos do motivo">🔎 Ver detalhes ('+x.qty+')</button></td></tr>';
      }).join(''):'<tr><td colspan="3" class="center muted">Sem dados</td></tr>';
    }
  }
  let setorMotivosAnnualRequest=0;
  async function renderSetorMotivosAnual(){
    const year=document.getElementById('setoresAnoSelect')?.value||motivosSelectedYear();
    const status=document.getElementById('setorMotivosAnualStatus');
    const request=++setorMotivosAnnualRequest;
    if(status)status.textContent='Carregando motivos de '+year+'...';
    try{
      const rows=await setorMotivosAnnualData(year);
      if(request!==setorMotivosAnnualRequest)return;
      renderSetorMotivosAnnualCharts(rows);
      if(status)status.textContent=year+' • '+rows.reduce((n,x)=>n+x.qty,0)+' vínculos de setor';
    }catch(e){console.error('Erro nos motivos anuais por setor',e);if(status)status.textContent='Erro: '+(e.message||e);}
  }
  document.addEventListener('change',event=>{
    if(event.target?.id==='setorMotivosAnualSelect'){
      const year=document.getElementById('setoresAnoSelect')?.value||motivosSelectedYear();
      const rows=setorMotivosAnnualCache.get(year);
      if(rows)renderSetorMotivosAnnualCharts(rows);
    }
  });
  async function renderSetoresAnual(){
    const year=document.getElementById('setoresAnoSelect')?.value||motivosSelectedYear();
    const status=document.getElementById('setoresAnualStatus');
    const request=++setorAnnualRequest;
    if(status)status.textContent='Carregando setores de '+year+'...';
    try{
      const rows=await setorAnnualData(year);
      if(request!==setorAnnualRequest)return;
      const ranked=rows.slice().sort((a,b)=>b.totalValue-a.totalValue);
      makeBarChart('chartSetoresAnualValor',ranked.map(x=>x.setor),ranked.map(x=>x.totalValue),false,'Valor');
      makeBarChart('chartSetoresAnualQtd',ranked.map(x=>x.setor),ranked.map(x=>x.refQty+x.subQty),false,'Quantidade');
      const tbody=document.getElementById('tbodySetoresAnual');
      if(tbody)tbody.innerHTML=ranked.length?ranked.map(x=>`<tr><td>${esc(x.setor)}</td><td>${x.refQty}</td><td>${fmtMoney(x.refValue)}</td><td>${x.subQty}</td><td>${fmtMoney(x.subValue)}</td><td>${fmtMoney(x.totalValue)}</td></tr>`).join(''):'<tr><td colspan="6" class="center muted">Sem dados para este ano</td></tr>';
      if(status)status.textContent=year+' • '+fmtMoney(ranked.reduce((sum,x)=>sum+x.totalValue,0))+' em valores por setor';
    }catch(error){console.error('Erro no total anual por setor',error);if(status)status.textContent='Erro: '+(error.message||error);}
  }
  document.addEventListener('click',event=>{
    const btn=event.target.closest('[data-setor-tab="anual"]');
    if(!btn)return;
    setorAnnualYears();
    renderSetoresAnual();
    renderSetorMotivosAnual();
  });
  document.addEventListener('change',event=>{
    if(event.target?.id==='setoresAnoSelect'){renderSetoresAnual();renderSetorMotivosAnual();}
  });
  function usuariosDetailRowsExact(){
    // A tabela de usuários é calculada por getUsuariosReasonDetailRows().
    // Os detalhes devem obrigatoriamente usar a mesma coleção para que
    // refaturados e substitutos apareçam juntos e as quantidades coincidam.
    return (getUsuariosReasonDetailRows('TODOS') || []).map(r => ({
      tipo: txt(r.tipo || 'CT-e'),
      cte: txt(r.cte || r.documento),
      cliente: txt(r.cliente),
      usuario: txt(r.usuario),
      setor: txt(r.setor || 'FATURAMENTO'),
      motivo: txt(r.motivo || 'Sem preenchimento'),
      origemMotivo: txt(r.origemMotivo || 'Não identificado'),
      observacao: txt(r.observacao || r.motivoBaixa),
      valor: Number(r.valor || 0)
    }));
  }

  function addExactUserDetails(rows){
    const tbody=document.getElementById('tbodyUsuarios');
    if(!tbody)return;
    [...tbody.querySelectorAll('tr')].forEach((tr,i)=>{
      const cells=tr.querySelectorAll('td');
      if(!cells.length)return;
      const usuario=txt(cells[0].textContent);
      const userRows=rows.filter(r=>norm(r.usuario)===norm(usuario));
      const refCount=userRows.filter(r=>norm(r.tipo).includes('REFATURADO')).length;
      const subCount=userRows.filter(r=>norm(r.tipo).includes('SUBSTITUTO')).length;
      const id=`usuario-exato-${i}`;
      setGroup(id,userRows);
      const td=document.createElement('td');
      td.innerHTML=`<button type="button" class="details-btn" data-detail-id="${esc(id)}">🔎 Ver detalhes (${refCount} ref. / ${subCount} sub.)</button>`;
      tr.appendChild(td);
    });
  }

  window.renderUsuariosView=function(){
    stableRenderUsuarios && stableRenderUsuarios.apply(this,arguments);
    const allRows=usuariosDetailRowsExact();
    addExactUserDetails(allRows);
    const selected=document.getElementById('usuariosReasonSelect')?.value||'TODOS';
    let rows=allRows;
    if(selected!=='TODOS')rows=rows.filter(r=>norm(r.usuario)===norm(selected));
    summarizeReasonList('tbodyUsuariosMotivos',rows,'usuario-motivo');
  };
  window.renderClientesView=function(){
    stableRenderClientes && stableRenderClientes.apply(this,arguments);
    addDetailsToAggregateTable('tbodyClientes',(r,label)=>norm(clientGroup(r.cliente||''))===norm(label),'cliente');
  };
  function sectorTableDetailRows(setorLabel){
    const setorNorm = norm(setorLabel);
    const result = [];

    // Cada linha contábil de state.setores deve consumir no máximo um registro
    // de refaturado. Antes era usado find(), que podia vincular o mesmo CT-e a
    // várias linhas contábeis e fazê-lo aparecer repetido com débitos diferentes.
    const refaturados = (state.refaturados || []).map((r, index) => ({ r, index }));
    const usados = new Set();
    const docNorm = value => txt(value).replace(/\D/g, '').replace(/^0+/, '');

    function localizarRefaturado(docs){
      const tokens = (docs || []).map(docNorm).filter(Boolean);
      if(!tokens.length) return null;

      // Primeiro tenta correspondência exata e ainda não utilizada.
      let found = refaturados.find(({r,index}) => {
        if(usados.has(index)) return false;
        const original = docNorm(r.originalTail || r.original);
        const cte = docNorm(r.refaturado);
        return tokens.some(d => d === original || d === cte);
      });

      // Compatibilidade com relatórios que trazem apenas parte do documento.
      if(!found){
        found = refaturados.find(({r,index}) => {
          if(usados.has(index)) return false;
          const original = docNorm(r.originalTail || r.original);
          if(!original) return false;
          return tokens.some(d => d.length >= 5 && original.length >= 5 && (d.endsWith(original) || original.endsWith(d)));
        });
      }

      if(found) usados.add(found.index);
      return found?.r || null;
    }

    // Os valores permanecem exatamente os débitos das linhas contábeis; apenas
    // o vínculo visual com o CT-e deixa de reutilizar o mesmo documento.
    (state.setores || []).filter(s => norm(s.setor) === setorNorm).forEach((s, idx) => {
      const docs = Array.isArray(s.documentos) ? s.documentos.map(txt).filter(Boolean) : [];
      const match = localizarRefaturado(docs);
      const cte = txt(match?.refaturado) || docs.join(', ') || txt(s.docto) || `Linha ${idx+1}`;
      const motivoBaixa = txt(match?.motivoBaixa || '');
      const manual = getManual(cte);
      const autoReason = inferReasonFromText(motivoBaixa);
      result.push({
        tipo:'Refaturado', cte,
        cliente:txt(match?.tomadorRefaturado || match?.tomadorOriginal || s.cliente),
        usuario:txt(resolveDetailOperator({usuario:s.usuario}, match) || s.usuario),
        setor:txt(s.setor),
        motivo:txt(manual.reason || autoReason || motivoFinal(match || {}) || (String(motivoBaixa || '').trim() ? 'Não identificado' : 'Sem preenchimento')),
        origemMotivo:txt(manual.reason ? 'Preenchimento manual' : (autoReason ? 'Identificado automaticamente' : 'Não identificado')),
        observacao:motivoBaixa,
        valor:Number(s.debit || 0)
      });
    });

    // Substitutos: usa a mesma regra de setoresAggregate(), inclusive o rateio
    // quando o reduzido contém mais de um setor.
    (state.substitutos || []).forEach(r => {
      const parts = parseReducedSectors(r.reduzido || '').map(norm).filter(Boolean);
      if(!parts.includes(setorNorm)) return;
      const divisor = parts.length || 1;
      const cte = txt(r.substituto || r.cte || r.documento);
      const motivoBaixa = txt(r.motivoBaixa || '');
      const manual = getManual(cte);
      const autoReason = inferReasonFromText(motivoBaixa);
      result.push({
        tipo:'Substituto', cte,
        cliente:txt(r.tomadorSubstituto || r.tomadorOriginal || r.cliente),
        usuario:txt(getSingleResponsibleUser(r)),
        setor:txt(setorLabel),
        motivo:txt(manual.reason || autoReason || motivoFinal(r) || (String(motivoBaixa || '').trim() ? 'Não identificado' : 'Sem preenchimento')),
        origemMotivo:txt(manual.reason ? 'Preenchimento manual' : (autoReason ? 'Identificado automaticamente' : 'Não identificado')),
        observacao:motivoBaixa,
        valor:Number(r.freteSubstituto || 0) / divisor
      });
    });
    return result;
  }

  function addExactSectorDetails(){
    const tbody=document.getElementById('tbodySetores'); if(!tbody)return;
    [...tbody.querySelectorAll('tr')].forEach((tr,i)=>{
      const cells=tr.querySelectorAll('td'); if(cells.length < 6)return;
      const setor=txt(cells[0].textContent);
      const rows=sectorTableDetailRows(setor);
      const refCount=rows.filter(r=>r.tipo==='Refaturado').length;
      const subCount=rows.filter(r=>r.tipo==='Substituto').length;
      // Mantém a quantidade exibida rigorosamente igual à fonte dos detalhes.
      cells[1].textContent=String(refCount);
      cells[3].textContent=String(subCount);
      const id=`setor-exato-${i}`; setGroup(id,rows);
      const label=`🔎 Ver detalhes (${refCount} ref. / ${subCount} sub.)`;
      const td=document.createElement('td');
      td.innerHTML=`<button type="button" class="details-btn" data-detail-id="${esc(id)}">${label}</button>`;
      tr.appendChild(td);
    });
  }

  window.renderSetoresView=function(){
    stableRenderSetores && stableRenderSetores.apply(this,arguments);
    addExactSectorDetails();
    const selected=document.getElementById('setorReasonSelect')?.value||'TODOS';
    let rows=detailRows(); if(selected!=='TODOS')rows=rows.filter(r=>norm(r.setor)===norm(selected));
    summarizeReasonList('tbodySetoresMotivos',rows,'setor-motivo');
  };

  function reorganizeLayouts(){
    const users=document.getElementById('usuarios');
    if(users){
      const mainTable=document.getElementById('tbodyUsuarios')?.closest('.card');
      const reasonTable=document.getElementById('tbodyUsuariosMotivos')?.closest('.table-wrap');
      const reasonCard=document.getElementById('chartUsuarioMotivosQtd')?.closest('.card')?.parentElement?.closest('.card');
      if(mainTable && reasonCard){ reasonCard.after(mainTable); if(reasonTable) mainTable.after(reasonTable); }
    }
    const sectors=document.getElementById('setores');
    if(sectors){
      const mainTable=document.getElementById('tbodySetores')?.closest('.card');
      const reasonTable=document.getElementById('tbodySetoresMotivos')?.closest('.table-wrap');
      const reasonCard=document.getElementById('chartSetorMotivosQtd')?.closest('.card')?.parentElement?.closest('.card');
      if(mainTable && reasonCard){ reasonCard.after(mainTable); if(reasonTable) mainTable.after(reasonTable); }
    }
  }
  function resetViewScroll(){
    window.scrollTo({top:0,left:0,behavior:'auto'});
    document.documentElement.scrollTop=0; document.body.scrollTop=0;
    const main=document.querySelector('.main'); if(main)main.scrollTop=0;
    try { parent.postMessage({type:'marvel:reset-module-scroll'}, '*'); } catch (_) {}
  }
  document.addEventListener('click',e=>{ const b=e.target.closest('[data-detail-id]'); if(b)openDetails(b.dataset.detailId); if(e.target.closest('[data-close-details]'))closeDetails(); });
  document.addEventListener('keydown',e=>{if(e.key==='Escape')closeDetails();});
  document.addEventListener('DOMContentLoaded',()=>{
    reorganizeLayouts();
    document.querySelectorAll('.menu button[data-view]').forEach(btn=>btn.addEventListener('click',()=>requestAnimationFrame(resetViewScroll)));
  });
})();


/* ===== v20260910: UX Refaturamento ===== */
(function(){
  const oldRenderManualTable = renderManualTable;
  renderManualTable = function(){
    const refRows=(state.refaturados||[]).map(r=>({...r,__kind:'ref',__cte:r.refaturado,__client:r.tomadorRefaturado,__date:r.dataRefaturado}));
    const subUnidentified=(state.substitutos||[]).filter(r=>{
      const cte=r.substituto||r.cte||r.documento; const m=getManual(cte); return !inferReasonFromText(r.motivoBaixa) && !m.reason;
    }).map(r=>({...r,__kind:'sub',__cte:r.substituto||r.cte||r.documento,__client:r.tomadorSubstituto||r.tomador,__date:r.dataSubstituto||r.data_baixa}));
    const rows=[...refRows,...subUnidentified].sort((a,b)=>Number(Boolean(inferReasonFromText(a.motivoBaixa)))-Number(Boolean(inferReasonFromText(b.motivoBaixa))));
    const tb=document.getElementById('tbodyCadastro'); if(!tb)return;
    tb.innerHTML=rows.length?rows.map(r=>{
      const cte=r.__cte, manual=getManual(cte), auto=inferReasonFromText(r.motivoBaixa), motivo=manual.reason||auto||'', detalhe=manual.detail||r.motivoBaixa||'';
      const motivos=Array.from(new Set([...state.reasons,...(motivo?[motivo]:[])]));
      const opts=['<option value="">Selecione</option>',...motivos.map(x=>`<option value="${esc(x)}" ${x===motivo?'selected':''}>${esc(x)}</option>`)].join('');
      const tag=auto?'<span class="tag good">Robô identificou</span>':'<span class="tag warn">Preencher manualmente</span>';
      return `<tr data-manual-row="${esc(cte)}"><td><strong>${esc(cte)}</strong><div style="margin-top:5px">${tag}${r.__kind==='sub'?' <span class="tag">Substituto</span>':''}</div></td><td>${esc(r.__client||'-')}</td><td>${displayDate(r.__date)}</td><td><input type="date" class="manual-input" data-cte="${esc(cte)}" data-field="requestDate" value="${esc(toInputDate(manual.requestDate||''))}"></td><td><select class="manual-input" data-cte="${esc(cte)}" data-field="reason">${opts}</select></td><td><input class="manual-input manual-detail-input" title="${esc(detalhe)}" data-cte="${esc(cte)}" data-field="detail" value="${esc(detalhe)}" placeholder="Motivo da Baixa / detalhamento"></td><td><select class="manual-input" data-cte="${esc(cte)}" data-field="audit"><option value="nao" ${manual.audit==='nao'||!manual.audit?'selected':''}>Não</option><option value="sim" ${manual.audit==='sim'?'selected':''}>Sim</option></select></td><td><button class="btn small danger btn-delete-record" data-cte="${esc(cte)}">Excluir</button></td></tr>`;
    }).join(''):`<tr><td colspan="7" class="center muted">Nenhum registro</td></tr>`;
    ensureBatchBar();
  };
  function ensureBatchBar(){
    const card=document.querySelector('#cadastro .card'); if(!card||card.querySelector('.manual-actions'))return;
    const bar=document.createElement('div');bar.className='manual-actions';bar.innerHTML='<button class="btn" id="btnSaveManualBatch">💾 Salvar alterações</button><span id="manualPending" class="muted">Nenhuma alteração pendente</span>';
    const wrap=card.querySelector('.table-wrap');card.insertBefore(bar,wrap);
  }
  document.addEventListener('input',e=>{if(e.target.matches('.manual-input')){e.target.classList.add('manual-dirty');const n=document.querySelectorAll('.manual-input.manual-dirty').length;const s=document.getElementById('manualPending');if(s)s.textContent=`${n} campo(s) alterado(s)`;}});
  document.addEventListener('change',e=>{if(e.target.matches('.manual-input'))e.target.dispatchEvent(new Event('input',{bubbles:true}));});
  document.addEventListener('click',async e=>{
    if(e.target.closest('#btnSaveManualBatch')){
      const dirty=[...document.querySelectorAll('.manual-input.manual-dirty')]; if(!dirty.length){alert('Nenhuma alteração pendente.');return;}
      const ctes=[...new Set(dirty.map(x=>x.dataset.cte))]; let fails=[];
      for(const cte of ctes){const payload={};document.querySelectorAll(`.manual-input[data-cte="${CSS.escape(cte)}"]`).forEach(f=>payload[f.dataset.field]=f.value);saveManual(cte,payload);const r=await saveManualToSupabase(cte,payload);if(!r.ok)fails.push(cte+' ('+(r.message||'erro não informado')+')');}
      renderAll(); alert(fails.length?`Alterações locais salvas. Falha na Supabase: ${fails.join(', ')}`:`${ctes.length} registro(s) salvo(s) com sucesso.`); return;
    }
    const del=e.target.closest('.btn-delete-record'); if(del){const cte=del.dataset.cte;if(!confirm(`Excluir o CT-e ${cte} da base de refaturamento? Esta ação não pode ser desfeita.`))return;
      if(state.supabase){const a=await state.supabase.from('refaturamento_importado').delete().eq('documento',cte);if(a.error){alert('Não foi possível excluir da Supabase: '+a.error.message);return;}await state.supabase.from('refaturamento_manual').delete().eq('cte',cte);}
      state.refaturados=(state.refaturados||[]).filter(r=>r.refaturado!==cte);state.substitutos=(state.substitutos||[]).filter(r=>(r.substituto||r.cte||r.documento)!==cte);delete state.manual[cte];writeStorage('painel_ref_manual_v30',state.manual);renderAll();alert(`CT-e ${cte} removido.`);return;
    }
  });

  function setupConfigHub(){
    const view=document.getElementById('config');if(!view||view.dataset.hubReady)return;view.dataset.hubReady='1';
    const panels=[...view.querySelectorAll(':scope > .grid, :scope > .card')];if(!panels.length)return;
    const hub=document.createElement('div');hub.className='config-hub';
    const names=['📥 Importação Refaturamento','📊 Produtividade','🗄️ Base do Refaturamento','🧠 Motivos e regras','⚙️ Configuração'];
    panels.forEach((p,i)=>{p.dataset.configPanel=i;p.classList.add('config-panel-hidden');const title=p.querySelector('h3')?.textContent?.trim()||names[i]||`Configuração ${i+1}`;const c=document.createElement('div');c.className='config-hub-card';c.innerHTML=`<strong>${names[i]||title}</strong><span>${title}</span>`;c.onclick=()=>openPanel(i,title);hub.appendChild(c);});
    view.insertBefore(hub,view.firstChild);
    function openPanel(i,title){hub.style.display='none';panels.forEach((p,j)=>p.classList.toggle('config-panel-hidden',j!==i));const p=panels[i];let h=p.querySelector('.config-section-head');if(!h){h=document.createElement('div');h.className='config-section-head';h.innerHTML=`<button class="btn secondary">← Configurações</button><strong>${esc(title)}</strong>`;h.querySelector('button').onclick=()=>{panels.forEach(x=>x.classList.add('config-panel-hidden'));hub.style.display='grid'};p.insertBefore(h,p.firstChild);}}
  }

  function setupChartModal(){
    if(document.getElementById('refChartModal'))return;const m=document.createElement('div');m.id='refChartModal';m.innerHTML='<div class="modal-card"><div class="modal-head"><h2 id="refChartTitle">Gráfico</h2><button class="btn secondary" id="refChartClose">✕ Fechar</button></div><div class="modal-grid"><div class="modal-chart"><canvas id="refChartBar"></canvas></div><div class="modal-chart"><canvas id="refChartLine"></canvas></div></div></div>';document.body.appendChild(m);let cb,cl;
    const close=()=>{m.classList.remove('open');cb?.destroy();cl?.destroy();cb=cl=null};m.querySelector('#refChartClose').onclick=close;m.onclick=e=>{if(e.target===m)close()};
    document.addEventListener('click',e=>{const canvas=e.target.closest('.chart-box canvas');if(!canvas)return;const src=state.charts[canvas.id];if(!src)return;const title=canvas.closest('.card')?.querySelector('h3')?.textContent||'Gráfico';document.getElementById('refChartTitle').textContent=title;const data=JSON.parse(JSON.stringify(src.data));const common={responsive:true,maintainAspectRatio:false,plugins:{legend:{display:true}}};cb=new Chart(document.getElementById('refChartBar'),{type:'bar',data:JSON.parse(JSON.stringify(data)),options:common});cl=new Chart(document.getElementById('refChartLine'),{type:'line',data:JSON.parse(JSON.stringify(data)),options:common});m.classList.add('open');});
  }
  const oldRenderAll=renderAll;renderAll=function(){oldRenderAll.apply(this,arguments);setupConfigHub();setupChartModal();document.querySelectorAll('.chart-box').forEach(b=>{if(!b.querySelector('.chart-expand-hint')){const h=document.createElement('div');h.className='chart-expand-hint';h.textContent='Clique para ampliar • Barras + Linha';b.appendChild(h);}})};
  setTimeout(()=>{setupConfigHub();setupChartModal();renderManualTable();},500);
})();


/* ===== v20260910b: pendentes, exclusao segura e config alinhado ===== */
(function(){
  let manualMode='ref'; // ref | sub | pending
  function isPending(r){
    const cte=r.__cte || r.refaturado || r.substituto || r.cte || r.documento;
    const m=getManual(cte); return !(m.reason || inferReasonFromText(r.motivoBaixa));
  }
  function allManualRows(){
    const refs=(state.refaturados||[]).map(r=>({...r,__kind:'ref',__cte:r.refaturado,__client:r.tomadorRefaturado,__date:r.dataRefaturado}));
    const subs=(state.substitutos||[]).map(r=>({...r,__kind:'sub',__cte:r.substituto||r.cte||r.documento,__client:r.tomadorSubstituto||r.tomador,__date:r.dataSubstituto||r.data_baixa}));
    const seen=new Set(); return [...refs,...subs].filter(r=>r.__cte && !seen.has(r.__cte) && seen.add(r.__cte));
  }
  renderManualTable=function(){
    let rows=allManualRows();
    if(manualMode==='pending') rows=rows.filter(isPending);
    else if(manualMode==='sub') rows=rows.filter(r=>r.__kind==='sub');
    else rows=rows.filter(r=>r.__kind==='ref');
    rows.sort((a,b)=>Number(!isPending(a))-Number(!isPending(b)));
    const tb=document.getElementById('tbodyCadastro'); if(!tb)return;
    tb.innerHTML=rows.length?rows.map(r=>{
      const cte=r.__cte, manual=getManual(cte), auto=inferReasonFromText(r.motivoBaixa), motivo=manual.reason||auto||'', detalhe=manual.detail||r.motivoBaixa||'';
      const motivos=Array.from(new Set([...state.reasons,...(motivo?[motivo]:[])]));
      const opts=['<option value="">Selecione</option>',...motivos.map(x=>`<option value="${esc(x)}" ${x===motivo?'selected':''}>${esc(x)}</option>`)].join('');
      const tag=manual.reason?'<span class="tag good">Manual</span>':(auto?'<span class="tag good">Robô identificou</span>':'<span class="tag warn">Pendente</span>');
      return `<tr data-manual-row="${esc(cte)}"><td><strong>${esc(cte)}</strong><div style="margin-top:5px">${tag}${r.__kind==='sub'?' <span class="tag">Substituto</span>':''}</div></td><td>${esc(r.__client||'-')}</td><td>${displayDate(r.__date)}</td><td><input type="date" class="manual-input" data-cte="${esc(cte)}" data-field="requestDate" value="${esc(toInputDate(manual.requestDate||''))}"></td><td><select class="manual-input" data-cte="${esc(cte)}" data-field="reason">${opts}</select></td><td><textarea class="manual-input manual-detail-input" title="${esc(detalhe)}" data-cte="${esc(cte)}" data-field="detail" placeholder="Motivo da Baixa / detalhamento">${esc(detalhe)}</textarea></td><td><select class="manual-input" data-cte="${esc(cte)}" data-field="audit"><option value="nao" ${manual.audit==='nao'||!manual.audit?'selected':''}>Não</option><option value="sim" ${manual.audit==='sim'?'selected':''}>Sim</option></select></td></tr>`;
    }).join(''):`<tr><td colspan="7" class="center muted">${manualMode==='pending'?'Nenhum caso pendente.':(manualMode==='sub'?'Nenhum substituto.':'Nenhum refaturado.')}</td></tr>`;
    ensurePendingBar(); updateManualCards();
  };
  function ensurePendingBar(){
    const card=document.querySelector('#cadastro .card'); if(!card)return;
    let bar=card.querySelector('.manual-actions');
    if(!bar){bar=document.createElement('div');bar.className='manual-actions';card.insertBefore(bar,card.querySelector('.table-wrap'));}
    if(!bar.querySelector('#btnSaveManualBatch')) bar.insertAdjacentHTML('afterbegin','<button class="btn" id="btnSaveManualBatch">💾 Salvar alterações</button>');
    if(!bar.querySelector('#refManualCard')) bar.insertAdjacentHTML('beforeend','<button type="button" class="manual-filter-card" id="refManualCard"><span>🧾 Refaturados</span><strong id="refManualCount">0</strong><small>Séries 80/81 e refaturados</small></button>');
    if(!bar.querySelector('#subManualCard')) bar.insertAdjacentHTML('beforeend','<button type="button" class="manual-filter-card" id="subManualCard"><span>🔁 Substitutos</span><strong id="subManualCount">0</strong><small>Todos os CT-es substitutos</small></button>');
    if(!bar.querySelector('#pendingCard')) bar.insertAdjacentHTML('beforeend','<button type="button" class="manual-filter-card pending-card" id="pendingCard"><span>⚠️ Pendentes</span><strong id="pendingCount">0</strong><small>Sem motivo identificado</small></button>');
    if(!bar.querySelector('#manualPending')) bar.insertAdjacentHTML('beforeend','<span id="manualPending" class="muted">Nenhuma alteração pendente</span>');
  }
  function updateManualCards(){
    const rows=allManualRows();
    const counts={ref:rows.filter(r=>r.__kind==='ref').length,sub:rows.filter(r=>r.__kind==='sub').length,pending:rows.filter(isPending).length};
    const a=document.getElementById('refManualCount'); if(a)a.textContent=counts.ref;
    const b=document.getElementById('subManualCount'); if(b)b.textContent=counts.sub;
    const c=document.getElementById('pendingCount'); if(c)c.textContent=counts.pending;
    document.getElementById('refManualCard')?.classList.toggle('active',manualMode==='ref');
    document.getElementById('subManualCard')?.classList.toggle('active',manualMode==='sub');
    document.getElementById('pendingCard')?.classList.toggle('active',manualMode==='pending');
    const h=document.querySelector('#cadastro h3');
    if(h) h.textContent=manualMode==='sub'?'Cadastro manual — Substitutos':(manualMode==='pending'?'Casos pendentes de classificação':'Cadastro manual — Refaturados');
  }
  document.addEventListener('click',e=>{
    if(e.target.closest('#refManualCard')){manualMode='ref';renderManualTable();return;}
    if(e.target.closest('#subManualCard')){manualMode='sub';renderManualTable();return;}
    if(e.target.closest('#pendingCard')){manualMode='pending';renderManualTable();return;}
  });

  function addSafeDeleteConfig(){
    const hub=document.querySelector('#config .config-hub'); if(!hub||hub.querySelector('[data-safe-delete]'))return;
    const card=document.createElement('div');card.className='config-hub-card';card.dataset.safeDelete='1';card.innerHTML='<strong>🗑️ Remover CT-e da base</strong><span>Localizar, conferir e somente então excluir um documento.</span>';hub.appendChild(card);
    const panel=document.createElement('div');panel.className='safe-delete-panel config-panel-hidden';panel.innerHTML=`<div class="config-section-head"><button class="btn secondary" id="safeDeleteBack">← Configurações</button><strong>Remover CT-e da base</strong></div><div class="card"><h3>Localizar documento</h3><div class="sub">A exclusão só é liberada depois da conferência dos dados.</div><div class="safe-delete-search"><input id="safeDeleteCte" placeholder="Digite o CT-e, ex.: 1-81-37"><button class="btn secondary" id="safeDeleteFind">Localizar</button></div><div id="safeDeleteResult" style="margin-top:14px"></div></div>`;
    document.getElementById('config').appendChild(panel);
    card.onclick=()=>{hub.style.display='none';document.querySelectorAll('#config [data-config-panel]').forEach(x=>x.classList.add('config-panel-hidden'));panel.classList.remove('config-panel-hidden')};
    panel.querySelector('#safeDeleteBack').onclick=()=>{panel.classList.add('config-panel-hidden');hub.style.display='grid'};
    const normCte=v=>String(v||'').toUpperCase().replace(/[^A-Z0-9]/g,'');
    async function localizarDocumentoSeguro(){
      const input=panel.querySelector('#safeDeleteCte');
      const q=String(input.value||'').trim();
      const qn=normCte(q);
      const out=panel.querySelector('#safeDeleteResult');
      out.innerHTML='<div class="box-info">Localizando documento...</div>';
      if(!qn){out.innerHTML='<div class="box-danger">Informe o número do CT-e.</div>';return;}
      // 1) Prioriza o que já está carregado no painel (instantâneo, sem depender de rede).
      let r=allManualRows().find(x=>normCte(x.__cte)===qn);
      if(!r){
        const domRow=[...document.querySelectorAll('#tbodyCadastro tr[data-manual-row]')].find(tr=>normCte(tr.dataset.manualRow)===qn);
        if(domRow){
          const cteReal=domRow.dataset.manualRow;
          r=allManualRows().find(x=>String(x.__cte)===String(cteReal)) || {__cte:cteReal,__kind:'ref',__client:domRow.children?.[1]?.textContent?.trim()||'-',__date:''};
        }
      }
      // 2) Se não estiver no mês carregado, tenta consulta EXATA na Supabase.
      // Evita varrer a tabela inteira, que podia ficar indefinidamente em "Localizando...".
      if(!r && state.supabase){
        try{
          const variantes=Array.from(new Set([q, q.replace(/\s+/g,''), q.replace(/[–—]/g,'-')]));
          for(const termo of variantes){
            const req=state.supabase.from('refaturamento_importado').select('*').eq('documento',termo).limit(10);
            const timeout=new Promise(resolve=>setTimeout(()=>resolve({__timeout:true}),7000));
            const res=await Promise.race([req,timeout]);
            if(res?.__timeout){ out.innerHTML='<div class="box-danger">A consulta à base demorou mais que o esperado. Tente novamente ou carregue o mês do documento.</div>'; return; }
            if(!res?.error && Array.isArray(res?.data) && res.data.length){
              const raw=res.data[0];
              const tipo=String(raw.tipo||'').toLowerCase();
              r={...raw,__kind:tipo.includes('sub')?'sub':'ref',__cte:raw.documento,__client:raw.cliente||raw.tomador||raw.pagador||raw.tomador_refaturado||raw.tomador_substituto||'-',__date:raw.data_baixa||raw.data||raw.data_refaturado||raw.data_substituto};
              break;
            }
          }
        }catch(err){console.error('Erro ao localizar CT-e na Supabase:',err);}
      }
      if(!r){out.innerHTML='<div class="box-danger">Documento não encontrado. Confira o número do CT-e ou carregue/sincronize a base.</div>';return;}
      const val=Number(r.freteRefaturado||r.freteSubstituto||r.valor_refaturado||r.valor_substituto||r.valor||r.debit||0);
      out.innerHTML=`<div class="delete-preview"><div><b>CT-e</b><strong>${esc(r.__cte)}</strong></div><div><b>Cliente</b><strong>${esc(r.__client||'-')}</strong></div><div><b>Data</b><strong>${esc(displayDate(r.__date)||'-')}</strong></div><div><b>Tipo</b><strong>${r.__kind==='sub'?'Substituto':'Refaturado'}</strong></div><div><b>Valor</b><strong>R$ ${fmtMoney(val)}</strong></div></div><button class="btn danger" id="safeDeleteConfirm" data-cte="${esc(r.__cte)}">Excluir definitivamente este CT-e</button>`;
    }
    panel.querySelector('#safeDeleteFind').onclick=localizarDocumentoSeguro;
    panel.querySelector('#safeDeleteCte').addEventListener('keydown',e=>{if(e.key==='Enter'){e.preventDefault();localizarDocumentoSeguro();}});
    panel.addEventListener('click',async e=>{const b=e.target.closest('#safeDeleteConfirm');if(!b)return;const cte=b.dataset.cte;if(!confirm(`CONFIRMAR exclusão definitiva do CT-e ${cte}?`))return;if(!confirm(`Última confirmação: remover ${cte} da base?`))return;
      if(state.supabase){const a=await state.supabase.from('refaturamento_importado').delete().eq('documento',cte);if(a.error){alert('Não foi possível excluir: '+a.error.message);return;}await state.supabase.from('refaturamento_manual').delete().eq('cte',cte);}
      state.refaturados=(state.refaturados||[]).filter(r=>r.refaturado!==cte);state.substitutos=(state.substitutos||[]).filter(r=>(r.substituto||r.cte||r.documento)!==cte);delete state.manual[cte];writeStorage('painel_ref_manual_v30',state.manual);panel.querySelector('#safeDeleteResult').innerHTML='<div class="box-info">CT-e removido com sucesso.</div>';renderAll();
    });
  }
  document.addEventListener('DOMContentLoaded',()=>setTimeout(()=>{ensurePendingBar();updateManualCards();addSafeDeleteConfig();},400));
  document.addEventListener('click',e=>{if(e.target.closest('[data-view="config"]'))setTimeout(addSafeDeleteConfig,100);});
})();


/* ===== v20260911b: feedback visível de sincronização no card Importar Refaturamento ===== */
(function(){
  function setupRefSyncFeedback(){
    const quickStatus=document.getElementById('refSyncQuickStatus');
    const syncStatus=document.getElementById('syncStatus');
    const syncQuick=document.getElementById('btnSyncRefPanel');
    const replaceQuick=document.getElementById('btnReplaceRefPanel');
    if(!quickStatus || quickStatus.dataset.feedbackBound==='1') return;
    quickStatus.dataset.feedbackBound='1';
    const setWorking=(msg,btn)=>{
      quickStatus.style.display='block';
      quickStatus.textContent=msg;
      quickStatus.className='box-info';
      if(btn){ btn.disabled=true; btn.dataset.oldText=btn.textContent; btn.textContent=msg.includes('Substituindo')?'Substituindo...':'Sincronizando...'; }
    };
    const releaseButtons=()=>{
      [syncQuick,replaceQuick].forEach(b=>{ if(!b)return; b.disabled=false; if(b.dataset.oldText){ b.textContent=b.dataset.oldText; delete b.dataset.oldText; } });
    };
    if(syncQuick) syncQuick.addEventListener('click',()=>setWorking('Sincronizando dados do mês...',syncQuick),true);
    if(replaceQuick) replaceQuick.addEventListener('click',()=>setWorking('Substituindo dados do mês...',replaceQuick),true);
    if(syncStatus){
      const mirror=()=>{
        const txt=(syncStatus.textContent||'').trim();
        if(!txt) return;
        quickStatus.style.display='block';
        quickStatus.textContent=txt;
        quickStatus.className=/erro|bloqueada/i.test(txt)?'box-danger':'box-info';
        if(/conclu[ií]da|erro|bloqueada|carregado/i.test(txt)) releaseButtons();
      };
      new MutationObserver(mirror).observe(syncStatus,{childList:true,subtree:true,characterData:true});
      mirror();
    }
  }
  document.addEventListener('DOMContentLoaded',()=>setTimeout(setupRefSyncFeedback,300));
  document.addEventListener('click',e=>{
    if(e.target.closest('[data-view="config"]') || e.target.closest('.config-hub-card')) setTimeout(setupRefSyncFeedback,120);
  });
})();

/* ===== v20260911: nomes intuitivos e atalhos de sincronização no Importar Refaturamento ===== */
(function(){
  function bindRefImportSyncActions(){
    const syncQuick=document.getElementById('btnSyncRefPanel');
    const replaceQuick=document.getElementById('btnReplaceRefPanel');
    const syncMain=document.getElementById('btnSyncSupabase');
    const replaceMain=document.getElementById('btnReimportarMesSeguro');
    if(syncMain) syncMain.textContent='Sincronizar dados do mês';
    if(replaceMain) replaceMain.textContent='Substituir dados do mês';
    if(syncQuick && !syncQuick.dataset.bound){
      syncQuick.dataset.bound='1';
      syncQuick.addEventListener('click',()=>syncMain?.click());
    }
    if(replaceQuick && !replaceQuick.dataset.bound){
      replaceQuick.dataset.bound='1';
      replaceQuick.addEventListener('click',()=>replaceMain?.click());
    }
  }
  document.addEventListener('DOMContentLoaded',()=>setTimeout(bindRefImportSyncActions,250));
  document.addEventListener('click',e=>{
    if(e.target.closest('[data-view="config"]') || e.target.closest('.config-hub-card')) setTimeout(bindRefImportSyncActions,100);
  });
})();

/* ===== PRODUTIVIDADE AUTOMATICA PELO RELATORIO DO SISTEMA ===== */
(function(){
  const STORAGE_KEY='refaturamento_prod_usuarios_monitorados_v1';
  const DEFAULT_USERS=['ADEMIR.FERNANDES','ADENILSON.FILHO','ANGELICA.LUCCA','ANGELITA.SANTOS','CAROLINA.PASQUALI','ELISANGELA.VIEIRA','GEOVANA.SILVA','Integracao.XML','JHONATAN.GHIZZI','JONATAN.BALESTRIN','JOSETE.GABRIEL','KARLLIN','KAROLINE.ROMANINI','LEIA.MATTOS','MATHEUS.DEVISE','MULTISOFT.SERVICE','RAFAELA.MARTINI','SILVANA.WIEDENHOFT','TIAGO.CARNIEL','EMERSON.VIEIRA'].map(nome=>({nome,ativo:true,aliases:[]}));
  const norm=v=>String(v||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').trim().toUpperCase().replace(/\s+/g,'');
  function loadUsers(){try{const x=JSON.parse(localStorage.getItem(STORAGE_KEY)||'null');if(Array.isArray(x)&&x.length)return x}catch(e){} return JSON.parse(JSON.stringify(DEFAULT_USERS))}
  const saveUsers=x=>localStorage.setItem(STORAGE_KEY,JSON.stringify(x));
  const aliasesOf=u=>[u.nome].concat(Array.isArray(u.aliases)?u.aliases:[]).map(norm).filter(Boolean);
  const findMonitored=(raw,list)=>{
    const k=norm(raw);
    if(!k)return null;
    const exact=list.find(u=>u.ativo&&aliasesOf(u).includes(k));
    if(exact)return exact;
    // O relatório Crystal pode trazer somente o primeiro nome ou nome com espaços.
    // Aceita primeiro nome apenas quando há um único usuário monitorado correspondente.
    const first=k.split(/[.\\s_-]/)[0];
    const candidates=list.filter(u=>u.ativo&&aliasesOf(u).some(a=>a===first||a.startsWith(first+'.')||a.startsWith(first+' ')));
    return first.length>=4&&candidates.length===1?candidates[0]:null;
  };
  function renderUsers(){
    const box=document.getElementById('prodUsersConfigList');if(!box)return;const list=loadUsers();
    box.innerHTML=list.map((u,i)=>`<div style="display:grid;grid-template-columns:auto 1.2fr 1.5fr auto;gap:8px;align-items:center;padding:7px 0;border-bottom:1px solid rgba(255,255,255,.07)"><input type="checkbox" data-pu-active="${i}" ${u.ativo?'checked':''}><input data-pu-name="${i}" value="${String(u.nome||'').replace(/"/g,'&quot;')}" style="width:100%"><input data-pu-alias="${i}" value="${(u.aliases||[]).join(', ')}" placeholder="aliases" style="width:100%"><button class="btn secondary" data-pu-remove="${i}" type="button" style="padding:6px 9px">Remover</button></div>`).join('');
    const persist=()=>{const cur=loadUsers();box.querySelectorAll('[data-pu-name]').forEach(el=>{if(cur[+el.dataset.puName])cur[+el.dataset.puName].nome=el.value.trim()});box.querySelectorAll('[data-pu-alias]').forEach(el=>{if(cur[+el.dataset.puAlias])cur[+el.dataset.puAlias].aliases=el.value.split(',').map(x=>x.trim()).filter(Boolean)});box.querySelectorAll('[data-pu-active]').forEach(el=>{if(cur[+el.dataset.puActive])cur[+el.dataset.puActive].ativo=!!el.checked});saveUsers(cur)};
    box.querySelectorAll('input').forEach(el=>el.addEventListener('change',persist));box.querySelectorAll('[data-pu-remove]').forEach(btn=>btn.addEventListener('click',()=>{const cur=loadUsers();cur.splice(+btn.dataset.puRemove,1);saveUsers(cur);renderUsers()}));
  }
  function parseSystemReport(workbook){
    const ws=workbook.Sheets[workbook.SheetNames[0]],rows=XLSX.utils.sheet_to_json(ws,{header:1,raw:true,defval:''}),users=loadUsers(),acc=new Map();
    let header=null, startedDaily=false, dailyBlocks=0;
    const types={'CTRC':'ctrc','MANIFESTO':'manifesto','OST':'ost','NF. FAT':'nf.fat','NF.FAT':'nf.fat'};
    const ensure=u=>{const k=norm(u.nome);if(!acc.has(k))acc.set(k,{usuario:String(u.nome).trim().toLowerCase(),ctrc:0,manifesto:0,ost:0,'nf.fat':0});return acc.get(k)};
    users.filter(u=>u.ativo).forEach(ensure);
    const isDateCell=v=>{if(v instanceof Date&&!isNaN(v))return true;const x=String(v||'').trim();return /^\d{1,2}\/\d{1,2}\/\d{4}$/.test(x)};
    for(const row0 of rows){
      const row=Array.isArray(row0)?row0:[], first=String(row[0]||'').trim();
      if(norm(first)==='RESUMOGERAL') break;
      // O relatório traz um quadro acumulado antes dos blocos diários. Ele NÃO pode
      // ser somado novamente, senão duplica parte da produtividade (ex.: Balestrin 10+152=162).
      if(row.some(isDateCell)){startedDaily=true;header=null;dailyBlocks++;continue}
      if(!startedDaily) continue;
      let matches=0;row.forEach(v=>{if(findMonitored(v,users))matches++});
      if(matches>0&&!types[first.toUpperCase()]){header=row.map(v=>String(v||'').trim());continue}
      const tipo=types[first.toUpperCase()];if(!tipo||!header)continue;
      for(let c=0;c<header.length&&c<row.length;c++){
        const mon=findMonitored(header[c],users);if(!mon)continue;
        const q=Number(row[c]);if(Number.isFinite(q)&&q>0)ensure(mon)[tipo]+=q;
      }
    }
    const out=[];acc.forEach(r=>['ctrc','manifesto','ost','nf.fat'].forEach(tipo=>{const q=Number(r[tipo]||0);if(q>0)out.push({usuario:r.usuario,tipo,quantidade:q})}));
    return{out,acc,dailyBlocks};
  }
  function preview(parsed,fileName){const msg=document.getElementById('systemReportMsg');if(!msg)return;const rows=Array.from(parsed.acc.values()).filter(r=>r.ctrc||r.manifesto||r.ost||r['nf.fat']),total=rows.reduce((s,r)=>s+r.ctrc+r.ost,0);msg.innerHTML=`<b>${fileName}</b> lido com sucesso.<br>Blocos diários lidos: <b>${parsed.dailyBlocks||0}</b> · Usuários monitorados encontrados: <b>${rows.length}</b> · Base Performance (CTRC + OST): <b>${total}</b><div style="overflow:auto;max-height:260px;margin-top:10px"><table style="width:100%;font-size:12px"><thead><tr><th>Usuário</th><th>CTRC</th><th>Manifesto</th><th>OST</th><th>NF.FAT</th><th>Perf.</th></tr></thead><tbody>${rows.map(r=>`<tr><td>${r.usuario}</td><td>${r.ctrc}</td><td>${r.manifesto}</td><td>${r.ost}</td><td>${r['nf.fat']}</td><td><b>${r.ctrc+r.ost}</b></td></tr>`).join('')}</tbody></table></div><div class="sub" style="margin-top:8px">Confira a prévia e depois <b>sincronize</b> ou <b>substitua</b> a produtividade do mês.</div>`}
  function bind(){renderUsers();document.getElementById('btnProdUsersAdd')?.addEventListener('click',()=>{const nome=prompt('Usuário como aparece no relatório (ex.: NOME.SOBRENOME):');if(!nome)return;const list=loadUsers();list.push({nome:nome.trim(),ativo:true,aliases:[]});saveUsers(list);renderUsers()});document.getElementById('btnProdUsersReset')?.addEventListener('click',()=>{if(confirm('Restaurar a lista inicial?')){saveUsers(JSON.parse(JSON.stringify(DEFAULT_USERS)));renderUsers()}});document.getElementById('systemReportUpload')?.addEventListener('change',function(e){const file=e.target.files&&e.target.files[0];if(!file)return;const reader=new FileReader();reader.onload=function(evt){try{const wb=XLSX.read(evt.target.result,{type:'array',cellDates:true}),parsed=parseSystemReport(wb);state.prodRows=parsed.out;state.live.prodRows=JSON.parse(JSON.stringify(state.prodRows));state.__ultimoExcelProdutividade=JSON.parse(JSON.stringify(state.prodRows));state.__ultimoExcelProdutividadeEm=new Date().toISOString();preview(parsed,file.name);const old=document.getElementById('prodImportMsg');if(old)old.textContent=`Produtividade gerada pelo relatório. Registros: ${state.prodRows.length}`;renderAll()}catch(err){console.error(err);const m=document.getElementById('systemReportMsg');if(m)m.textContent='Erro ao ler o relatório: '+err.message}};reader.readAsArrayBuffer(file)})}
  window.addEventListener('DOMContentLoaded',()=>setTimeout(bind,0));window.__parseSystemReportProd=parseSystemReport;
})();

/* Importação isolada: impede handlers legados de executar substituição conjunta. */
(function(){
  const protectedIds=['btnSyncProdMonth','btnReplaceProdMonth','btnReimportarMesSeguro'];
  document.addEventListener('click',function(e){
    const btn=e.target.closest?.('button');
    if(!btn||!protectedIds.includes(btn.id))return;
    if(btn.id==='btnReimportarMesSeguro'){
      e.preventDefault();e.stopImmediatePropagation();
      alert('Reimportação conjunta desativada. Use a substituição individual de cada módulo.');
      return;
    }
    // Os handlers próprios da produtividade são executados diretamente abaixo,
    // evitando que listeners antigos façam alterações no refaturamento.
    if(typeof window.__prodIsolatedActions?.[btn.id]==='function'){
      e.preventDefault();e.stopImmediatePropagation();
      window.__prodIsolatedActions[btn.id]();
    }
  },true);
})();
/* ===== PRODUTIVIDADE V4: sincronizacao mensal independente ===== */
(function(){
  function status(msg, err){ const el=document.getElementById('prodSyncStatus'); if(el){el.style.display='block';el.textContent=msg;el.style.borderColor=err?'#ef4444':'';} }
  function mesAno(){ return {mes:String(document.getElementById('prodMonth')?.value||'').padStart(2,'0'),ano:String(document.getElementById('prodYear')?.value||'').trim()}; }
  function rows(){
    const {mes,ano}=mesAno();
    const imported=state.__ultimoExcelProdutividade;
    if(!Array.isArray(imported)||!imported.length||!state.__ultimoExcelProdutividadeEm) return [];
    const before=state.prodRows;
    try{
      state.prodRows=JSON.parse(JSON.stringify(imported));
      return (buildProdRowsForSync(mes,ano)||[]).map(r=>({...r,mes,ano}));
    }finally{state.prodRows=before;}
  }
  async function markMonth(mes,ano){
    const prev=await state.supabase.from('meses_importados').select('tem_refaturamento,tem_produtividade').eq('mes',mes).eq('ano',ano).maybeSingle();
    if(prev.error) throw prev.error;
    // Nunca desligar o indicador de refaturamento por ausência de metadados.
    let temRef = prev.data?.tem_refaturamento;
    if(temRef == null){
      const check = await state.supabase.from('refaturamento_importado').select('id',{count:'exact',head:true}).eq('mes',mes).eq('ano',ano);
      if(check.error) throw check.error;
      temRef = (check.count || 0) > 0;
    }
    const payload={mes,ano,tem_refaturamento:!!temRef,tem_produtividade:true};
    const r=await state.supabase.from('meses_importados').upsert(payload,{onConflict:'mes,ano'}); if(r.error) throw r.error;
  }
  async function sync(){
    try{
      if(!state?.supabase) return alert('Supabase não conectada.');
      const {mes,ano}=mesAno(), local=rows(); if(!local.length) return alert('Importe o relatório do sistema antes de sincronizar.');
      status('Comparando produtividade com a base...');
      const q=await state.supabase.from('produtividade_usuarios').select('*').eq('mes',mes).eq('ano',ano); if(q.error) throw q.error;
      const remote=new Map((q.data||[]).map(r=>[String(r.operador||'').trim().toLowerCase(),r]));
      const changed=local.filter(r=>{const p=remote.get(String(r.operador||'').trim().toLowerCase());return !p||Number(p.ctrc||0)!==Number(r.ctrc||0)||Number(p.manifesto||0)!==Number(r.manifesto||0)||Number(p.ost||0)!==Number(r.ost||0)||Number(p.nf_fat||0)!==Number(r.nf_fat||0)});
      for(const r of changed){ const d=await state.supabase.from('produtividade_usuarios').delete().eq('mes',mes).eq('ano',ano).eq('operador',r.operador); if(d.error) throw d.error; }
      if(changed.length){const ins=await state.supabase.from('produtividade_usuarios').insert(changed);if(ins.error)throw ins.error;}
      await markMonth(mes,ano); status(`Produtividade ${mes}/${ano} sincronizada. ${changed.length} usuário(s) atualizado(s); ${local.length} no relatório.`); alert('Produtividade do mês sincronizada na base.');
    }catch(e){console.error(e);status('Erro ao sincronizar: '+(e.message||e),true);}
  }
  async function replace(){
    try{
      if(!state?.supabase) return alert('Supabase não conectada.');
      const {mes,ano}=mesAno(), local=rows();
      if(!/^\d{4}$/.test(ano) || !/^(0[1-9]|1[0-2])$/.test(mes)) return alert('Selecione uma competência válida.');
      if(!local.length) return alert('Importe o relatório do sistema antes de substituir.');
      const importedAt = state.__ultimoExcelProdutividadeEm;
      if(!importedAt || !(state.__ultimoExcelProdutividade || []).length){
        return alert('Importe novamente o relatório de produtividade antes de substituir. Isso evita usar dados de outro mês.');
      }
      const expected = new Map((state.__ultimoExcelProdutividade || []).filter(x=>['ctrc','ost'].includes(normalizeDocType(x.tipo))).map(x=>[String(x.usuario||'').trim().toLowerCase(),true]));
      if(!expected.size) return alert('O relatório importado não contém CTRC/OST. Substituição bloqueada.');
      const remoteResult=await state.supabase.from('produtividade_usuarios').select('operador').eq('mes',mes).eq('ano',ano);
      if(remoteResult.error) throw remoteResult.error;
      const remote=remoteResult.data || [];
      const nextNames=new Set(local.map(r=>String(r.operador||'').trim().toLowerCase()));
      if(nextNames.size!==local.length) return alert('O relatório contém operadores duplicados ou inválidos. Substituição bloqueada.');
      if(!confirm(`Substituir SOMENTE a produtividade de ${mes}/${ano}? Serão gravados ${local.length} operadores. Refaturamento não será alterado.`))return;
      status('Gravando produtividade com segurança...');
      // Primeiro grava os dados novos. Se falhar, mantém os registros anteriores.
      const up=await state.supabase.from('produtividade_usuarios').upsert(local,{onConflict:'mes,ano,operador'});
      if(up.error) throw up.error;
      // Remove apenas operadores ausentes do relatório, depois de confirmar o upsert.
      const obsolete=remote.filter(r=>!nextNames.has(String(r.operador||'').trim().toLowerCase()));
      for(const row of obsolete){
        const d=await state.supabase.from('produtividade_usuarios').delete().eq('mes',mes).eq('ano',ano).eq('operador',row.operador);
        if(d.error) throw d.error;
      }
      await markMonth(mes,ano);
      if(state.annualProd) delete state.annualProd[`${ano}-${mes}`];
      if(typeof annualMonthsLoadedOnce!=='undefined') annualMonthsLoadedOnce=false;
      status(`Produtividade ${mes}/${ano} substituída: ${local.length} operador(es). Refaturamento preservado.`);
      alert('Produtividade substituída com sucesso. Refaturamento preservado.');
    }catch(e){console.error(e);status('Erro ao substituir: '+(e.message||e),true);}
  }
  window.__prodIsolatedActions={btnSyncProdMonth:sync,btnReplaceProdMonth:replace};
})();


/* Análise de Usuários: visão anual isolada, leitura paginada sem alterar bases. */
(function(){
  let mode='monthly', seq=0;
  const el=id=>document.getElementById(id);
  const fmt=v=>Number(v||0).toLocaleString('pt-BR',{minimumFractionDigits:2,maximumFractionDigits:2});
  function show(which){
    mode=which;
    el('userAnalysisMonthlyPanel').style.display=which==='monthly'?'':'none';
    el('userAnalysisAnnualPanel').style.display=which==='annual'?'':'none';
    el('userAnalysisMonthly').classList.toggle('active',which==='monthly');
    el('userAnalysisAnnual').classList.toggle('active',which==='annual');
    if(which==='annual')load();
    else renderUsuariosView();
  }
  async function load(){
    const run=++seq, year=String(el('userAnalysisYear').value).trim(), status=el('userAnalysisStatus');
    if(!/^\d{4}$/.test(year)){status.textContent='Informe um ano válido.';return;}
    if(!ensureSupabaseConnected()){status.textContent='Supabase indisponível.';return;}
    status.textContent='Carregando registros do ano '+year+'...';
    try{
      const all=[];
      for(let from=0;from<1000000;from+=500){
        const r=await state.supabase.from('refaturamento_importado').select('ano,mes,tipo,operador,setor,debito,frete_substituto,documento').eq('ano',year).order('id',{ascending:true}).range(from,from+499);
        if(r.error)throw r.error;
        all.push(...(r.data||[]));
        if((r.data||[]).length<500)break;
      }
      if(run!==seq)return;
      const map=new Map(), seen=new Set();
      for(const r of all){
        const user=String(r.operador||'').trim().toLowerCase();
        if(!user)continue;
        const type=String(r.tipo||'').trim().toLowerCase();
        if(type!=='setor'&&type!=='substituto')continue;
        if(type==='setor'&&!String(r.setor||'').toLowerCase().includes('faturamento'))continue;
        const dedup=[r.ano,r.mes,type,r.documento,user,r.setor].join('|');
        if(seen.has(dedup))continue;
        seen.add(dedup);
        // Registros com dois operadores são compartilhados 50/50, sem criar
        // um nome artificial concatenado no ranking.
        const owners=[...new Set(user.split(/[,;]+/).map(x=>x.trim()).filter(Boolean))];
        const fraction=1/owners.length;
        for(const owner of owners){
          if(!map.has(owner))map.set(owner,{user:owner,qtdRef:0,qtdSub:0,ref:0,sub:0});
          const x=map.get(owner);
          if(type==='setor'){x.qtdRef+=fraction;x.ref+=Number(r.debito||0)*fraction;}
          else{x.qtdSub+=fraction;x.sub+=Number(r.frete_substituto||0)*fraction;}
        }
      }
      // Aplica a mesma trava de usuário usada nas telas de performance.
      // A filtragem ocorre antes dos gráficos e da tabela.
      const sessao=__getPerfilRefFinal();
      const restrito=sessao.perfil!=='admin';
      const permitido=prodNorm(sessao.usuarioRef||'');
      const visiveis=[...map.values()].filter(x=>!restrito||(permitido&&prodNorm(x.user)===permitido));
      const rows=visiveis.map(x=>({...x,qty:x.qtdRef+x.qtdSub,total:x.ref+x.sub})).sort((a,b)=>b.total-a.total);
      const byQty=[...rows].sort((a,b)=>b.qty-a.qty);
      makeBarChart('chartUserAnnualQty',byQty.map(x=>x.user),byQty.map(x=>x.qty),true,'Quantidade');
      makeBarChart('chartUserAnnualValue',rows.map(x=>x.user),rows.map(x=>x.total),true,'Valor');
      el('tbodyUserAnnual').innerHTML=rows.length?rows.map(x=>'<tr><td>'+esc(x.user)+'</td><td>'+x.qtdRef.toLocaleString('pt-BR',{maximumFractionDigits:1})+'</td><td>'+x.qtdSub.toLocaleString('pt-BR',{maximumFractionDigits:1})+'</td><td>'+x.qty.toLocaleString('pt-BR',{maximumFractionDigits:1})+'</td><td>'+fmt(x.ref)+'</td><td>'+fmt(x.sub)+'</td><td>'+fmt(x.total)+'</td></tr>').join(''):'<tr><td colspan="7">Sem registros para o ano selecionado.</td></tr>';
      status.textContent=restrito?'Exibindo somente os registros de '+(sessao.usuarioRef||'seu usuário')+' em '+year+'.':all.length+' registros consultados em '+year+'.';
    }catch(e){console.error(e);status.textContent='Erro ao consultar: '+(e.message||e);}
  }
  document.addEventListener('DOMContentLoaded',()=>{
    el('userAnalysisMonthly')?.addEventListener('click',()=>show('monthly'));
    el('userAnalysisAnnual')?.addEventListener('click',()=>show('annual'));
    el('userAnalysisReload')?.addEventListener('click',load);
    const yr=el('userAnalysisYear');if(yr)yr.value=String(new Date().getFullYear());
  });
})();

/* Clientes: abas Mensal/Anual, consulta paginada somente leitura. */
(function(){
 const el=id=>document.getElementById(id);let serial=0;
 // Reduzidos compartilhados (CLIENTE/COMERCIAL) contam uma ocorrência para CLIENTE.
 const attributedToClient=value=>String(value||'').toUpperCase().split(/[\\/;,|+]+/).some(part=>part.trim()==='CLIENTE');
 function show(annual){
   el('clientMonthlyPanel').style.display=annual?'none':'';
   el('clientAnnualPanel').style.display=annual?'':'none';
   el('clientMonthly').classList.toggle('active',!annual);
   el('clientAnnual').classList.toggle('active',annual);
   if(annual)load();else renderClientesView();
 }
 async function load(){
   const current=++serial,year=String(el('clientAnnualYear').value||'').trim(),status=el('clientAnnualStatus');
   if(!/^[0-9]{4}$/.test(year)){status.textContent='Ano inválido';return;}
   if(!ensureSupabaseConnected()){status.textContent='Supabase indisponível';return;}
   status.textContent='Consultando '+year+'...';
   try{
     const session=__getPerfilRefFinal(),restricted=session.perfil!=='admin',allowed=prodNorm(session.usuarioRef||'');
     if(restricted&&!allowed)throw Error('Usuário da sessão não identificado');
     const all=[];
     for(let offset=0;offset<1000000;offset+=500){
       let query=state.supabase.from('refaturamento_importado').select('id,ano,mes,tipo,setor,operador,cliente,debito,motivo_baixa,frete_refaturado').eq('ano',year).eq('tipo','setor').order('id',{ascending:true}).range(offset,offset+499);
       if(restricted)query=query.eq('operador',session.usuarioRef);
       const result=await query;
       if(result.error)throw result.error;
       all.push(...(result.data||[]));
       if((result.data||[]).length<500)break;
     }
     if(current!==serial)return;
     const map=new Map();
     for(const r of all){
       if(!attributedToClient(r.setor))continue;
       const rawClient=String(r.cliente||'SEM CLIENTE').trim().replace(/^[-\\s]+/,'')||'SEM CLIENTE';
       // Usa a mesma normalização de clientes já aplicada no painel mensal.
       const client=clientGroup(rawClient);
       const key=client.toLocaleUpperCase('pt-BR');
       if(!map.has(key))map.set(key,{client,qty:0,value:0,reasons:{}});
       const item=map.get(key);item.qty++;
       item.value+=Number(r.debito||0);
       // A coluna motivo_baixa pode estar vazia nos registros históricos.
       // Não inventar motivo: manter indicação explícita até recuperar a origem.
       const reason=String(r.motivo_baixa||'').trim();
       if(reason){
         const normalized=canonicalRefReason(inferReasonFromText(reason)||reason);
         item.reasons[normalized]=(item.reasons[normalized]||0)+1;
       }
     }
     const rows=[...map.values()].map(x=>({...x,reason:Object.entries(x.reasons).sort((a,b)=>b[1]-a[1])[0]?.[0]||'Sem motivo registrado na base'})).sort((a,b)=>b.value-a.value);
     const qty=[...rows].sort((a,b)=>b.qty-a.qty).slice(0,12),val=rows.slice(0,12);
     // Quantidade será recalculada a partir dos mesmos documentos usados nos motivos.
     makeBarChart('chartClientAnnualValue',val.map(x=>x.client),val.map(x=>x.value),true,'Valor');
     // Motivos são cadastrados pelo CT-e em refaturamento_manual; linhas SETOR não
     // têm esse identificador. Recupera CT-es do mesmo ano e cruza por documento.
     const manualRows=[];
     for(let offset=0;offset<100000;offset+=500){
       const resp=await state.supabase.from('refaturamento_manual').select('documento,motivo').order('id',{ascending:true}).range(offset,offset+499);
       if(resp.error)throw resp.error;
       manualRows.push(...(resp.data||[]));
       if((resp.data||[]).length<500)break;
     }
     const manualMap=new Map();
     const docKey=value=>String(value||'').replace(/[^0-9]/g,'');
     for(const m of manualRows){
       const key=docKey(m.documento),reason=String(m.motivo||'').trim();
       if(key&&reason)manualMap.set(key,canonicalRefReason(reason));
     }
     const selectedType=el('clientAnnualReasonType')?.value||'refaturado';
     const refDocs=[];
     for(let offset=0;offset<100000;offset+=500){
       let query=state.supabase.from('refaturamento_importado')
         .select('id,mes,documento,cliente,operador,tipo,setor,motivo_baixa').eq('ano',year)
         .in('tipo',selectedType==='todos'?['refaturado','substituto']:[selectedType])
         .order('id',{ascending:true}).range(offset,offset+499);
       if(restricted)query=query.eq('operador',session.usuarioRef);
       const resp=await query;
       if(resp.error)throw resp.error;
       refDocs.push(...(resp.data||[]));
       if((resp.data||[]).length<500)break;
     }
     // Usa a atribuição do reduzido, inclusive quando compartilhada com outros setores.
     for(const item of map.values())item.reasons={};
     const seenReasonDocs=new Set();
     const documentCounts=new Map();
     for(const r of refDocs){
       if(!attributedToClient(r.setor))continue;
       const uniqueDoc=[r.tipo,r.mes,docKey(r.documento)||String(r.id)].join('|');
       if(seenReasonDocs.has(uniqueDoc))continue;
       seenReasonDocs.add(uniqueDoc);
       const reason=manualMap.get(docKey(r.documento))||
         (r.motivo_baixa?canonicalRefReason(inferReasonFromText(r.motivo_baixa)||r.motivo_baixa):'');
       const client=clientGroup(String(r.cliente||'SEM CLIENTE').replace(/^[0-9]+-/,''));
       const key=client.toLocaleUpperCase('pt-BR');
       if(!map.has(key))map.set(key,{client,qty:0,value:0,reasons:{}});
       const item=map.get(key);
       documentCounts.set(key,(documentCounts.get(key)||0)+1);
       if(reason)item.reasons[reason]=(item.reasons[reason]||0)+1;
     }
     // Conta cada documento uma vez para CLIENTE, inclusive rateios compartilhados.\n     // Linhas SETOR não são somadas novamente para evitar duplicidade.
     const docRanking=[...documentCounts].map(([key,count])=>({client:map.get(key)?.client||key,qty:count})).sort((a,b)=>b.qty-a.qty||a.client.localeCompare(b.client,'pt-BR')).slice(0,12);
     makeBarChart('chartClientAnnualQty',docRanking.map(x=>x.client),docRanking.map(x=>x.qty),true,'Documentos');
     const classified=refDocs.filter(r=>attributedToClient(r.setor));
     const identified=seenReasonDocs.size ? [...map.values()].reduce((n,x)=>n+Object.values(x.reasons).reduce((a,b)=>a+b,0),0) : 0;
     if(el('clientAnnualReasonSummary'))el('clientAnnualReasonSummary').textContent=
       documentCounts.size+' clientes; '+[...documentCounts.values()].reduce((a,b)=>a+b,0)+' documentos atribuídos ao CLIENTE; '+identified+' com motivo identificado. Valor financeiro considera somente o rateio CLIENTE.';
     // Recalcula a classificação após cruzar os CT-es, preservando os totais financeiros.
     for(const x of rows){
       const source=map.get(x.client.toLocaleUpperCase('pt-BR'));
       x.reasons=source?.reasons||{};
       x.reason=Object.entries(x.reasons).sort((a,b)=>b[1]-a[1])[0]?.[0]||'Sem motivo vinculado';
     }
     // Distribuição de motivos por cliente; não transforma motivos ausentes em erros conhecidos.
     // Usa somente clientes presentes nos documentos filtrados. O rateio SETOR
     // não pode introduzir clientes nem quantidades neste gráfico.
     const withReasons=[...documentCounts.keys()].map(key=>map.get(key)).filter(x=>x&&Object.keys(x.reasons).length);
     const reasonTypes=[...new Set(withReasons.flatMap(x=>Object.keys(x.reasons)))].sort((a,b)=>
       withReasons.reduce((n,x)=>n+(x.reasons[b]||0)-(x.reasons[a]||0),0));
     // Inclui todos os motivos, sem omitir categorias menos frequentes.
     // Ordenação pela quantidade efetivamente exibida nas barras empilhadas.
     const reasonCount=x=>reasonTypes.reduce((total,reason)=>total+Number(x.reasons[reason]||0),0);
     const topReasonClients=[...withReasons]
       .filter(x=>reasonCount(x)>0)
       .sort((a,b)=>reasonCount(b)-reasonCount(a)||a.client.localeCompare(b.client,'pt-BR'))
       .slice(0,12);
     destroyChart('chartClientAnnualReasons');
     const canvas=el('chartClientAnnualReasons');
     const empty=el('clientAnnualReasonEmpty');
     if(!topReasonClients.length){
       empty.textContent='Não há motivos registrados nos dados anuais consultados. O gráfico será preenchido quando os motivos forem recuperados ou importados.';
       canvas.style.display='none';
     }else{
       empty.textContent='';
       canvas.style.display='block';
       const palette=['#38bdf8','#f59e0b','#34d399','#f472b6','#a78bfa','#fb7185','#22d3ee','#facc15','#818cf8','#f97316','#84cc16','#e879f9','#14b8a6','#f43f5e','#eab308','#60a5fa'];
       state.charts.chartClientAnnualReasons=new Chart(canvas,{
         type:'bar',
         data:{labels:topReasonClients.map(x=>x.client),datasets:reasonTypes.map((reason,i)=>({
           label:reason,
           // Barras flutuantes: cada cliente ordena seus próprios motivos por
           // quantidade decrescente, preservando a cor global de cada motivo.
           data:topReasonClients.map(x=>{
             const ordered=reasonTypes.filter(name=>Number(x.reasons[name]||0)>0)
               .sort((a,b)=>Number(x.reasons[b]||0)-Number(x.reasons[a]||0)||a.localeCompare(b,'pt-BR'));
             const index=ordered.indexOf(reason);
             if(index<0)return null;
             const start=ordered.slice(0,index).reduce((sum,name)=>sum+Number(x.reasons[name]||0),0);
             return [start,start+Number(x.reasons[reason]||0)];
           }),
           backgroundColor:palette[i%palette.length],grouped:false,
           barPercentage:0.85,categoryPercentage:0.9
         }))},
         options:{responsive:true,maintainAspectRatio:false,indexAxis:'y',
           plugins:{legend:{display:false},datalabels:{display:false},
             tooltip:{callbacks:{label:ctx=>{
               const raw=ctx.raw;
               const count=Array.isArray(raw)?Number(raw[1])-Number(raw[0]):Number(raw||0);
               return ctx.dataset.label+': '+count.toLocaleString('pt-BR');
             }}}},
           scales:{x:{stacked:false,ticks:{color:'#cfe0ff',precision:0},grid:{color:'rgba(255,255,255,.06)'}},
             y:{stacked:false,ticks:{color:'#cfe0ff'},grid:{color:'rgba(255,255,255,.06)'}}}
         }
       });
     }
     // O consolidado deve usar exatamente a mesma contagem documental do gráfico.
     // SETOR é fonte do valor rateado, mas não adiciona documentos à quantidade.
     const consolidatedRows=[...documentCounts.entries()].map(([key,count])=>{
       const item=map.get(key);
       return {client:item?.client||key,qty:count,value:item?.value||0,
         reason:Object.entries(item?.reasons||{}).sort((a,b)=>b[1]-a[1])[0]?.[0]||'Sem motivo vinculado'};
     }).sort((a,b)=>b.value-a.value||b.qty-a.qty||a.client.localeCompare(b.client,'pt-BR'));
     el('tbodyClientAnnual').innerHTML=consolidatedRows.length?consolidatedRows.map(x=>'<tr><td>'+esc(x.client)+'</td><td>'+x.qty+'</td><td>'+fmtMoney(x.value)+'</td><td>'+esc(x.reason)+'</td></tr>').join(''):'<tr><td colspan="4">Sem dados no ano selecionado.</td></tr>';
     status.textContent=all.length+' registros consultados em '+year;
   }catch(err){console.error(err);status.textContent='Erro na consulta: '+(err.message||err);}
 }
 // Ampliação independente: não interfere no modal global dos demais gráficos.
 document.addEventListener('click',event=>{
   if(!event.target.closest?.('#chartClientAnnualReasons'))return;
   event.stopImmediatePropagation();
   const src=state.charts.chartClientAnnualReasons;
   if(!src)return;
   let overlay=document.getElementById('clientReasonExpanded');
   if(!overlay){
     overlay=document.createElement('div');
     overlay.id='clientReasonExpanded';
     overlay.style.cssText='position:fixed;inset:0;z-index:999999;background:rgba(2,8,20,.95);padding:24px;display:flex;flex-direction:column;gap:12px';
     overlay.innerHTML='<div style="display:flex;justify-content:space-between;align-items:center;color:white"><h2>Clientes x principais motivos — anual</h2><button type="button" id="clientReasonClose" style="background:#1d3556;color:white;border:1px solid #456;border-radius:8px;padding:12px;cursor:pointer">✕ Fechar</button></div><div style="flex:1;min-height:0;background:#122039;border-radius:12px;padding:16px"><canvas id="clientReasonExpandedCanvas"></canvas></div>';
     document.body.appendChild(overlay);
     overlay.querySelector('#clientReasonClose').addEventListener('click',()=>{
       Chart.getChart('clientReasonExpandedCanvas')?.destroy();
       overlay.style.display='none';
     });
   }
   Chart.getChart('clientReasonExpandedCanvas')?.destroy();
   overlay.style.display='flex';
   // Configuração independente: opções resolvidas de src.options podem conter
   // proxies internos do Chart.js e deixar o canvas ampliado em branco.
   const datasets=src.data.datasets.map(dataset=>({
     label:dataset.label,
     data:dataset.data.map(point=>Array.isArray(point)?[Number(point[0]),Number(point[1])]:point),
     backgroundColor:dataset.backgroundColor,
     grouped:false,
     barPercentage:0.85,
     categoryPercentage:0.9
   }));
   const totals=src.data.labels.map((_,index)=>datasets.reduce((sum,dataset)=>{
     const point=dataset.data[index];
     return sum+(Array.isArray(point)?point[1]-point[0]:Number(point||0));
   },0));
   datasets.push({
     type:'line',label:'Total de erros',data:totals,
     borderColor:'#ffffff',backgroundColor:'#ffffff',borderWidth:2,
     pointRadius:4,pointHoverRadius:6,tension:0.2,fill:false
   });
   const expandedCanvas=document.getElementById('clientReasonExpandedCanvas');
   const canvasParent=expandedCanvas.parentElement;
   canvasParent.style.position='relative';
   canvasParent.style.height='calc(100vh - 175px)';
   canvasParent.style.flex='1 1 auto';
   expandedCanvas.style.display='block';
   expandedCanvas.style.width='100%';
   expandedCanvas.style.height='100%';
   new Chart(expandedCanvas,{
     type:'bar',
     data:{labels:[...src.data.labels],datasets},
     options:{
       responsive:true,maintainAspectRatio:false,indexAxis:'y',
       plugins:{
         legend:{display:false},datalabels:{display:false},
         tooltip:{callbacks:{label:ctx=>{
           const raw=ctx.raw;
           return ctx.dataset.label+': '+(Array.isArray(raw)?raw[1]-raw[0]:Number(raw||0));
         }}}
       },
       scales:{
         x:{beginAtZero:true,ticks:{color:'#cfe0ff',precision:0},grid:{color:'rgba(255,255,255,.06)'}},
         y:{ticks:{color:'#cfe0ff'},grid:{color:'rgba(255,255,255,.06)'}}
       }
     }
   });
 },true);
 document.addEventListener('DOMContentLoaded',()=>{
   el('clientMonthly')?.addEventListener('click',()=>show(false));
   el('clientAnnual')?.addEventListener('click',()=>show(true));
   el('clientAnnualReload')?.addEventListener('click',load);
   el('clientAnnualReasonType')?.addEventListener('change',load);
   if(el('clientAnnualYear'))el('clientAnnualYear').value=String(new Date().getFullYear());
 });
})();
