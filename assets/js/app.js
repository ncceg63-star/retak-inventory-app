/* ============================================================================
   جرد أجهزة ريتاك العريش — التطبيق
   ملف واحد بيبني كل الشاشات من غير أي مكتبة خارجية.
   ========================================================================== */
(function () {
  'use strict';

  var view = document.getElementById('view');

  /* ---------- ثوابت العرض ---------- */
  var STATES = {
    unverified:  { ar: 'لم يُتحقق', cls: 'c-unverified', order: 0 },
    working:     { ar: 'يعمل',     cls: 'c-working',    order: 1 },
    not_working: { ar: 'لا يعمل',  cls: 'c-not_working',order: 2 },
    missing:     { ar: 'مفقود',    cls: 'c-missing',    order: 3 }
  };

  var FLAGS = {
    storeroom: {
      ar: 'موقع مخزن', cls: 'w',
      why: 'الموقع المسجل مخزن (غالبيته "مخزن الخشب")، يعني على الأرجح قطعة غيار أو جهاز مخزّن مش جهاز شغال في مكان.'
    },
    not_working: {
      ar: 'متسجل «لا يعمل»', cls: 'r',
      why: 'ملاحظات الأصل بتقول إن الجهاز لا يعمل. لازم قرار على الأرض: يتصلح ولا يتكهّن، ويتشال من قيمة الأصل.'
    },
    no_serial: {
      ar: 'من غير سيريال', cls: 'w',
      why: 'مفيش سيريال صالح في الأصل، فمفيش حاجة تفرّق الجهاز عن غيره من نفس النوع. السيريال هو أساس أي جرد.'
    },
    duplicate_serial: {
      ar: 'سيريال مكرر أو غير صالح', cls: '',
      why: 'نفس السيريال متسجل على أكتر من صنف، أو الخانة فيها كلمة زي PC أو NVR بدل رقم حقيقي.'
    }
  };

  var deferredPrompt = null;
  window.addEventListener('beforeinstallprompt', function (e) {
    e.preventDefault();
    deferredPrompt = e;
  });

  var S = {
    devices: [],
    byCode: {},
    filters: { q: '', type: [], block: [], floor: [], area: [], state: [], review: [], sort: 'code' },
    shown: 60,
    ready: false,
    archivedView: false,
    sel: { on: false, codes: {} }
  };

  /* الأجهزة النشطة = كل حاجة ما عدا المؤرشفة. كل الأعداد واللوحة بتتحسب من هنا. */
  function activeRows() { return S.devices.filter(function (d) { return !d.archived; }); }
  function archivedRows() { return S.devices.filter(function (d) { return !!d.archived; }); }
  function rowSource() { return S.archivedView ? archivedRows() : activeRows(); }

  /* ---------- أدوات ---------- */
  function esc(s) {
    if (s === null || s === undefined) return '';
    return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }
  function num(n) {
    if (n === null || n === undefined || n === '' || isNaN(n)) return '—';
    return Number(n).toLocaleString('en-US');
  }
  function money(n) {
    if (n === null || n === undefined || n === '' || isNaN(n)) return '—';
    return Number(n).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' ج.م';
  }
  function stateChip(st) {
    var s = STATES[st] || { ar: st || 'غير محدد', cls: 'c-missing' };
    return '<span class="chip ' + s.cls + '">' + esc(s.ar) + '</span>';
  }
  function flagsOf(d) {
    return String(d.review_flags || '').split(';').map(function (x) { return x.trim(); }).filter(Boolean);
  }
  function typeAr(d) { return d.type_ar || d.type_raw || d.type || ''; }
  function locText(d) {
    var parts = [d.area, d.block, d.floor].filter(Boolean);
    return parts.length ? parts.join(' · ') : (d.location_raw || 'بدون موقع');
  }
  function toast(msg) {
    var t = document.getElementById('toast');
    t.textContent = msg;
    t.classList.add('show');
    clearTimeout(toast._t);
    toast._t = setTimeout(function () { t.classList.remove('show'); }, 2600);
  }
  function uniq(arr) {
    var seen = {}, out = [];
    arr.forEach(function (v) { if (v && !seen[v]) { seen[v] = 1; out.push(v); } });
    return out;
  }
  function sortAlpha(a, b) { return String(a).localeCompare(String(b), 'ar'); }

  /* ---------- الفلترة ---------- */
  function filtered() {
    var f = S.filters;
    var q = f.q.trim().toLowerCase();
    function any(k) { return f[k] && f[k].length > 0; }
    function hit(k, val) { return f[k].indexOf(val) > -1; }
    function locHit(k, val) { return val ? hit(k, val) : hit(k, '__none__'); }
    var out = rowSource().filter(function (d) {
      if (any('type') && !hit('type', d.type)) return false;
      if (any('block') && !locHit('block', d.block)) return false;
      if (any('floor') && !locHit('floor', d.floor)) return false;
      if (any('area') && !locHit('area', d.area)) return false;
      if (any('state') && !hit('state', d.state)) return false;
      if (any('review')) {
        var fl = flagsOf(d).length;
        var revOk = false;
        if (hit('review', 'yes') && fl) revOk = true;
        if (hit('review', 'no') && !fl) revOk = true;
        if (hit('review', 'unchecked') && fl && !d._reviewed) revOk = true;
        if (!revOk) return false;
      }
      if (q) {
        var hay = [d.asset_code, d.name, d.serial, d.area, d.block, d.floor, d.room,
                   d.notes, d.type_ar, d.type_raw, d.location_raw].join(' ').toLowerCase();
        if (hay.indexOf(q) === -1) return false;
      }
      return true;
    });
    var sort = f.sort;
    out.sort(function (a, b) {
      if (sort === 'name') return sortAlpha(a.name, b.name);
      if (sort === 'type') return sortAlpha(typeAr(a), typeAr(b)) || sortAlpha(a.name, b.name);
      if (sort === 'area') return sortAlpha(a.area || 'zzz', b.area || 'zzz') || sortAlpha(a.name, b.name);
      if (sort === 'value') return (b.acquisition_value || 0) - (a.acquisition_value || 0);
      if (sort === 'date') return String(b.acquisition_date || '').localeCompare(String(a.acquisition_date || ''));
      return String(a.asset_code).localeCompare(String(b.asset_code));
    });
    return out;
  }

  function filterQS() {
    var f = S.filters, parts = [];
    if (f.q) parts.push('q=' + encodeURIComponent(f.q));
    MF_KEYS.forEach(function (k) {
      (f[k] || []).forEach(function (v) { parts.push(k + '=' + encodeURIComponent(v)); });
    });
    if (f.sort && f.sort !== 'code') parts.push('sort=' + encodeURIComponent(f.sort));
    if (S.archivedView) parts.push('arch=1');
    return parts.length ? '?' + parts.join('&') : '';
  }
  // رابط زر الطباعة لازم يفضل مطابق للفلاتر الحالية: الفلاتر بتتغيّر من غير
  // ما شريط الفلاتر يتم بناؤه من جديد، فالرابط القديم كان بيطبع كل الأجهزة.
  function syncPrintLink() {
    var a = document.getElementById('btn-print');
    if (a) a.setAttribute('href', '#/print' + (filterQS() || ''));
  }

  var MF_KEYS = ['type', 'block', 'floor', 'area', 'state', 'review'];
  var REVIEW_LABELS = { yes: 'عليها ملاحظات', unchecked: 'لم تُراجَع بعد', no: 'سليمة من الملاحظات' };

  function emptyFilters() {
    return { q: '', type: [], block: [], floor: [], area: [], state: [], review: [], sort: 'code', arch: '' };
  }

  // الفلاتر المتعددة بتتكتب في العنوان كمفتاح مكرر: type=printer&type=scanner
  function readQS(qs) {
    var f = emptyFilters();
    if (qs) {
      qs.split('&').forEach(function (pair) {
        var kv = pair.split('=');
        var k = decodeURIComponent(kv[0] || ''), v = decodeURIComponent(kv[1] || '');
        if (!(k in f)) return;
        if (MF_KEYS.indexOf(k) > -1) {
          if (v && f[k].indexOf(v) === -1) f[k].push(v);
        } else {
          f[k] = v;
        }
      });
    }
    S.filters = f;
  }

  /* ---------- QR ---------- */
  function qrSvg(text, cellSize) {
    try {
      var q = qrcode(0, 'M');
      q.addData(text);
      q.make();
      return q.createSvgTag({ cellSize: cellSize || 4, margin: 8, scalable: true, alt: text });
    } catch (e) {
      return '<div class="note">تعذّر توليد الـ QR لهذا الكود.</div>';
    }
  }

  /* ==========================================================================
     لوحة المعلومات — تفصيلية، نوع نوع لوحده
     ========================================================================== */
  function moneyShort(n) {
    n = Number(n) || 0;
    if (n >= 1000000) return (n / 1000000).toFixed(2) + ' مليون ج.م';
    if (n >= 1000) return Math.round(n / 1000) + ' ألف ج.م';
    return num(Math.round(n)) + ' ج.م';
  }

  function sbar(st) {
    var total = (st.working || 0) + (st.not_working || 0) + (st.unverified || 0) + (st.missing || 0) || 1;
    function seg(cls, n) {
      var w = (n / total) * 100;
      return w > 0 ? '<i class="' + cls + '" style="width:' + w.toFixed(2) + '%"></i>' : '';
    }
    return '<span class="sbar" aria-hidden="true">' +
      seg('s-w', st.working || 0) + seg('s-nw', st.not_working || 0) +
      seg('s-unv', st.unverified || 0) + seg('s-miss', st.missing || 0) + '</span>';
  }

  function miniRows(map, max, attr) {
    var rows = Object.keys(map).map(function (k) { return [k, map[k]]; })
      .sort(function (a, b) { return b[1] - a[1]; });
    if (!rows.length) return '<div class="mrow"><span>—</span><span></span></div>';
    return rows.map(function (r) {
      var label = r[0] === '__none__' ? 'بدون' : r[0];
      return '<button class="mrow" type="button" data-' + attr + '="' + esc(r[0]) + '">' +
        '<span class="mlabel">' + esc(label) + '</span>' +
        '<span class="mnum">' + num(r[1]) + '</span>' +
        '<span class="bar-track" style="grid-column:1 / -1"><span class="bar-fill" style="width:' +
        Math.max(2, Math.round(r[1] / max * 100)) + '%"></span></span>' +
      '</button>';
    }).join('');
  }

  function renderDashboard() {
    var rows = activeRows();
    var archCount = archivedRows().length;
    var tot = { working: 0, not_working: 0, unverified: 0, missing: 0 };
    var totalValue = 0, flagged = 0, unchecked = 0, edited = 0;
    var cats = {};        // type -> { n, st, value, blocks, floors }
    var byBlock = {}, byFloor = {};

    rows.forEach(function (d) {
      var st = STATES[d.state] ? d.state : 'unverified';
      tot[st] = (tot[st] || 0) + 1;
      var v = Number(d.acquisition_value) || 0;
      totalValue += v;

      var k = d.type || 'other';
      if (!cats[k]) cats[k] = { key: k, label: typeAr(d), n: 0, st: { working: 0, not_working: 0, unverified: 0, missing: 0 }, value: 0, blocks: {}, floors: {} };
      var c = cats[k];
      c.n++; c.st[st] = (c.st[st] || 0) + 1; c.value += v;
      var bk = d.block || '__none__';
      var fk = d.floor || '__none__';
      c.blocks[bk] = (c.blocks[bk] || 0) + 1;
      c.floors[fk] = (c.floors[fk] || 0) + 1;
      byBlock[bk] = (byBlock[bk] || 0) + 1;
      byFloor[fk] = (byFloor[fk] || 0) + 1;

      if (flagsOf(d).length) { flagged++; if (!d._reviewed) unchecked++; }
      if (d._edited) edited++;
    });

    var catList = Object.keys(cats).map(function (k) { return cats[k]; })
      .sort(function (a, b) { return b.n - a.n; });

    var maxBlock = Math.max.apply(null, Object.keys(byBlock).map(function (k) { return byBlock[k]; }).concat([1]));
    var maxFloor = Math.max.apply(null, Object.keys(byFloor).map(function (k) { return byFloor[k]; }).concat([1]));

    var catCards = catList.map(function (c) {
      var maxB = Math.max.apply(null, Object.keys(c.blocks).map(function (k) { return c.blocks[k]; }).concat([1]));
      var maxF = Math.max.apply(null, Object.keys(c.floors).map(function (k) { return c.floors[k]; }).concat([1]));
      var stateLine = [];
      if (c.st.not_working) stateLine.push('لا يعمل ' + num(c.st.not_working));
      if (c.st.unverified) stateLine.push('لم يُتحقق ' + num(c.st.unverified));
      if (c.st.working) stateLine.push('يعمل ' + num(c.st.working));
      if (c.st.missing) stateLine.push('مفقود ' + num(c.st.missing));
      return '<details class="cat" data-cat="' + esc(c.key) + '">' +
        '<summary>' +
          '<span class="cat-top">' +
            '<span class="cat-name">' + esc(c.label) + '</span>' +
            '<span class="cat-n">' + num(c.n) + '</span>' +
          '</span>' +
          sbar(c.st) +
          '<span class="cat-sub">' + (stateLine.length ? stateLine.join(' · ') : '—') + '</span>' +
          '<span class="cat-val">القيمة الدفترية: ' + moneyShort(c.value) + '</span>' +
        '</summary>' +
        '<div class="cat-body">' +
          '<div class="mini"><h4>الحالة</h4>' +
            '<div class="mrow"><span class="mlabel">لم يُتحقق</span><span class="mnum">' + num(c.st.unverified || 0) + '</span></div>' +
            '<div class="mrow"><span class="mlabel">يعمل</span><span class="mnum">' + num(c.st.working || 0) + '</span></div>' +
            '<div class="mrow"><span class="mlabel">لا يعمل</span><span class="mnum">' + num(c.st.not_working || 0) + '</span></div>' +
            '<div class="mrow"><span class="mlabel">مفقود</span><span class="mnum">' + num(c.st.missing || 0) + '</span></div>' +
          '</div>' +
          '<div class="mini"><h4>البلوك</h4>' + miniRows(c.blocks, maxB, 'cblock') + '</div>' +
          '<div class="mini"><h4>الدور</h4>' + miniRows(c.floors, maxF, 'cfloor') + '</div>' +
          '<a class="btn btn-2 btn-sm cat-open" href="#/devices?type=' + encodeURIComponent(c.key) + '">افتح قائمة ' + esc(c.label) + ' (' + num(c.n) + ')</a>' +
        '</div>' +
      '</details>';
    }).join('');

    view.innerHTML =
      '<section class="hero">' +
        '<h2>جرد أجهزة الـ IT — فندق ريتاك العريش</h2>' +
        '<p>' + num(rows.length) + ' صنف في ' + num(catList.length) + ' نوع · القيمة الدفترية ' + money(totalValue) + '</p>' +
        '<div class="hero-split">' +
          '<span><b>' + num(tot.unverified) + '</b> لم يُتحقق</span>' +
          '<span><b>' + num(tot.not_working) + '</b> لا يعمل</span>' +
          '<span><b>' + num(flagged) + '</b> عليها ملاحظات</span>' +
          (archCount ? '<span><b>' + num(archCount) + '</b> مؤرشف</span>' : '') +
        '</div>' +
      '</section>' +

      '<div class="card" style="margin-top:12px">' +
        '<div class="card-h">' +
          '<h2>الأجهزة حسب النوع</h2>' +
          '<span class="hint">اضغط أي نوع يفتح تفصيله</span>' +
        '</div>' +
        '<div class="legend">' +
          '<span><i class="s-w"></i> يعمل</span>' +
          '<span><i class="s-nw"></i> لا يعمل</span>' +
          '<span><i class="s-unv"></i> لم يُتحقق</span>' +
          '<span><i class="s-miss"></i> مفقود</span>' +
        '</div>' +
        '<div class="cat-grid">' + catCards + '</div>' +
      '</div>' +

      '<div class="grid-2">' +
        '<div class="card">' +
          '<div class="card-h"><h2>حسب البلوك — كل الأجهزة</h2></div>' +
          '<div class="bars">' + miniRows(byBlock, maxBlock, 'gblock') + '</div>' +
        '</div>' +
        '<div class="card">' +
          '<div class="card-h"><h2>حسب الدور — كل الأجهزة</h2></div>' +
          '<div class="bars">' + miniRows(byFloor, maxFloor, 'gfloor') + '</div>' +
          '<p class="hint" style="font-size:12px;color:var(--muted);margin-top:10px">' +
            'كل الأصناف متسجلة «Ground Floor» في الأصل، حتى الغرف. الخانة دي محتاجة تصحيح على الأرض.' +
          '</p>' +
        '</div>' +
      '</div>' +

      '<div class="card">' +
        '<div class="card-h"><h2>ابدأ من هنا</h2><span class="hint">' + num(rows.length) + ' جهاز نشط' +
          (archCount ? ' · ' + num(archCount) + ' مؤرشف' : '') + '</span></div>' +
        '<div class="detail-actions" style="margin-top:0">' +
          (can('add') ? '<a class="btn" href="#/add">＋ إضافة جهاز جديد</a>' : '') +
          '<a class="btn btn-2" href="#/devices?state=not_working">أجهزة «لا يعمل» (' + num(tot.not_working) + ')</a>' +
          '<a class="btn btn-2" href="#/review">قائمة المراجعة (' + num(flagged) + ')</a>' +
          '<a class="btn btn-3" href="#/devices">كل الأجهزة</a>' +
          (archCount ? '<a class="btn btn-3" href="#/archived">المؤرشفة (' + num(archCount) + ')</a>' : '') +
        '</div>' +
      '</div>' +

      '<div class="card">' +
        '<div class="card-h"><h2>مصدر البيانات</h2></div>' +
        '<p style="font-size:13.5px;color:var(--muted)">' +
          'الأرقام والأسماء والتواريخ والقيم كلها من ملف <b>IT Inventory.xlsx</b> بعد التنضيف، ومفيش أي رقم أو موقع أو حالة تم اختراعها. ' +
          '«لم يُتحقق» معناها إن الأصل ما قالش إن الجهاز شغال ولا لأ — مش معناها إنه سليم. ' +
          'أي تعديل بتعمله من الكارت بيتحفظ على الجهاز ده لوحده، والبيانات الأصلية ما بتتغيرش.' +
        '</p>' +
      '</div>';
  }

  /* ==========================================================================
     قائمة الأجهزة
     ========================================================================== */
  function optionList(values, selected, placeholder) {
    var h = '<option value="">' + esc(placeholder) + '</option>';
    values.forEach(function (v) {
      h += '<option value="' + esc(v.v) + '"' + (v.v === selected ? ' selected' : '') + '>' +
        esc(v.t) + (v.n !== undefined ? ' (' + num(v.n) + ')' : '') + '</option>';
    });
    return h;
  }

  // قائمة فلتر متعددة القيم (مربعات اختيار) — بتفضل مريحة على الموبايل
  function mfDrop(key, allLabel, opts) {
    var sel = S.filters[key] || [];
    var names = sel.map(function (v) { return mfLabel(key, v); });
    var summary = !names.length ? allLabel : (names.length <= 2 ? names.join(' + ') : names.length + ' مختارين');
    return '<details class="mf' + (sel.length ? ' is-on' : '') + '" data-mf="' + key + '" data-all="' + esc(allLabel) + '">' +
      '<summary>' + esc(summary) + '</summary>' +
      '<div class="mf-panel">' +
        opts.map(function (o) {
          return '<label class="mf-opt"><input type="checkbox" data-fk="' + key + '" value="' + esc(o.v) + '"' +
            (sel.indexOf(o.v) > -1 ? ' checked' : '') + '>' +
            '<span>' + esc(o.t) + '</span>' +
            (o.n === undefined ? '' : '<b class="mf-n">' + num(o.n) + '</b>') + '</label>';
        }).join('') +
        '<div class="mf-actions">' +
          '<button type="button" class="btn btn-2 btn-sm" data-mfclear="' + key + '">مسح</button>' +
          '<button type="button" class="btn btn-sm" data-mfclose="' + key + '">تم</button>' +
        '</div>' +
      '</div>' +
    '</details>';
  }

  function refreshMfSummaries() {
    Array.prototype.forEach.call(document.querySelectorAll('.mf'), function (d) {
      var key = d.getAttribute('data-mf');
      var sel = S.filters[key] || [];
      var names = sel.map(function (v) { return mfLabel(key, v); });
      var sum = d.querySelector('summary');
      if (sum) sum.textContent = !names.length ? d.getAttribute('data-all') : (names.length <= 2 ? names.join(' + ') : names.length + ' مختارين');
      if (sel.length) d.classList.add('is-on'); else d.classList.remove('is-on');
    });
  }

  function renderDevices() {
    var rows = rowSource();
    var archTotal = archivedRows().length;
    var counts = {};
    var typeCount = {}, blockCount = {}, floorCount = {}, areaCount = {};
    rows.forEach(function (d) {
      typeCount[d.type] = (typeCount[d.type] || 0) + 1;
      blockCount[d.block || ''] = (blockCount[d.block || ''] || 0) + 1;
      floorCount[d.floor || ''] = (floorCount[d.floor || ''] || 0) + 1;
      areaCount[d.area || ''] = (areaCount[d.area || ''] || 0) + 1;
      counts[d.state] = (counts[d.state] || 0) + 1;
    });

    var typeOpts = Object.keys(typeCount).map(function (k) {
      var d = rows.filter(function (r) { return r.type === k; })[0];
      return { v: k, t: typeAr(d), n: typeCount[k] };
    }).sort(function (a, b) { return sortAlpha(a.t, b.t); });

    var blockOpts = Object.keys(blockCount).map(function (k) {
      return { v: k || '__none__', t: k || 'بدون بلوك', n: blockCount[k] };
    }).sort(function (a, b) { return sortAlpha(a.t, b.t); });

    var floorOpts = Object.keys(floorCount).map(function (k) {
      return { v: k || '__none__', t: k || 'بدون دور', n: floorCount[k] };
    }).sort(function (a, b) { return sortAlpha(a.t, b.t); });

    var areaOpts = Object.keys(areaCount).map(function (k) {
      return { v: k || '__none__', t: k || 'بدون موقع', n: areaCount[k] };
    }).sort(function (a, b) { return sortAlpha(a.t, b.t); });

    var stateOpts = Object.keys(STATES).map(function (k) {
      return { v: k, t: STATES[k].ar, n: counts[k] || 0 };
    });

    view.innerHTML =
      '<div class="filters no-print">' +
        '<div class="search">' +
          '<input id="q" type="search" inputmode="search" placeholder="ابحث بالكود، الاسم، السيريال، المكان…" value="' + esc(S.filters.q) + '" autocomplete="off">' +
          '<span class="ic">🔍</span>' +
        '</div>' +
        '<div class="selects">' +
          mfDrop('type', 'كل الأنواع', typeOpts) +
          mfDrop('state', 'كل الحالات', stateOpts) +
          mfDrop('block', 'كل البلوكات', blockOpts) +
          mfDrop('floor', 'كل الأدوار', floorOpts) +
          mfDrop('area', 'كل المواقع (' + num(areaOpts.length) + ')', areaOpts) +
          '<select id="f-sort">' +
            '<option value="code"' + (S.filters.sort === 'code' ? ' selected' : '') + '>ترتيب: الكود</option>' +
            '<option value="name"' + (S.filters.sort === 'name' ? ' selected' : '') + '>ترتيب: الاسم</option>' +
            '<option value="type"' + (S.filters.sort === 'type' ? ' selected' : '') + '>ترتيب: النوع</option>' +
            '<option value="area"' + (S.filters.sort === 'area' ? ' selected' : '') + '>ترتيب: الموقع</option>' +
            '<option value="value"' + (S.filters.sort === 'value' ? ' selected' : '') + '>ترتيب: القيمة (الأعلى)</option>' +
            '<option value="date"' + (S.filters.sort === 'date' ? ' selected' : '') + '>ترتيب: تاريخ الشراء (الأحدث)</option>' +
          '</select>' +
        '</div>' +
        '<div class="chips-row">' +
          '<button class="toggle" data-review="" aria-pressed="' + (!S.filters.review.length ? 'true' : 'false') + '">الكل</button>' +
          '<button class="toggle" data-review="yes" aria-pressed="' + (S.filters.review.indexOf('yes') > -1 ? 'true' : 'false') + '">عليها ملاحظات</button>' +
          '<button class="toggle" data-review="unchecked" aria-pressed="' + (S.filters.review.indexOf('unchecked') > -1 ? 'true' : 'false') + '">لم تُراجَع بعد</button>' +
          '<button class="toggle" data-review="no" aria-pressed="' + (S.filters.review.indexOf('no') > -1 ? 'true' : 'false') + '">سليمة من الملاحظات</button>' +
          '<button class="toggle" id="btn-arch" aria-pressed="' + (S.archivedView ? 'true' : 'false') + '">🗄 المؤرشفة (' + num(archTotal) + ')</button>' +
          '<button class="toggle" id="btn-clear">مسح الفلاتر</button>' +
        '</div>' +
      '</div>' +
      '<div class="result-line">' +
        '<span id="count-line"></span>' +
        '<span style="display:flex;gap:6px">' +
          (can('edit') || can('delete') ? '<button class="btn btn-3 btn-sm" id="btn-sel" aria-pressed="' + (S.sel.on ? 'true' : 'false') + '">☑ تحديد</button>' : '') +
          (can('add') ? '<a class="btn btn-3 btn-sm" href="#/add">＋ إضافة</a>' : '') +
          '<a class="btn btn-3 btn-sm" id="btn-print" href="#/print' + (filterQS() || '') + '">🖨 طباعة</a>' +
          '<button class="btn btn-3 btn-sm" id="btn-csv">⬇ CSV</button>' +
        '</span>' +
      '</div>' +
      '<div id="sel-bar" class="sel-bar" hidden></div>' +
      '<div id="list-wrap" class="list"></div>';

    /* ربط الأحداث */
    var qEl = document.getElementById('q');
    var timer;
    qEl.addEventListener('input', function () {
      clearTimeout(timer);
      timer = setTimeout(function () {
        S.filters.q = qEl.value;
        S.shown = 60;
        syncPrintLink();
        renderListInto();
      }, 160);
    });
    var sortEl = document.getElementById('f-sort');
    if (sortEl) sortEl.addEventListener('change', function () {
      S.filters.sort = sortEl.value;
      S.shown = 60;
      syncPrintLink();
      renderListInto();
    });
    Array.prototype.forEach.call(document.querySelectorAll('.mf input[type=checkbox]'), function (cb) {
      cb.addEventListener('change', function () {
        var k = cb.getAttribute('data-fk'), v = cb.value;
        var arr = S.filters[k] || (S.filters[k] = []);
        var i = arr.indexOf(v);
        if (cb.checked && i === -1) arr.push(v);
        if (!cb.checked && i > -1) arr.splice(i, 1);
        S.shown = 60;
        syncPrintLink();
        refreshMfSummaries();
        renderListInto();
      });
    });
    Array.prototype.forEach.call(document.querySelectorAll('[data-mfclear]'), function (b) {
      b.addEventListener('click', function (ev) {
        ev.preventDefault();
        S.filters[b.getAttribute('data-mfclear')] = [];
        S.shown = 60;
        syncPrintLink();
        renderDevices();
      });
    });
    Array.prototype.forEach.call(document.querySelectorAll('[data-mfclose]'), function (b) {
      b.addEventListener('click', function (ev) {
        ev.preventDefault();
        var d = b.closest('.mf');
        if (d) d.open = false;
      });
    });
    Array.prototype.forEach.call(document.querySelectorAll('[data-review]'), function (b) {
      b.addEventListener('click', function () {
        var v = b.getAttribute('data-review');
        var arr = S.filters.review;
        if (!v) { arr.length = 0; } else {
          var i = arr.indexOf(v);
          if (i > -1) arr.splice(i, 1); else arr.push(v);
        }
        Array.prototype.forEach.call(document.querySelectorAll('[data-review]'), function (x) {
          var xv = x.getAttribute('data-review');
          var on = !xv ? !arr.length : arr.indexOf(xv) > -1;
          x.setAttribute('aria-pressed', on ? 'true' : 'false');
        });
        S.shown = 60;
        syncPrintLink();
        renderListInto();
      });
    });
    document.getElementById('btn-arch').addEventListener('click', function () {
      S.archivedView = !S.archivedView;
      S.shown = 60;
      location.hash = S.archivedView ? '#/archived' : '#/devices';
      renderDevices();
      setTab(S.archivedView ? 'archived' : 'devices');
    });
    document.getElementById('btn-clear').addEventListener('click', function () {
      S.filters = emptyFilters();
      S.shown = 60;
      renderDevices();
    });
    var printBtn = document.getElementById('btn-print');
    if (printBtn) printBtn.addEventListener('click', syncPrintLink);
    document.getElementById('btn-sel').addEventListener('click', function () {
      S.sel.on = !S.sel.on;
      if (!S.sel.on) S.sel.codes = {};
      renderDevices();
    });
    document.getElementById('btn-csv').addEventListener('click', exportCSV);

    renderListInto();
  }

  /* ==========================================================================
     التحديد المتعدد + الإجراءات الجماعية (أرشفة / استرجاع / حذف نهائي)
     ========================================================================== */
  // سطر واحد بيحدد إذا كان الحذف النهائي مقصور على شاشة المؤرشفة (false = متاح في أي مكان)
  var BULK_DELETE_ARCHIVED_ONLY = false;

  function isSel(code) { return !!S.sel.codes[code]; }
  function selCount() { return Object.keys(S.sel.codes).length; }

  function setSel(code, on) {
    if (on) S.sel.codes[code] = 1; else delete S.sel.codes[code];
    Array.prototype.forEach.call(document.querySelectorAll('.row-sel'), function (row) {
      if (row.getAttribute('data-code') !== code) return;
      if (on) row.classList.add('is-checked'); else row.classList.remove('is-checked');
      var cb = row.querySelector('.sel-check');
      if (cb) cb.checked = !!on;
    });
    renderSelBar(filtered());
  }

  function renderSelBar(rows) {
    var bar = document.getElementById('sel-bar');
    if (!bar) return;
    if (!S.sel.on) { bar.hidden = true; bar.innerHTML = ''; return; }
    var allowed = {};
    rows.forEach(function (d) { allowed[d.asset_code] = 1; });
    Object.keys(S.sel.codes).forEach(function (c) { if (!allowed[c]) delete S.sel.codes[c]; });
    var n = selCount(), all = rows.length;
    var delOk = (!BULK_DELETE_ARCHIVED_ONLY || S.archivedView);
    bar.hidden = false;
    bar.innerHTML =
      '<span class="sel-count">محدد: <b>' + num(n) + '</b></span>' +
      '<span class="sel-actions">' +
        '<button class="btn btn-2 btn-sm" id="sel-all"' + (all && n < all ? '' : ' disabled') + '>تحديد الكل في الفلتر (' + num(all) + ')</button>' +
        '<button class="btn btn-2 btn-sm" id="sel-none"' + (n ? '' : ' disabled') + '>مسح التحديد</button>' +
        (S.archivedView
          ? (can('edit') ? '<button class="btn btn-sm" id="sel-restore"' + (n ? '' : ' disabled') + '>♻ استرجاع المحدد (' + num(n) + ')</button>' : '')
          : (can('edit') ? '<button class="btn btn-sm" id="sel-archive"' + (n ? '' : ' disabled') + '>🗄 أرشفة المحدد (' + num(n) + ')</button>' : '')) +
        (delOk && can('delete') ? '<button class="btn btn-sm btn-danger" id="sel-delete"' + (n ? '' : ' disabled') + '>🗑 حذف نهائي (' + num(n) + ')</button>' : '') +
        '<span class="sel-progress" id="sel-progress"></span>' +
      '</span>';

    var a = document.getElementById('sel-all');
    if (a) a.addEventListener('click', function () {
      rows.forEach(function (d) { S.sel.codes[d.asset_code] = 1; });
      renderListInto();
    });
    var none = document.getElementById('sel-none');
    if (none) none.addEventListener('click', function () { S.sel.codes = {}; renderListInto(); });
    var arc = document.getElementById('sel-archive');
    if (arc) arc.addEventListener('click', bulkArchive);
    var res = document.getElementById('sel-restore');
    if (res) res.addEventListener('click', bulkRestore);
    var del = document.getElementById('sel-delete');
    if (del) del.addEventListener('click', bulkDelete);
  }

  function runBulk(codes, fn, label) {
    var total = codes.length, done = 0, ok = 0, failed = [], idx = 0;
    var prog = document.getElementById('sel-progress');
    function tick() { if (prog) prog.textContent = 'جارٍ ' + done + ' / ' + total; }
    tick();
    function chunk() {
      if (idx >= total) {
        return Store.loadAll().then(function (rows) {
          S.devices = rows; indexRows();
          S.sel.codes = {};
          renderDevices();
          toast(label + ': ' + ok + ' من ' + total + (failed.length ? ' · فشل ' + failed.length : ''));
          if (failed.length) alert('الإجراء ما تمّش للأجهزة دي:\n' + failed.join('\n'));
        });
      }
      var part = codes.slice(idx, idx + 8);
      idx += 8;
      return Promise.all(part.map(function (c) {
        return fn(c).then(function () { ok++; }, function () { failed.push(c); })
          .then(function () { done++; tick(); });
      })).then(chunk);
    }
    return chunk();
  }

  function bulkArchive() {
    if (!can('archive')) { toast(denyMsg('archive')); return; }
    var codes = Object.keys(S.sel.codes);
    if (!codes.length) return;
    if (!confirm('أرشفة ' + codes.length + ' جهاز؟\n\nهيطلعوا من الأعداد والقوايم، وبياناتهم تفضل محفوظة وينفع يترجعوا من «المؤرشفة».')) return;
    runBulk(codes, function (c) { return Store.archive(c); }, 'اتأرشف');
  }

  function bulkRestore() {
    if (!can('archive')) { toast(denyMsg('archive')); return; }
    var codes = Object.keys(S.sel.codes);
    if (!codes.length) return;
    if (!confirm('استرجاع ' + codes.length + ' جهاز من الأرشيف؟\n\nهيرجعوا للأعداد والقوايم.')) return;
    runBulk(codes, function (c) { return Store.restore(c); }, 'اتسترجع');
  }

  function bulkDelete() {
    if (!can('delete')) { toast(denyMsg('delete')); return; }
    var codes = Object.keys(S.sel.codes);
    if (!codes.length) return;
    if (BULK_DELETE_ARCHIVED_ONLY && !S.archivedView) { toast('الحذف النهائي متاح من شاشة المؤرشفة بس.'); return; }
    if (!confirm('حذف نهائي: ' + codes.length + ' جهاز\n\nهيتشالوا من فايربيز خالص ومش هينفع يترجعوا. الأرشفة أأمن لو مش متأكد.')) return;
    var typed = prompt('للتأكيد اكتب كلمة «حذف» عشان تمسح ' + codes.length + ' جهاز نهائي:');
    if (typed === null) return;
    if (typed.trim() !== 'حذف') { toast('كلمة التأكيد مش مطابقة. مفيش حاجة اتحذفت.'); return; }
    runBulk(codes, function (c) { return Store.remove(c); }, 'اتحذف');
  }

  function renderListInto() {
    var wrap = document.getElementById('list-wrap');
    if (!wrap) return;
    var rows = filtered();
    var slice = rows.slice(0, S.shown);

    var srcTotal = rowSource().length;
    document.getElementById('count-line').innerHTML =
      (S.archivedView ? '<span class="chip c-missing">مؤرشف</span> ' : '') +
      'بيظهر <b>' + num(slice.length) + '</b> من <b>' + num(rows.length) + '</b> صنف' +
      (rows.length !== srcTotal ? ' (مفلتر من ' + num(srcTotal) + ')' : '');

    if (!rows.length) {
      wrap.innerHTML = '<div class="empty">مفيش نتائج مطابقة.<br>جرّب تمسح الفلاتر أو تكتب جزء من الكود.</div>';
      renderSelBar(rows);
      return;
    }

    var html = slice.map(function (d) {
      var fl = flagsOf(d);
      var badge = fl.length
        ? '<span class="chip c-flag">' + num(fl.length) + ' ملاحظة</span>'
        : '<span class="chip c-ok">سليم</span>';
      if (fl.length && d._reviewed) badge = '<span class="chip c-ok">تمت مراجعته</span>';
      var meta =
        '<div class="row-meta">' +
          '<span class="chip c-type">' + esc(typeAr(d)) + '</span>' +
          '<span class="dot"></span><span>' + esc(locText(d)) + '</span>' +
          (d.serial ? '<span class="dot"></span><span class="row-code">SN ' + esc(d.serial) + '</span>' : '') +
          '<span class="dot"></span>' + (d.archived ? '<span class="chip c-missing">مؤرشف</span>' : badge) +
        '</div>';
      if (S.sel.on) {
        var on = !!S.sel.codes[d.asset_code];
        return '<div class="row row-sel' + (on ? ' is-checked' : '') + (d.archived ? ' is-archived' : '') + '" data-code="' + esc(d.asset_code) + '">' +
          '<div class="row-top">' +
            '<div class="sel-left">' +
              '<input type="checkbox" class="sel-check" data-code="' + esc(d.asset_code) + '"' + (on ? ' checked' : '') + ' aria-label="تحديد ' + esc(d.asset_code) + '">' +
              '<div>' +
                '<div class="row-name" dir="auto">' + esc(d.name || '(بدون اسم)') + '</div>' +
                '<div class="row-code">' + esc(d.asset_code) + '</div>' +
              '</div>' +
            '</div>' +
            '<div style="text-align:end;flex:0 0 auto">' + stateChip(d.state) + '</div>' +
          '</div>' + meta +
        '</div>';
      }
      return '<a class="row' + (d.archived ? ' is-archived' : '') + '" href="#/device/' + encodeURIComponent(d.asset_code) + '">' +
        '<div class="row-top">' +
          '<div>' +
            '<div class="row-name" dir="auto">' + esc(d.name || '(بدون اسم)') + '</div>' +
            '<div class="row-code">' + esc(d.asset_code) + '</div>' +
          '</div>' +
          '<div style="text-align:end;flex:0 0 auto">' + stateChip(d.state) + '</div>' +
        '</div>' + meta +
      '</a>';
    }).join('');

    if (rows.length > slice.length) {
      html += '<div class="more"><button class="btn btn-2" id="btn-more">عرض المزيد (' +
        num(rows.length - slice.length) + ')</button></div>';
    }
    wrap.innerHTML = html;
    var more = document.getElementById('btn-more');
    if (more) more.addEventListener('click', function () {
      S.shown += 80;
      renderListInto();
    });
    if (S.sel.on) {
      Array.prototype.forEach.call(wrap.querySelectorAll('.row-sel'), function (row) {
        row.addEventListener('click', function (ev) {
          if (ev.target && ev.target.tagName === 'INPUT') return;
          ev.preventDefault();
          var c = row.getAttribute('data-code');
          setSel(c, !isSel(c));
        });
      });
      Array.prototype.forEach.call(wrap.querySelectorAll('.sel-check'), function (cb) {
        cb.addEventListener('change', function () { setSel(cb.getAttribute('data-code'), cb.checked); });
      });
    }
    renderSelBar(rows);
  }

  /* ---------- تصدير CSV ---------- */
  var CSV_COLS = [
    ['asset_code', 'الكود'], ['name', 'الاسم'], ['type_ar', 'النوع'], ['type', 'النوع (كود)'],
    ['site', 'الموقع'], ['block', 'البلوك'], ['floor', 'الدور'], ['area', 'القسم/المكان'],
    ['room', 'الغرفة'], ['location_raw', 'الموقع كما ورد في الأصل'], ['serial', 'السيريال'],
    ['state', 'الحالة'], ['quantity', 'الكمية'], ['unit_cost', 'سعر الوحدة'],
    ['acquisition_value', 'القيمة الدفترية'], ['acquisition_date', 'تاريخ الشراء'],
    ['accumulated_depreciation', 'مجمع الإهلاك'], ['asset_status', 'حالة الأصل'],
    ['review_flags', 'ملاحظات المراجعة'], ['notes', 'ملاحظات'],
    ['_reviewed', 'تمت المراجعة'], ['_updated_at', 'آخر تعديل']
  ];

  function csvCell(v) {
    if (v === null || v === undefined) return '';
    var s = String(v);
    if (s.indexOf('"') > -1 || s.indexOf(',') > -1 || s.indexOf('\n') > -1 || s.indexOf('\r') > -1) {
      return '"' + s.replace(/"/g, '""') + '"';
    }
    return s;
  }

  function exportCSV() {
    var rows = filtered();
    if (!rows.length) { toast('مفيش صفوف مصفّاة للتصدير.'); return; }
    var head = CSV_COLS.map(function (c) { return csvCell(c[1]); }).join(',');
    var body = rows.map(function (d) {
      return CSV_COLS.map(function (c) {
        var v = d[c[0]];
        if (c[0] === 'state') return csvCell((STATES[v] || {}).ar || v || '');
        if (c[0] === '_reviewed') return csvCell(d._reviewed ? 'نعم' : 'لا');
        return csvCell(v);
      }).join(',');
    }).join('\r\n');
    var csv = '\uFEFF' + head + '\r\n' + body;
    var blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    var a = document.createElement('a');
    var stamp = new Date().toISOString().slice(0, 10);
    a.href = URL.createObjectURL(blob);
    a.download = 'retak-devices-' + stamp + '.csv';
    document.body.appendChild(a);
    a.click();
    setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 1500);
    toast('تم تصدير ' + num(rows.length) + ' صنف.');
  }

  /* ==========================================================================
     كارت الجهاز
     ========================================================================== */
  function renderDetail(code) {
    var d = S.byCode[code];
    if (!d) {
      view.innerHTML = '<div class="card"><p>مفيش جهاز بالكود ده: <span class="row-code">' + esc(code) + '</span></p>' +
        '<div class="detail-actions"><a class="btn btn-2" href="#/devices">رجوع للقائمة</a></div></div>';
      return;
    }
    var fl = flagsOf(d);
    var flagsHtml = fl.length ? '<ul class="flags">' + fl.map(function (f) {
      var meta = FLAGS[f] || { ar: f, why: '' };
      return '<li><b>' + esc(meta.ar) + '</b>' + esc(meta.why) + '</li>';
    }).join('') + '</ul>' : '<p class="note" style="background:var(--green-bg);border-color:#c9e3cd;color:#1c4f26">مفيش ملاحظات مسجّلة على الصنف ده في الأصل. ده مش إثبات إنه شغال — لازم يتراجع على الأرض زي الباقي.</p>';

    function f(label, value, mono) {
      return '<tr><th>' + esc(label) + '</th><td' + (mono ? ' class="mono"' : ' dir="auto"') + '>' +
        (value === '' || value === null || value === undefined ? '<span style="color:var(--muted);font-weight:400">—</span>' : esc(value)) + '</td></tr>';
    }

    view.innerHTML =
      (d.archived ? '<div class="card" style="background:var(--gray-bg);border-color:#d8dcda">' +
        '<div class="card-h" style="margin:0"><h2 style="color:var(--gray)">🗄 الجهاز ده مؤرشف</h2></div>' +
        '<p style="font-size:13px;color:var(--muted);margin-top:4px">مش داخل في أي عدد ولا في اللوحة ولا في القائمة الافتراضية. ' +
        'بياناته لسه محفوظة على فايربيز، وينفع يترجع في أي وقت.' +
        (d.archived_at ? ' <span dir="ltr">(' + esc(String(d.archived_at).slice(0, 10)) + ')</span>' : '') + '</p>' +
        '<div class="detail-actions" style="margin-top:10px"><button class="btn" id="btn-restore">استرجاع الجهاز</button></div>' +
      '</div>' : '') +
      '<div class="card">' +
        '<div class="detail-head">' +
          '<div class="qr-box" aria-label="كود QR للجهاز">' + qrSvg(d.asset_code, 4) + '</div>' +
          '<div style="min-width:0">' +
            '<h2 dir="auto">' + esc(d.name || '(بدون اسم)') + '</h2>' +
            '<div class="row-code">' + esc(d.asset_code) + '</div>' +
            '<div class="row-meta" style="margin-top:8px">' + stateChip(d.state) +
              '<span class="chip c-type">' + esc(typeAr(d)) + '</span>' +
              (d._edited ? '<span class="chip c-flag">معدّل</span>' : '') +
              (d._reviewed ? '<span class="chip c-ok">تمت مراجعته</span>' : '') +
            '</div>' +
          '</div>' +
        '</div>' +
        '<div class="detail-actions no-print">' +
          (can('edit') ? '<a class="btn" href="#/edit/' + encodeURIComponent(d.asset_code) + '">✎ تعديل البيانات</a>' : '') +
          '<a class="btn btn-2" href="#/label/' + encodeURIComponent(d.asset_code) + '">🖨 ملصق الجهاز</a>' +
          '<button class="btn btn-3" id="btn-copy">نسخ الكود</button>' +
        '</div>' +
        ((can('edit') || can('delete')) ? '<div class="detail-actions no-print" style="margin-top:8px">' +
          (can('edit') ? (d.archived
            ? '<button class="btn btn-3" id="btn-restore2">↩ استرجاع</button>'
            : '<button class="btn btn-3" id="btn-archive">🗄 أرشفة</button>') : '') +
          (can('delete') ? '<button class="btn btn-danger" id="btn-delete">حذف نهائي</button>' : '') +
        '</div>' : '') +
      '</div>' +

      '<div class="card">' +
        '<div class="card-h"><h2>الملاحظات على الصنف</h2><span class="hint">' + (fl.length ? num(fl.length) + ' ملاحظة' : 'مفيش') + '</span></div>' +
        flagsHtml +
      '</div>' +

      '<div class="card">' +
        '<div class="card-h"><h2>بيانات الصنف</h2></div>' +
        '<table class="fields">' +
          f('كود الأصل', d.asset_code, true) +
          f('الاسم', d.name) +
          f('النوع', typeAr(d) + (d.type_raw && d.type_raw !== typeAr(d) ? ' (' + d.type_raw + ')' : '')) +
          f('القسم / المكان', d.area) +
          f('البلوك', d.block) +
          f('الدور', d.floor) +
          f('رقم الغرفة', d.room) +
          f('الموقع كما ورد في الأصل', d.location_raw) +
          f('السيريال', d.serial, true) +
          f('الحالة', (STATES[d.state] || {}).ar || d.state) +
          f('الكمية', d.quantity) +
          f('سعر الوحدة', money(d.unit_cost)) +
          f('القيمة الدفترية', money(d.acquisition_value)) +
          f('تاريخ الشراء', d.acquisition_date) +
          f('مجمع الإهلاك', money(d.accumulated_depreciation)) +
          f('حالة الأصل', d.asset_status) +
          f('ملاحظات الأصل', d.notes) +
          f('آخر تعديل من التطبيق', d._updated_at ? d._updated_at.replace('T', ' ').slice(0, 16) : '') +
        '</table>' +
      '</div>' +

      '<div class="detail-actions no-print">' +
        '<a class="btn btn-2 btn-block" href="#/devices">← رجوع للقائمة</a>' +
        (d._edited ? '<button class="btn btn-danger btn-block" id="btn-reset">إرجاع لبيانات الأصل</button>' : '') +
      '</div>';

    var copyBtn = document.getElementById('btn-copy');
    copyBtn.addEventListener('click', function () {
      var text = d.asset_code;
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(text).then(function () { toast('تم نسخ الكود: ' + text); },
          function () { toast('المتصفح رفض النسخ. الكود: ' + text); });
      } else {
        toast('الكود: ' + text);
      }
    });

    function afterChange(msg, goBack) {
      return Store.loadAll().then(function (rows) {
        S.devices = rows; indexRows();
        toast(msg);
        if (goBack) {
          if (S.archivedView) { location.hash = '#/devices'; } else { location.hash = '#/'; }
        } else {
          renderDetail(d.asset_code);
        }
      }).catch(function (e) { toast('مشكلة: ' + e.message); });
    }

    var archBtn = document.getElementById('btn-archive');
    if (archBtn) archBtn.addEventListener('click', function () {
      if (!can('archive')) { toast(denyMsg('archive')); return; }
      if (!confirm('أرشفة ' + d.asset_code + '؟\nهيطلع من الأعداد والقوايم، وبياناته تفضل محفوظة وينفع يترجع.')) return;
      archBtn.disabled = true;
      Store.archive(d.asset_code).then(function () { return afterChange('تمت الأرشفة. البيانات لسه محفوظة.', true); });
    });

    ['btn-restore', 'btn-restore2'].forEach(function (id) {
      var b = document.getElementById(id);
      if (b) b.addEventListener('click', function () {
        b.disabled = true;
        Store.restore(d.asset_code).then(function () { return afterChange('تم الاسترجاع. الجهاز رجع للأعداد.'); });
      });
    });

    var delBtn = document.getElementById('btn-delete');
    if (delBtn) delBtn.addEventListener('click', function () {
      if (!can('delete')) { toast(denyMsg('delete')); return; }
      if (!confirm('حذف نهائي: ' + d.asset_code + '\n\nهيتشال من فايربيز خالص ومش هينفع يترجع. الأرشفة أأمن لو مش متأكد.')) return;
      var typed = prompt('للتأكيد، اكتب كود الأصل زي ما هو:\n' + d.asset_code);
      if (!typed || typed.trim() !== d.asset_code) {
        if (typed !== null) toast('الكود مش مطابق. مفيش حاجة اتحذفت.');
        return;
      }
      delBtn.disabled = true;
      Store.remove(d.asset_code).then(function () {
        return Store.loadAll();
      }).then(function (rows) {
        S.devices = rows; indexRows();
        toast('تم الحذف النهائي.');
        location.hash = '#/devices';
      }).catch(function (e) { delBtn.disabled = false; toast('فشل الحذف: ' + e.message); });
    });

    var resetBtn = document.getElementById('btn-reset');
    if (resetBtn) resetBtn.addEventListener('click', function () {
      if (!confirm('هيتم إرجاع الجهاز لبيانات الأصل. متأكد؟')) return;
      Store.reset(d.asset_code).then(function () {
        return Store.all();
      }).then(function (rows) {
        S.devices = rows; indexRows();
        toast('تم الإرجاع لبيانات الأصل.');
        renderDetail(d.asset_code);
      }).catch(function (e) { toast(e.message); });
    });
  }

  /* ==========================================================================
     تعديل البيانات
     ========================================================================== */
  // تحليل نص الموقع لنفس الأجزاء اللي الجرد اتبنى بيها:
  // الموقع = «القسم/المكان + (بلوك X) + (غرفة N) + الدور»، والدور هو آخر جزء إنجليزي.
  // متحقَّق على كل صفوف الجرد الـ816: مفيش أي فرق في القسم أو الدور أو البلوك أو الغرفة.
  var LOC_FLOORS = [
    [/\bground\s*floor\b/i, 'Ground Floor'],
    [/\b(?:1st|first)\s*floor\b/i, 'First Floor'],
    [/\b(?:2nd|second)\s*floor\b/i, 'Second Floor'],
    [/\b(?:3rd|third)\s*floor\b/i, 'Third Floor'],
    [/\bbasement\b/i, 'Basement'],
    [/الدور\s*الأرضي|الدور\s*الارضى/, 'Ground Floor'],
    [/الدور\s*الأول|الدور\s*الاول/, 'First Floor'],
    [/الدور\s*الثاني|الدور\s*التاني/, 'Second Floor'],
    [/الدور\s*الثالث|الدور\s*التالت/, 'Third Floor']
  ];

  function parseLocation(raw) {
    var s = String(raw === null || raw === undefined ? '' : raw).replace(/\s+/g, ' ').trim();
    var out = { block: '', floor: '', area: '', room: '' };
    if (!s) return out;
    for (var i = 0; i < LOC_FLOORS.length; i++) {
      if (LOC_FLOORS[i][0].test(s)) {
        out.floor = LOC_FLOORS[i][1];
        s = s.replace(LOC_FLOORS[i][0], ' ');
        break;
      }
    }
    var m = s.match(/(?:block|بلوك)\s*[-:]?\s*([a-z]|[أ-ي])\b/i);
    if (m) out.block = 'Block ' + m[1].toUpperCase();
    m = s.match(/(?:غرفة|غرفه|room)\s*[-:#]?\s*([0-9]{1,4})/i);
    if (m) out.room = m[1];
    out.area = s.replace(/\s+/g, ' ').replace(/^[\s\-–—·,،|]+|[\s\-–—·,،|]+$/g, '');
    return out;
  }

  function renderEdit(code) {
    if (!can('edit')) { denied('تعديل البيانات', 'edit'); return; }
    var d = S.byCode[code];
    if (!d) { view.innerHTML = '<div class="card"><p>مفيش جهاز بالكود ده.</p></div>'; return; }

    var stateOpts = Object.keys(STATES).map(function (k) {
      return '<option value="' + k + '"' + (d.state === k ? ' selected' : '') + '>' + STATES[k].ar + '</option>';
    }).join('');

    // الموقع الأصلي اللي في الجرد: محفوظ أول مرة يتغيّر الموقع، وما بيتمسحش بعدها
    var origLoc = d.location_raw_original || d.location_raw || '';

    // نفس قائمة الأنواع المستخدمة في شاشة الإضافة
    var cats = typeCatalog();
    var hasType = cats.some(function (c) { return c.type === d.type; });
    if (d.type && !hasType) cats.push({ type: d.type, ar: d.type_ar || d.type, raw: d.type_raw || d.type });
    var typeOpts = cats.map(function (c) {
      return '<option value="' + esc(c.type) + '"' + (d.type === c.type ? ' selected' : '') + '>' +
        esc(c.ar) + (c.raw && c.raw !== c.ar ? ' (' + esc(c.raw) + ')' : '') + '</option>';
    }).join('');

    view.innerHTML =
      '<div class="card">' +
        '<div class="card-h"><h2>تعديل: ' + esc(d.asset_code) + '</h2></div>' +
        '<p class="hint" style="font-size:12.5px;color:var(--muted);margin-bottom:12px">' +
          'التعديل بيتحفظ على المتصفح ده لوحده، والأصل في ملف الإكسيل ما بيتغيرش. ' +
          'سيب أي خانة مش متأكد منها زي ما هي بدل ما تخمّن.' +
        '</p>' +
        '<form class="form" id="edit-form">' +
          '<div class="field"><label for="e-type">النوع</label>' +
            '<select id="e-type" name="type">' + typeOpts + '</select>' +
            '<span class="help">تغيير النوع بينقل الجهاز لقسمه الجديد في اللوحة والأعداد على طول.</span>' +
          '</div>' +
          '<div class="field"><label for="e-state">الحالة على الأرض</label>' +
            '<select id="e-state" name="state">' + stateOpts + '</select>' +
            '<span class="help">«لم يُتحقق» = لسه ما حدش شاف الجهاز. «يعمل» و«لا يعمل» و«مفقود» بتسجلها انت بعد المعاينة.</span>' +
          '</div>' +
          '<div class="field"><label for="e-serial">السيريال</label>' +
            '<input id="e-serial" name="serial" value="' + esc(d.serial) + '" dir="ltr" autocomplete="off" placeholder="اقرأه من الملصق على الجهاز">' +
            '<span class="help">لو مفيش سيريال على الجهاز سيبه فاضي. متكتبش فيه كلمة زي PC أو NVR.</span>' +
          '</div>' +
          '<div class="two">' +
            '<div class="field"><label for="e-block">البلوك</label>' +
              '<input id="e-block" name="block" value="' + esc(d.block) + '" autocomplete="off" placeholder="Block A">' +
            '</div>' +
            '<div class="field"><label for="e-floor">الدور</label>' +
              '<input id="e-floor" name="floor" value="' + esc(d.floor) + '" autocomplete="off" placeholder="Ground Floor / 1st">' +
            '</div>' +
          '</div>' +
          '<div class="field"><label for="e-area">القسم / المكان</label>' +
            '<input id="e-area" name="area" value="' + esc(d.area) + '" autocomplete="off" placeholder="مثال: كونتر الاستقبال">' +
          '</div>' +
          '<div class="field"><label for="e-loc">الموقع</label>' +
            '<input id="e-loc" name="location_raw" value="' + esc(d.location_raw) + '" autocomplete="off" placeholder="مثال: بلوك A غرفة 1001 GROUND FLOOR">' +
            '<span class="help">لو غيّرت الموقع، البلوك والدور والقسم والغرفة بيتحدّثوا تلقائي من النص. أي خانة تكتبها بنفسك بتفضل زي ما هي.</span>' +
          '</div>' +
          '<div class="two">' +
            '<div class="field"><label for="e-room">رقم الغرفة</label>' +
              '<input id="e-room" name="room" value="' + esc(d.room) + '" autocomplete="off" inputmode="numeric">' +
            '</div>' +
            '<div class="field"><label>الموقع الأصلي (من الجرد)</label>' +
              '<input id="e-loc-orig" value="' + esc(origLoc) + '" disabled>' +
            '</div>' +
          '</div>' +
          '<div class="field"><label for="e-notes">ملاحظات</label>' +
            '<textarea id="e-notes" name="notes" placeholder="مثال: اتصور، اتنقل لمكتب تاني، محتاج شاحن…">' + esc(d.notes) + '</textarea>' +
          '</div>' +
          '<div class="form-actions">' +
            '<button type="submit" class="btn">حفظ التعديل</button>' +
            '<a class="btn btn-2" href="#/device/' + encodeURIComponent(code) + '">إلغاء</a>' +
          '</div>' +
        '</form>' +
      '</div>';

    // الأجزاء اللي المستخدم كتبها بنفسه بتغلب التحليل التلقائي
    var touched = {};
    function linkLoc() {
      var locEl = document.getElementById('e-loc');
      var map = { block: 'e-block', floor: 'e-floor', area: 'e-area', room: 'e-room' };
      Object.keys(map).forEach(function (k) {
        var el = document.getElementById(map[k]);
        if (!el) return;
        el.addEventListener('input', function () { touched[k] = true; });
        el.addEventListener('change', function () { touched[k] = true; });
      });
      locEl.addEventListener('input', function () {
        var p = parseLocation(locEl.value);
        Object.keys(map).forEach(function (k) {
          if (touched[k]) return;
          var el = document.getElementById(map[k]);
          if (!el) return;
          // البلوك والغرفة بيمسحوا لو النص الجديد ما فيهومش، عشان الأجزاء تفضل مطابقة للموقع
          if (k === 'block' || k === 'room') { el.value = p[k]; return; }
          // القسم والدور بنسيبهوم زي ما هما لو النص الجديد ما حددهمش
          if (k === 'area') { if (p.area) el.value = p.area; return; }
          if (p.floor) el.value = p.floor;
        });
      });
    }
    linkLoc();

    document.getElementById('edit-form').addEventListener('submit', function (ev) {
      ev.preventDefault();
      var fd = new FormData(ev.target);
      // بنكتب الحقول اللي اتغيرت بس — القيم المحاسبية والتواريخ ما بتتبعتش خالص
      var patch = { _reviewed: true };
      function put(k, v) {
        var now = (d[k] === null || d[k] === undefined) ? '' : String(d[k]);
        var next = (v === null || v === undefined) ? '' : String(v);
        if (now !== next) patch[k] = next;
      }
      put('state', fd.get('state'));
      put('serial', (fd.get('serial') || '').trim());
      put('block', (fd.get('block') || '').trim());
      put('floor', (fd.get('floor') || '').trim());
      put('area', (fd.get('area') || '').trim());
      put('room', (fd.get('room') || '').trim());
      put('notes', (fd.get('notes') || '').trim());
      var locVal = (fd.get('location_raw') || '').trim();
      var origLocNow = d.location_raw_original || d.location_raw || '';
      put('location_raw', locVal);
      if (locVal !== (d.location_raw || '') && !d.location_raw_original) {
        patch.location_raw_original = d.location_raw || '';
      }
      var newType = String(fd.get('type') || '');
      if (newType && newType !== d.type) {
        var picked = null;
        cats.forEach(function (c) { if (c.type === newType) picked = c; });
        patch.type = newType;
        patch.type_ar = picked ? picked.ar : newType;
        patch.type_raw = picked ? picked.raw : newType;
      }
      Store.save(code, patch).then(function () {
        // لو رجّع الموقع لقيمته الأصلية، نشيل علامة الأصل عشان المستند يرجع لشكله
        if (locVal === origLocNow && d.location_raw_original) {
          return Store.unset(code, ['location_raw_original']);
        }
      }).then(function () {
        return Store.all();
      }).then(function (rows) {
        S.devices = rows; indexRows();
        toast('تم الحفظ على هذا الجهاز.');
        location.hash = '#/device/' + encodeURIComponent(code);
      }).catch(function (e) { toast('مشكلة في الحفظ: ' + e.message); });
    });
  }

  /* ==========================================================================
     قائمة المراجعة
     ========================================================================== */
  var reviewFilter = '';

  function renderReview() {
    var rows = activeRows();
    var byFlag = { storeroom: [], not_working: [], no_serial: [], duplicate_serial: [] };
    var flagged = [];
    rows.forEach(function (d) {
      var fl = flagsOf(d);
      if (!fl.length) return;
      flagged.push(d);
      fl.forEach(function (f) { if (byFlag[f]) byFlag[f].push(d); });
    });
    var unchecked = flagged.filter(function (d) { return !d._reviewed; }).length;

    var list = flagged.filter(function (d) {
      if (!reviewFilter) return true;
      return flagsOf(d).indexOf(reviewFilter) > -1;
    });
    var shown = list.slice(0, 60);

    view.innerHTML =
      '<div class="card">' +
        '<div class="card-h"><h2>قائمة المراجعة</h2><span class="hint">' + num(flagged.length) + ' صنف · ' + num(unchecked) + ' لسه</span></div>' +
        '<p style="font-size:13.5px;color:var(--muted)">' +
          'دي الأصناف اللي الأصل نفسه بيقول عليها إن فيها حاجة محتاجة تتأكد. الترتيب مقترح: السيريالات الأول ' +
          '(لأنها اللي بتفرّق الأجهزة)، بعدها «لا يعمل»، وبعدها المخزن.' +
        '</p>' +
        '<div class="bars" style="margin-top:10px">' +
          Object.keys(FLAGS).map(function (k) {
            var n = byFlag[k].length;
            return '<button class="bar-row" data-rflag="' + k + '" aria-pressed="' + (reviewFilter === k ? 'true' : 'false') + '">' +
              '<span class="bar-label"><span class="chip ' + (FLAGS[k].cls === 'r' ? 'c-not_working' : FLAGS[k].cls === 'w' ? 'c-unverified' : 'c-flag') + '">' + esc(FLAGS[k].ar) + '</span></span>' +
              '<span class="bar-n">' + num(n) + '</span>' +
              '<span class="bar-track" style="grid-column:1 / -1"><span class="bar-fill" style="width:' +
              Math.max(2, Math.round(n / Math.max(1, flagged.length) * 100)) + '%"></span></span>' +
            '</button>';
          }).join('') +
        '</div>' +
        (reviewFilter ? '<button class="btn btn-3 btn-sm" id="r-clear" style="margin-top:8px">إظهار كل الملاحظات</button>' : '') +
      '</div>' +

      '<div class="result-line"><span>بيظهر <b>' + num(shown.length) + '</b> من <b>' + num(list.length) + '</b></span></div>' +
      '<div class="list" id="review-list">' +
        shown.map(function (d) {
          var fl = flagsOf(d);
          return '<div class="review-item">' +
            '<h3 dir="auto">' + esc(d.name || '(بدون اسم)') + '</h3>' +
            '<div class="row-code">' + esc(d.asset_code) + ' · ' + esc(locText(d)) + '</div>' +
            '<div class="reasons">' + fl.map(function (f) {
              var m = FLAGS[f] || { ar: f, cls: '' };
              return '<span class="reason ' + (m.cls || '') + '">' + esc(m.ar) + '</span>';
            }).join('') + stateChip(d.state) + (d._reviewed ? '<span class="reason g">تمت مراجعته</span>' : '') + '</div>' +
            '<div class="detail-actions" style="margin-top:10px">' +
              '<a class="btn btn-sm btn-2" href="#/device/' + encodeURIComponent(d.asset_code) + '">افتح الكارت</a>' +
              '<button class="btn btn-sm btn-3" data-mark="' + esc(d.asset_code) + '">' +
                (d._reviewed ? 'إلغاء «تمت المراجعة»' : 'علّم كـ «تمت المراجعة»') + '</button>' +
            '</div>' +
          '</div>';
        }).join('') +
        (list.length > shown.length ? '<div class="more"><button class="btn btn-2" id="r-more">عرض المزيد (' + num(list.length - shown.length) + ')</button></div>' : '') +
      '</div>';

    Array.prototype.forEach.call(document.querySelectorAll('[data-rflag]'), function (b) {
      b.addEventListener('click', function () {
        var k = b.getAttribute('data-rflag');
        reviewFilter = (reviewFilter === k) ? '' : k;
        renderReview();
      });
    });
    var rc = document.getElementById('r-clear');
    if (rc) rc.addEventListener('click', function () { reviewFilter = ''; renderReview(); });

    Array.prototype.forEach.call(document.querySelectorAll('[data-mark]'), function (b) {
      b.addEventListener('click', function () {
        if (!can('review')) { toast(denyMsg('review')); return; }
        var code = b.getAttribute('data-mark');
        var cur = S.byCode[code];
        Store.save(code, { _reviewed: !cur._reviewed }).then(function () { return Store.all(); })
          .then(function (rows) { S.devices = rows; indexRows(); renderReview(); })
          .catch(function (e) { toast(e.message); });
      });
    });

    var rm = document.getElementById('r-more');
    if (rm) rm.addEventListener('click', function () {
      // توسيع القائمة بنفس الفلتر
      var rest = list.slice(60);
      var html = rest.map(function (d) {
        var fl = flagsOf(d);
        return '<div class="review-item"><h3>' + esc(d.name || '(بدون اسم)') + '</h3>' +
          '<div class="row-code">' + esc(d.asset_code) + ' · ' + esc(locText(d)) + '</div>' +
          '<div class="reasons">' + fl.map(function (f) {
            var m = FLAGS[f] || { ar: f, cls: '' };
            return '<span class="reason ' + (m.cls || '') + '">' + esc(m.ar) + '</span>';
          }).join('') + '</div>' +
          '<div class="detail-actions" style="margin-top:10px"><a class="btn btn-sm btn-2" href="#/device/' +
          encodeURIComponent(d.asset_code) + '">افتح الكارت</a></div></div>';
      }).join('');
      rm.parentNode.outerHTML = html;
      var cnt = document.querySelector('.result-line b');
      if (cnt) cnt.textContent = num(list.length);
    });
  }

  /* ==========================================================================
     ملصق الجهاز (للطباعة)
     ========================================================================== */
  function renderLabel(code) {
    var d = S.byCode[code];
    if (!d) { view.innerHTML = '<div class="card"><p>مفيش جهاز بالكود ده.</p></div>'; return; }
    view.innerHTML =
      '<div class="card no-print">' +
        '<div class="card-h"><h2>ملصق الجهاز</h2></div>' +
        '<p style="font-size:13.5px;color:var(--muted)">اطبع الملصق والصقه على الجهاز. الكود اللي في الـ QR هو كود الأصل نفسه، ' +
        'فأي حد يصوّره بتليفونه يلاقي الرقم ويقدر يبحث بيه في التطبيق.</p>' +
        '<div class="detail-actions">' +
          '<button class="btn" id="btn-print">🖨 طباعة</button>' +
          '<a class="btn btn-2" href="#/device/' + encodeURIComponent(code) + '">رجوع للكارت</a>' +
        '</div>' +
      '</div>' +
      '<div class="card">' +
        '<div class="label-sheet">' +
          '<div class="qr-big">' + qrSvg(d.asset_code, 8) + '</div>' +
          '<div class="lcode">' + esc(d.asset_code) + '</div>' +
          '<div class="lname" dir="auto">' + esc(d.name || '') + '</div>' +
          '<div class="lname">' + esc(typeAr(d)) + ' · ' + esc(locText(d)) + '</div>' +
          '<div class="lname" style="margin-top:8px">فندق ريتاك العريش — جرد الـ IT</div>' +
        '</div>' +
      '</div>';
    document.getElementById('btn-print').addEventListener('click', function () { window.print(); });
  }

  /* ==========================================================================
     الإعدادات والنسخ الاحتياطي
     ========================================================================== */
  /* ==========================================================================
     المستخدمون والأدوار (مدير بس)
     ========================================================================== */
  var usersCache = null, usersErr = null;

  function renderUsers() {
    if (!can('manage')) { denied('المستخدمون', 'manage'); return; }
    view.innerHTML = '<div class="card"><div class="card-h"><h2>المستخدمون</h2></div><p class="loading">جارٍ تحميل المستخدمين…</p></div>';
    Store.listUsers().then(function (list) {
      usersCache = list; usersErr = null; paintUsers();
    }).catch(function (e) {
      usersCache = []; usersErr = (e && (e.message || e.code)) || String(e); paintUsers();
    });
  }

  function paintUsers() {
    var me = (Store.currentUser && Store.currentUser.email ? Store.currentUser.email : '').toLowerCase();
    var rows = (usersCache || []).map(function (u) {
      var isMe = u.email.toLowerCase() === me;
      return '<tr>' +
        '<td dir="ltr" style="text-align:start">' + esc(u.email) + (isMe ? ' <span class="chip c-ok">أنت</span>' : '') + '</td>' +
        '<td>' +
          (isMe
            ? '<span class="chip c-working">' + esc(Store.roleLabel(u.role)) + '</span>'
            : '<select class="role-pick" data-email="' + esc(u.email) + '">' +
                ['admin', 'editor', 'viewer'].map(function (r) {
                  return '<option value="' + r + '"' + (u.role === r ? ' selected' : '') + '>' + esc(Store.roleLabel(r)) + '</option>';
                }).join('') +
              '</select>') +
        '</td>' +
        '<td>' + (isMe ? '<span class="hint">ما ينفعش تحذف نفسك</span>' : '<button class="btn btn-danger btn-sm role-del" data-email="' + esc(u.email) + '">حذف</button>') + '</td>' +
      '</tr>';
    }).join('');

    view.innerHTML =
      '<div class="card">' +
        '<div class="card-h"><h2>المستخدمون والأدوار</h2><span class="hint">' + num((usersCache || []).length) + ' مستخدم</span></div>' +
        '<p style="font-size:13.5px;color:var(--muted)">' +
          'الدور بيتحدد هنا، والقواعد في Firestore هي اللي بتفرضه: المدير كل حاجة، ' +
          'المحرر بيضيف ويعدل ويؤرشف (من غير حذف نهائي)، والمشاهد بيقرا ويطبع ويصدّر CSV بس.' +
        '</p>' +
        (usersErr ? '<p class="note" style="margin-top:10px">مشكلة في تحميل القائمة: ' + esc(usersErr) + '</p>' : '') +
        '<table class="fields" style="margin-top:10px"><thead><tr><th>البريد</th><th>الدور</th><th></th></tr></thead>' +
          '<tbody>' + (rows || '<tr><td colspan="3">مفيش مستخدمين.</td></tr>') + '</tbody></table>' +
      '</div>' +

      '<div class="card">' +
        '<div class="card-h"><h2>إضافة مستخدم</h2></div>' +
        '<p style="font-size:13.5px;color:var(--muted)">' +
          'اكتب بريد الشخص واختار دوره. لو الحساب نفسه لسه مش موجود، اعمله الأول من Firebase Console ' +
          '(Authentication ← Users ← Add user) وبعدين ضيفه هنا.' +
        '</p>' +
        '<div class="detail-actions" style="align-items:flex-end;gap:8px;flex-wrap:wrap">' +
          '<label style="flex:1 1 240px"><span class="hint">البريد الإلكتروني</span>' +
            '<input id="nu-email" type="email" dir="ltr" placeholder="name@example.com" style="width:100%"></label>' +
          '<label><span class="hint">الدور</span>' +
            '<select id="nu-role">' +
              '<option value="viewer">مشاهد</option>' +
              '<option value="editor">محرر</option>' +
              '<option value="admin">مدير</option>' +
            '</select></label>' +
          '<button class="btn" id="nu-add">إضافة</button>' +
        '</div>' +
        '<p class="hint" id="nu-msg" style="margin-top:8px"></p>' +
      '</div>' +

      '<div class="card" style="background:var(--blue-bg);border-color:#cfd9f7">' +
        '<div class="card-h"><h2>مهم: إنشاء الحساب نفسه</h2></div>' +
        '<p style="font-size:13.5px;color:#1a2c6b">' +
          'الشاشة دي بتدّي <b>الصلاحية</b> بس. حساب الدخول نفسه (البريد وكلمة السر) بيتعمل من ' +
          '<b>Firebase Console</b> ← Authentication ← Users ← Add user. التطبيق مش بيعمل حسابات ولا بيبعت دعوات. ' +
          'لو ضفت بريد هنا من غير ما يكون له حساب، الدور بيستناه وبس — وأول ما يعمل حساب بالبريد ده ويدخل، هيشوف البيانات على طول.' +
        '</p>' +
        '<p style="font-size:12.5px;color:#1a2c6b;margin-top:8px" dir="ltr">' +
          'console.firebase.google.com/project/retac-inventory/authentication/users' +
        '</p>' +
        '<div class="detail-actions"><a class="btn btn-2" href="#/settings">← رجوع للإعدادات</a></div>' +
      '</div>';

    var add = document.getElementById('nu-add');
    if (add) add.addEventListener('click', function () {
      var email = (document.getElementById('nu-email').value || '').trim().toLowerCase();
      var role = document.getElementById('nu-role').value;
      var msg = document.getElementById('nu-msg');
      if (!email || email.indexOf('@') < 1) { msg.textContent = 'اكتب بريد إلكتروني صحيح.'; return; }
      add.disabled = true; msg.textContent = 'جارٍ الحفظ…';
      Store.setUserRole(email, role).then(function () {
        return Store.listUsers();
      }).then(function (list) {
        usersCache = list; usersErr = null; paintUsers();
        toast('تم: ' + email + ' بقى ' + Store.roleLabel(role));
      }).catch(function (e) {
        add.disabled = false;
        msg.textContent = 'فشل: ' + ((e && (e.message || e.code)) || e);
      });
    });

    Array.prototype.forEach.call(document.querySelectorAll('.role-pick'), function (sel) {
      sel.addEventListener('change', function () {
        var email = sel.getAttribute('data-email'), role = sel.value;
        sel.disabled = true;
        Store.setUserRole(email, role).then(function () {
          return Store.listUsers();
        }).then(function (list) {
          usersCache = list; paintUsers();
          toast(email + ' بقى ' + Store.roleLabel(role));
        }).catch(function (e) {
          sel.disabled = false;
          toast('فشل تغيير الدور: ' + ((e && (e.message || e.code)) || e));
        });
      });
    });

    Array.prototype.forEach.call(document.querySelectorAll('.role-del'), function (b) {
      b.addEventListener('click', function () {
        var email = b.getAttribute('data-email');
        if (!confirm('حذف دور ' + email + '؟\n\nهيفقد الوصول للبيانات على طول (الحساب نفسه بيفضل موجود في Firebase Console).')) return;
        b.disabled = true;
        Store.removeUser(email).then(function () { return Store.listUsers(); }).then(function (list) {
          usersCache = list; paintUsers();
          toast('تم حذف دور ' + email);
        }).catch(function (e) {
          b.disabled = false;
          toast('فشل الحذف: ' + ((e && (e.message || e.code)) || e));
        });
      });
    });
  }

  function renderSettings() {
    var mode = Store.mode;
    var st = Store.stats();
    var isFb = mode === 'firebase';
    var user = Store.currentUser;

    view.innerHTML =
      (isFb ? (
      '<div class="card">' +
        '<div class="card-h"><h2>الحساب</h2><span class="chip c-working">مسجل دخول</span></div>' +
        '<table class="fields">' +
          '<tr><th>البريد</th><td dir="ltr">' + esc(user ? user.email : '—') + '</td></tr>' +
          '<tr><th>الدور</th><td>' + esc(Store.roleLabel ? Store.roleLabel() : '—') + '</td></tr>' +
          '<tr><th>آخر دخول</th><td dir="ltr">' + esc(user && user.metadata && user.metadata.lastSignInTime ? user.metadata.lastSignInTime : '—') + '</td></tr>' +
        '</table>' +
        '<div class="detail-actions"><button class="btn btn-2" id="btn-signout">تسجيل الخروج</button></div>' +
        '<p class="hint" style="font-size:12px;color:var(--muted);margin-top:8px">' +
          'البيانات محفوظة على Firestore ومتاحة للحسابات المسجلة بس. اللي معاه الرابط من غير حساب مش هيشوف حاجة.' +
        '</p>' +
      '</div>') : '') +

      (isFb && can('manage') ? (
      '<div class="card">' +
        '<div class="card-h"><h2>المستخدمون</h2><span class="hint">مدير بس</span></div>' +
        '<p style="font-size:13.5px;color:var(--muted)">' +
          'أضف مستخدمين وحدّد دور كل واحد: مدير، محرر، أو مشاهد. الصلاحيات مفروضة في قواعد Firestore.' +
        '</p>' +
        '<div class="detail-actions"><a class="btn" href="#/users">إدارة المستخدمين</a></div>' +
      '</div>') : '') +

      '<div class="card">' +
        '<div class="card-h"><h2>وضع التخزين</h2><span class="chip ' + (isFb ? 'c-working' : 'c-type') + '">' +
          (isFb ? 'فايربيز' : 'محلي') + '</span></div>' +
        '<p style="font-size:13.5px;color:var(--muted)">' +
          (isFb
            ? 'القراءة والكتابة على Firestore في مشروع <b dir="ltr">retac-inventory</b>. أي تعديل من أي جهاز بيفتح الموقع بحساب بيظهر للكل.'
            : 'البيانات الأصلية من الملف المرفق مع التطبيق، وأي تعديل بيتحفظ في ذاكرة المتصفح على الجهاز ده لوحده.') +
        '</p>' +
        '<table class="fields" style="margin-top:10px">' +
          '<tr><th>أصناف على فايربيز</th><td>' + num(st.docs) + '</td></tr>' +
          '<tr><th>أصناف نشطة</th><td>' + num(activeRows().length) + '</td></tr>' +
          '<tr><th>مؤرشفة</th><td>' + num(archivedRows().length) + '</td></tr>' +
        '</table>' +
        (st.error ? '<p class="note" style="margin-top:10px">آخر خطأ: ' + esc(st.error) + '</p>' : '') +
      '</div>' +

      '<div class="card">' +
        '<div class="card-h"><h2>نسخة احتياطية من التعديلات</h2></div>' +
        '<p style="font-size:13.5px;color:var(--muted)">' +
          (isFb ? 'التعديلات محفوظة على السيرفر، والنسخة دي للاحتفاظ بنسخة عندك.'
                : 'التعديلات مش جوه الملف الأصلي. نزّل نسخة منها كل فترة، ولو غيّرت التليفون استوردها تاني.') +
        '</p>' +
        '<div class="detail-actions">' +
          '<button class="btn btn-2" id="btn-backup">⬇ تنزيل نسخة</button>' +
          (isFb ? '' : '<button class="btn btn-2" id="btn-restore">⬆ استيراد نسخة</button>' +
                      '<button class="btn btn-danger" id="btn-wipe">مسح كل التعديلات</button>') +
        '</div>' +
        '<input type="file" id="file-restore" accept="application/json,.json" style="display:none">' +
      '</div>' +

      '<div class="card">' +
        '<div class="card-h"><h2>تثبيت التطبيق على الموبايل</h2></div>' +
        '<p style="font-size:13.5px;color:var(--muted)">' +
          'التطبيق بيشتغل كتطبيق عادي على الشاشة الرئيسية. في وضع فايربيز محتاج إنترنت عشان يجيب الأجهزة من السيرفر.' +
        '</p>' +
        '<div class="detail-actions"><button class="btn" id="btn-install">تثبيت على الشاشة الرئيسية</button></div>' +
        '<p class="hint" style="font-size:12px;color:var(--muted);margin-top:8px" id="install-hint"></p>' +
      '</div>' +

      (isFb && !window.RETAK_PUBLIC_SHELL ? (
      '<div class="card">' +
        '<div class="card-h"><h2>رفع الأجهزة على فايربيز</h2></div>' +
        '<p style="font-size:13.5px;color:var(--muted)">' +
          'مرة واحدة بس، بعد ما تسجل دخول. بيرفع الـ816 صنف من الملف المرفق على Firestore. ' +
          'لو الأصناف مرفوعة بالفعل، الزرار ده بيعيد كتابتها بنفس القيم.' +
        '</p>' +
        '<div class="detail-actions"><button class="btn" id="btn-seed">رفع الـ816 جهاز</button></div>' +
      '</div>') : '') +

      '<div class="card">' +
        '<div class="card-h"><h2>مصدر البيانات</h2></div>' +
        '<p style="font-size:13.5px;color:var(--muted)">' +
          'كل صنف جاي من ملف <b>IT Inventory.xlsx</b> (سجل الأصول الثابتة للفندق) بعد تنضيف الصيغة: ' +
          'تقسيم الموقع، توحيد الأنواع، استخراج السيريال. مفيش سيريال ولا موقع ولا حالة تم اختراعها. ' +
          'الأرقام المالية والتواريخ زي ما هي في الأصل بالظبط.' +
        '</p>' +
        '<p style="font-size:13.5px;color:var(--muted);margin-top:8px">النسخة: 1.1 · وضع: ' +
          (isFb ? 'فايربيز' : 'محلي') + '</p>' +
      '</div>';

    var so = document.getElementById('btn-signout');
    if (so) so.addEventListener('click', function () {
      if (!confirm('تسجيل الخروج؟')) return;
      Store.signOut().then(function () { toast('تم تسجيل الخروج.'); });
    });

    document.getElementById('btn-backup').addEventListener('click', function () {
      var text = Store.exportEdits();
      var blob = new Blob([text], { type: 'application/json;charset=utf-8' });
      var a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = 'retak-edits-' + new Date().toISOString().slice(0, 10) + '.json';
      document.body.appendChild(a); a.click();
      setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 1500);
      toast('تم تنزيل النسخة.');
    });

    var restoreBtn = document.getElementById('btn-restore');
    if (restoreBtn) {
      restoreBtn.addEventListener('click', function () {
        document.getElementById('file-restore').click();
      });
      document.getElementById('file-restore').addEventListener('change', function (ev) {
        var file = ev.target.files && ev.target.files[0];
        if (!file) return;
        var reader = new FileReader();
        reader.onload = function () {
          try {
            var n = Store.importEdits(String(reader.result));
            return Store.all().then(function (rows) {
              S.devices = rows; indexRows();
              toast('تم استيراد تعديلات ' + num(n) + ' جهاز.');
              renderSettings();
            });
          } catch (e) { toast(e.message); }
        };
        reader.readAsText(file);
      });
    }

    var wipeBtn = document.getElementById('btn-wipe');
    if (wipeBtn) wipeBtn.addEventListener('click', function () {
      if (!confirm('هيتم مسح كل التعديلات المحفوظة على المتصفح ده، والرجوع لبيانات الأصل. متأكد؟')) return;
      Store.clearAll();
      Store.all().then(function (rows) {
        S.devices = rows; indexRows();
        toast('تم المسح. البيانات رجعت للأصل.');
        renderSettings();
      });
    });

    var installBtn = document.getElementById('btn-install');
    var installHint = document.getElementById('install-hint');
    if (installBtn) {
      var standalone = window.matchMedia('(display-mode: standalone)').matches ||
        window.navigator.standalone === true;
      if (standalone) {
        installBtn.textContent = 'التطبيق مثبّت بالفعل ✓';
        installBtn.disabled = true;
      } else if (deferredPrompt) {
        if (installHint) installHint.textContent = 'دوس الزرار وهيوافق المتصفح على طول.';
        installBtn.addEventListener('click', function () {
          var p = deferredPrompt;
          deferredPrompt = null;
          p.prompt();
          p.userChoice.then(function (c) {
            toast(c.outcome === 'accepted' ? 'تم التثبيت.' : 'اتلغى التثبيت.');
            renderSettings();
          });
        });
      } else if (/iPhone|iPad|iPod/i.test(navigator.userAgent)) {
        installBtn.disabled = true;
        installBtn.textContent = 'من سفاري: مشاركة ← إضافة إلى الشاشة الرئيسية';
        if (installHint) installHint.textContent = 'آيفون ما بيديش زرار تثبيت جوه الصفحة، الطريقة من قائمة المشاركة في سفاري.';
      } else if (location.protocol === 'file:') {
        installBtn.disabled = true;
        installBtn.textContent = 'التثبيت محتاج الموقع يكون مرفوع (https)';
        if (installHint) installHint.textContent = 'افتح الموقع من رابطه على الإنترنت مرة واحدة، وبعدها زرار التثبيت بيظهر.';
      } else {
        installBtn.disabled = true;
        installBtn.textContent = 'المتصفح ما عرضش التثبيت';
        if (installHint) installHint.textContent = 'في كروم: القائمة (⋮) ← إضافة إلى الشاشة الرئيسية.';
      }
    }

    var seedBtn = document.getElementById('btn-seed');
    if (seedBtn) seedBtn.addEventListener('click', function () {
      if (!confirm('هيتم رفع الـ816 صنف على Firestore. متأكد؟')) return;
      seedBtn.disabled = true;
      seedBtn.textContent = 'جارٍ الرفع…';
      Store.seed(function (done, total) {
        seedBtn.textContent = 'جارٍ الرفع… ' + done + ' / ' + total;
      }).then(function (n) {
        return Store.loadAll().then(function (rows) {
          S.devices = rows; indexRows();
          toast('تم رفع ' + num(n) + ' صنف على فايربيز.');
          renderSettings();
        });
      }).catch(function (e) {
        seedBtn.disabled = false;
        seedBtn.textContent = 'إعادة المحاولة';
        toast('فشل الرفع: ' + e.message);
      });
    });
  }

  /* ==========================================================================
     إضافة جهاز جديد
     ========================================================================== */
  function typeCatalog() {
    var seen = {};
    S.devices.forEach(function (d) {
      if (d.type && !seen[d.type]) {
        seen[d.type] = { type: d.type, ar: d.type_ar || d.type, raw: d.type_raw || d.type };
      }
    });
    return Object.keys(seen).map(function (k) { return seen[k]; })
      .sort(function (a, b) { return sortAlpha(a.ar, b.ar); });
  }

  function findByCode(code) {
    var c = String(code).trim().toLowerCase();
    for (var i = 0; i < S.devices.length; i++) {
      if (String(S.devices[i].asset_code || '').trim().toLowerCase() === c) return S.devices[i];
    }
    return null;
  }

  function findBySerial(serial) {
    var v = String(serial).trim().toLowerCase();
    if (!v) return null;
    for (var i = 0; i < S.devices.length; i++) {
      if (String(S.devices[i].serial || '').trim().toLowerCase() === v) return S.devices[i];
    }
    return null;
  }

  function renderAdd() {
    if (!can('add')) { denied('إضافة جهاز', 'add'); return; }
    var cats = typeCatalog();
    var sample = S.devices[0] || {};
    var siteName = sample.site || '';
    var siteCode = sample.site_code || '';

    view.innerHTML =
      '<div class="card">' +
        '<div class="card-h"><h2>إضافة جهاز جديد</h2><span class="hint">الحقول المعلّمة بـ * مطلوبة</span></div>' +
        '<p class="hint" style="font-size:12.5px;color:var(--muted);margin-bottom:12px">' +
          'الجهاز الجديد بيتحفظ على فايربيز كجهاز نشط وبيظهر على طول في الأعداد والقوايم. ' +
          'كود الأصل والسيريال لازم يكونوا مش مستخدمين قبل كده.' +
        '</p>' +
        '<form class="form" id="add-form" novalidate>' +

          '<div class="field"><label for="a-code">كود الأصل *</label>' +
            '<input id="a-code" name="asset_code" dir="ltr" autocomplete="off" placeholder="زي ما هو مكتوب على الأصل">' +
            '<div class="err" id="err-asset_code"></div>' +
          '</div>' +

          '<div class="field"><label for="a-name">اسم الجهاز *</label>' +
            '<input id="a-name" name="name" autocomplete="off" placeholder="مثال: Printer HP LaserJet M404">' +
            '<div class="err" id="err-name"></div>' +
          '</div>' +

          '<div class="field"><label for="a-type">النوع *</label>' +
            '<select id="a-type" name="type">' +
              '<option value="">اختر النوع…</option>' +
              cats.map(function (c) {
                return '<option value="' + esc(c.type) + '">' + esc(c.ar) + (c.raw && c.raw !== c.ar ? ' (' + esc(c.raw) + ')' : '') + '</option>';
              }).join('') +
            '</select>' +
            '<div class="err" id="err-type"></div>' +
          '</div>' +

          '<div class="field"><label for="a-serial">السيريال</label>' +
            '<input id="a-serial" name="serial" dir="ltr" autocomplete="off" placeholder="اقرأه من ملصق الجهاز">' +
            '<span class="help">لو مفيش سيريال على الجهاز سيبه فاضي — ما تكتبش فيه كلمة زي PC.</span>' +
            '<div class="err" id="err-serial"></div>' +
          '</div>' +

          '<div class="two">' +
            '<div class="field"><label for="a-block">البلوك</label>' +
              '<input id="a-block" name="block" autocomplete="off" placeholder="Block A">' +
            '</div>' +
            '<div class="field"><label for="a-floor">الدور</label>' +
              '<input id="a-floor" name="floor" autocomplete="off" placeholder="Ground Floor">' +
            '</div>' +
          '</div>' +

          '<div class="field"><label for="a-area">القسم / المكان</label>' +
            '<input id="a-area" name="area" autocomplete="off" placeholder="مثال: كونتر الاستقبال">' +
          '</div>' +

          '<div class="two">' +
            '<div class="field"><label for="a-room">رقم الغرفة</label>' +
              '<input id="a-room" name="room" autocomplete="off" inputmode="numeric">' +
            '</div>' +
            '<div class="field"><label for="a-quantity">الكمية</label>' +
              '<input id="a-quantity" name="quantity" type="number" min="1" step="1" value="1" inputmode="numeric">' +
              '<div class="err" id="err-quantity"></div>' +
            '</div>' +
          '</div>' +

          '<div class="two">' +
            '<div class="field"><label for="a-unit_cost">سعر الوحدة (ج.م)</label>' +
              '<input id="a-unit_cost" name="unit_cost" type="number" min="0" step="0.01" inputmode="decimal">' +
              '<div class="err" id="err-unit_cost"></div>' +
            '</div>' +
            '<div class="field"><label for="a-acquisition_date">تاريخ الشراء</label>' +
              '<input id="a-acquisition_date" name="acquisition_date" type="date" dir="ltr">' +
              '<div class="err" id="err-acquisition_date"></div>' +
            '</div>' +
          '</div>' +

          '<div class="field"><label for="a-state">الحالة</label>' +
            '<select id="a-state" name="state">' +
              '<option value="unverified">لم يُتحقق</option>' +
              '<option value="working">يعمل</option>' +
              '<option value="not_working">لا يعمل</option>' +
              '<option value="missing">مفقود</option>' +
            '</select>' +
          '</div>' +

          '<div class="field"><label for="a-notes">ملاحظات</label>' +
            '<textarea id="a-notes" name="notes" placeholder="أي حاجة تخص الجهاز"></textarea>' +
          '</div>' +

          '<div class="save-bar">' +
            '<button type="submit" class="btn btn-block" id="add-save">حفظ الجهاز</button>' +
          '</div>' +
        '</form>' +
      '</div>';

    var form = document.getElementById('add-form');
    var saveBtn = document.getElementById('add-save');

    function setErr(name, msg) {
      var el = document.getElementById('err-' + name);
      if (!el) return;
      el.textContent = msg || '';
      el.classList.toggle('show', !!msg);
      var input = document.getElementById('a-' + name);
      if (input) input.classList.toggle('bad', !!msg);
    }

    form.addEventListener('submit', function (ev) {
      ev.preventDefault();
      ['asset_code', 'name', 'type', 'serial', 'quantity', 'unit_cost', 'acquisition_date'].forEach(function (k) { setErr(k, ''); });

      var fd = new FormData(form);
      var code = String(fd.get('asset_code') || '').trim();
      var name = String(fd.get('name') || '').trim();
      var type = String(fd.get('type') || '').trim();
      var serial = String(fd.get('serial') || '').trim();
      var qtyRaw = String(fd.get('quantity') || '').trim();
      var costRaw = String(fd.get('unit_cost') || '').trim();
      var dateRaw = String(fd.get('acquisition_date') || '').trim();
      var ok = true, firstBad = null;

      if (!code) { setErr('asset_code', 'كود الأصل مطلوب.'); ok = false; firstBad = firstBad || 'a-code'; }
      else if (/\s/.test(code)) { setErr('asset_code', 'الكود من غير مسافات.'); ok = false; firstBad = firstBad || 'a-code'; }
      else {
        var dup = findByCode(code);
        if (dup) {
          setErr('asset_code', 'الكود ده مستخدم بالفعل: ' + dup.asset_code + ' — ' + (dup.name || ''));
          ok = false; firstBad = firstBad || 'a-code';
        }
      }

      if (!name) { setErr('name', 'اسم الجهاز مطلوب.'); ok = false; firstBad = firstBad || 'a-name'; }
      if (!type) { setErr('type', 'اختر نوع الجهاز.'); ok = false; firstBad = firstBad || 'a-type'; }

      if (serial) {
        var dups = findBySerial(serial);
        if (dups) {
          setErr('serial', 'السيريال ده مسجل على جهاز تاني: ' + dups.asset_code + ' — ' + (dups.name || ''));
          ok = false; firstBad = firstBad || 'a-serial';
        }
      }

      var qty = qtyRaw === '' ? 1 : Number(qtyRaw);
      if (!isFinite(qty) || qty < 1 || Math.floor(qty) !== qty) {
        setErr('quantity', 'الكمية لازم تكون رقم صحيح 1 أو أكتر.'); ok = false; firstBad = firstBad || 'a-quantity';
      }

      var cost = null;
      if (costRaw !== '') {
        cost = Number(costRaw);
        if (!isFinite(cost) || cost < 0) { setErr('unit_cost', 'السعر لازم يكون رقم موجب.'); ok = false; }
      }

      if (dateRaw && !/^\d{4}-\d{2}-\d{2}$/.test(dateRaw)) {
        setErr('acquisition_date', 'التاريخ لازم يكون بصيغة سنة-شهر-يوم.'); ok = false;
      }

      if (!ok) {
        var el = firstBad && document.getElementById(firstBad);
        if (el) { el.focus(); el.scrollIntoView({ block: 'center', behavior: 'smooth' }); }
        return;
      }

      var t = null;
      cats.forEach(function (c) { if (c.type === type) t = c; });
      var area = String(fd.get('area') || '').trim();
      var floor = String(fd.get('floor') || '').trim();
      var block = String(fd.get('block') || '').trim();
      var room = String(fd.get('room') || '').trim();

      var device = {
        asset_code: code,
        name: name,
        type: type,
        type_ar: t ? t.ar : type,
        type_raw: t ? t.raw : type,
        site: siteName,
        site_code: siteCode,
        block: block,
        floor: floor,
        area: area,
        room: room,
        location_raw: [area, floor].filter(Boolean).join(' '),
        quantity: qty,
        serial: serial,
        state: String(fd.get('state') || 'unverified'),
        notes: String(fd.get('notes') || '').trim(),
        unit_cost: cost,
        acquisition_value: null,
        acquisition_date: dateRaw || '',
        accumulated_depreciation: null,
        asset_status: '',
        review_flags: serial ? '' : 'no_serial'
      };

      saveBtn.disabled = true;
      saveBtn.textContent = 'جارٍ الحفظ…';
      Store.create(device).then(function () {
        return Store.loadAll();
      }).then(function (rows) {
        S.devices = rows; indexRows();
        toast('تمت إضافة الجهاز: ' + code);
        location.hash = '#/device/' + encodeURIComponent(code);
      }).catch(function (e) {
        saveBtn.disabled = false;
        saveBtn.textContent = 'حفظ الجهاز';
        setErr('asset_code', 'فشل الحفظ: ' + (e.message || e));
      });
    });
  }

  /* ==========================================================================
     الطباعة: تقرير جدول أو ورقة ملصقات QR
     ========================================================================== */
  var PRINT = { reportRows: 20, labelCols: 3, labelRows: 7 };

  function mfLabel(key, v) {
    if (key === 'type') {
      var lbl = v;
      S.devices.forEach(function (d) { if (d.type === v) lbl = typeAr(d); });
      return lbl;
    }
    if (key === 'state') return (STATES[v] || {}).ar || v;
    if (key === 'review') return REVIEW_LABELS[v] || v;
    return v === '__none__' ? 'بدون' : v;
  }

  function filtersText() {
    var f = S.filters, parts = [];
    if (f.q) parts.push('بحث: «' + f.q + '»');
    function add(key, title) {
      if (!f[key] || !f[key].length) return;
      parts.push(title + ': ' + f[key].map(function (v) { return mfLabel(key, v); }).join(' أو '));
    }
    add('type', 'النوع');
    add('state', 'الحالة');
    add('block', 'البلوك');
    add('floor', 'الدور');
    add('area', 'الموقع');
    add('review', 'المراجعة');
    if (S.archivedView) parts.push('المؤرشفة');
    return parts.length ? parts.join(' · ') : 'كل الأجهزة النشطة';
  }

  function todayArabic() {
    try {
      return new Date().toLocaleDateString('ar-EG-u-nu-latn', { day: 'numeric', month: 'long', year: 'numeric' });
    } catch (e) { return new Date().toISOString().slice(0, 10); }
  }

  function printChooser(qs) {
    var rows = filtered();
    var base = '#/print?' + (qs ? qs + '&' : '');
    view.innerHTML =
      '<div class="card">' +
        '<div class="card-h"><h2>طباعة</h2><span class="hint">' + num(rows.length) + ' جهاز</span></div>' +
        '<p style="font-size:13.5px;color:var(--muted);margin-bottom:6px">' +
          'الطباعة بتشتغل على <b>الأجهزة المفلترة دلوقتي</b> بس: ' + esc(filtersText()) + '.</p>' +
        '<div class="print-choices">' +
          '<a class="print-choice" href="' + base + 'mode=report">' +
            '<span class="pc-ic">▤</span>' +
            '<b>تقرير</b>' +
            '<span>جدول بالكود والاسم والنوع والموقع والحالة والقيمة، بترويسة فيها اسم الفندق والفلاتر والعدد والتاريخ ورقم كل صفحة. A4 طولي.</span>' +
          '</a>' +
          '<a class="print-choice" href="' + base + 'mode=labels">' +
            '<span class="pc-ic">▦</span>' +
            '<b>ملصقات QR</b>' +
            '<span>ورقة ملصقات، كل ملصق فيه الكود والـ QR والاسم والموقع، مع خطوط قص. 21 ملصق في صفحة A4.</span>' +
          '</a>' +
        '</div>' +
      '</div>';
  }

  function renderPrint(qs) {
    var mode = 'report';
    qs.split('&').forEach(function (kv) {
      var p = kv.split('=');
      if (decodeURIComponent(p[0]) === 'mode') mode = decodeURIComponent(p[1] || '');
    });
    if (mode !== 'labels') mode = 'report';

    document.body.classList.add('print-mode');
    var rows = filtered();
    if (!rows.length) {
      view.innerHTML = '<div class="card no-print"><h2>مفيش أجهزة مطابقة للطباعة</h2>' +
        '<div class="detail-actions"><a class="btn btn-2" href="#/devices">رجوع للقائمة</a></div></div>';
      return;
    }

    var back = '#/devices' + (qs ? '?' + qs.replace(/(^|&)mode=[^&]*/g, '').replace(/^&/, '') : '');
    var head =
      '<div class="print-toolbar no-print">' +
        '<a class="btn btn-2 btn-sm" href="' + back + '">← رجوع</a>' +
        '<span class="pt-title">' + (mode === 'report' ? 'تقرير' : 'ملصقات') + ' · ' + num(rows.length) + ' جهاز</span>' +
        '<button class="btn btn-sm" id="btn-do-print">🖨 طباعة</button>' +
      '</div>';

    var REP_COLS = '<colgroup><col style="width:13%"><col style="width:27%"><col style="width:10%">' +
      '<col style="width:9%"><col style="width:9%"><col style="width:14%"><col style="width:6%">' +
      '<col style="width:6%"><col style="width:6%"></colgroup>';
    var REP_HEAD = '<thead><tr>' +
      '<th>كود الأصل</th><th>اسم الجهاز</th><th>النوع</th><th>البلوك</th><th>الدور</th>' +
      '<th>القسم / المكان</th><th>الغرفة</th><th>الحالة</th><th>القيمة</th>' +
      '</tr></thead>';

    function repRow(d) {
      return '<tr>' +
        '<td class="c-code">' + esc(d.asset_code) + '</td>' +
        '<td class="c-name" dir="auto">' + esc(d.name || '') + '</td>' +
        '<td>' + esc(typeAr(d)) + '</td>' +
        '<td>' + esc(d.block || '—') + '</td>' +
        '<td>' + esc(d.floor || '—') + '</td>' +
        '<td>' + esc(d.area || '—') + '</td>' +
        '<td>' + esc(d.room || '—') + '</td>' +
        '<td>' + esc((STATES[d.state] || {}).ar || d.state || '—') + '</td>' +
        '<td class="c-val">' + (d.acquisition_value === null || d.acquisition_value === undefined || d.acquisition_value === '' ? '—' : num(Math.round(Number(d.acquisition_value)))) + '</td>' +
        '</tr>';
    }

    function sheetHeadHtml(total) {
      return '<header class="sheet-head">' +
          '<div class="sh-right"><div class="sh-hotel">فندق ريتاك العريش</div>' +
            '<div class="sh-sub">جرد أجهزة الـ IT — تقرير</div></div>' +
          '<div class="sh-left"><div class="sh-date">' + esc(todayArabic()) + '</div>' +
            '<div class="sh-sub">' + num(total) + ' جهاز</div></div>' +
        '</header>' +
        '<div class="sh-filters">' + esc(filtersText()) + '</div>';
    }

    // تقسيم صفوف التقرير على صفحات بحسب الارتفاع المقاس فعليًا
    // (بدل رقم ثابت للصفوف) حتى لا يُقطع صف ولا تخرج صفحات زائدة.
    function reportChunks(rows) {
      var probe = document.createElement('div');
      probe.className = 'sheet';
      probe.style.cssText = 'position:absolute;inset-inline-start:-10000px;top:0;width:186mm;' +
        'padding:0;min-height:0;box-shadow:none;visibility:hidden';
      probe.innerHTML = sheetHeadHtml(rows.length) +
        '<table class="rep">' + REP_COLS + REP_HEAD + '<tbody></tbody></table>' +
        '<footer class="sheet-foot"><span>فندق ريتاك العريش · جرد الـ IT</span>' +
          '<span>صفحة 1 من 1</span></footer>';
      document.body.appendChild(probe);
      var tb = probe.querySelector('tbody');
      var contentPx = Math.floor(273 * 96 / 25.4);           // صندوق صفحة A4 بعد هوامش @page
      var chromeH = probe.getBoundingClientRect().height - tb.getBoundingClientRect().height;
      var budget = contentPx - chromeH - 8;                  // هامش أمان بسيط
      var chunks = [], cur = [];
      rows.forEach(function (d) {
        tb.insertAdjacentHTML('beforeend', repRow(d));
        if (cur.length && tb.getBoundingClientRect().height > budget) {
          tb.removeChild(tb.lastElementChild);
          chunks.push(cur);
          cur = [d];
          tb.innerHTML = repRow(d);
        } else {
          cur.push(d);
        }
      });
      if (cur.length) chunks.push(cur);
      probe.remove();
      return chunks;
    }

    var body;
    if (mode === 'report') {
      var chunks = reportChunks(rows);
      var pages = chunks.length;
      body = '';
      for (var pi = 0; pi < pages; pi++) {
        body += '<section class="sheet">' + sheetHeadHtml(rows.length) +
          '<table class="rep">' + REP_COLS + REP_HEAD +
            '<tbody>' + chunks[pi].map(repRow).join('') + '</tbody></table>' +
          '<footer class="sheet-foot">' +
            '<span>فندق ريتاك العريش · جرد الـ IT</span>' +
            '<span>صفحة ' + num(pi + 1) + ' من ' + num(pages) + '</span>' +
          '</footer>' +
        '</section>';
      }
    } else {
      var perPage = PRINT.labelCols * PRINT.labelRows;
      var lp = Math.ceil(rows.length / perPage);
      body = '';
      for (var li = 0; li < lp; li++) {
        var chunk2 = rows.slice(li * perPage, (li + 1) * perPage);
        body += '<section class="sheet labels-sheet">' +
          '<div class="lbl-grid">' +
            chunk2.map(function (d) {
              return '<div class="label-cell">' +
                '<div class="lbl-qr">' + qrSvg(d.asset_code, 4) + '</div>' +
                '<div class="lbl-txt">' +
                  '<div class="lbl-code" dir="ltr">' + esc(d.asset_code) + '</div>' +
                  '<div class="lbl-name" dir="auto">' + esc(d.name || '') + '</div>' +
                  '<div class="lbl-loc">' + esc([d.block, d.floor, d.area, d.room ? 'غرفة ' + d.room : ''].filter(Boolean).join(' · ') || 'بدون موقع') + '</div>' +
                '</div>' +
              '</div>';
            }).join('') +
          '</div>' +
          '<footer class="sheet-foot">' +
            '<span>فندق ريتاك العريش · ملصقات أجهزة</span>' +
            '<span>صفحة ' + num(li + 1) + ' من ' + num(lp) + '</span>' +
          '</footer>' +
        '</section>';
      }
    }

    view.innerHTML = head + '<div class="print-area">' + body + '</div>';
    document.getElementById('btn-do-print').addEventListener('click', function () { window.print(); });
  }

  /* ==========================================================================
     التوجيه
     ========================================================================== */
  function indexRows() {
    S.byCode = {};
    S.devices.forEach(function (d) { S.byCode[d.asset_code] = d; });
  }

  function setTab(name) {
    Array.prototype.forEach.call(document.querySelectorAll('.tabbar a'), function (a) {
      a.classList.toggle('active', a.getAttribute('data-tab') === name);
    });
  }

  function route() {
    if (!S.ready) return;
    var t = document.getElementById('toast');
    if (t) t.classList.remove('show');
    document.body.classList.remove('print-mode');
    var hash = location.hash.replace(/^#/, '') || '/';
    var qs = '';
    var qi = hash.indexOf('?');
    if (qi > -1) { qs = hash.slice(qi + 1); hash = hash.slice(0, qi); }
    var parts = hash.split('/').filter(Boolean);
    var seg = parts[0] || '';

    if (seg === 'archived') {
      setTab('archived');
      S.archivedView = true;
      readQS(qs);
      renderDevices();
    } else if (seg === 'devices') {
      setTab('devices');
      S.archivedView = false;
      readQS(qs);
      renderDevices();
    } else if (seg === 'device' && parts[1]) {
      setTab('devices');
      renderDetail(decodeURIComponent(parts[1]));
    } else if (seg === 'edit' && parts[1]) {
      setTab('devices');
      renderEdit(decodeURIComponent(parts[1]));
    } else if (seg === 'label' && parts[1]) {
      setTab('devices');
      renderLabel(decodeURIComponent(parts[1]));
    } else if (seg === 'print') {
      readQS(qs);
      S.archivedView = (S.filters.arch === '1');
      setTab(S.archivedView ? 'archived' : 'devices');
      if (/(^|&)mode=/.test(qs)) renderPrint(qs); else printChooser(qs);
    } else if (seg === 'add') {
      setTab('devices');
      renderAdd();
    } else if (seg === 'review') {
      setTab('review');
      renderReview();
    } else if (seg === 'settings') {
      setTab('settings');
      renderSettings();
    } else if (seg === 'users') {
      setTab('settings');
      renderUsers();
    } else {
      setTab('home');
      renderDashboard();
    }
    if (!S.quiet) window.scrollTo(0, 0);
  }

  /* أزرار لوحة المعلومات: النوع / البلوك / الدور */
  view.addEventListener('click', function (ev) {
    var t = ev.target;
    if (!t || !t.closest) return;

    var inCat = t.closest('details.cat');
    var cblock = t.closest('[data-cblock]');
    var cfloor = t.closest('[data-cfloor]');
    if (inCat && (cblock || cfloor)) {
      var typeKey = inCat.getAttribute('data-cat');
      var val = cblock ? cblock.getAttribute('data-cblock') : cfloor.getAttribute('data-cfloor');
      var q1 = 'type=' + encodeURIComponent(typeKey);
      if (cblock) q1 += '&block=' + encodeURIComponent(val);
      if (cfloor) q1 += '&floor=' + encodeURIComponent(val);
      location.hash = '#/devices?' + q1;
      return;
    }

    var g = t.closest('[data-gblock]') || t.closest('[data-gfloor]');
    if (g) {
      var v2 = g.getAttribute('data-gblock') || g.getAttribute('data-gfloor');
      var q2 = g.hasAttribute('data-gblock') ? 'block=' : 'floor=';
      location.hash = '#/devices?' + q2 + encodeURIComponent(v2);
      return;
    }

    var b = t.closest('[data-filter]');
    if (!b) return;
    var k = b.getAttribute('data-filter');
    var v = b.getAttribute('data-value');
    var qs = '';
    if (k === 'type' && v) qs = 'type=' + encodeURIComponent(v);
    else if (k === 'block') qs = 'block=' + encodeURIComponent(v === 'بدون بلوك' ? '__none__' : v);
    else if (k === 'floor') qs = 'floor=' + encodeURIComponent(v === 'بدون دور' ? '__none__' : v);
    location.hash = '#/devices' + (qs ? '?' + qs : '');
  });

  /* ---------- التشغيل ---------- */
  /* ==========================================================================
     شاشة تسجيل الدخول
     ========================================================================== */
  var AUTH_ERRORS = {
    'auth/invalid-email': 'البريد الإلكتروني مش صحيح.',
    'auth/missing-password': 'اكتب كلمة السر.',
    'auth/user-not-found': 'مفيش حساب بالبريد ده.',
    'auth/wrong-password': 'كلمة السر غلط.',
    'auth/invalid-credential': 'البريد أو كلمة السر غلط.',
    'auth/invalid-login-credentials': 'البريد أو كلمة السر غلط.',
    'auth/user-disabled': 'الحساب ده متوقف.',
    'auth/too-many-requests': 'محاولات كتير. استنى شوية وجرّب تاني.',
    'auth/network-request-failed': 'مشكلة في الشبكة. اتأكد من الإنترنت وجرّب تاني.',
    'auth/operation-not-allowed': 'تسجيل الدخول بالبريد مش مفعّل في مشروع فايربيز. فعّله من Authentication ← Sign-in method ← Email/Password.',
    'auth/configuration-not-found': 'تسجيل الدخول لسه مش متفعّل في مشروع فايربيز. من الـ Console: Authentication ← Get started، وبعدها Sign-in method ← Email/Password ← Enable، وبعدها اعمل مستخدم من تبويب Users.',
    'auth/api-key-not-valid': 'مفتاح المشروع (apiKey) مش مقبول. راجع assets/js/firebase-config.js.',
    'auth/unauthorized-domain': 'النطاق ده مش مصرّح له في فايربيز. ضيفه من Authentication ← Settings ← Authorized domains.',
    'auth/admin-restricted-operation': 'إنشاء الحسابات مقفول في المشروع. الحساب بيتعمل من Firebase Console.'
  };

  function authMessage(e) {
    var code = (e && e.code) || '';
    if (AUTH_ERRORS[code]) return AUTH_ERRORS[code];
    var msg = (e && e.message) || String(e);
    if (msg.indexOf('CONFIGURATION_NOT_FOUND') > -1 || msg.indexOf('configuration-not-found') > -1 ||
        msg.indexOf('OPERATION_NOT_ALLOWED') > -1 || msg.indexOf('operation-not-allowed') > -1) {
      return AUTH_ERRORS['auth/operation-not-allowed'];
    }
    if (msg.indexOf('auth/') > -1) {
      var m = msg.match(/auth\/[a-z-]+/);
      if (m && AUTH_ERRORS[m[0]]) return AUTH_ERRORS[m[0]];
    }
    return 'مش قادر أسجل الدخول: ' + msg;
  }

  function renderLogin(errText) {
    document.body.classList.add('auth-mode');
    view.innerHTML =
      '<div class="login-wrap">' +
        '<div class="login-card">' +
          '<div class="login-brand">' +
            '<div class="brand-mark lg">R</div>' +
            '<h2>جرد أجهزة ريتاك العريش</h2>' +
            '<p>سجّل الدخول عشان تشوف بيانات الأجهزة. البيانات مش متاحة من غير حساب.</p>' +
          '</div>' +
          '<form id="login-form" class="form">' +
            '<div class="field"><label for="l-email">البريد الإلكتروني</label>' +
              '<input id="l-email" name="email" type="email" inputmode="email" dir="ltr" autocomplete="username" required>' +
            '</div>' +
            '<div class="field"><label for="l-pass">كلمة السر</label>' +
              '<input id="l-pass" name="password" type="password" dir="ltr" autocomplete="current-password" required>' +
              '<span class="help">الحساب بيتعمل من إدارة النظام، مفيش تسجيل حساب جديد من هنا.</span>' +
            '</div>' +
            '<div id="login-error" class="note" style="display:' + (errText ? 'block' : 'none') + '">' + esc(errText || '') + '</div>' +
            '<button type="submit" class="btn btn-block" id="login-btn">دخول</button>' +
            '<button type="button" class="btn btn-3 btn-block" id="forgot-btn">نسيت كلمة السر</button>' +
          '</form>' +
          '<p class="login-foot">فندق ريتاك العريش · جرد الـ IT · <span id="login-count">816</span> صنف</p>' +
        '</div>' +
      '</div>';

    var form = document.getElementById('login-form');
    var btn = document.getElementById('login-btn');
    var errBox = document.getElementById('login-error');

    form.addEventListener('submit', function (ev) {
      ev.preventDefault();
      var email = document.getElementById('l-email').value.trim();
      var pass = document.getElementById('l-pass').value;
      btn.disabled = true;
      btn.textContent = 'جارٍ الدخول…';
      errBox.style.display = 'none';
      Store.signIn(email, pass).then(function () {
        btn.textContent = 'تم الدخول…';
        return startWithData();
      }).catch(function (e) {
        btn.disabled = false;
        btn.textContent = 'دخول';
        errBox.textContent = authMessage(e);
        errBox.style.display = 'block';
      });
    });

    document.getElementById('forgot-btn').addEventListener('click', function () {
      var email = document.getElementById('l-email').value.trim();
      if (!email) {
        errBox.textContent = 'اكتب بريدك في الخانة فوق الأول، وبعدين اضغط «نسيت كلمة السر».';
        errBox.style.display = 'block';
        return;
      }
      Store.resetPassword(email).then(function () {
        errBox.textContent = 'بعتنالك لينك إعادة تعيين كلمة السر على البريد. شوف الـ Inbox والـ Spam.';
        errBox.style.display = 'block';
        errBox.style.background = 'var(--green-bg)';
        errBox.style.borderColor = '#c9e3cd';
        errBox.style.color = '#1c4f26';
      }).catch(function (e) {
        errBox.textContent = authMessage(e);
        errBox.style.display = 'block';
      });
    });
  }

  function renderFatal(e) {
    document.body.classList.add('auth-mode');
    var msg = (e && e.message) || String(e);
    var denied = /permission|insufficient|denied/i.test(msg);
    view.innerHTML =
      '<div class="login-wrap"><div class="login-card">' +
        '<h2>مش قادر أوصل للبيانات</h2>' +
        '<p class="note" style="margin-top:10px">' + esc(msg) + '</p>' +
        (denied ? '<p class="note" style="margin-top:10px;background:var(--blue-bg);border-color:#cfd9f7;color:#1a2c6b">' +
          'الحساب اللي سجلت بيه مش موجود في قائمة البريد المسموح في <b>firestore.rules</b>، ' +
          'أو القواعد لسه ما اتنشرتش على المشروع. اتأكد من تبويب Rules في Firestore.</p>' : '') +
        '<ul style="font-size:13.5px;color:var(--muted);padding-inline-start:18px;margin-top:12px">' +
          '<li>اتأكد إن الإنترنت شغال.</li>' +
          '<li>اتأكد إن Firestore متعمل في مشروع فايربيز (Firestore Database ← Create database).</li>' +
          '<li>اتأكد إن قواعد الأمان في firestore.rules اتحطت في تبويب Rules.</li>' +
          '<li>لو بتفتح الملف من الجهاز، افتح الموقع من رابطه على الإنترنت بدل الملف.</li>' +
        '</ul>' +
        '<div class="detail-actions"><button class="btn btn-block" onclick="location.reload()">إعادة المحاولة</button></div>' +
      '</div></div>';
  }

  /* ==========================================================================
     التشغيل
     ========================================================================== */
  var starting = false;
  var dataSubscribed = false;

  /* ---------- التحديث الحيّ ----------
     الـ Store بيبعت snapshot من الكاش على طول، وبعدها أي تغيير من السيرفر أو من
     تاب تاني بيوصل هنا، فبنحدّث البيانات ونعيد رسم الشاشة الحالية بهدوء. */
  var refreshTimer = null;
  function onStoreData(snap) {
    updateNetNote();
    if (!S.ready) return;
    clearTimeout(refreshTimer);
    refreshTimer = setTimeout(function () {
      Store.loadAll().then(function (rows) {
        S.devices = rows;
        indexRows();
        quietRefresh();
      }).catch(function () { /* سيب اللي معروض زي ما هو */ });
    }, 250);
  }

  function quietRefresh() {
    var a = document.activeElement;
    if (a && /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName)) return;   // مش بنقطع الكتابة
    var h = location.hash.replace(/^#/, '');
    if (/^\/(edit|add)\b/.test(h)) return;                          // فورم مفتوح: ما نلمسوش
    S.quiet = true;
    try { route(); } finally { S.quiet = false; }
  }

  /* شريط حالة الاتصال: بيظهر لما نكون على الكاش بس */
  function updateNetNote() {
    var el = document.getElementById('net-note');
    if (!el) return;
    var offline = (typeof navigator !== 'undefined' && navigator.onLine === false);
    var msg = '';
    if (Store.listenerError) {
      msg = 'تعذّر تحديث البيانات من السيرفر — بتشوف آخر نسخة محفوظة على الجهاز.';
    } else if (offline) {
      msg = 'مفيش اتصال بالإنترنت — بتشوف النسخة المحفوظة على الجهاز، وأي تعديل هيتزامن لما الاتصال يرجع.';
    }
    if (msg) { el.textContent = msg; el.hidden = false; }
    else { el.hidden = true; el.textContent = ''; }
  }

  /* ---------- الصلاحيات ----------
     Store.can هي مصدر الحقيقة في الواجهة. القواعد في Firestore هي اللي بتفرض
     الصلاحية فعليًا؛ هنا بس بنخفي الأزرار ونقول للمستخدم ليه. */
  function can(what) { return Store.can ? Store.can(what) : true; }

  function denyMsg(what) {
    var r = Store.roleLabel ? Store.roleLabel() : '';
    var map = {
      add: 'إضافة جهاز', edit: 'تعديل البيانات', archive: 'الأرشفة أو الاسترجاع',
      delete: 'الحذف النهائي', manage: 'إدارة المستخدمين', review: 'تعليم المراجعة'
    };
    var act = map[what] || 'الإجراء ده';
    return 'دورك «' + r + '» مش مسموح له بـ' + act + '. كلّم المدير لو محتاج الصلاحية.';
  }

  function denied(title, what) {
    view.innerHTML =
      '<div class="card">' +
        '<div class="card-h"><h2>' + esc(title) + '</h2><span class="chip c-flag">' + esc(Store.roleLabel ? Store.roleLabel() : '') + '</span></div>' +
        '<p style="font-size:14px;color:var(--muted)">' + esc(denyMsg(what)) + '</p>' +
        '<div class="detail-actions"><a class="btn btn-2" href="#/devices">← رجوع للأجهزة</a></div>' +
      '</div>';
  }

  /* الحساب مسجل دخول بس مفيش له دور في users: ما بيشوفش أي بيانات. */
  function renderNoRole(err) {
    S.ready = false;
    document.body.classList.remove('auth-mode');
    var email = Store.currentUser && Store.currentUser.email ? Store.currentUser.email : '';
    view.innerHTML =
      '<div class="card" style="max-width:640px;margin:24px auto">' +
        '<div class="card-h"><h2>الحساب ده لسه مفيش له صلاحية</h2><span class="chip c-flag">بدون دور</span></div>' +
        '<p style="font-size:14px">' +
          'سجلت دخول' + (email ? ' بحساب <b dir="ltr">' + esc(email) + '</b>' : '') +
          '، بس الحساب ده مش مضاف في قائمة مستخدمي التطبيق، فمش بيقدر يشوف بيانات الأجهزة.' +
        '</p>' +
        '<p style="font-size:13.5px;color:var(--muted);margin-top:8px">' +
          'اطلب من مدير النظام إنه يضيفك من شاشة «المستخدمون» بدور: مشاهد (قراءة وتقارير بس)، ' +
          'أو محرر (إضافة وتعديل وأرشفة)، أو مدير (كل حاجة). بعد ما يضيفك، سجّل خروج وادخل تاني.' +
        '</p>' +
        (err && err.message ? '<p class="note" style="margin-top:10px;font-size:12px">' + esc(err.message) + '</p>' : '') +
        '<div class="detail-actions"><button class="btn btn-2" id="btn-norole-out">تسجيل الخروج</button></div>' +
      '</div>';
    var out = document.getElementById('btn-norole-out');
    if (out) out.addEventListener('click', function () {
      Store.signOut().then(function () { location.reload(); });
    });
  }

  function startWithData() {
    if (starting) return Promise.resolve();
    starting = true;
    document.body.classList.remove('auth-mode');
    return Store.loadAll().then(function (rows) {
      if (Store.mode === 'firebase' && !Store.role) { starting = false; renderNoRole(); return; }
      S.devices = rows;
      indexRows();
      S.ready = true;
      starting = false;
      if (!dataSubscribed && Store.onData) { dataSubscribed = true; Store.onData(onStoreData); }
      updateNetNote();
      if (!location.hash) location.hash = '#/';
      route();
    }).catch(function (e) {
      starting = false;
      var msg = (e && (e.message || e.code)) || '';
      if (Store.mode === 'firebase' && (!Store.role || /permission-denied|insufficient/i.test(msg))) {
        renderNoRole(e);
        return;
      }
      renderFatal(e);
    });
  }

  function boot() {
    var badge = document.getElementById('mode-badge');
    if (badge) badge.textContent = (Store.mode === 'firebase' ? 'فايربيز' : 'محلي');

    if ('serviceWorker' in navigator && /^https?:$/.test(location.protocol)) {
      window.addEventListener('load', function () {
        navigator.serviceWorker.register('sw.js').catch(function () { /* يشتغل عادي بدون أوفلاين */ });
      });
    }

    Store.init().then(function (res) {
      if (Store.mode === 'firebase') {
        Store.onAuth(function (u) {
          if (!u) { S.ready = false; renderLogin(); }
          else if (!S.ready) { startWithData(); }
        });
        if (res && res.authenticated) return startWithData();
        renderLogin();
        return null;
      }
      return startWithData();
    }).catch(function (e) {
      if (Store.mode === 'firebase') renderLogin(authMessage(e));
      else renderFatal(e);
    });
  }

  window.addEventListener('hashchange', route);
  window.addEventListener('online', function () { updateNetNote(); });
  window.addEventListener('offline', function () { updateNetNote(); });
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot);
  } else {
    boot();
  }
})();
