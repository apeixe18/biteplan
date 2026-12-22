/* BitePlan: refeições do plano, ajuste de quantidades e registo de peso.
   Tudo fica guardado no próprio telemóvel (localStorage). Sem servidor. */
(() => {
  'use strict';

  const $ = (id) => document.getElementById(id);
  const el = (tag, cls, txt) => { const e = document.createElement(tag); if (cls) e.className = cls; if (txt != null) e.textContent = txt; return e; };
  const S = {
    get(k, d) { try { const v = localStorage.getItem('prato.' + k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } },
    set(k, v) { try { localStorage.setItem('prato.' + k, JSON.stringify(v)); } catch (e) { aviso('Não foi possível guardar neste telemóvel.'); } }
  };
  const f0 = (v) => Math.round(v).toLocaleString('pt-PT');
  const f1 = (v) => (Math.round(v * 10) / 10).toLocaleString('pt-PT', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
  const fq = (v) => (Math.round(v * 10) / 10).toLocaleString('pt-PT', { maximumFractionDigits: 1 });
  const num = (s) => { const v = parseFloat(String(s).replace(/\s/g, '').replace(',', '.')); return isFinite(v) ? v : NaN; };
  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
  const norm = (s) => String(s).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  const iso = (d) => new Date(d.getTime() - d.getTimezoneOffset() * 6e4).toISOString().slice(0, 10);
  const hoje = () => iso(new Date());
  const dISO = (s) => new Date(s + 'T12:00:00');
  const dias = (a, b) => Math.round((dISO(b) - dISO(a)) / 864e5);
  const dataPT = (s, ano) => dISO(s).toLocaleDateString('pt-PT', ano ? { day: 'numeric', month: 'short', year: 'numeric' } : { weekday: 'short', day: 'numeric', month: 'short' });

  const CAT = { pa: 'Pequeno-almoço', al: 'Almoço', la: 'Lanche', ja: 'Jantar' };
  const CATS = ['pa', 'al', 'la', 'ja'];
  // Valores genéricos. Os teus (altura, peso inicial, alvo, metas) preenchem-se em Metas e ficam só no telemóvel.
  const DEF = { altura: null, nasc: null, sexo: '', ativ: null, kcal: 2000, prot: 120, ref: { pa: [450, 25], al: [600, 35], la: [350, 25], ja: [600, 35] }, p0: null, d0: null, alvo: null, ritmo: 0.5 };
  const YAZIO_URL = 'https://apps.apple.com/app/id946099227';

  const guardada = S.get('metas', {});
  let metas = Object.assign({}, DEF, guardada, { ref: Object.assign({}, DEF.ref, guardada.ref || {}) });
  let favs = new Set(S.get('favs', []));
  let pesos = S.get('pesos', []);
  let dia = S.get('dia', {});
  let comp = S.get('comp', {}); // composição corporal por data: { gord: %, magra: kg, imc }
  const PLANO = window.REFEICOES || [];
  let minhas = S.get('minhas', []);
  let REF = [];

  if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});

  /* ---------- ingredientes e quantidades ---------- */
  function parseQ(q) {
    const m = String(q).trim().match(/^~?(\d+(?:[.,]\d+)?)\s*(.*)$/);
    if (!m) return null;
    return { n: num(m[1]), u: m[2].trim() };
  }
  function prepara(m) {
    m.itens.forEach((it) => {
      const b = parseQ(it.q);
      it.base = b;
      it.massa = !!(b && /^(g|ml)\b/i.test(b.u));
      it.escala = !!(b && b.n > 0 && it.k > 0);
      it.un = b ? (b.u || 'un.') : '';
    });
    m.kcal = m.itens.reduce((s, i) => s + i.k, 0);
    m.prot = m.itens.reduce((s, i) => s + i.p, 0);
    m.txt = norm(m.nome + ' ' + m.itens.map((i) => i.n).join(' '));
  }
  PLANO.forEach(prepara);
  function reconstroiREF() {
    const meus = minhas.map((m) => Object.assign(JSON.parse(JSON.stringify(m)), { tipo: 'minha' }));
    meus.forEach(prepara);
    REF = meus.concat(PLANO);
  }
  reconstroiREF();

  function arred(it, v) {
    if (!it.escala) return v;
    if (it.massa) return v >= 20 ? Math.round(v / 5) * 5 : Math.round(v);
    return Math.round(v * 2) / 2;
  }
  function passo(it, q) { return it.massa ? (q >= 40 ? 10 : 5) : 0.5; }

  /* ---------- emoji e cor dos cartões (sem imagens de terceiros) ---------- */
  const EMO = [
    [/panqueca/, '🥞'], [/papas|aveia|cereais|granola|overnight/, '🥣'], [/pudim/, '🍮'], [/gelado/, '🍨'], [/batido/, '🥤'],
    [/omelete|ovos mexidos/, '🍳'], [/torrada/, '🍞'], [/tosta|sandes|cacetinho/, '🥪'], [/hamburguer/, '🍔'], [/quesadilla|chili/, '🌮'],
    [/wrap/, '🌯'], [/bacalhau|peixe|salmao/, '🐟'], [/massa|bolonhesa|strogonoff/, '🍝'], [/picanha|carne vermelha|costeleta/, '🥩'],
    [/arroz no forno/, '🍚'], [/bowl|salada/, '🥗'], [/frango|peru|carne branca/, '🍗'], [/iogurte|skyr/, '🥛'], [/fruta/, '🍎']
  ];
  const emoji = (m) => { const t = norm(m.nome); for (const [r, e] of EMO) if (r.test(t)) return e; return '🍽️'; };
  const corCat = (m, cat) => 'g-' + (cat && m.t.includes(cat) ? cat : m.t[0]);

  function foto(m, cat) {
    const f = el('div', 'foto ' + corCat(m, cat));
    const e = emoji(m);
    f.append(el('span', 'blur', e), el('span', 'emo', e));
    return f;
  }
  function svgFav() {
    const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    s.setAttribute('viewBox', '0 0 24 24');
    s.innerHTML = '<path d="M6 3h12v18l-6-4.5L6 21z" fill="currentColor"/>';
    return s;
  }
  function etiqueta(m) {
    if (m.tipo === 'sugestao') return el('span', 'etq sug', 'Sugestão');
    if (m.tipo === 'minha') return el('span', 'etq minha', 'Minha');
    if (m.tipo === 'receita') return el('span', 'etq', 'Receita do plano');
    return el('span', 'etq', 'Do plano');
  }
  function cartao(m, cat, extra) {
    const b = el('div', 'mcard' + (extra && extra.destaque ? ' destaque' : ''));
    b.setAttribute('role', 'button'); b.tabIndex = 0;
    b.append(foto(m, cat));
    const fv = el('button', 'fav' + (favs.has(m.id) ? ' on' : ''));
    fv.type = 'button'; fv.setAttribute('aria-label', 'Favorito'); fv.append(svgFav());
    fv.addEventListener('click', (ev) => { ev.stopPropagation(); alternaFav(m.id); fv.classList.toggle('on', favs.has(m.id)); });
    const t = el('div', 'mtxt');
    t.append(etiqueta(m), el('div', 'mnome', m.nome));
    const n = el('div', 'mnum'); n.innerHTML = '<b>' + f0(m.kcal) + '</b> kcal · <b>' + f0(m.prot) + '</b> g proteína';
    t.append(n);
    if (extra && extra.match) t.append(el('div', 'match', extra.match));
    b.append(fv, t);
    const abre = () => abrirRef(m, cat);
    b.addEventListener('click', abre);
    b.addEventListener('keydown', (e) => { if (e.key === 'Enter') abre(); });
    return b;
  }
  function alternaFav(id) { favs.has(id) ? favs.delete(id) : favs.add(id); S.set('favs', [...favs]); }

  /* ---------- lista principal ---------- */
  let catSel = 'todas';
  const catAgora = () => { const h = new Date().getHours() + new Date().getMinutes() / 60; return h < 10.5 ? 'pa' : h < 15 ? 'al' : h < 18.5 ? 'la' : 'ja'; };

  function filtradas(cat) {
    let l = REF.filter((m) => cat === 'todas' || m.t.includes(cat));
    if ($('f-fav').checked) l = l.filter((m) => favs.has(m.id));
    if ($('f-plano').checked) l = l.filter((m) => m.tipo !== 'sugestao');
    const o = $('f-ordem').value;
    if (o === 'prot') l = l.slice().sort((a, b) => b.prot / b.kcal - a.prot / a.kcal);
    if (o === 'kcal') l = l.slice().sort((a, b) => a.kcal - b.kcal);
    return l;
  }

  function renderLista() {
    const box = $('lista'); box.replaceChildren();
    if (catSel === 'todas') {
      const c = catAgora();
      const cand = filtradas(c);
      if (cand.length) {
        const favC = cand.filter((m) => favs.has(m.id));
        const plano = cand.filter((m) => m.tipo !== 'sugestao');
        const pool = favC.length ? favC : (plano.length ? plano : cand);
        const m = pool[Math.floor(Date.now() / 864e5) % pool.length];
        const t = el('div', 'sec-t'); t.append(el('span', null, 'Destaque'), el('small', null, 'para o ' + CAT[c].toLowerCase()));
        box.append(t, cartao(m, c, { destaque: true }));
      }
      const meus = filtradas('todas').filter((m) => m.tipo === 'minha');
      if (meus.length) {
        const t = el('div', 'sec-t'); t.append(el('span', null, 'As minhas refeições'));
        const nv = el('small', null, '＋ Nova'); nv.setAttribute('role', 'button'); nv.addEventListener('click', () => abrirEditor(null)); t.append(nv);
        const row = el('div', 'row');
        meus.forEach((m) => row.append(cartao(m, m.t.includes(c) ? c : m.t[0])));
        box.append(t, row);
      }
      CATS.forEach((cat) => {
        const l = filtradas(cat); if (!l.length) return;
        const t = el('div', 'sec-t');
        const ver = el('small', null, 'Ver todas ›'); ver.setAttribute('role', 'button');
        ver.addEventListener('click', () => escolheCat(cat));
        t.append(el('span', null, CAT[cat]), ver);
        const row = el('div', 'row');
        l.forEach((m) => row.append(cartao(m, cat)));
        box.append(t, row);
      });
    } else {
      const l = filtradas(catSel);
      const t = el('div', 'sec-t'); t.append(el('span', null, CAT[catSel]), el('small', null, l.length + ' opções'));
      const g = el('div', 'grid');
      l.forEach((m) => g.append(cartao(m, catSel)));
      box.append(t, g);
    }
    if (!box.children.length) box.append(el('p', 'vazio', 'Nenhuma refeição com estes filtros.'));
    const cria = el('button', 'btn ghost wide criar', '＋ Criar uma refeição minha'); cria.type = 'button';
    cria.addEventListener('click', () => abrirEditor(null));
    box.append(cria);
  }
  function escolheCat(c) {
    catSel = c;
    document.querySelectorAll('#v-inicio .chip[data-cat]').forEach((b) => b.classList.toggle('on', b.dataset.cat === c));
    renderLista(); window.scrollTo(0, 0);
  }
  document.querySelectorAll('#v-inicio .chip[data-cat]').forEach((b) => b.addEventListener('click', () => escolheCat(b.dataset.cat)));
  $('btn-nova').addEventListener('click', () => abrirEditor(null));
  $('btn-filtros').addEventListener('click', () => { $('filtros').hidden = !$('filtros').hidden; });
  ['f-fav', 'f-plano', 'f-ordem'].forEach((id) => $(id).addEventListener('change', renderLista));

  /* ---------- pesquisa ---------- */
  let qModo = 'nome', qCat = 'todas';
  const qSel = new Set();
  const ING = ['frango', 'peru', 'atum', 'ovo', 'claras', 'bacalhau', 'salmao', 'peixe', 'carne de vaca', 'picanha', 'porco', 'fiambre', 'queijo', 'mozzarella',
    'iogurte', 'skyr', 'whey', 'leite', 'pudim', 'aveia', 'banana', 'manga', 'fruta', 'arroz', 'massa', 'batata', 'grao', 'feijao', 'pao', 'wrap', 'manteiga de amendoim', 'frutos secos', 'legumes', 'brocolos', 'espinafres', 'cogumelos'];
  const ING_LBL = { salmao: 'salmão', grao: 'grão', feijao: 'feijão', pao: 'pão', brocolos: 'brócolos' };

  function abrePesquisa() {
    abreSheet('s-pesquisa');
    renderIngChips(); pesquisa();
    setTimeout(() => $('q').focus(), 60);
  }
  function renderIngChips() {
    const box = $('q-ings'); box.replaceChildren();
    ING.forEach((k) => {
      const b = el('button', 'chip' + (qSel.has(k) ? ' on' : ''), ING_LBL[k] || k); b.type = 'button';
      b.addEventListener('click', () => { qSel.has(k) ? qSel.delete(k) : qSel.add(k); b.classList.toggle('on'); pesquisa(); });
      box.append(b);
    });
  }
  function marca(txt, termos) {
    let h = txt.replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));
    termos.forEach((t) => {
      if (!t) return;
      const n = norm(h); const i = n.indexOf(t);
      if (i >= 0) h = h.slice(0, i) + '<mark>' + h.slice(i, i + t.length) + '</mark>' + h.slice(i + t.length);
    });
    return h;
  }
  function pesquisa() {
    const box = $('q-res'); box.replaceChildren();
    const q = norm($('q').value.trim());
    let l = REF.filter((m) => qCat === 'todas' || m.t.includes(qCat));
    let res = [];
    if (qModo === 'nome') {
      const toks = q.split(/\s+/).filter(Boolean);
      res = l.filter((m) => toks.every((t) => norm(m.nome).includes(t))).map((m) => ({ m, termos: toks }));
      if (toks.length && res.length < 3) {
        // também procura nos ingredientes, para não ficar vazio
        const extra = l.filter((m) => !res.some((r) => r.m === m) && toks.every((t) => m.txt.includes(t))).map((m) => ({ m, termos: toks, porIng: true }));
        res = res.concat(extra);
      }
    } else {
      const termos = [...qSel, ...q.split(',').map((s) => s.trim()).filter(Boolean)];
      if (!termos.length) { box.append(el('p', 'vazio', 'Escreve ou toca nos ingredientes que tens em casa. Separa vários com vírgula.')); return; }
      res = l.map((m) => {
        const tem = termos.filter((t) => m.itens.some((i) => norm(i.n).includes(t)));
        return { m, tem, falta: termos.filter((t) => !tem.includes(t)), termos };
      }).filter((r) => r.tem.length).sort((a, b) => b.tem.length - a.tem.length || b.m.prot / b.m.kcal - a.m.prot / a.m.kcal);
    }
    const criar = () => { const b = el('button', 'btn ghost wide', '＋ Criar uma refeição minha'); b.type = 'button'; b.addEventListener('click', () => { abrirEditor(null); if (qModo === 'nome' && $('q').value.trim()) $('n-nome').value = $('q').value.trim(); }); return b; };
    if (!res.length) { box.append(el('p', 'vazio', 'Nada encontrado. Experimenta outra palavra, ou cria a tua.'), criar()); return; }
    res.forEach((r) => {
      const m = r.m;
      const b = el('button', 'qitem'); b.type = 'button';
      const mini = el('div', 'mini ' + corCat(m, qCat === 'todas' ? null : qCat), emoji(m));
      const d = el('div');
      const t = el('b'); t.innerHTML = marca(m.nome, qModo === 'nome' ? r.termos : []);
      const s1 = el('small', null, m.t.map((c) => CAT[c]).join(' / ') + ' · ' + f0(m.kcal) + ' kcal · ' + f0(m.prot) + ' g prot.');
      d.append(t, s1);
      if (qModo === 'ing') {
        const s2 = el('small');
        s2.innerHTML = '<span class="ok">Tem: ' + r.tem.map((x) => ING_LBL[x] || x).join(', ') + '</span>' + (r.falta.length ? ' · falta: ' + r.falta.map((x) => ING_LBL[x] || x).join(', ') : '');
        d.append(s2);
      } else if (r.porIng) {
        const s2 = el('small'); s2.innerHTML = marca(m.itens.map((i) => i.n).join(', '), r.termos); d.append(s2);
      }
      b.append(mini, d);
      b.addEventListener('click', () => abrirRef(m, qCat === 'todas' ? null : qCat));
      box.append(b);
    });
    box.append(criar());
  }
  $('q').addEventListener('input', pesquisa);
  document.querySelectorAll('#q-modo button').forEach((b) => b.addEventListener('click', () => {
    qModo = b.dataset.m;
    document.querySelectorAll('#q-modo button').forEach((x) => x.classList.toggle('on', x === b));
    $('q-ings').hidden = qModo !== 'ing';
    $('q').placeholder = qModo === 'ing' ? 'Ex.: frango, ovo, arroz' : 'Ex.: panquecas, wrap, bacalhau';
    pesquisa(); $('q').focus();
  }));
  document.querySelectorAll('#q-cats .chip').forEach((b) => b.addEventListener('click', () => {
    qCat = b.dataset.cat;
    document.querySelectorAll('#q-cats .chip').forEach((x) => x.classList.toggle('on', x === b));
    pesquisa();
  }));

  /* ---------- detalhe e ajuste ---------- */
  let cur = null; // { m, cat, f: [fatores] }
  let voltarPesquisa = false;

  const qtd = (i) => { const it = cur.m.itens[i]; return it.escala ? arred(it, it.base.n * cur.f[i]) : null; };
  const kItem = (i) => { const it = cur.m.itens[i]; return it.escala ? it.k * qtd(i) / it.base.n : it.k; };
  const pItem = (i) => { const it = cur.m.itens[i]; return it.escala ? it.p * qtd(i) / it.base.n : it.p; };
  const totK = () => cur.m.itens.reduce((s, _, i) => s + kItem(i), 0);
  const totP = () => cur.m.itens.reduce((s, _, i) => s + pItem(i), 0);
  const ehProt = (it) => it.escala && it.p / it.k >= 0.08;

  function abrirRef(m, cat) {
    voltarPesquisa = !$('s-pesquisa').hidden;
    const c = cat && m.t.includes(cat) ? cat : (m.t.includes(catAgora()) ? catAgora() : m.t[0]);
    cur = { m, cat: c, f: m.itens.map(() => 1), nota: '' };
    const h = $('d-hero'); h.replaceChildren(foto(m, c));
    const t = el('div', 'mtxt'); t.append(etiqueta(m), el('div', 'mnome', m.nome)); h.append(t);
    const tg = $('d-tags'); tg.replaceChildren();
    m.t.forEach((x) => tg.append(el('span', 'tag', CAT[x])));
    tg.append(el('span', 'tag', m.tipo === 'minha' ? 'Valores teus' : m.kp ? 'O plano indica ' + m.kp + ' kcal' : 'kcal estimadas pelos ingredientes'));
    const fv = el('button', 'tag' + (favs.has(m.id) ? ' red' : ''), favs.has(m.id) ? '★ Favorito' : '☆ Favorito'); fv.type = 'button'; fv.style.border = '0';
    fv.addEventListener('click', () => { alternaFav(m.id); fv.textContent = favs.has(m.id) ? '★ Favorito' : '☆ Favorito'; fv.classList.toggle('red', favs.has(m.id)); renderLista(); });
    tg.append(fv);
    const ed = el('button', 'tag', m.tipo === 'minha' ? '✎ Editar' : '＋ Guardar nas minhas'); ed.type = 'button'; ed.style.border = '0';
    ed.addEventListener('click', () => abrirEditor(m.tipo === 'minha' ? m : null, true));
    tg.append(ed);
    renderAtalhos();
    abreSheet('s-ref');
    $('s-ref').scrollTop = 0;
    renderRef();
  }
  function renderAtalhos() {
    const box = $('d-atalhos'); box.replaceChildren();
    const add = (txt, fn) => { const b = el('button', 'chip', txt); b.type = 'button'; b.addEventListener('click', fn); box.append(b); };
    add('Original', () => { cur.f = cur.f.map(() => 1); cur.nota = ''; renderRef(); });
    const [k, p] = metas.ref[cur.cat];
    add('Meta ' + CAT[cur.cat].toLowerCase() + ': ' + k + ' kcal · ' + p + ' g', () => porProt(p, k));
    add('−10%', () => porKcal(totK() * 0.9));
    add('+10%', () => porKcal(totK() * 1.1));
  }
  function renderRef() {
    const m = cur.m;
    if (document.activeElement !== $('d-kcal')) $('d-kcal').value = f0(totK());
    if (document.activeElement !== $('d-prot')) $('d-prot').value = f0(totP());
    const box = $('d-itens'); box.replaceChildren();
    m.itens.forEach((it, i) => {
      const r = el('div', 'item');
      r.append(el('div', 'nm', it.n));
      const mac = el('div', 'mac');
      const mudou = it.escala && Math.abs(qtd(i) - it.base.n) > 1e-9;
      mac.innerHTML = (mudou ? '<span class="mud">' : '<span>') + f0(kItem(i)) + ' kcal · ' + fq(pItem(i)) + ' g prot.</span>' + (mudou ? ' · original ' + it.q : '');
      r.append(mac);
      const q = el('div', 'qtd');
      if (it.escala) {
        const menos = el('button', null, '−'), mais = el('button', null, '+');
        menos.type = mais.type = 'button';
        menos.setAttribute('aria-label', 'Menos ' + it.n); mais.setAttribute('aria-label', 'Mais ' + it.n);
        const inp = el('input'); inp.inputMode = 'decimal'; inp.value = fq(qtd(i)); inp.setAttribute('aria-label', 'Quantidade de ' + it.n);
        const set = (v) => { v = Math.max(0, v); cur.f[i] = v / it.base.n; cur.nota = ''; renderRef(); };
        menos.addEventListener('click', () => set(qtd(i) - passo(it, qtd(i))));
        mais.addEventListener('click', () => set(qtd(i) + passo(it, qtd(i))));
        inp.addEventListener('change', () => { const v = num(inp.value); if (isFinite(v)) set(v); else inp.value = fq(qtd(i)); });
        q.append(menos, inp, el('span', 'un', it.un), mais);
      } else {
        q.append(el('span', 'qb', it.q));
      }
      r.append(q);
      box.append(r);
    });
    $('d-nota').textContent = cur.nota;
  }

  // Ajustar tudo às calorias: todos os ingredientes na mesma proporção.
  function porKcal(K) {
    const m = cur.m;
    let F = 0, S0 = 0;
    m.itens.forEach((it) => { if (it.escala) S0 += it.k; else F += it.k; });
    if (!S0) return;
    const raw = (K - F) / S0, f = clamp(raw, 0.25, 4);
    cur.f = m.itens.map(() => f);
    cur.nota = raw !== f ? 'Limite atingido: as quantidades só vão de ¼ a 4 vezes o original.' : '';
    renderRef();
  }

  // Ajustar pela proteína: mexe nos ingredientes ricos em proteína.
  // Com K, os restantes compensam para as calorias ficarem em K.
  function porProt(T, K) {
    const m = cur.m;
    let Pp = 0, Kp = 0, Po = 0, Ko = 0, Fp = 0, Fk = 0;
    m.itens.forEach((it, i) => {
      if (!it.escala) { Fp += it.p; Fk += it.k; return; }
      if (ehProt(it)) { Pp += it.p; Kp += it.k; } else { Po += it.p * (K == null ? cur.f[i] : 1); Ko += it.k; }
    });
    cur.nota = '';
    if (!Pp) {
      // sem fonte proteica clara: escala tudo
      const tot = m.itens.reduce((s, it) => s + (it.escala ? it.p : 0), 0);
      if (!tot) return;
      const f = clamp((T - Fp) / tot, 0.25, 4);
      cur.f = m.itens.map(() => f);
      cur.nota = 'Esta refeição não tem uma fonte de proteína forte, por isso ajustei tudo na mesma proporção.';
      return renderRef();
    }
    let a, b = null;
    if (K == null) {
      a = (T - Fp - Po) / Pp;
    } else {
      const det = Pp * Ko - Po * Kp;
      if (Ko > 0 && Math.abs(det) > 1e-6) {
        a = ((T - Fp) * Ko - Po * (K - Fk)) / det;
        b = (Pp * (K - Fk) - Kp * (T - Fp)) / det;
      }
      if (b == null || b < 0.25 || b > 3) {
        b = clamp(b == null ? 1 : b, 0.25, 3);
        a = (T - Fp - b * Po) / Pp;
        cur.nota = 'Não dá para chegar a esta proteína com exatamente estas calorias; fica o mais perto possível.';
      }
    }
    const aC = clamp(a, 0.25, 5);
    if (aC !== a) cur.nota = 'Limite atingido nas fontes de proteína (até 5 vezes o original).';
    cur.f = m.itens.map((it, i) => (!it.escala ? 1 : ehProt(it) ? aC : (b == null ? cur.f[i] : b)));
    renderRef();
  }

  document.querySelectorAll('[data-aj]').forEach((b) => b.addEventListener('click', () => {
    const a = b.dataset.aj;
    if (a === 'k-') porKcal(totK() - 25);
    if (a === 'k+') porKcal(totK() + 25);
    if (a === 'p-') porProt(Math.round(totP()) - 2, $('d-manter').checked ? totK() : null);
    if (a === 'p+') porProt(Math.round(totP()) + 2, $('d-manter').checked ? totK() : null);
  }));
  $('d-kcal').addEventListener('change', () => { const v = num($('d-kcal').value); if (v > 0) porKcal(v); else renderRef(); $('d-kcal').blur(); });
  $('d-prot').addEventListener('change', () => { const v = num($('d-prot').value); if (v > 0) porProt(v, $('d-manter').checked ? totK() : null); else renderRef(); $('d-prot').blur(); });
  [$('d-kcal'), $('d-prot')].forEach((i) => i.addEventListener('keydown', (e) => { if (e.key === 'Enter') i.blur(); }));
  [$('d-kcal'), $('d-prot')].forEach((i) => i.addEventListener('blur', () => setTimeout(renderRef, 0)));

  function registoAtual() {
    return {
      id: Date.now().toString(36), cat: cur.cat, mid: cur.m.id, nome: cur.m.nome,
      itens: cur.m.itens.map((it, i) => ({ n: it.n, q: it.escala ? fq(qtd(i)) + ' ' + it.un : it.q })),
      kcal: Math.round(totK()), prot: Math.round(totP())
    };
  }

  /* ---------- YAZIO ---------- */
  function textoYazio(r) {
    return CAT[r.cat] + ': ' + r.nome + ' (≈' + r.kcal + ' kcal, ' + r.prot + ' g proteína)\n' +
      r.itens.map((i) => '- ' + i.n + ' ' + i.q).join('\n');
  }
  async function copiar(txt) {
    try { await navigator.clipboard.writeText(txt); return true; } catch (e) {
      const t = el('textarea'); t.value = txt; t.style.position = 'fixed'; t.style.opacity = '0'; document.body.append(t); t.select();
      let ok = false; try { ok = document.execCommand('copy'); } catch (e2) {} t.remove(); return ok;
    }
  }
  async function paraYazio(txt, refeicao) {
    const ok = await copiar(txt);
    const msg = (ok ? 'Copiado. ' : 'Não consegui copiar automaticamente. ') +
      'No YAZIO, abre ' + (refeicao ? 'o ' + refeicao.toLowerCase() : 'a refeição') + ' e regista cada alimento com estas quantidades. ' +
      'Se usares o registo por texto do YAZIO, podes colar a lista.';
    const btns = [{ txt: 'Abrir YAZIO', href: YAZIO_URL }];
    if (navigator.share) btns.push({ txt: 'Partilhar', fn: () => navigator.share({ text: txt }).catch(() => {}) });
    aviso(msg, btns, 9000);
  }
  $('d-yazio').addEventListener('click', () => { const r = registoAtual(); paraYazio(textoYazio(r), CAT[r.cat]); });
  $('d-hoje').addEventListener('click', () => {
    const r = registoAtual(), d = hoje();
    (dia[d] = dia[d] || []).push(r); S.set('dia', dia);
    aviso('Adicionado a hoje: ' + CAT[r.cat].toLowerCase() + ', ' + r.kcal + ' kcal.', [{ txt: 'Ver o dia', fn: () => { fechaSheets(); mostra('hoje'); } }]);
  });

  /* ---------- as minhas refeições (criar e editar) ---------- */
  // Base de ingredientes a partir do plano, para preencher kcal e proteína sozinho.
  const ING_DB = {};
  PLANO.forEach((m) => m.itens.forEach((it) => {
    const k = norm(it.n);
    if (it.escala && (!ING_DB[k] || (!ING_DB[k].massa && it.massa))) ING_DB[k] = { nome: it.n, n: it.base.n, u: it.un, k: it.k, p: it.p, massa: it.massa };
  }));
  (() => { const dl = $('n-ings'); Object.values(ING_DB).sort((a, b) => a.nome.localeCompare(b.nome, 'pt')).forEach((x) => { const o = el('option'); o.value = x.nome; dl.append(o); }); })();
  const UNIDADES = ['g', 'ml', 'un.', 'fatia', 'fatias', 'colher', 'q.b.'];
  let editId = null;

  function linhaIng(it) {
    const r = el('div', 'n-item');
    const nome = el('input', 'n-nm'); nome.placeholder = 'Ingrediente'; nome.setAttribute('list', 'n-ings'); nome.value = it.n || ''; nome.setAttribute('aria-label', 'Ingrediente');
    const rm = el('button', 'n-rm', '✕'); rm.type = 'button'; rm.setAttribute('aria-label', 'Remover ingrediente');
    const q = el('input'); q.inputMode = 'decimal'; q.placeholder = 'Qtd.'; q.value = it.q != null ? fq(it.q) : ''; q.setAttribute('aria-label', 'Quantidade');
    const u = el('select'); u.setAttribute('aria-label', 'Unidade');
    const us = UNIDADES.slice(); if (it.u && !us.includes(it.u)) us.splice(us.length - 1, 0, it.u);
    us.forEach((x) => { const o = el('option', null, x); o.value = x; u.append(o); }); u.value = it.u || 'g';
    const k = el('input'); k.inputMode = 'decimal'; k.placeholder = 'kcal'; k.value = it.k != null ? f0(it.k) : ''; k.setAttribute('aria-label', 'kcal');
    const p = el('input'); p.inputMode = 'decimal'; p.placeholder = 'prot. g'; p.value = it.p != null ? fq(it.p) : ''; p.setAttribute('aria-label', 'Proteína em gramas');
    const lab = (t, i) => { const l = el('label'); l.append(el('span', null, t), i); return l; };
    const g = el('div', 'n-g'); g.append(lab('Quantidade', q), lab('Unidade', u), lab('kcal', k), lab('Proteína g', p));
    r.append(nome, rm, g);
    if (it.k != null) r.dataset.manual = '1';
    const auto = () => {
      if (r.dataset.manual) return;
      const db = ING_DB[norm(nome.value.trim())]; if (!db) return;
      if (!q.value) { q.value = fq(db.n); u.value = UNIDADES.includes(db.u) ? db.u : (u.querySelector('option[value="' + db.u + '"]') ? db.u : u.value); }
      const n = num(q.value); if (!(n > 0)) return;
      const compat = u.value === db.u || (db.massa && /^(g|ml)$/.test(u.value)) || (!db.massa && /^(un\.|fatias?)$/.test(u.value) && /^(un\.|fatias?|)$/.test(db.u));
      if (!compat) return;
      k.value = f0(db.k * n / db.n); p.value = fq(db.p * n / db.n);
      totaisNova();
    };
    nome.addEventListener('change', auto);
    q.addEventListener('input', () => { auto(); totaisNova(); });
    u.addEventListener('change', () => { if (u.value === 'q.b.') { q.value = ''; } auto(); totaisNova(); });
    [k, p].forEach((x) => x.addEventListener('input', () => { r.dataset.manual = '1'; totaisNova(); }));
    nome.addEventListener('input', () => { if (!k.value && !p.value) delete r.dataset.manual; });
    rm.addEventListener('click', () => { r.remove(); totaisNova(); });
    return r;
  }
  function lerItens() {
    return [...document.querySelectorAll('#n-itens .n-item')].map((r) => {
      const [q, u, k, p] = r.querySelectorAll('.n-g input, .n-g select');
      const n = num(q.value), qb = u.value === 'q.b.' || !(n > 0);
      return { n: r.querySelector('.n-nm').value.trim(), q: qb ? 'q.b.' : fq(n) + ' ' + u.value, k: Math.max(0, num(k.value) || 0), p: Math.max(0, num(p.value) || 0) };
    }).filter((x) => x.n);
  }
  function totaisNova() {
    const l = lerItens();
    $('n-tot').textContent = 'Total: ' + f0(l.reduce((s, x) => s + x.k, 0)) + ' kcal · ' + fq(l.reduce((s, x) => s + x.p, 0)) + ' g de proteína';
  }
  function abrirEditor(m, aPartirDoDetalhe) {
    // m = refeição minha para editar; sem m mas vindo do detalhe = copiar a refeição aberta (com as quantidades ajustadas)
    editId = m ? m.id : null;
    const base = m || (aPartirDoDetalhe && cur ? cur.m : null);
    $('n-titulo').textContent = m ? 'Editar refeição' : 'Nova refeição';
    $('n-nome').value = m ? m.nome : base ? base.nome + ' (minha)' : '';
    const cats = base ? base.t : [catSel !== 'todas' ? catSel : catAgora()];
    document.querySelectorAll('#n-cats .chip').forEach((b) => b.classList.toggle('on', cats.includes(b.dataset.cat)));
    const box = $('n-itens'); box.replaceChildren();
    if (base) {
      base.itens.forEach((it, i) => {
        const usarCur = aPartirDoDetalhe && cur && cur.m === base;
        const qn = it.escala ? (usarCur ? qtd(i) : it.base.n) : null;
        box.append(linhaIng({ n: it.n, q: qn, u: it.escala ? it.un : 'q.b.', k: usarCur ? kItem(i) : it.k, p: usarCur ? pItem(i) : it.p }));
      });
    } else { box.append(linhaIng({}), linhaIng({})); }
    $('n-apagar').hidden = !m; $('f-nova').querySelector('.d-acoes').style.gridTemplateColumns = m ? '2fr 1fr' : '1fr'; $('n-apagar').textContent = 'Apagar'; delete $('n-apagar').dataset.c;
    totaisNova();
    abreSheet('s-nova'); $('s-nova').scrollTop = 0;
    if (!base) setTimeout(() => $('n-nome').focus(), 60);
  }
  document.querySelectorAll('#n-cats .chip').forEach((b) => b.addEventListener('click', () => b.classList.toggle('on')));
  $('n-add').addEventListener('click', () => { const r = linhaIng({}); $('n-itens').append(r); r.querySelector('input').focus(); });
  $('f-nova').addEventListener('submit', (e) => {
    e.preventDefault();
    const nome = $('n-nome').value.trim();
    const t = [...document.querySelectorAll('#n-cats .chip.on')].map((b) => b.dataset.cat);
    const itens = lerItens();
    if (!nome) { aviso('Dá um nome à refeição.'); return; }
    if (!t.length) { aviso('Escolhe pelo menos uma refeição do dia (ex.: Almoço).'); return; }
    if (!itens.length) { aviso('Junta pelo menos um ingrediente.'); return; }
    if (!itens.some((x) => x.k > 0)) { aviso('Falta pôr as kcal dos ingredientes.'); return; }
    const m = { id: editId || 'u' + Date.now().toString(36), t: CATS.filter((c) => t.includes(c)), nome, itens };
    minhas = minhas.filter((x) => x.id !== m.id).concat([m]); S.set('minhas', minhas); reconstroiREF();
    aviso((editId ? 'Refeição atualizada: ' : 'Guardada nas tuas refeições: ') + nome + '.');
    const nova = REF.find((x) => x.id === m.id);
    fechaSheets(); renderLista();
    abrirRef(nova, m.t.includes(catSel) ? catSel : null);
  });
  $('n-apagar').addEventListener('click', () => {
    const b = $('n-apagar');
    if (!b.dataset.c) { b.dataset.c = '1'; b.textContent = 'Toca outra vez para apagar'; return; }
    minhas = minhas.filter((x) => x.id !== editId); S.set('minhas', minhas);
    favs.delete(editId); S.set('favs', [...favs]); reconstroiREF();
    aviso('Refeição apagada.'); fechaSheets(); renderLista();
  });

  /* ---------- hoje ---------- */
  function renderHoje() {
    const d = hoje(), l = (dia[d] || []).slice().sort((a, b) => CATS.indexOf(a.cat) - CATS.indexOf(b.cat));
    $('hoje-data').textContent = dataPT(d, true);
    const k = l.reduce((s, r) => s + r.kcal, 0), p = l.reduce((s, r) => s + r.prot, 0);
    const box = $('hoje-totais'); box.replaceChildren();
    const ring = (lbl, v, meta, un, okSeAcima) => {
      const r = el('div', 'ring'); r.append(el('div', 'lbl', lbl));
      const val = el('div', 'val'); val.innerHTML = f0(v) + ' <small>/ ' + f0(meta) + ' ' + un + '</small>';
      const bar = el('div', 'bar' + ((okSeAcima ? v >= meta : v <= meta) && v > 0 ? ' ok' : '')); const i = el('i'); i.style.width = clamp(v / meta * 100, 0, 100) + '%'; bar.append(i);
      const falta = meta - v;
      r.append(val, bar, el('div', 'sub', okSeAcima ? (falta > 0 ? 'Faltam ' + f0(falta) + ' ' + un : 'Meta cumprida') : (falta >= 0 ? 'Restam ' + f0(falta) + ' ' + un : f0(-falta) + ' ' + un + ' acima')));
      return r;
    };
    box.append(ring('Calorias', k, metas.kcal, 'kcal', false), ring('Proteína', p, metas.prot, 'g', true));
    const lb = $('hoje-lista'); lb.replaceChildren();
    if (!l.length) lb.append(el('p', 'vazio', 'Ainda nada. Escolhe uma refeição e toca em "Adicionar a hoje".'));
    l.forEach((r) => {
      const c = el('div', 'hoje-ref');
      const cab = el('div', 'cab'); const t = el('div'); t.append(el('div', 'tp', CAT[r.cat]), el('b', null, r.nome));
      cab.append(t, el('div', 'muted tiny', r.kcal + ' kcal · ' + r.prot + ' g'));
      const ul = el('ul'); r.itens.forEach((i) => ul.append(el('li', null, i.n + ' ' + i.q)));
      const acts = el('div', 'acts');
      const y = el('button', 'y', 'Copiar para YAZIO'); y.type = 'button'; y.addEventListener('click', () => paraYazio(textoYazio(r), CAT[r.cat]));
      const rm = el('button', null, 'Remover'); rm.type = 'button';
      rm.addEventListener('click', () => { dia[d] = (dia[d] || []).filter((x) => x.id !== r.id); if (!dia[d].length) delete dia[d]; S.set('dia', dia); renderHoje(); });
      acts.append(y, rm);
      c.append(cab, ul, acts); lb.append(c);
    });
    $('hoje-yazio').hidden = !l.length;
  }
  $('hoje-yazio').addEventListener('click', () => {
    const l = (dia[hoje()] || []).slice().sort((a, b) => CATS.indexOf(a.cat) - CATS.indexOf(b.cat));
    paraYazio(l.map(textoYazio).join('\n\n'), null);
  });

  /* ---------- peso ---------- */
  const ordena = () => pesos.sort((a, b) => (a.d < b.d ? -1 : 1));
  function guardaPeso(d, kg, nota) {
    const old = pesos.find((p) => p.d === d);
    pesos = pesos.filter((p) => p.d !== d);
    pesos.push({ d, kg: Math.round(kg * 10) / 10, nota: nota == null ? (old ? old.nota : '') : nota }); ordena(); S.set('pesos', pesos);
  }
  function guardaComp(d, campo, v) { (comp[d] = comp[d] || {})[campo] = Math.round(v * 10) / 10; S.set('comp', comp); }
  const ultComp = (campo) => { const ds = Object.keys(comp).filter((d) => comp[d][campo] != null).sort(); return ds.length ? { d: ds[ds.length - 1], v: comp[ds[ds.length - 1]][campo], ant: ds.length > 1 ? comp[ds[ds.length - 2]][campo] : null } : null; };

  // Texto vindo do atalho do iPhone (app Saúde) ou de um CSV: "peso;2026-12-17;85,7", "gordura;2026-12-17;24,1" ou "2026-12-17;85,7"
  function importaTexto(txt) {
    const n = { peso: 0, gord: 0, magra: 0 };
    txt.replace(/^\ufeff/, '').split(/\r?\n|\|/).forEach((ln) => {
      if (!ln.trim()) return;
      const sep = ln.includes(';') ? ';' : (ln.includes('\t') ? '\t' : ',');
      let c = ln.split(sep).map((x) => x.trim().replace(/^"|"$/g, ''));
      const tipo = norm(c[0]);
      if (/^(peso|weight|gordura|body ?fat|magra|lean)/.test(tipo)) {
        const d = dataCSV(c[1] || ''); let v = num(c[2] || ''); if (!d || !isFinite(v)) return;
        if (/^(peso|weight)/.test(tipo) && v >= 30 && v <= 250) { guardaPeso(d, v); n.peso++; }
        else if (/^(gordura|body)/.test(tipo)) { if (v > 0 && v <= 1) v *= 100; if (v >= 3 && v <= 70) { guardaComp(d, 'gord', v); n.gord++; } }
        else if (/^(magra|lean)/.test(tipo) && v >= 20 && v <= 150) { guardaComp(d, 'magra', v); n.magra++; }
        return;
      }
      const d = dataCSV(c[0] || ''); if (!d) return;
      let kg = NaN, col = -1;
      for (let k = 1; k < c.length; k++) { const v = num(c[k]); if (v >= 30 && v <= 250) { kg = v; col = k; break; } }
      if (sep === ',' && /^\d{2,3}$/.test(c[col] || '') && /^\d$/.test(c[col + 1] || '')) kg = num(c[col] + '.' + c[col + 1]);
      if (!(kg >= 30 && kg <= 250)) return;
      guardaPeso(d, kg, sep === ';' && col === 1 && c.length >= 3 && !isFinite(num(c[2])) ? c[2] : undefined); n.peso++;
      if (sep === ';' && col === 1 && isFinite(num(c[3] || ''))) { const g = num(c[3]); if (g >= 3 && g <= 70) { guardaComp(d, 'gord', g); n.gord++; } }
    });
    return n;
  }
  const resumoImport = (n) => [n.peso && n.peso + ' pesos', n.gord && n.gord + ' de gordura corporal', n.magra && n.magra + ' de massa magra'].filter(Boolean).join(', ');
  function media7(ate) {
    const l = pesos.filter((p) => p.d <= ate && dias(p.d, ate) < 7);
    return l.length ? l.reduce((s, p) => s + p.kg, 0) / l.length : NaN;
  }
  const temPlano = () => metas.p0 > 0 && !!metas.d0 && metas.alvo > 0 && metas.ritmo > 0;
  const linhaAlvo = (d) => Math.max(metas.alvo, metas.p0 - metas.ritmo * dias(metas.d0, d) / 7);
  const vNum = (v) => (v == null || !isFinite(v) ? '' : String(v).replace('.', ','));
  function tendencia() {
    // declive (kg/dia) por regressão linear nos últimos 28 dias
    if (!pesos.length) return NaN;
    const ult = pesos[pesos.length - 1].d;
    const l = pesos.filter((p) => dias(p.d, ult) <= 28);
    if (l.length < 4 || dias(l[0].d, ult) < 10) return NaN;
    const xs = l.map((p) => dias(l[0].d, p.d)), ys = l.map((p) => p.kg);
    const mx = xs.reduce((a, b) => a + b) / xs.length, my = ys.reduce((a, b) => a + b) / ys.length;
    let n = 0, dd = 0; xs.forEach((x, i) => { n += (x - mx) * (ys[i] - my); dd += (x - mx) ** 2; });
    return dd ? n / dd : NaN;
  }
  function renderPeso() {
    if (!$('p-data').value) $('p-data').value = hoje();
    const pi = S.get('pi', null);
    $('p-pi').hidden = !pi;
    const ps = S.get('ultPi', null);
    $('p-pi-ult').textContent = ps ? 'Última sincronização: ' + new Date(ps).toLocaleString('pt-PT', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : '';
    const us = S.get('ultSaude', null);
    $('p-saude-ult').textContent = us ? 'Última importação: ' + new Date(us).toLocaleString('pt-PT', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : 'Traz o peso e a gordura corporal que a balança guarda na app Saúde.';
    const tl = $('p-tiles'); tl.replaceChildren();
    const tile = (lbl, big, un, sub) => { const t = el('div', 'tile'); t.append(el('div', 'lbl', lbl)); const b = el('div', 'big'); b.textContent = big; if (un) b.append(el('small', null, un)); t.append(b, el('div', 'sub', sub)); tl.append(t); };
    if (!pesos.length) {
      tile('Último peso', '—', '', 'Ainda sem registos');
      if (temPlano()) tile('Alvo', f1(metas.alvo), 'kg', metas.ritmo.toLocaleString('pt-PT') + ' kg/semana');
      else tile('Alvo', '—', '', 'Define o peso inicial e o alvo em Metas');
    } else {
      const u = pesos[pesos.length - 1], m7 = media7(u.d), h = hoje();
      tile('Último peso', f1(u.kg), 'kg', dataPT(u.d));
      tile('Média 7 dias', f1(m7), 'kg', temPlano() ? 'Linha alvo hoje: ' + f1(linhaAlvo(h)) + ' kg' : 'Pesagens dos últimos 7 dias');
      const p0 = metas.p0 > 0 ? metas.p0 : pesos[0].kg, d0 = metas.p0 > 0 && metas.d0 ? metas.d0 : pesos[0].d;
      const dif = m7 - p0;
      tile('Desde o início', (dif > 0 ? '+' : '') + f1(dif), 'kg', 'Início ' + f1(p0) + ' kg, ' + dataPT(d0, true));
      const falta = metas.alvo > 0 ? m7 - metas.alvo : NaN, sl = tendencia();
      let prev = 'Previsão: precisa de mais 2 semanas de registos';
      if (falta <= 0) prev = 'Alvo atingido';
      else if (isFinite(sl) && sl < 0) { const dd = new Date(); dd.setDate(dd.getDate() + Math.round(falta / -sl)); prev = 'Previsão: ' + dd.toLocaleDateString('pt-PT', { month: 'long', year: 'numeric' }) + ' (' + f1(-sl * 7) + ' kg/sem)'; }
      else if (isFinite(sl)) prev = 'Últimas 4 semanas sem descida';
      if (metas.alvo > 0) tile('Falta para ' + f1(metas.alvo) + ' kg', f1(Math.max(0, falta)), 'kg', prev);
      else tile('Ritmo', isFinite(sl) ? f1(sl * 7) : '—', isFinite(sl) ? 'kg/sem' : '', isFinite(sl) ? 'Últimas 4 semanas' : 'Precisa de mais 2 semanas de registos');
      const g = ultComp('gord');
      if (g) {
        const kgG = pesos.find((p) => p.d === g.d);
        tile('Gordura corporal', f1(g.v), '%', (g.ant != null ? ((g.v - g.ant > 0 ? '+' : '') + f1(g.v - g.ant) + ' pp · ') : '') + (kgG ? f1(kgG.kg * g.v / 100) + ' kg de gordura' : dataPT(g.d)));
      }
      const mu = ultComp('musc');
      if (mu) tile('Massa muscular', f1(mu.v), 'kg', (mu.ant != null ? ((mu.v - mu.ant > 0 ? '+' : '') + f1(mu.v - mu.ant) + ' kg · ') : '') + dataPT(mu.d));
      const vi = ultComp('visc');
      if (vi) tile('Gordura visceral', f1(vi.v), '', vi.v < 10 ? 'Normal (abaixo de 10)' : vi.v < 15 ? 'Alta (10 a 14)' : 'Muito alta (15 ou mais)');
      const ag = ultComp('agua');
      if (ag) tile('Água corporal', f1(ag.v), '%', dataPT(ag.d));
      const tm = ultComp('tmb');
      if (tm) tile('Metabolismo basal', f0(tm.v), 'kcal', (ultComp('idade_met') ? 'Idade metabólica ' + f0(ultComp('idade_met').v) + ' anos' : dataPT(tm.d)));
      const mg = ultComp('magra');
      if (mg) tile('Massa magra', f1(mg.v), 'kg', (mg.ant != null ? ((mg.v - mg.ant > 0 ? '+' : '') + f1(mg.v - mg.ant) + ' kg · ') : '') + dataPT(mg.d));
      const alt = metas.altura / 100, imc = u.kg / (alt * alt);
      if (metas.altura > 0) tile('IMC', f1(imc), '', imc < 25 ? 'Peso normal (18,5 a 24,9)' : imc < 30 ? 'Excesso de peso (25 a 29,9)' : 'Obesidade (30 ou mais)');
    }
    renderGrafico();
    const lb = $('p-lista'); lb.replaceChildren();
    if (!pesos.length) lb.append(el('p', 'muted tiny', 'Sem registos. Podes importar o histórico em Metas e dados.'));
    pesos.slice().reverse().slice(0, 120).forEach((p, idx, arr) => {
      const r = el('div', 'preg');
      const d = el('div', 'd'); d.append(document.createTextNode(dataPT(p.d)));
      const cp = comp[p.d]; const extra = [cp && cp.gord != null ? f1(cp.gord) + '% gordura' : '', cp && cp.musc != null ? f1(cp.musc) + ' kg músculo' : '', cp && cp.magra != null ? f1(cp.magra) + ' kg magra' : '', p.nota].filter(Boolean).join(' · ');
      if (extra) d.append(el('small', null, extra));
      const ant = arr[idx + 1];
      const k = el('div'); k.append(el('span', 'kg', f1(p.kg) + ' kg'));
      if (ant) { const df = p.kg - ant.kg; k.append(document.createTextNode(' '), el('span', 'dif ' + (df < 0 ? 'dn' : df > 0 ? 'up' : ''), (df > 0 ? '+' : '') + f1(df))); }
      const rm = el('button', null, 'Apagar'); rm.type = 'button';
      rm.addEventListener('click', () => {
        if (rm.dataset.c) { pesos = pesos.filter((x) => x.d !== p.d); S.set('pesos', pesos); renderPeso(); }
        else { rm.dataset.c = '1'; rm.textContent = 'Confirmar'; rm.style.color = 'var(--red-ink)'; setTimeout(() => { rm.dataset.c = ''; rm.textContent = 'Apagar'; rm.style.color = ''; }, 3000); }
      });
      r.append(d, k, rm); lb.append(r);
    });
  }
  function renderGrafico() {
    const box = $('p-graf'); box.replaceChildren();
    if (pesos.length < 2) { box.append(el('p', 'muted tiny', 'O gráfico aparece com 2 ou mais pesagens.')); $('p-legenda').textContent = ''; return; }
    const W = 340, H = 200, L = 34, R = 8, T = 10, B = 24;
    const plano = temPlano();
    const ini = plano && metas.d0 < pesos[0].d ? metas.d0 : pesos[0].d;
    const fim = pesos[pesos.length - 1].d > hoje() ? pesos[pesos.length - 1].d : hoje();
    const span = Math.max(7, dias(ini, fim));
    const ys = pesos.map((p) => p.kg).concat(plano ? [linhaAlvo(ini), linhaAlvo(fim)] : []);
    let lo = Math.floor(Math.min(...ys) - 0.5), hi = Math.ceil(Math.max(...ys) + 0.5);
    const X = (d) => L + (W - L - R) * dias(ini, d) / span, Y = (v) => T + (H - T - B) * (hi - v) / (hi - lo);
    const ns = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(ns, 'svg'); svg.setAttribute('viewBox', '0 0 ' + W + ' ' + H);
    const add = (tag, at) => { const e = document.createElementNS(ns, tag); for (const k in at) e.setAttribute(k, at[k]); svg.append(e); return e; };
    const stepY = hi - lo > 8 ? 2 : 1;
    for (let v = lo; v <= hi; v += stepY) {
      add('line', { x1: L, x2: W - R, y1: Y(v), y2: Y(v), stroke: '#e3d9cf', 'stroke-width': 1 });
      add('text', { x: L - 6, y: Y(v) + 4, 'text-anchor': 'end', 'font-size': 10, fill: '#7a6f66' }).textContent = v;
    }
    [ini, fim].forEach((d, i) => add('text', { x: X(d), y: H - 6, 'text-anchor': i ? 'end' : 'start', 'font-size': 10, fill: '#7a6f66' }).textContent = dISO(d).toLocaleDateString('pt-PT', { day: 'numeric', month: 'short' }));
    // linha alvo
    if (plano) {
    const dFimAlvo = new Date(dISO(metas.d0)); dFimAlvo.setDate(dFimAlvo.getDate() + Math.ceil((metas.p0 - metas.alvo) / metas.ritmo * 7));
    const pts = [metas.d0 > ini ? metas.d0 : ini];
    const fA = iso(dFimAlvo); if (fA > pts[0] && fA < fim) pts.push(fA); pts.push(fim);
    add('polyline', { points: pts.map((d) => X(d) + ',' + Y(linhaAlvo(d))).join(' '), fill: 'none', stroke: '#6f8f6a', 'stroke-width': 1.6, 'stroke-dasharray': '5 4' });
    }
    // média 7 dias
    add('polyline', { points: pesos.map((p) => X(p.d) + ',' + Y(media7(p.d))).join(' '), fill: 'none', stroke: '#D92D4A', 'stroke-width': 2.4, 'stroke-linejoin': 'round' });
    pesos.forEach((p) => add('circle', { cx: X(p.d), cy: Y(p.kg), r: 2.8, fill: '#fbf8f4', stroke: '#4a4644', 'stroke-width': 1.3 }));
    box.append(svg);
    $('p-legenda').textContent = 'Pontos: pesagens. Vermelho: média de 7 dias.' + (plano ? ' Tracejado: linha alvo (' + metas.ritmo.toLocaleString('pt-PT') + ' kg/semana até ' + f1(metas.alvo) + ' kg).' : ' Define o peso inicial e o alvo em Metas para ver a linha alvo.');
  }
  $('f-peso').addEventListener('submit', (e) => {
    e.preventDefault();
    const kg = num($('p-kg').value), d = $('p-data').value;
    if (!(kg >= 30 && kg <= 250)) { aviso('Peso inválido. Usa, por exemplo, 80,5.'); return; }
    if (!d) return;
    const existia = pesos.some((p) => p.d === d);
    guardaPeso(d, kg, $('p-nota').value.trim());
    $('p-kg').value = ''; $('p-nota').value = ''; $('p-data').value = hoje(); $('p-kg').blur();
    aviso((existia ? 'Atualizado: ' : 'Guardado: ') + f1(kg) + ' kg em ' + dataPT(d) + '.');
    renderPeso();
  });

  async function importaSaude() {
    let txt = '';
    try { txt = await navigator.clipboard.readText(); } catch (e) { txt = ''; }
    const n = txt ? importaTexto(txt) : null;
    if (n && resumoImport(n)) {
      S.set('ultSaude', new Date().toISOString());
      aviso('Importado da balança: ' + resumoImport(n) + '.');
      $('p-colar').hidden = true; renderPeso();
    } else {
      $('p-colar').hidden = false; $('p-colar-txt').focus();
      aviso('Não encontrei leituras na área de transferência. Corre primeiro o atalho "BitePlan balança", ou cola o texto aqui.');
    }
  }
  $('p-saude').addEventListener('click', importaSaude);

  /* ---------- balança via Raspberry Pi (repositório privado no GitHub) ---------- */
  const CAMPOS_PI = ['gord', 'musc', 'agua', 'osso', 'visc', 'prot', 'tmb', 'idade_met', 'imc', 'fc', 'imp'];
  let aSincronizar = false;
  async function sincronizaPi(manual) {
    const pi = S.get('pi', null);
    if (!pi || aSincronizar) return;
    aSincronizar = true;
    try {
      const r = await fetch('https://api.github.com/repos/' + pi.repo + '/contents/' + (pi.ficheiro || 'leituras.json'), {
        headers: { Authorization: 'Bearer ' + pi.token, Accept: 'application/vnd.github.raw+json', 'X-GitHub-Api-Version': '2022-11-28' }, cache: 'no-store'
      });
      if (r.status === 404) { if (manual) aviso('Ainda não há leituras no repositório. Pesa-te com o Pi ligado, ou corre "testar" no Pi.'); return; }
      if (r.status === 401 || r.status === 403) { aviso('O token do GitHub foi recusado. Confirma-o em Metas > Balança.'); return; }
      if (!r.ok) throw new Error(r.status);
      const j = await r.json();
      const desde = S.get('piDesde', '');
      let n = 0, testes = 0, maxT = desde;
      (j.leituras || []).filter((x) => x.t > desde).sort((a, b) => (a.t < b.t ? -1 : 1)).forEach((x) => {
        if (x.t > maxT) maxT = x.t;
        if (x.teste) { testes++; return; }
        const d = x.t.slice(0, 10);
        if (!(x.kg >= 30 && x.kg <= 250)) return;
        guardaPeso(d, x.kg);
        comp[d] = comp[d] || {};
        CAMPOS_PI.forEach((k) => { if (x[k] != null) comp[d][k] = x[k]; });
        n++;
      });
      S.set('comp', comp); S.set('piDesde', maxT); S.set('ultPi', new Date().toISOString());
      if (n) aviso('Balança: ' + n + (n === 1 ? ' pesagem nova.' : ' pesagens novas.'));
      else if (testes && manual) aviso('Ligação ao Pi a funcionar (recebida a leitura de teste).');
      else if (manual) aviso('Sem pesagens novas.');
      if (vista === 'peso') renderPeso();
    } catch (e) {
      if (manual) aviso('Não consegui ler o GitHub. Tens rede?');
    } finally { aSincronizar = false; }
  }
  $('p-pi').addEventListener('click', () => sincronizaPi(true));
  $('f-pi').addEventListener('submit', (e) => {
    e.preventDefault();
    const repo = $('pi-repo').value.trim().replace(/^https:\/\/github\.com\//, '').replace(/\/$/, ''), token = $('pi-token').value.trim();
    if (!repo && !token) { S.set('pi', null); aviso('Ligação à balança removida.'); return; }
    if (!/^[\w.-]+\/[\w.-]+$/.test(repo) || token.length < 20) { aviso('Falta o repositório (utilizador/nome) ou o token.'); return; }
    S.set('pi', { repo, token }); aviso('Guardado. A sincronizar…'); sincronizaPi(true);
  });
  document.addEventListener('visibilitychange', () => { if (!document.hidden) sincronizaPi(false); });
  $('p-colar-ok').addEventListener('click', () => {
    const n = importaTexto($('p-colar-txt').value);
    if (resumoImport(n)) { S.set('ultSaude', new Date().toISOString()); $('p-colar-txt').value = ''; $('p-colar').hidden = true; aviso('Importado: ' + resumoImport(n) + '.'); renderPeso(); }
    else aviso('Não reconheci leituras neste texto.');
  });

  /* ---------- metas ---------- */
  function renderMetas() {
    const pi = S.get('pi', null);
    $('pi-repo').value = pi ? pi.repo : ''; $('pi-token').value = pi ? pi.token : '';
    $('m-altura').value = vNum(metas.altura); $('m-kcal').value = vNum(metas.kcal); $('m-prot').value = vNum(metas.prot);
    $('m-p0').value = vNum(metas.p0); $('m-d0').value = metas.d0 || '';
    $('m-alvo').value = vNum(metas.alvo); $('m-ritmo').value = vNum(metas.ritmo);
    $('m-nasc').value = vNum(metas.nasc); $('m-sexo').value = metas.sexo || ''; $('m-ativ').value = metas.ativ ? String(metas.ativ) : '';
    const g = $('m-ref'); g.replaceChildren();
    CATS.forEach((c) => {
      ['kcal', 'g'].forEach((u, j) => {
        const l = el('label', 'fld'); l.append(el('span', null, CAT[c] + ' (' + u + ')'));
        const i = el('input'); i.inputMode = 'numeric'; i.id = 'm-' + c + j; i.value = metas.ref[c][j];
        i.addEventListener('input', somaRef); l.append(i); g.append(l);
      });
    });
    somaRef(); renderCalc();
  }
  function somaRef() {
    let k = 0, p = 0; CATS.forEach((c) => { k += num($('m-' + c + '0').value) || 0; p += num($('m-' + c + '1').value) || 0; });
    $('m-soma').textContent = 'Soma das refeições: ' + f0(k) + ' kcal e ' + f0(p) + ' g de proteína.';
  }

  // Kcal diárias: metabolismo basal (Mifflin-St Jeor) x atividade, menos o défice do ritmo (1 kg ≈ 7700 kcal).
  const KCAL_KG = 7700, KCAL_MIN = { m: 1500, f: 1200 }, PROT_KG = 1.6;
  // Usa a média de 7 dias das pesagens, ou o peso inicial se for mais recente.
  function pesoCalc() {
    const p0 = num($('m-p0').value), d0 = $('m-d0').value, u = pesos[pesos.length - 1];
    if (u && !(p0 > 0 && d0 > u.d)) return { kg: media7(u.d), txt: 'média das últimas pesagens' };
    return { kg: p0, txt: 'peso inicial' };
  }
  function calculaMetas() {
    const alt = num($('m-altura').value), nasc = num($('m-nasc').value), sexo = $('m-sexo').value, ativ = num($('m-ativ').value);
    const alvo = num($('m-alvo').value), ritmo = num($('m-ritmo').value), p = pesoCalc(), idade = new Date().getFullYear() - nasc;
    const falta = [];
    if (!(alt >= 100 && alt <= 230)) falta.push('altura');
    if (!(idade >= 0 && idade <= 110)) falta.push('ano de nascimento');
    if (!sexo) falta.push('sexo');
    if (!(ativ > 0)) falta.push('atividade');
    if (!(p.kg >= 30 && p.kg <= 250)) falta.push('peso inicial');
    if (!(alvo >= 30 && alvo <= 250)) falta.push('peso alvo');
    if (!(ritmo > 0)) falta.push('ritmo');
    if (falta.length) return { erro: 'Para calcular as kcal falta: ' + falta.join(', ') + '.' };
    if (idade < 18) return { erro: 'Este cálculo só serve para adultos.' };
    if (alvo / (alt / 100) ** 2 < 18.5) return { erro: 'O peso alvo fica abaixo do peso saudável para a tua altura (IMC inferior a 18,5). Escolhe um alvo mais alto.' };
    const basal = 10 * p.kg + 6.25 * alt - 5 * idade + (sexo === 'm' ? 5 : -161), manut = basal * ativ;
    const perder = p.kg > alvo, rMax = p.kg * 0.01, notas = [];
    let kcal = manut;
    if (perder) {
      kcal = manut - Math.min(ritmo, rMax) * KCAL_KG / 7;
      const min = Math.min(KCAL_MIN[sexo], manut);
      if (kcal < min) {
        kcal = min;
        notas.push('Esse ritmo pedia menos de ' + f0(KCAL_MIN[sexo]) + ' kcal, por isso parei no mínimo. Com estas kcal o ritmo fica em cerca de ' + fq((manut - kcal) * 7 / KCAL_KG) + ' kg/semana.');
      } else if (ritmo > rMax) notas.push('Limitei o ritmo a ' + fq(rMax) + ' kg/semana (1% do teu peso).');
    } else notas.push('Já estás no peso alvo ou abaixo, por isso são as kcal de manutenção.');
    kcal = Math.round(kcal / 10) * 10;
    const prot = Math.round(Math.min(p.kg * PROT_KG, kcal * 0.35 / 4) / 5) * 5;
    return { kcal, prot, manut, perder, peso: p, notas };
  }
  function renderCalc() {
    const r = calculaMetas();
    $('m-usar').hidden = !!r.erro;
    $('m-calc-n').textContent = r.erro ? '' : f0(r.kcal) + ' kcal · ' + f0(r.prot) + ' g proteína';
    $('m-calc-txt').textContent = r.erro || 'Estimativa com ' + f1(r.peso.kg) + ' kg (' + r.peso.txt + '). Manutenção: cerca de ' + f0(Math.round(r.manut / 10) * 10) + ' kcal' +
      (r.perder ? ', menos ' + f0(Math.round((r.manut - r.kcal) / 10) * 10) + ' por dia para perder peso.' : '.') + (r.notas.length ? ' ' + r.notas.join(' ') : '');
  }
  // Divide na proporção média das refeições do plano, para as opções encaixarem com poucos ajustes. O acerto fica no almoço.
  function reparte(total, campo, passo) {
    const med = {};
    CATS.forEach((c) => { const l = PLANO.filter((m) => m.t.includes(c)); med[c] = l.reduce((s, m) => s + m[campo], 0) / l.length; });
    const soma = CATS.reduce((s, c) => s + med[c], 0), r = {};
    CATS.forEach((c) => { r[c] = Math.round(total * med[c] / soma / passo) * passo; });
    r.al += total - CATS.reduce((s, c) => s + r[c], 0);
    return r;
  }
  function divide() {
    const k = Math.round(num($('m-kcal').value)), p = Math.round(num($('m-prot').value));
    if (!(k >= 400 && p >= 20)) { aviso('Preenche primeiro as kcal e a proteína por dia.'); return false; }
    const rk = reparte(k, 'kcal', 10), rp = reparte(p, 'prot', 5);
    CATS.forEach((c) => { $('m-' + c + '0').value = rk[c]; $('m-' + c + '1').value = rp[c]; });
    somaRef();
    return true;
  }
  ['m-altura', 'm-nasc', 'm-sexo', 'm-ativ', 'm-p0', 'm-d0', 'm-alvo', 'm-ritmo'].forEach((id) => $(id).addEventListener('input', renderCalc));
  $('m-usar').addEventListener('click', () => {
    const r = calculaMetas(); if (r.erro) return;
    $('m-kcal').value = r.kcal; $('m-prot').value = r.prot;
    if (divide()) aviso('Metas preenchidas. Podes corrigir e depois toca em Guardar metas.');
  });
  $('m-dividir').addEventListener('click', () => { if (divide()) aviso('Dividido pelas refeições. Toca em Guardar metas para ficar.'); });

  $('f-metas').addEventListener('submit', (e) => {
    e.preventDefault();
    const opt = (id) => { const v = num($(id).value); return isFinite(v) ? v : null; };
    const n = {
      altura: opt('m-altura'), kcal: num($('m-kcal').value), prot: num($('m-prot').value), p0: opt('m-p0'), d0: $('m-d0').value || null,
      alvo: opt('m-alvo'), ritmo: num($('m-ritmo').value), nasc: opt('m-nasc'), sexo: $('m-sexo').value, ativ: opt('m-ativ'), ref: {}
    };
    CATS.forEach((c) => { n.ref[c] = [num($('m-' + c + '0').value), num($('m-' + c + '1').value)]; });
    const ok = (n.altura == null || (n.altura >= 100 && n.altura <= 230)) && n.kcal > 0 && n.prot > 0 && (n.p0 == null || (n.p0 >= 30 && n.p0 <= 250)) &&
      (n.alvo == null || (n.alvo >= 30 && n.alvo <= 250)) && n.ritmo > 0 && (n.nasc == null || (n.nasc >= 1900 && n.nasc <= new Date().getFullYear())) && CATS.every((c) => n.ref[c][0] > 0 && n.ref[c][1] > 0);
    if (!ok) { aviso('Há um valor em falta ou inválido.'); return; }
    metas = n; S.set('metas', metas); aviso('Metas guardadas.');
  });

  /* ---------- exportar e importar ---------- */
  async function entregar(nome, tipo, txt) {
    const file = new File([txt], nome, { type: tipo });
    if (navigator.canShare && navigator.canShare({ files: [file] })) {
      try { await navigator.share({ files: [file], title: nome }); return; } catch (e) { if (e.name === 'AbortError') return; }
    }
    const a = el('a'); a.href = URL.createObjectURL(file); a.download = nome; document.body.append(a); a.click();
    setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
  }
  $('exp-csv').addEventListener('click', () => {
    if (!pesos.length) { aviso('Ainda não há pesos para exportar.'); return; }
    const csv = 'data;peso_kg;nota;gordura_pct\n' + pesos.map((p) => p.d + ';' + String(p.kg).replace('.', ',') + ';' + (p.nota || '').replace(/[;\n]/g, ' ') + ';' + (comp[p.d] && comp[p.d].gord != null ? String(comp[p.d].gord).replace('.', ',') : '')).join('\n') + '\n';
    entregar('pesos-' + hoje() + '.csv', 'text/csv', '\ufeff' + csv);
  });
  $('exp-json').addEventListener('click', () => {
    entregar('biteplan-backup-' + hoje() + '.json', 'application/json', JSON.stringify({ app: 'biteplan', v: 1, exportado: new Date().toISOString(), metas, pesos, comp, dia, favs: [...favs], minhas }, null, 1));
  });
  function dataCSV(s) {
    s = s.trim().replace(/^"|"$/g, '').split(/[ ,]/)[0];
    let m = s.match(/^(\d{4})-(\d{2})-(\d{2})/); if (m) return m[0];
    m = s.match(/^(\d{1,2})[/.-](\d{1,2})(?:[/.-](\d{2,4}))?$/);
    if (!m) return null;
    let y = m[3] ? +m[3] : new Date().getFullYear(); if (y < 100) y += 2000;
    let d = y + '-' + String(m[2]).padStart(2, '0') + '-' + String(m[1]).padStart(2, '0');
    if (!m[3] && d > hoje()) d = (y - 1) + d.slice(4);
    return d;
  }
  $('imp').addEventListener('change', async (e) => {
    const f = e.target.files[0]; e.target.value = ''; if (!f) return;
    const txt = (await f.text()).replace(/^\ufeff/, '');
    try {
      if (txt.trim().startsWith('{')) {
        const j = JSON.parse(txt);
        if (!['biteplan', 'biteme', 'bitewise', 'prato-leve'].includes(j.app)) throw new Error('x');
        (j.pesos || []).forEach((p) => { if (p.d && p.kg > 0) guardaPeso(p.d, p.kg, p.nota); });
        if (j.metas) { metas = Object.assign({}, DEF, j.metas, { ref: Object.assign({}, DEF.ref, j.metas.ref || {}) }); S.set('metas', metas); }
        if (j.dia) { Object.keys(j.dia).forEach((d) => { const ids = new Set((dia[d] || []).map((r) => r.id)); dia[d] = (dia[d] || []).concat(j.dia[d].filter((r) => !ids.has(r.id))); }); S.set('dia', dia); }
        (j.favs || []).forEach((x) => favs.add(x)); S.set('favs', [...favs]);
        if (Array.isArray(j.minhas)) { j.minhas.forEach((m) => { if (m && m.id && m.nome && Array.isArray(m.itens)) { minhas = minhas.filter((x) => x.id !== m.id); minhas.push(m); } }); S.set('minhas', minhas); reconstroiREF(); }
        if (j.comp) { Object.keys(j.comp).forEach((d) => { comp[d] = Object.assign({}, comp[d], j.comp[d]); }); S.set('comp', comp); }
        aviso('Backup importado: ' + (j.pesos || []).length + ' pesos.');
      } else {
        const n = importaTexto(txt);
        aviso(resumoImport(n) ? 'Importados: ' + resumoImport(n) + '.' : 'Não encontrei pesos neste ficheiro (formato: data;peso).');
      }
    } catch (err) { aviso('Este ficheiro não é um CSV de pesos nem um backup desta app.'); }
    renderMetas(); renderPeso(); renderLista();
  });

  /* ---------- navegação, folhas e avisos ---------- */
  let vista = 'inicio';
  function mostra(v) {
    if (v === 'pesquisa') { abrePesquisa(); return; }
    vista = v;
    document.querySelectorAll('.view').forEach((s) => { s.hidden = s.id !== 'v-' + v; });
    document.querySelectorAll('.tabbar button').forEach((b) => b.classList.toggle('on', b.dataset.v === v));
    if (v === 'inicio') renderLista();
    if (v === 'hoje') renderHoje();
    if (v === 'peso') renderPeso();
    if (v === 'ajustes') renderMetas();
    window.scrollTo(0, 0);
  }
  document.querySelectorAll('.tabbar button').forEach((b) => b.addEventListener('click', () => mostra(b.dataset.v)));
  $('btn-ajustes').addEventListener('click', () => mostra('ajustes'));
  $('btn-pesar').addEventListener('click', () => { mostra('peso'); setTimeout(() => $('p-kg').focus(), 80); });

  function abreSheet(id) {
    document.querySelectorAll('.sheet').forEach((s) => { if (s.id !== id) s.hidden = true; });
    $(id).hidden = false; document.body.style.overflow = 'hidden';
  }
  function fechaSheets() {
    document.querySelectorAll('.sheet').forEach((s) => { s.hidden = true; });
    document.body.style.overflow = '';
    if (vista === 'inicio') renderLista();
  }
  document.querySelectorAll('[data-fechar]').forEach((b) => b.addEventListener('click', () => {
    const sh = b.closest('.sheet');
    // do detalhe aberto a partir da pesquisa, volta à pesquisa
    if (sh.id === 's-ref' && voltarPesquisa) { voltarPesquisa = false; abreSheet('s-pesquisa'); return; }
    fechaSheets();
  }));
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') fechaSheets(); });

  let tTimer = 0;
  function aviso(msg, btns, ms) {
    $('toast-txt').textContent = msg;
    const b = $('toast-btns'); b.replaceChildren();
    (btns || []).forEach((x) => {
      const e = x.href ? el('a', null, x.txt) : el('button', null, x.txt);
      if (x.href) { e.href = x.href; e.target = '_blank'; e.rel = 'noopener'; } else { e.type = 'button'; e.addEventListener('click', () => { x.fn(); $('toast').hidden = true; }); }
      b.append(e);
    });
    const ok = el('button', 'sec', 'OK'); ok.type = 'button'; ok.addEventListener('click', () => { $('toast').hidden = true; }); b.append(ok);
    $('toast').hidden = false;
    clearTimeout(tTimer); tTimer = setTimeout(() => { $('toast').hidden = true; }, ms || 4000);
  }

  mostra('inicio');
  sincronizaPi(false);
  if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(() => {});
})();
