'use strict';

/* ============================================================
   냉장고 식단 — 식재료 관리 + 식단 기록 + 칼로리 계산
   데이터는 이 기기(브라우저 localStorage)에만 저장됩니다.
   ============================================================ */

const STORE_KEY = 'fridge-meal-v1';
const SLOTS = [['breakfast', '아침', '🌅'], ['lunch', '점심', '☀️'], ['dinner', '저녁', '🌙'], ['snack', '간식', '🍪']];
const LOCATIONS = ['냉장', '냉동', '실온'];
const UNITS = ['g', 'ml', '개', '팩', '봉', '병', '캔'];
const STORES = { coupang: '쿠팡', kurly: '컬리', other: '기타' };
const WEEK = ['일', '월', '화', '수', '목', '금', '토'];

// 100g당 대략적인 칼로리 (생것 기준 참고값). 식재료 화면에서 직접 고칠 수 있어요.
// unitWeight: 1개당 대략 무게(g)
const FOOD_DB = {
  '계란': { kcal: 143, unitWeight: 50 }, '달걀': { kcal: 143, unitWeight: 50 },
  '대란': { kcal: 143, unitWeight: 55 }, '특란': { kcal: 143, unitWeight: 63 }, '왕란': { kcal: 143, unitWeight: 70 },
  '밥': { kcal: 130 }, '쌀밥': { kcal: 130 }, '현미밥': { kcal: 120 }, '쌀': { kcal: 360 },
  '닭가슴살': { kcal: 120 }, '두부': { kcal: 80 }, '우유': { kcal: 64 },
  '바나나': { kcal: 89, unitWeight: 120 }, '사과': { kcal: 52, unitWeight: 200 }, '귤': { kcal: 53, unitWeight: 80 },
  '딸기': { kcal: 32 }, '블루베리': { kcal: 57 }, '아보카도': { kcal: 160, unitWeight: 150 },
  '감자': { kcal: 77, unitWeight: 150 }, '고구마': { kcal: 86, unitWeight: 150 },
  '양파': { kcal: 40, unitWeight: 200 }, '당근': { kcal: 41, unitWeight: 150 }, '양배추': { kcal: 25 },
  '브로콜리': { kcal: 34 }, '시금치': { kcal: 23 }, '토마토': { kcal: 18, unitWeight: 150 }, '방울토마토': { kcal: 18, unitWeight: 15 },
  '오이': { kcal: 15, unitWeight: 200 }, '애호박': { kcal: 17, unitWeight: 300 }, '양송이': { kcal: 22 },
  '대파': { kcal: 32 }, '마늘': { kcal: 149, unitWeight: 5 }, '파프리카': { kcal: 30, unitWeight: 150 }, '양상추': { kcal: 15 },
  '김치': { kcal: 20 }, '연어': { kcal: 208 }, '고등어': { kcal: 205 }, '새우': { kcal: 85 },
  '식빵': { kcal: 265, unitWeight: 35 }, '오트밀': { kcal: 389 }, '파스타': { kcal: 371 },
  '올리브유': { kcal: 884 }, '버터': { kcal: 717 }, '땅콩버터': { kcal: 588 }, '꿀': { kcal: 304 },
  '설탕': { kcal: 387 }, '아몬드': { kcal: 579 }
};

/* ---------- 유틸 ---------- */
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
const num = v => { if (v === '' || v == null) return null; const n = parseFloat(String(v).replace(/,/g, '')); return Number.isFinite(n) ? n : null; };
const round = (n, d = 2) => Math.round(n * 10 ** d) / 10 ** d;
const fmt = n => n == null ? '' : String(round(n));
const ymd = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const parseYmd = s => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
const today = () => ymd(new Date());
const addDays = (s, n) => { const d = parseYmd(s); d.setDate(d.getDate() + n); return ymd(d); };
const daysLeft = s => s ? Math.round((parseYmd(s) - parseYmd(today())) / 86400000) : null;
const safeUrl = u => /^https?:\/\//i.test(String(u || '').trim()) ? String(u).trim() : '';
const josa = (w, withJong, without) => {
  const c = w.charCodeAt(w.length - 1);
  if (c < 0xAC00 || c > 0xD7A3) return `${withJong}(${without})`;
  return (c - 0xAC00) % 28 ? withJong : without;
};
const shopUrl = (store, name) => store === 'kurly'
  ? `https://www.kurly.com/search?sword=${encodeURIComponent(name)}`
  : `https://www.coupang.com/np/search?q=${encodeURIComponent(name)}`;

function lookupFood(name) {
  name = (name || '').trim();
  if (!name) return null;
  if (FOOD_DB[name]) return { key: name, ...FOOD_DB[name] };
  // "무항생제 대란 계란 30구" 처럼 이름 안에 포함된 가장 긴 키
  let best = null;
  for (const k of Object.keys(FOOD_DB)) if (name.includes(k) && (!best || k.length > best.length)) best = k;
  return best ? { key: best, ...FOOD_DB[best] } : null;
}

/* ---------- 저장소 ---------- */
function load() {
  try {
    const s = JSON.parse(localStorage.getItem(STORE_KEY));
    if (s && Array.isArray(s.ingredients)) return { ingredients: [], meals: [], shopping: [], ...s };
  } catch (e) { /* 무시 */ }
  return { ingredients: [], meals: [], shopping: [], lastBackup: null };
}
function save() {
  try { localStorage.setItem(STORE_KEY, JSON.stringify(state)); }
  catch (e) { toast('저장에 실패했어요. 저장공간을 확인해주세요.'); }
}

let state = load();
const ui = { tab: 'meals', date: today(), search: '' };
const ingById = id => state.ingredients.find(i => i.id === id);

/* ---------- 칼로리 ---------- */
function gramsOf(amount, unit, unitWeight) {
  if (amount == null) return null;
  if (unit === 'g' || unit === 'ml') return amount;
  return unitWeight ? amount * unitWeight : null;
}
function itemKcal(it) {
  const g = gramsOf(it.amount, it.unit, it.unitWeight);
  return g != null && it.kcal100 != null ? g * it.kcal100 / 100 : null;
}
function mealKcal(m) {
  if (m.kcalOverride != null) return m.kcalOverride;
  let s = 0, any = false;
  for (const it of m.items) { const k = itemKcal(it); if (k != null) { s += k; any = true; } }
  return any ? s : null;
}
const dayKcal = date => state.meals.filter(m => m.date === date).reduce((s, m) => s + (mealKcal(m) || 0), 0);

/* ---------- 재고 ---------- */
function applyStock(meal, sign) {
  if (meal.deduct === false) return [];
  const touched = [];
  for (const it of meal.items) {
    if (!it.ingredientId || !it.amount) continue;
    const ing = ingById(it.ingredientId);
    if (!ing) continue;
    ing.qty = round(Math.max(0, (ing.qty || 0) + sign * it.amount));
    touched.push(ing);
  }
  return touched;
}
const isLow = i => (i.qty || 0) <= (i.minQty || 0);

function addToShopping(ing) {
  const name = typeof ing === 'string' ? ing : ing.name;
  const ingredientId = typeof ing === 'string' ? null : ing.id;
  if (state.shopping.some(s => !s.done && (ingredientId ? s.ingredientId === ingredientId : s.name === name))) return;
  state.shopping.push({ id: uid(), name, ingredientId, store: typeof ing === 'string' ? 'other' : (ing.store || 'other'), done: false, createdAt: Date.now() });
  save();
}

/* ---------- 토스트 / 시트 ---------- */
let toastTimer;
function toast(msg) {
  const t = $('#toast');
  t.textContent = msg; t.classList.add('show');
  clearTimeout(toastTimer); toastTimer = setTimeout(() => t.classList.remove('show'), 2200);
}
const sheet = $('#sheet');
function openSheet(html, mount) {
  sheet.innerHTML = '';
  const inner = document.createElement('div');
  inner.className = 'sheet-inner';
  inner.innerHTML = html;
  sheet.appendChild(inner);
  if (!sheet.open) sheet.showModal();
  inner.addEventListener('click', e => { if (e.target.closest('[data-sa="close"]')) closeSheet(); });
  mount && mount(inner);
}
function closeSheet() { if (sheet.open) sheet.close(); }
sheet.addEventListener('click', e => { if (e.target === sheet) closeSheet(); });
const sheetHead = title => `<div class="sheet-head"><h2>${title}</h2><button type="button" class="icon-btn" data-sa="close" aria-label="닫기">✕</button></div>`;
const options = (list, sel) => list.map(([v, l]) => `<option value="${esc(v)}" ${v === sel ? 'selected' : ''}>${esc(l)}</option>`).join('');

/* ============================================================
   화면: 식단
   ============================================================ */
function viewMeals() {
  const d = parseYmd(ui.date);
  const label = `${d.getMonth() + 1}월 ${d.getDate()}일 (${WEEK[d.getDay()]})`;
  const mon = addDays(ui.date, -((d.getDay() + 6) % 7));
  let strip = '', weekSum = 0, weekDays = 0;
  for (let i = 0; i < 7; i++) {
    const ds = addDays(mon, i), dd = parseYmd(ds);
    const has = state.meals.some(m => m.date === ds);
    if (has) { weekSum += dayKcal(ds); weekDays++; }
    strip += `<button class="day ${ds === ui.date ? 'sel' : ''} ${ds === today() ? 'today' : ''}" data-action="set-date" data-date="${ds}">
      <span>${WEEK[dd.getDay()]}</span><b>${dd.getDate()}</b><i class="${has ? 'dot' : ''}"></i></button>`;
  }

  const expiring = state.ingredients
    .filter(i => i.qty > 0 && i.expiry && daysLeft(i.expiry) <= 3)
    .sort((a, b) => a.expiry.localeCompare(b.expiry));

  let html = `
    <div class="date-nav">
      <button class="icon-btn" data-action="shift-date" data-n="-7" aria-label="이전 주">‹</button>
      <label class="date-label">${label} ▾<input type="date" id="date-pick" value="${ui.date}"></label>
      <button class="icon-btn" data-action="shift-date" data-n="7" aria-label="다음 주">›</button>
      ${ui.date !== today() ? `<button class="chip" data-action="set-date" data-date="${today()}">오늘</button>` : ''}
    </div>
    <div class="week">${strip}</div>
    ${expiring.length ? `<div class="banner">⏰ 유통기한 임박: ${expiring.slice(0, 5).map(i => `<b>${esc(i.name)}</b>(${dLabel(daysLeft(i.expiry))})`).join(', ')}</div>` : ''}
    <div class="summary">
      <div><small>이날 섭취</small><b>${Math.round(dayKcal(ui.date)).toLocaleString()} kcal</b></div>
      <div><small>이번 주 하루 평균</small><b>${weekDays ? Math.round(weekSum / weekDays).toLocaleString() : 0} kcal</b></div>
    </div>`;

  for (const [key, label2, emo] of SLOTS) {
    const ms = state.meals.filter(m => m.date === ui.date && m.slot === key);
    const k = ms.reduce((s, m) => s + (mealKcal(m) || 0), 0);
    html += `<section class="card slot">
      <div class="slot-head"><h3>${emo} ${label2}</h3><span class="kcal">${k ? Math.round(k) + ' kcal' : ''}</span></div>
      ${ms.map(m => {
        const title = m.menu || m.items.map(i => i.name).join(', ') || '(내용 없음)';
        const sub = m.items.map(i => `${i.name} ${fmt(i.amount)}${i.amount != null ? i.unit : ''}`).join(' · ');
        const mk = mealKcal(m);
        return `<button class="meal" data-action="edit-meal" data-id="${m.id}">
          <div><div class="meal-title">${esc(title)}</div>${sub ? `<div class="meal-sub">${esc(sub)}</div>` : ''}</div>
          <span class="kcal">${mk != null ? Math.round(mk) : ''}</span></button>`;
      }).join('')}
      <button class="add-meal" data-action="add-meal" data-slot="${key}">+ ${label2} 추가</button>
    </section>`;
  }
  return html;
}
const dLabel = d => d < 0 ? '지남' : d === 0 ? 'D-day' : `D-${d}`;

function openMealSheet(meal, slot) {
  const editing = !!meal;
  const m = meal ? JSON.parse(JSON.stringify(meal))
    : { id: uid(), date: ui.date, slot, menu: '', items: [], kcalOverride: null, memo: '', deduct: true };
  let rows = m.items.map(it => ({ ...it }));
  const avail = state.ingredients.filter(i => i.qty > 0)
    .sort((a, b) => (a.expiry || '9999').localeCompare(b.expiry || '9999') || a.name.localeCompare(b.name, 'ko'));
  const names = [...new Set([...state.ingredients.map(i => i.name), ...Object.keys(FOOD_DB)])];

  openSheet(`
    ${sheetHead(editing ? '식사 수정' : '식사 추가')}
    <div class="grid2">
      <label>날짜<input type="date" name="date" value="${m.date}"></label>
      <label>끼니<select name="slot">${options(SLOTS.map(s => [s[0], s[1]]), m.slot)}</select></label>
    </div>
    <label>메뉴 (생각 안 나면 비워두세요)<input name="menu" value="${esc(m.menu)}" placeholder="예: 김치볶음밥"></label>
    <div class="field-label">사용한 재료 — 냉장고에서 고르기</div>
    ${avail.length
      ? `<div class="chips">${avail.map(i => `<button type="button" class="chip" data-sa="pick" data-id="${i.id}">${esc(i.name)} <small>${fmt(i.qty)}${esc(i.unit)}</small></button>`).join('')}</div>`
      : '<p class="hint">재고가 있는 식재료가 없어요. 아래에서 직접 입력할 수 있어요.</p>'}
    <div id="item-rows"></div>
    <button type="button" class="btn ghost full" data-sa="add-row">+ 재료 직접 입력</button>
    <datalist id="ing-names">${names.map(n => `<option value="${esc(n)}">`).join('')}</datalist>
    <div class="kcal-box"><span>자동 계산 칼로리</span><b id="auto-kcal">-</b></div>
    <label>칼로리 직접 입력 (선택 · 입력하면 자동 계산 대신 사용)<input name="kcalOverride" inputmode="decimal" value="${fmt(m.kcalOverride)}" placeholder="kcal"></label>
    <label class="check"><input type="checkbox" name="deduct" ${m.deduct !== false ? 'checked' : ''}> 사용량만큼 재고에서 빼기</label>
    <label>메모<input name="memo" value="${esc(m.memo)}"></label>
    <div class="actions">
      ${editing ? '<button type="button" class="btn danger" data-sa="delete">삭제</button>' : ''}
      <button type="button" class="btn primary grow" data-sa="save">저장</button>
    </div>
  `, root => {
    const box = $('#item-rows', root);

    const rowKcal = r => itemKcal(r);
    const updateTotal = () => {
      let s = 0, any = false;
      rows.forEach(r => { const k = rowKcal(r); if (k != null) { s += k; any = true; } });
      $('#auto-kcal', root).textContent = any ? `${Math.round(s)} kcal` : '-';
    };
    const link = r => {
      const ing = state.ingredients.find(i => i.name === r.name.trim());
      if (ing) {
        Object.assign(r, { ingredientId: ing.id, unit: ing.unit, kcal100: ing.kcal100 ?? null, unitWeight: ing.unitWeight ?? null });
      } else {
        const f = lookupFood(r.name);
        r.ingredientId = null;
        r.kcal100 = f ? f.kcal : null;
        r.unitWeight = f && f.unitWeight ? f.unitWeight : null;
      }
    };
    const renderRows = () => {
      box.innerHTML = rows.map((r, idx) => {
        const ing = r.ingredientId ? ingById(r.ingredientId) : null;
        const k = rowKcal(r);
        let note = '';
        if (ing) note = `냉장고 재고 ${fmt(ing.qty)}${esc(ing.unit)}`;
        else if (r.name && r.kcal100 == null) note = '칼로리 정보 없음 — 식재료로 등록하면 계산돼요';
        else if (r.name && k == null && r.amount != null) note = '이 단위는 1개당 무게를 알아야 계산돼요 (g으로 입력해보세요)';
        return `<div class="item-row" data-idx="${idx}">
          <input class="r-name" list="ing-names" value="${esc(r.name)}" placeholder="재료명">
          <input class="r-amt" inputmode="decimal" value="${fmt(r.amount)}" placeholder="양">
          <select class="r-unit" ${r.ingredientId ? 'disabled' : ''}>${options(UNITS.map(u => [u, u]), r.unit)}</select>
          <span class="r-kcal">${k != null ? Math.round(k) + 'kcal' : ''}</span>
          <button type="button" class="icon-btn" data-sa="rm-row" aria-label="삭제">✕</button>
          ${note ? `<div class="r-note">${note}</div>` : ''}
        </div>`;
      }).join('');
      $$('.chip[data-sa="pick"]', root).forEach(c => c.classList.toggle('on', rows.some(r => r.ingredientId === c.dataset.id)));
      updateTotal();
    };
    renderRows();

    box.addEventListener('input', e => {
      const rowEl = e.target.closest('.item-row'); if (!rowEl) return;
      const r = rows[+rowEl.dataset.idx];
      if (e.target.classList.contains('r-amt')) {
        r.amount = num(e.target.value);
        const k = rowKcal(r);
        $('.r-kcal', rowEl).textContent = k != null ? Math.round(k) + 'kcal' : '';
        updateTotal();
      } else if (e.target.classList.contains('r-name')) {
        r.name = e.target.value;
      }
    });
    box.addEventListener('change', e => {
      const rowEl = e.target.closest('.item-row'); if (!rowEl) return;
      const r = rows[+rowEl.dataset.idx];
      if (e.target.classList.contains('r-name')) { r.name = e.target.value; link(r); renderRows(); }
      if (e.target.classList.contains('r-unit')) { r.unit = e.target.value; renderRows(); }
    });

    root.addEventListener('click', e => {
      const b = e.target.closest('[data-sa]'); if (!b) return;
      const act = b.dataset.sa;
      if (act === 'pick') {
        const ing = ingById(b.dataset.id);
        let idx = rows.findIndex(r => r.ingredientId === ing.id);
        if (idx < 0) {
          rows.push({ ingredientId: ing.id, name: ing.name, amount: null, unit: ing.unit, kcal100: ing.kcal100 ?? null, unitWeight: ing.unitWeight ?? null });
          idx = rows.length - 1;
          renderRows();
        }
        $(`.item-row[data-idx="${idx}"] .r-amt`, root)?.focus();
      }
      if (act === 'add-row') {
        rows.push({ ingredientId: null, name: '', amount: null, unit: 'g', kcal100: null, unitWeight: null });
        renderRows();
        $(`.item-row[data-idx="${rows.length - 1}"] .r-name`, root)?.focus();
      }
      if (act === 'rm-row') { rows.splice(+b.closest('.item-row').dataset.idx, 1); renderRows(); }
      if (act === 'delete') {
        if (!confirm('이 식사 기록을 삭제할까요?\n빼두었던 재고는 다시 돌려놓아요.')) return;
        applyStock(meal, +1);
        state.meals = state.meals.filter(x => x.id !== meal.id);
        save(); closeSheet(); render(); toast('삭제했어요');
      }
      if (act === 'save') {
        const val = n => $(`[name="${n}"]`, root);
        m.date = val('date').value || ui.date;
        m.slot = val('slot').value;
        m.menu = val('menu').value.trim();
        m.memo = val('memo').value.trim();
        m.kcalOverride = num(val('kcalOverride').value);
        m.deduct = val('deduct').checked;
        // 이름만 입력하고 change 이벤트 전에 저장한 경우도 연결
        rows.forEach(r => { if (r.name.trim() && !r.ingredientId && r.kcal100 == null) link(r); });
        m.items = rows.filter(r => r.name.trim()).map(r => ({
          ingredientId: r.ingredientId || null, name: r.name.trim(), amount: r.amount, unit: r.unit,
          kcal100: r.kcal100 ?? null, unitWeight: r.unitWeight ?? null
        }));
        if (!m.menu && !m.items.length) { toast('메뉴나 재료를 하나 이상 입력해주세요'); return; }

        if (editing) {
          applyStock(meal, +1);
          state.meals = state.meals.map(x => x.id === m.id ? m : x);
        } else {
          state.meals.push(m);
        }
        const touched = applyStock(m, -1);
        ui.date = m.date;
        save(); closeSheet(); render();
        toast(editing ? '수정했어요' : '기록했어요');
        promptRestock(touched);
      }
    });
  });
}

/* ---------- 다 쓴 재료 → 구매 유도 ---------- */
function promptRestock(touched) {
  const seen = new Set();
  const queue = touched.filter(ing => {
    if (seen.has(ing.id)) return false; seen.add(ing.id);
    return isLow(ing) && !state.shopping.some(s => !s.done && s.ingredientId === ing.id);
  });
  if (queue.length) setTimeout(() => showRestock(queue), 250);
}
function showRestock(queue) {
  const ing = queue.shift(); if (!ing) return;
  const out = (ing.qty || 0) <= 0;
  const stores = ing.store === 'kurly' ? ['kurly', 'coupang'] : ['coupang', 'kurly'];
  const saved = safeUrl(ing.buyUrl);
  openSheet(`
    <div class="restock">
      <div class="big">🛒</div>
      <h2>${esc(ing.name)}${josa(ing.name, '을', '를')} ${out ? '다 썼어요' : '얼마 안 남았어요'}</h2>
      <p class="hint">${out ? '' : `남은 양 ${fmt(ing.qty)}${esc(ing.unit)} · `}구매하시겠어요?</p>
      ${saved ? `<a class="btn primary full" href="${esc(saved)}" target="_blank" rel="noopener" data-sa="go">저장해둔 상품 열기</a>` : ''}
      ${stores.map(s => `<a class="btn ${s} full" href="${shopUrl(s, ing.name)}" target="_blank" rel="noopener" data-sa="go">${STORES[s]}에서 찾기</a>`).join('')}
      <button type="button" class="btn ghost full" data-sa="list">장보기 목록에만 추가</button>
      <button type="button" class="btn text full" data-sa="skip">괜찮아요</button>
    </div>`, root => {
    const next = () => { closeSheet(); render(); if (queue.length) setTimeout(() => showRestock(queue), 200); };
    root.addEventListener('click', e => {
      const b = e.target.closest('[data-sa]'); if (!b) return;
      const act = b.dataset.sa;
      if (act === 'go' || act === 'list') { addToShopping(ing); }
      if (act === 'go') setTimeout(next, 400);
      if (act === 'list') { toast('장보기 목록에 추가했어요'); next(); }
      if (act === 'skip') next();
    });
  });
}

/* ============================================================
   화면: 식재료
   ============================================================ */
function viewInventory() {
  return `
    <div class="toolbar">
      <input type="search" id="inv-search" placeholder="🔍 재료 검색" value="${esc(ui.search)}">
      <button class="btn primary" data-action="add-ing">+ 추가</button>
    </div>
    <button class="btn ghost full" data-action="bulk-add">📋 주문내역 붙여넣어 한 번에 추가 (쿠팡·컬리)</button>
    <div id="inv-list">${invList()}</div>`;
}
function invList() {
  if (!state.ingredients.length) {
    return `<div class="empty"><div class="big">🥬</div><p>아직 등록된 식재료가 없어요.<br>위의 <b>+ 추가</b>나 <b>붙여넣기</b>로 시작해보세요.</p></div>`;
  }
  const q = ui.search.trim();
  const list = state.ingredients.filter(i => !q || i.name.includes(q)).sort((a, b) => a.name.localeCompare(b.name, 'ko'));
  if (!list.length) return `<p class="empty">"${esc(q)}"에 해당하는 재료가 없어요.</p>`;
  let html = '';
  const lowCount = list.filter(isLow).length;
  if (!q && lowCount) html += `<div class="banner">🔻 다 썼거나 부족한 재료 <b>${lowCount}개</b> — 빨간색으로 표시돼요</div>`;
  for (const loc of LOCATIONS) {
    const items = list.filter(i => (i.location || '냉장') === loc);
    if (!items.length) continue;
    html += `<h3 class="group">${loc} <span>${items.length}</span></h3><ul class="list">${items.map(ingRow).join('')}</ul>`;
  }
  return html;
}
function ingRow(i) {
  const d = daysLeft(i.expiry);
  let badge = '';
  if (isLow(i)) badge = `<span class="badge danger">${(i.qty || 0) <= 0 ? '다 씀' : '부족'}</span>`;
  else if (d != null && d <= 3) badge = `<span class="badge ${d < 0 ? 'danger' : 'warn'}">${dLabel(d)}</span>`;
  else if (d != null) badge = `<span class="badge muted">~${parseYmd(i.expiry).getMonth() + 1}/${parseYmd(i.expiry).getDate()}</span>`;
  const sub = [STORES[i.store] && i.store !== 'other' ? STORES[i.store] : '', i.kcal100 != null ? `${fmt(i.kcal100)}kcal/100g` : ''].filter(Boolean).join(' · ');
  return `<li class="row ${isLow(i) ? 'low' : ''}" data-action="edit-ing" data-id="${i.id}">
    <div class="row-main"><div class="name">${esc(i.name)}</div>${sub ? `<div class="sub">${esc(sub)}</div>` : ''}</div>
    <div class="row-side"><div class="qty">${fmt(i.qty || 0)}${esc(i.unit)}</div>${badge}</div>
  </li>`;
}

function openIngSheet(ing, preset = {}, onSaved) {
  const editing = !!ing;
  const v = ing ? { ...ing } : { name: '', qty: null, unit: 'g', location: '냉장', store: 'other', expiry: '', minQty: null, unitWeight: null, kcal100: null, buyUrl: '', ...preset };
  openSheet(`
    ${sheetHead(editing ? '식재료 수정' : '식재료 추가')}
    <label>이름<input name="name" list="food-names" value="${esc(v.name)}" placeholder="예: 닭가슴살"></label>
    <datalist id="food-names">${Object.keys(FOOD_DB).map(n => `<option value="${esc(n)}">`).join('')}</datalist>
    <div class="grid2">
      <label>현재 수량<input name="qty" inputmode="decimal" value="${fmt(v.qty)}" placeholder="0"></label>
      <label>단위<select name="unit">${options(UNITS.map(u => [u, u]), v.unit)}</select></label>
    </div>
    <label class="uw ${['g', 'ml'].includes(v.unit) ? 'hidden' : ''}"><span class="uw-label">1${esc(v.unit)}</span>당 무게 g (칼로리 계산용)<input name="unitWeight" inputmode="decimal" value="${fmt(v.unitWeight)}" placeholder="예: 계란 1개 ≈ 50"></label>
    <div class="grid2">
      <label>보관<select name="location">${options(LOCATIONS.map(l => [l, l]), v.location)}</select></label>
      <label>구매처<select name="store">${options(Object.entries(STORES), v.store)}</select></label>
    </div>
    <div class="grid2">
      <label>유통기한<input type="date" name="expiry" value="${esc(v.expiry || '')}"></label>
      <label>이만큼 남으면 알림<input name="minQty" inputmode="decimal" value="${fmt(v.minQty)}" placeholder="0 (다 쓰면)"></label>
    </div>
    <label>100g당 칼로리 (kcal)<input name="kcal100" inputmode="decimal" value="${fmt(v.kcal100)}" placeholder="모르면 비워두세요"></label>
    <p class="hint" id="kcal-hint"></p>
    <label>상품 링크 (선택 · 재구매할 때 바로 열려요)<input name="buyUrl" type="url" value="${esc(v.buyUrl || '')}" placeholder="https://www.coupang.com/vp/products/..."></label>
    <div class="actions">
      ${editing ? '<button type="button" class="btn danger" data-sa="delete">삭제</button>' : ''}
      ${editing ? `<a class="btn" href="${esc(safeUrl(v.buyUrl) || shopUrl(v.store, v.name))}" target="_blank" rel="noopener">구매</a>` : ''}
      <button type="button" class="btn primary grow" data-sa="save">저장</button>
    </div>
  `, root => {
    const f = n => $(`[name="${n}"]`, root);
    const hint = () => {
      const food = lookupFood(f('name').value);
      $('#kcal-hint', root).textContent = food
        ? `참고값: ${food.key} 약 ${food.kcal}kcal/100g${food.unitWeight ? ` · 1개 약 ${food.unitWeight}g` : ''} (대략값)` : '';
      return food;
    };
    hint();
    f('name').addEventListener('change', () => {
      const food = hint();
      if (!food) return;
      if (!f('kcal100').value) f('kcal100').value = food.kcal;
      if (!f('unitWeight').value && food.unitWeight) f('unitWeight').value = food.unitWeight;
    });
    f('unit').addEventListener('change', () => {
      const u = f('unit').value;
      $('.uw', root).classList.toggle('hidden', ['g', 'ml'].includes(u));
      $('.uw-label', root).textContent = '1' + u;
    });
    root.addEventListener('click', e => {
      const b = e.target.closest('[data-sa]'); if (!b) return;
      if (b.dataset.sa === 'delete') {
        if (!confirm(`'${ing.name}'을(를) 삭제할까요?`)) return;
        state.ingredients = state.ingredients.filter(x => x.id !== ing.id);
        state.shopping = state.shopping.filter(s => s.ingredientId !== ing.id);
        save(); closeSheet(); render(); toast('삭제했어요');
      }
      if (b.dataset.sa === 'save') {
        const name = f('name').value.trim();
        if (!name) { toast('이름을 입력해주세요'); f('name').focus(); return; }
        const data = {
          name, qty: num(f('qty').value) ?? 0, unit: f('unit').value, location: f('location').value,
          store: f('store').value, expiry: f('expiry').value || '', minQty: num(f('minQty').value),
          unitWeight: ['g', 'ml'].includes(f('unit').value) ? null : num(f('unitWeight').value),
          kcal100: num(f('kcal100').value), buyUrl: safeUrl(f('buyUrl').value)
        };
        let saved;
        if (editing) { saved = Object.assign(ing, data); }
        else { saved = { id: uid(), createdAt: Date.now(), ...data }; state.ingredients.push(saved); }
        // 다시 채웠으면 장보기 목록에서 정리
        if (!isLow(saved)) state.shopping.forEach(s => { if (s.ingredientId === saved.id && !s.done) s.done = true; });
        save(); closeSheet(); render(); toast(editing ? '수정했어요' : '추가했어요');
        onSaved && onSaved(saved);
      }
    });
  });
}

/* ---------- 주문내역 붙여넣기 ---------- */
const MEASURE = { g: 1, kg: 1000, ml: 1, l: 1000 };
function parseLine(raw) {
  let line = raw.replace(/^[\s\-•*·▶✔✓]+/, '').trim();
  if (!line) return null;
  let mult = 1;
  const mm = line.match(/\s*[x×X*]\s*(\d+)\s*$/);
  if (mm) { mult = +mm[1]; line = line.slice(0, mm.index).trim(); }
  const re = /(\d+(?:[.,]\d+)?)\s*(kg|g|ml|l|개입|개|구|팩|봉지|봉|병|캔|입|알|ea)/gi;
  const toks = [...line.matchAll(re)].map(m => ({ n: parseFloat(m[1].replace(',', '.')), u: m[2].toLowerCase(), idx: m.index }));
  if (!toks.length) {
    const bare = line.match(/^(.*?)\s+(\d+(?:\.\d+)?)$/);
    if (bare) return { name: bare[1].trim(), qty: +bare[2] * mult, unit: '개' };
    return { name: line, qty: mult, unit: '개' };
  }
  const name = line.slice(0, toks[0].idx).replace(/[,\s(\[]+$/, '').trim() || line;
  const mi = toks.findIndex(t => t.u in MEASURE);
  if (mi >= 0) {
    const m = toks[mi];
    let qty = m.n * MEASURE[m.u];
    toks.slice(mi + 1).forEach(t => { if (!(t.u in MEASURE)) qty *= t.n; });
    return { name, qty: round(qty * mult), unit: m.u === 'ml' || m.u === 'l' ? 'ml' : 'g' };
  }
  const normUnit = u => ({ 구: '개', 개입: '개', 입: '개', 알: '개', ea: '개', 봉지: '봉' }[u] || u);
  const qty = toks.reduce((p, t) => p * t.n, 1);
  return { name, qty: round(qty * mult), unit: UNITS.includes(normUnit(toks[0].u)) ? normUnit(toks[0].u) : '개' };
}

function openBulkSheet() {
  openSheet(`
    ${sheetHead('한 번에 추가')}
    <p class="hint">쿠팡·컬리 주문 상세에서 상품명을 복사해 한 줄에 하나씩 붙여넣으세요. 수량은 자동으로 읽어요.<br>예) <b>무항생제 대란 30구</b> · <b>우유 900ml x 2</b> · <b>닭가슴살 1kg</b> · <b>양파 3</b></p>
    <textarea id="bulk-text" placeholder="닭가슴살 1kg&#10;계란 30구&#10;우유 900ml, 2개&#10;양파 3개"></textarea>
    <div class="grid2">
      <label>구매처<select id="bulk-store">${options(Object.entries(STORES), 'coupang')}</select></label>
      <label>보관<select id="bulk-loc">${options(LOCATIONS.map(l => [l, l]), '냉장')}</select></label>
    </div>
    <ul class="preview" id="bulk-preview"></ul>
    <p class="hint">같은 이름·단위의 재료가 이미 있으면 수량이 더해져요. 이름이나 칼로리는 추가 후에 수정할 수 있어요.</p>
    <div class="actions"><button type="button" class="btn primary grow" data-sa="add" disabled>추가하기</button></div>
  `, root => {
    let parsed = [];
    const ta = $('#bulk-text', root), btn = $('[data-sa="add"]', root);
    ta.addEventListener('input', () => {
      parsed = ta.value.split('\n').map(parseLine).filter(Boolean);
      $('#bulk-preview', root).innerHTML = parsed.map(p => `<li><span>${esc(p.name)}</span><span>${fmt(p.qty)}${p.unit}</span></li>`).join('');
      btn.disabled = !parsed.length;
      btn.textContent = parsed.length ? `${parsed.length}개 추가하기` : '추가하기';
    });
    btn.addEventListener('click', () => {
      const store = $('#bulk-store', root).value, location = $('#bulk-loc', root).value;
      let added = 0, merged = 0;
      for (const p of parsed) {
        const ex = state.ingredients.find(i => i.name === p.name && i.unit === p.unit);
        if (ex) { ex.qty = round((ex.qty || 0) + p.qty); merged++; continue; }
        const food = lookupFood(p.name);
        state.ingredients.push({
          id: uid(), createdAt: Date.now(), name: p.name, qty: p.qty, unit: p.unit, location, store,
          expiry: '', minQty: null, unitWeight: ['g', 'ml'].includes(p.unit) ? null : (food?.unitWeight ?? null),
          kcal100: food ? food.kcal : null, buyUrl: ''
        });
        added++;
      }
      save(); closeSheet(); render();
      toast(`${added}개 추가${merged ? `, ${merged}개 수량 합침` : ''}`);
    });
    setTimeout(() => ta.focus(), 100);
  });
}

/* ============================================================
   화면: 장보기
   ============================================================ */
function viewShopping() {
  const todo = state.shopping.filter(s => !s.done);
  const done = state.shopping.filter(s => s.done);
  const links = s => `<a class="mini coupang" href="${shopUrl('coupang', s.name)}" target="_blank" rel="noopener">쿠팡</a>
    <a class="mini kurly" href="${shopUrl('kurly', s.name)}" target="_blank" rel="noopener">컬리</a>`;
  let html = `<form id="shop-add" class="toolbar"><input name="name" placeholder="살 것 직접 추가" autocomplete="off"><button class="btn primary">추가</button></form>`;
  if (!state.shopping.length) {
    return html + `<div class="empty"><div class="big">🛒</div><p>장보기 목록이 비어 있어요.<br>재료를 다 쓰면 여기에 모여요.</p></div>`;
  }
  if (todo.length) {
    html += `<h3 class="group">살 것 <span>${todo.length}</span></h3><ul class="list">${todo.map(s => `
      <li class="row"><input type="checkbox" data-action="toggle-shop" data-id="${s.id}" aria-label="구매 완료">
        <div class="row-main"><div class="name">${esc(s.name)}</div>${s.store !== 'other' ? `<div class="sub">주로 ${STORES[s.store]}</div>` : ''}</div>
        ${links(s)}</li>`).join('')}</ul>`;
  }
  if (done.length) {
    html += `<h3 class="group">구매 완료 <span>${done.length}</span></h3><ul class="list">${done.map(s => `
      <li class="row done"><input type="checkbox" checked data-action="toggle-shop" data-id="${s.id}" aria-label="다시 살 것으로">
        <div class="row-main"><div class="name">${esc(s.name)}</div></div>
        <button class="mini plain" data-action="refill" data-id="${s.id}">재고 채우기</button></li>`).join('')}</ul>
      <button class="btn text full" data-action="clear-done">완료 항목 지우기</button>`;
  }
  return html;
}

function openRefillSheet(item) {
  const ing = item.ingredientId ? ingById(item.ingredientId) : null;
  if (!ing) {
    openIngSheet(null, { name: item.name, store: item.store || 'other' }, () => {
      state.shopping = state.shopping.filter(s => s.id !== item.id); save(); render();
    });
    return;
  }
  openSheet(`
    ${sheetHead(`${esc(ing.name)} 재고 채우기`)}
    <p class="hint">지금 재고: ${fmt(ing.qty)}${esc(ing.unit)}</p>
    <label>구매한 양 (${esc(ing.unit)})<input id="refill-amt" inputmode="decimal" placeholder="예: 1000"></label>
    <label>새 유통기한 (선택)<input type="date" id="refill-exp" value="${esc(ing.expiry || '')}"></label>
    <div class="actions"><button type="button" class="btn primary grow" data-sa="ok">재고에 더하기</button></div>
  `, root => {
    setTimeout(() => $('#refill-amt', root).focus(), 100);
    $('[data-sa="ok"]', root).addEventListener('click', () => {
      const a = num($('#refill-amt', root).value);
      if (a == null) { toast('양을 입력해주세요'); return; }
      ing.qty = round((ing.qty || 0) + a);
      ing.expiry = $('#refill-exp', root).value || ing.expiry;
      state.shopping = state.shopping.filter(s => s.id !== item.id);
      save(); closeSheet(); render(); toast(`${ing.name} ${fmt(ing.qty)}${ing.unit}`);
    });
  });
}

/* ============================================================
   화면: 설정
   ============================================================ */
function viewSettings() {
  const standalone = window.navigator.standalone || matchMedia('(display-mode: standalone)').matches;
  const last = state.lastBackup ? new Date(state.lastBackup) : null;
  const stale = !last || (Date.now() - last) > 14 * 86400000;
  return `
    <section class="card">
      <h3>📱 아이폰 홈 화면에 설치</h3>
      ${standalone ? '<p>✅ 홈 화면 앱으로 실행 중이에요.</p>' : `
      <ol style="margin:0;padding-left:20px">
        <li>Safari로 이 페이지를 열어요</li>
        <li>아래 <b>공유</b> 버튼(□↑) → <b>홈 화면에 추가</b></li>
        <li>홈 화면의 아이콘으로 실행해요</li>
      </ol>`}
      <p class="hint">Safari와 홈 화면 앱은 데이터를 따로 저장해요. 꼭 홈 화면 앱에서만 사용하세요.</p>
    </section>
    <section class="card">
      <h3>💾 백업</h3>
      <p class="hint">데이터는 이 기기에만 저장돼요. 폰을 바꾸거나 앱을 지우기 전에 백업 파일을 저장해두세요.</p>
      <p style="margin:6px 0" class="${stale ? 'badge warn' : 'hint'}">마지막 백업: ${last ? last.toLocaleDateString('ko-KR') : '없음'}</p>
      <button class="btn primary full" data-action="export">백업 파일 저장</button>
      <label class="btn full" style="color:var(--text);font-size:16px;margin-top:8px">백업 파일 불러오기<input type="file" id="import-file" accept="application/json,.json" hidden></label>
    </section>
    <section class="card">
      <h3>📊 기록</h3>
      <p style="margin:0">식재료 ${state.ingredients.length}개 · 식사 기록 ${state.meals.length}개 · 장보기 ${state.shopping.filter(s => !s.done).length}개</p>
    </section>
    <section class="card">
      <h3>ℹ️ 칼로리 정보</h3>
      <p class="hint">기본으로 들어있는 칼로리는 흔한 재료의 대략값(생것 기준)이에요. 정확한 값은 제품 포장의 영양정보를 보고 식재료에 직접 입력하세요.</p>
    </section>
    <button class="btn danger full" data-action="reset">모든 데이터 삭제</button>
    <p class="hint" style="text-align:center;margin-top:16px">냉장고 식단 v1</p>`;
}

async function exportData() {
  state.lastBackup = Date.now();
  save();
  const json = JSON.stringify(state, null, 2);
  const name = `냉장고식단-백업-${today()}.json`;
  const file = new File([json], name, { type: 'application/json' });
  try {
    if (navigator.canShare && navigator.canShare({ files: [file] })) {
      await navigator.share({ files: [file], title: name });
      render(); return;
    }
  } catch (e) { if (e.name === 'AbortError') return; }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(file); a.download = name;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  render(); toast('백업 파일을 저장했어요');
}
function importData(file) {
  const r = new FileReader();
  r.onload = () => {
    try {
      const d = JSON.parse(r.result);
      if (!Array.isArray(d.ingredients) || !Array.isArray(d.meals)) throw new Error('형식 오류');
      if (!confirm(`백업을 불러올까요?\n식재료 ${d.ingredients.length}개 · 식사 ${d.meals.length}개\n지금 데이터는 백업 내용으로 바뀌어요.`)) return;
      state = { ingredients: [], meals: [], shopping: [], ...d };
      save(); render(); toast('불러왔어요');
    } catch (e) { toast('백업 파일을 읽을 수 없어요'); }
  };
  r.readAsText(file);
}

/* ============================================================
   렌더 & 이벤트
   ============================================================ */
const VIEWS = { meals: viewMeals, inventory: viewInventory, shopping: viewShopping, settings: viewSettings };
const TITLES = { meals: '식단', inventory: '식재료', shopping: '장보기', settings: '설정' };
function render() {
  $$('#tabs button').forEach(b => b.classList.toggle('active', b.dataset.tab === ui.tab));
  $('#title').textContent = TITLES[ui.tab];
  const n = state.shopping.filter(s => !s.done).length;
  $('#shop-badge').textContent = n ? String(n) : '';
  $('#view').innerHTML = VIEWS[ui.tab]();
}

const actions = {
  'tab': el => { ui.tab = el.dataset.tab; render(); window.scrollTo(0, 0); },
  'set-date': el => { ui.date = el.dataset.date; render(); },
  'shift-date': el => { ui.date = addDays(ui.date, +el.dataset.n); render(); },
  'add-meal': el => openMealSheet(null, el.dataset.slot),
  'edit-meal': el => openMealSheet(state.meals.find(m => m.id === el.dataset.id)),
  'add-ing': () => openIngSheet(null),
  'edit-ing': el => openIngSheet(ingById(el.dataset.id)),
  'bulk-add': () => openBulkSheet(),
  'toggle-shop': el => {
    const s = state.shopping.find(x => x.id === el.dataset.id);
    s.done = !s.done; save(); render();
    if (s.done) toast('구매 완료! "재고 채우기"로 수량을 더할 수 있어요');
  },
  'refill': el => openRefillSheet(state.shopping.find(x => x.id === el.dataset.id)),
  'clear-done': () => { state.shopping = state.shopping.filter(s => !s.done); save(); render(); },
  'export': () => exportData(),
  'reset': () => {
    if (!confirm('모든 식재료·식단·장보기 기록을 삭제할까요?\n되돌릴 수 없어요. 먼저 백업을 권해요.')) return;
    state = { ingredients: [], meals: [], shopping: [], lastBackup: null };
    save(); render(); toast('모두 삭제했어요');
  }
};

document.addEventListener('click', e => {
  if (sheet.contains(e.target)) return; // 시트 안쪽은 각 시트가 직접 처리
  const el = e.target.closest('[data-action]');
  if (el && actions[el.dataset.action]) actions[el.dataset.action](el);
});
document.addEventListener('input', e => {
  if (e.target.id === 'inv-search') { ui.search = e.target.value; $('#inv-list').innerHTML = invList(); }
});
document.addEventListener('change', e => {
  if (e.target.id === 'date-pick' && e.target.value) { ui.date = e.target.value; render(); }
  if (e.target.id === 'import-file' && e.target.files[0]) importData(e.target.files[0]);
});
document.addEventListener('submit', e => {
  if (e.target.id === 'shop-add') {
    e.preventDefault();
    const name = e.target.querySelector('input').value.trim();
    if (!name) return;
    const ing = state.ingredients.find(i => i.name === name);
    addToShopping(ing || name); render();
  }
});
// 앱으로 돌아왔을 때 날짜가 바뀌었으면 갱신
let lastToday = today();
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible' && today() !== lastToday) {
    if (ui.date === lastToday) ui.date = today();
    lastToday = today(); render();
  }
});

render();

if ('serviceWorker' in navigator && location.protocol !== 'file:') {
  navigator.serviceWorker.register('sw.js').catch(() => {});
}
if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
