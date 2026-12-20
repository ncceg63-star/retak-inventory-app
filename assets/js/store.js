/* ============================================================================
   طبقة البيانات (Store) — نسخة فايربيز
   ----------------------------------------------------------------------------
   كل الشاشات بتتعامل مع الـ Store بس. الـ Store بيدير:
     - تسجيل الدخول (Firebase Auth: بريد + كلمة سر)
     - قراءة وكتابة الأجهزة (Firestore، مستند لكل جهاز)
     - الوضع المحلي (localStorage) لما RETAK_MODE = 'local'

     Store.init()                 تجهيز الـ SDK
     Store.onAuth(cb)             متابعة حالة الدخول (بيتنادى أول مرة على طول)
     Store.loadAll()              الأجهزة (من الكاش المحلي على طول، والسيرفر بيحدّث في الخلفية)
     Store.onData(cb)             متابعة أي تغيير جاي من السيرفر أو من تاب تاني
     Store.get(code)              جهاز واحد
     Store.save(code, patch)      حفظ تعديل
     Store.reset(code)            إرجاع جهاز لبياناته الأصلية (محلي بس)
     Store.signIn(email, pass)    تسجيل الدخول
     Store.signOut()              تسجيل الخروج
     Store.currentUser            المستخدم الحالي أو null
     Store.seed(progress)         رفع البيانات المرفقة لفايربيز (مرة واحدة)
   ========================================================================== */
(function (global) {
  'use strict';

  var LS_KEY = 'retak_inventory_edits_v1';
  var ADD_KEY = 'retak_inventory_added_v1';   // الأجهزة المضافة من التطبيق (وضع محلي بس)
  var EDITABLE = ['state', 'serial', 'block', 'floor', 'area', 'room', 'notes', 'type', 'type_ar', 'type_raw',
                  'location_raw', 'location_raw_original'];
  var SYSTEM = ['archived', 'archived_at'];   // بتتكتب من أزرار الأرشفة بس
  var MODE = (global.RETAK_MODE === 'firebase') ? 'firebase' : 'local';

  var base = null;            // البيانات المرفقة (تُحمَّل عند الحاجة فقط)
  var cache = null;
  var fb = null;              // واجهات فايربيز
  var user = null;            // المستخدم الحالي
  var authCbs = [];
  var authReady = null;
  var docs = {};              // مستندات Firestore (آخر snapshot، من الكاش أو من السيرفر)
  var lastError = null;
  var unsub = null;           // إلغاء مستمع الـ snapshot
  var snapCbs = [];           // الواجهة بتسجل هنا عشان تعرف إن في تغيير
  var waiters = [];           // اللي مستنيين أول snapshot
  var listenerError = null;
  var SNAP_LOG = [];          // آخر 20 snapshot للتشخيص: من الكاش ولا من السيرفر
  var role = null;            // دور المستخدم الحالي: admin | editor | viewer | null
  var ROLE_KEY = 'retak_role_cache_v1';

  /* ---------- أدوات ---------- */
  function nowISO() { return new Date().toISOString(); }

  function readAdded() {
    try { return JSON.parse(global.localStorage.getItem(ADD_KEY) || '[]') || []; }
    catch (e) { return []; }
  }
  function writeAdded(list) {
    try { global.localStorage.setItem(ADD_KEY, JSON.stringify(list)); } catch (e) {}
  }

  function readEdits() {
    try { return JSON.parse(global.localStorage.getItem(LS_KEY) || '{}') || {}; }
    catch (e) { return {}; }
  }
  function writeEdits(o) {
    try { global.localStorage.setItem(LS_KEY, JSON.stringify(o)); }
    catch (e) { throw new Error('المتصفح رافض يحفظ. جرّب تفتح الموقع على http أو امسح مساحة.'); }
  }

  function merge(record, edit) {
    if (!edit) return record;
    var out = Object.assign({}, record);
    EDITABLE.concat(SYSTEM).forEach(function (k) {
      if (Object.prototype.hasOwnProperty.call(edit, k)) out[k] = edit[k];
    });
    out.archived = !!out.archived;
    out._edited = true;
    out._updated_at = edit._updated_at || null;
    out._reviewed = !!edit._reviewed;
    return out;
  }

  /* البيانات المرفقة (data/devices.js) — في وضع فايربيز مش محتاجينها للعرض،
     بس محتاجينها مرة واحدة وقت الرفع. بتتحمّل عند الطلب. */
  function loadBundledData() {
    if (global.RETAK_DEVICES) { base = global.RETAK_DEVICES.concat(readAdded()); return Promise.resolve(base); }
    return new Promise(function (resolve, reject) {
      var s = global.document.createElement('script');
      s.src = 'data/devices.js';
      s.onload = function () {
        base = (global.RETAK_DEVICES || []).concat(readAdded());
        resolve(base);
      };
      s.onerror = function () {
        reject(new Error('ملف البيانات المرفق (data/devices.js) مش موجود في النسخة دي.'));
      };
      global.document.head.appendChild(s);
    });
  }

  function indexBase() {
    var byCode = {};
    (base || []).forEach(function (d) { byCode[d.asset_code] = d; });
    return byCode;
  }

  function buildFromLocal() {
    var edits = readEdits();
    var byCode = indexBase();
    var rows = (base || []).map(function (d) { return merge(d, edits[d.asset_code]); });
    // تعديلات على أجهزة مش موجودة في الملف؟ تتجاهل
    cache = rows;
    return cache;
  }

  function buildFromFirestore() {
    var byCode = indexBase();
    var rows = [];
    Object.keys(docs).forEach(function (code) {
      var doc = docs[code];
      var origin = byCode[code] || { asset_code: code };
      var out = Object.assign({}, origin);
      Object.keys(doc).forEach(function (k) { if (k !== 'id') out[k] = doc[k]; });
      out.asset_code = code;
      out.archived = !!doc.archived;
      // "معدّل" بس لو حد عدّله من التطبيق فعلًا، مش لمجرد إنه على فايربيز
      out._edited = !!doc._updated_at;
      out._updated_at = doc._updated_at || null;
      out._reviewed = !!doc._reviewed;
      rows.push(out);
    });
    // أي جهاز لسه مش مرفوع على فايربيز (وقت الإعداد) بيتعرض من الملف المرفق
    (base || []).forEach(function (d) {
      if (!docs[d.asset_code]) rows.push(d);
    });
    cache = rows;
    return cache;
  }

  /* ---------- فايربيز ---------- */
  function sdk() {
    if (fb) return Promise.resolve(fb);
    var baseUrl = global.RETAK_FIREBASE_SDK || 'https://www.gstatic.com/firebasejs/10.12.2';
    var cfg = global.RETAK_FIREBASE_CONFIG || {};
    if (!cfg.projectId) return Promise.reject(new Error('إعدادات فايربيز فاضية في assets/js/firebase-config.js'));
    if (!/^https?:$/.test(global.location.protocol)) {
      return Promise.reject(new Error('وضع فايربيز محتاج الموقع يفتح على http أو https، مش ملف على الجهاز.'));
    }
    return Promise.all([
      import(baseUrl + '/firebase-app.js'),
      import(baseUrl + '/firebase-auth.js'),
      import(baseUrl + '/firebase-firestore.js')
    ]).then(function (mods) {
      var appMod = mods[0], authMod = mods[1], fsMod = mods[2];
      var app = appMod.initializeApp(cfg);
      var auth = authMod.getAuth(app);
      var db, persistent = false;
      try {
        // كاش محلي دائم (IndexedDB) ومشترك بين التابات: أول snapshot بييجي من
        // الكاش على طول، والسيرفر بيبعت بس المستندات اللي اتغيرت.
        db = fsMod.initializeFirestore(app, {
          localCache: fsMod.persistentLocalCache({
            tabManager: fsMod.persistentMultipleTabManager()
          })
        });
        persistent = true;
      } catch (e) {
        // المتصفح رافض IndexedDB (وضع خاص مثلًا): نكمل بكاش في الذاكرة
        db = fsMod.getFirestore(app);
      }
      fb = { app: app, auth: auth, db: db, authMod: authMod, fsMod: fsMod, persistent: persistent };
      return fb;
    });
  }

  /* ---------- الأدوار ----------
     الدور بيتقري من users/{email} في Firestore. اللي ملهوش وثيقة = مفيش دور =
     ما بيشوفش أي بيانات (والقواعد هي اللي بتفرض ده، مش التطبيق). */
  function loadRole() {
    if (MODE !== 'firebase') { role = 'admin'; Store.role = role; Store.roleLoaded = true; return Promise.resolve(role); }
    if (!user || !user.email) { role = null; Store.role = null; Store.roleLoaded = true; return Promise.resolve(null); }
    var email = String(user.email).toLowerCase();
    return sdk().then(function (api) {
      return api.fsMod.getDoc(api.fsMod.doc(api.db, 'users', email));
    }).then(function (snap) {
      role = snap.exists() ? (snap.data().role || null) : null;
      Store.role = role;
      Store.roleLoaded = true;
      Store.roleError = null;
      Store.roleSource = 'users';
      try { global.localStorage.setItem(ROLE_KEY, JSON.stringify({ email: email, role: role })); } catch (e) {}
      return role;
    }).catch(function (e) {
      role = null;
      Store.role = null;
      Store.roleLoaded = true;
      Store.roleError = (e && e.code) ? String(e.code) : String((e && e.message) || e);
      return null;
    });
  }

  function notifyAuth() {
    authCbs.forEach(function (cb) {
      try { cb(user); } catch (e) { /* ما نوقفش باقي المستمعين */ }
    });
  }

  /* ---------- مستمع الـ snapshot ----------
     بدل ما نقرا الـ 816 مستند من السيرفر كل مرة، بنفتح مستمع واحد: أول snapshot
     بييجي من الكاش المحلي فورًا، وبعدها السيرفر بيبعت بس اللي اتغير. */
  function hasDocs() { return Object.keys(docs).length > 0; }

  function recordSnap(info) {
    var entry = {
      at: nowISO(),
      fromCache: !!info.fromCache,
      docs: info.docs || 0,
      changes: info.changes || 0,
      error: info.error || null
    };
    SNAP_LOG.push(entry);
    if (SNAP_LOG.length > 20) SNAP_LOG.shift();
    Store.lastSnapshot = entry;
    Store.snapshots = SNAP_LOG;
    return entry;
  }

  function notifySnap(entry) {
    waiters = waiters.filter(function (w) {
      try { return !w(entry); } catch (e) { return false; }
    });
    snapCbs.forEach(function (cb) {
      try { cb(entry); } catch (e) { /* ما نوقفش باقي المستمعين */ }
    });
  }

  function startListener() {
    if (unsub || !user) return Promise.resolve();
    return sdk().then(function (api) {
      if (unsub || !user) return;
      var fsMod = api.fsMod;
      var col = fsMod.collection(api.db, global.RETAK_FIRESTORE_COLLECTION || 'devices');
      unsub = fsMod.onSnapshot(col, { includeMetadataChanges: true }, function (snap) {
        docs = {};
        snap.forEach(function (d) { docs[d.id] = d.data(); });
        listenerError = null;
        Store.listenerError = null;
        buildFromFirestore();
        notifySnap(recordSnap({
          fromCache: snap.metadata.fromCache,
          docs: snap.size,
          changes: snap.docChanges().length
        }));
      }, function (err) {
        // المستمع وقع (مفيش نت، أو صلاحية): نفضل على اللي في الكاش
        listenerError = err;
        Store.listenerError = (err && err.code ? err.code + ': ' : '') + ((err && err.message) || String(err));
        Store.lastError = Store.listenerError;
        notifySnap(recordSnap({ fromCache: true, docs: Object.keys(docs).length, error: Store.listenerError }));
      });
    });
  }

  /* بنستنى أول snapshot فيه داتا (أو جاي من السيرفر)، وبعد مهلة قصيرة نكمل
     باللي عندنا عشان التطبيق ما يعلّقش لو الكاش فاضي والنت واقع. */
  function waitFirstSnapshot(ms) {
    if (hasDocs()) return Promise.resolve(Store.lastSnapshot || null);
    return new Promise(function (resolve) {
      var settled = false;
      function finish(v) {
        if (settled) return;
        settled = true;
        waiters = waiters.filter(function (x) { return x !== w; });
        resolve(v);
      }
      function w(entry) {
        if (settled) return true;
        if (!entry) return false;
        if (entry.error) { finish(entry); return true; }
        // snapshot من الكاش وفاضي: نستنى اللي جاي من السيرفر
        if (entry.fromCache && !entry.docs && global.navigator.onLine !== false) return false;
        finish(entry);
        return true;
      }
      waiters.push(w);
      global.setTimeout(function () { finish(Store.lastSnapshot || null); }, ms || 6000);
    });
  }

  /* ---------- الواجهة ---------- */
  var Store = {
    mode: MODE,
    EDITABLE: EDITABLE,
    currentUser: null,
    lastError: null,
    lastSnapshot: null,     // {fromCache, docs, error, at} لآخر snapshot
    snapshots: SNAP_LOG,    // آخر 20 snapshot (تشخيص)
    listenerError: null,
    persistence: null,      // هل الكاش الدائم شغال
    role: null,             // admin | editor | viewer | null
    roleLoaded: false,
    roleError: null,
    roleSource: null,       // users = من وثيقة الدور، legacy = توافق مع القواعد القديمة

    init: function () {
      if (MODE !== 'firebase') {
        return loadBundledData().then(function () {
          buildFromLocal();
          return { mode: 'local', authenticated: true, rows: cache };
        }).catch(function (e) {
          // نسخة من غير بيانات مرفقة: التطبيق يفضل يفتح، بس فاضي مع رسالة
          base = [];
          buildFromLocal();
          Store.lastError = e.message;
          return { mode: 'local', authenticated: true, rows: cache, error: e.message };
        });
      }

      return sdk().then(function (api) {
        return new Promise(function (resolve) {
          var first = true;
          authReady = resolve;
          api.authMod.onAuthStateChanged(api.auth, function (u) {
            user = u;
            Store.currentUser = u;
            // الدور بيتقري قبل ما نوعد أي حاجة إنها جاهزة
            loadRole().then(function () {
              if (first) { first = false; authReady = null; resolve({ authenticated: !!u, role: role }); }
              notifyAuth();
            });
          });
        });
      }).catch(function (e) {
        Store.lastError = e.message;
        throw e;
      });
    },

    onAuth: function (cb) {
      authCbs.push(cb);
      if (MODE !== 'firebase') { cb(null); return; }
      if (user !== null || Store._authResolved) cb(user);
    },

    loadAll: function () {
      if (MODE !== 'firebase') return Promise.resolve(cache || []);
      if (!user) return Promise.resolve([]);
      return startListener().then(function () {
        if (hasDocs()) return buildFromFirestore();
        return waitFirstSnapshot().then(function (entry) {
          if (hasDocs()) return buildFromFirestore();
          if (entry && entry.error) {
            Store.lastError = entry.error;
            throw new Error(entry.error);
          }
          return buildFromFirestore();
        });
      }).then(function (rows) {
        /* توافق مع القواعد القديمة (قبل نشر قواعد الأدوار): القواعد القديمة بتمنع
           قراءة users، فلو الأجهزة اتقريت ومفيش مستند دور نعتبره المستخدم الوحيد
           المسموح = مدير. القواعد الجديدة بتمنع الأجهزة نفسها لغير الأعضاء،
           فالحالة دي مش بتحصل معاها. */
        if (!role && Store.roleError && /permission-denied/i.test(Store.roleError)) {
          role = 'admin';
          Store.role = 'admin';
          Store.roleSource = 'legacy';
        }
        return rows;
      }).catch(function (e) {
        Store.lastError = e.message || String(e);
        throw e;
      });
    },

    onData: function (cb) {
      snapCbs.push(cb);
      if (MODE !== 'firebase' && cache) { try { cb({ local: true, docs: cache.length }); } catch (e) {} }
    },

    /* الصلاحيات في الواجهة. القواعد في السيرفر هي الحكم، دي بس عشان نخفي
       الأزرار اللي مش هتشتغل ونقول للمستخدم ليه. */
    can: function (what) {
      if (MODE !== 'firebase') return true;
      var r = Store.role;   // من Store مش من المتغير الداخلي، عشان يبقى قابل للاختبار
      if (!r) return false;
      if (what === 'read' || what === 'report') return true;
      if (what === 'delete' || what === 'manage') return r === 'admin';
      return r === 'admin' || r === 'editor';   // add / edit / archive / review
    },

    roleLabel: function (r) {
      return ({ admin: 'مدير', editor: 'محرر', viewer: 'مشاهد' })[r || Store.role] || 'بدون دور';
    },

    reloadRole: function () { return loadRole(); },

    /* ---------- إدارة المستخدمين (مدير بس — والقواعد هي اللي بتفرضها) ---------- */
    listUsers: function () {
      if (MODE !== 'firebase') return Promise.reject(new Error('إدارة المستخدمين في وضع فايربيز بس.'));
      return sdk().then(function (api) {
        return api.fsMod.getDocs(api.fsMod.collection(api.db, 'users'));
      }).then(function (snap) {
        var out = [];
        snap.forEach(function (d) {
          var v = d.data() || {};
          out.push({ email: v.email || d.id, id: d.id, role: v.role || '', updated_at: v.updated_at || null });
        });
        out.sort(function (a, b) { return String(a.email).localeCompare(String(b.email)); });
        return out;
      });
    },

    setUserRole: function (email, newRole) {
      if (MODE !== 'firebase') return Promise.reject(new Error('إدارة المستخدمين في وضع فايربيز بس.'));
      var key = String(email || '').trim().toLowerCase();
      if (!key) return Promise.reject(new Error('اكتب البريد الإلكتروني.'));
      if (['admin', 'editor', 'viewer'].indexOf(newRole) < 0) return Promise.reject(new Error('دور غير معروف.'));
      return sdk().then(function (api) {
        var fsMod = api.fsMod;
        var ref = fsMod.doc(api.db, 'users', key);
        return fsMod.setDoc(ref, { email: key, role: newRole, updated_at: nowISO() }, { merge: true });
      }).then(function () { return { email: key, role: newRole }; });
    },

    removeUser: function (email) {
      if (MODE !== 'firebase') return Promise.reject(new Error('إدارة المستخدمين في وضع فايربيز بس.'));
      var key = String(email || '').trim().toLowerCase();
      return sdk().then(function (api) {
        return api.fsMod.deleteDoc(api.fsMod.doc(api.db, 'users', key));
      }).then(function () { return true; });
    },

    all: function () { return Store.loadAll(); },

    get: function (code) {
      return Store.loadAll().then(function (rows) {
        for (var i = 0; i < rows.length; i++) if (rows[i].asset_code === code) return rows[i];
        return null;
      });
    },

    save: function (code, patch) {
      var clean = {};
      EDITABLE.concat(SYSTEM).forEach(function (k) {
        if (Object.prototype.hasOwnProperty.call(patch, k)) clean[k] = patch[k];
      });
      if (Object.prototype.hasOwnProperty.call(patch, '_reviewed')) clean._reviewed = !!patch._reviewed;
      clean._updated_at = nowISO();

      if (MODE === 'firebase') {
        return sdk().then(function (api) {
          var fsMod = api.fsMod;
          var ref = fsMod.doc(api.db, global.RETAK_FIRESTORE_COLLECTION || 'devices', code);
          return fsMod.setDoc(ref, clean, { merge: true });
        }).then(function () {
          docs[code] = Object.assign({}, docs[code] || {}, clean);
          buildFromFirestore();
          return Store.get(code);
        });
      }

      var edits = readEdits();
      edits[code] = Object.assign({}, edits[code] || {}, clean);
      writeEdits(edits);
      buildFromLocal();
      return Store.get(code);
    },

    reset: function (code) {
      if (MODE === 'firebase') {
        return Promise.reject(new Error('في وضع فايربيز: التعديل محفوظ على السيرفر. عدّل القيم يدويًا للقيمة الأصلية.'));
      }
      var edits = readEdits();
      delete edits[code];
      writeEdits(edits);
      buildFromLocal();
      return Store.get(code);
    },

    /* إضافة جهاز جديد: مستند كامل، مش تعديل على مستند موجود */
    create: function (device) {
      if (MODE === 'firebase') {
        return sdk().then(function (api) {
          var fsMod = api.fsMod;
          var ref = fsMod.doc(api.db, global.RETAK_FIRESTORE_COLLECTION || 'devices', device.asset_code);
          return fsMod.setDoc(ref, device);
        }).then(function () {
          docs[device.asset_code] = device;
          buildFromFirestore();
          return Store.get(device.asset_code);
        });
      }
      var added = readAdded();
      added.push(device);
      writeAdded(added);
      base = (base || []).concat([device]);
      buildFromLocal();
      return Store.get(device.asset_code);
    },

    /* حذف حقول معيّنة من المستند (مش كتابة قيمة فاضية) */
    unset: function (code, keys) {
      if (MODE === 'firebase') {
        return sdk().then(function (api) {
          var fsMod = api.fsMod;
          var ref = fsMod.doc(api.db, global.RETAK_FIRESTORE_COLLECTION || 'devices', code);
          var patch = {};
          keys.forEach(function (k) { patch[k] = fsMod.deleteField(); });
          return fsMod.updateDoc(ref, patch);
        }).then(function () {
          keys.forEach(function (k) { if (docs[code]) delete docs[code][k]; });
          buildFromFirestore();
          return Store.get(code);
        });
      }
      keys.forEach(function (k) { if (docs[code]) delete docs[code][k]; });
      buildFromFirestore();
      return Promise.resolve(Store.get(code));
    },

    /* أرشفة: المستند بيفضل في Firestore بكل بياناته، بس بيطلع من الأعداد والقوايم */
    archive: function (code) {
      return Store.save(code, { archived: true, archived_at: nowISO() });
    },

    restore: function (code) {
      if (MODE === 'firebase') {
        return sdk().then(function (api) {
          var fsMod = api.fsMod;
          var ref = fsMod.doc(api.db, global.RETAK_FIRESTORE_COLLECTION || 'devices', code);
          return fsMod.updateDoc(ref, {
            archived: fsMod.deleteField(),
            archived_at: fsMod.deleteField(),
            _updated_at: fsMod.deleteField()
          });
        }).then(function () {
          if (docs[code]) { delete docs[code].archived; delete docs[code].archived_at; delete docs[code]._updated_at; }
          buildFromFirestore();
          return Store.get(code);
        });
      }
      return Store.save(code, { archived: false, archived_at: null });
    },

    /* حذف نهائي: المستند بيتشال من Firestore */
    remove: function (code) {
      if (MODE === 'firebase') {
        return sdk().then(function (api) {
          var fsMod = api.fsMod;
          var ref = fsMod.doc(api.db, global.RETAK_FIRESTORE_COLLECTION || 'devices', code);
          return fsMod.deleteDoc(ref);
        }).then(function () {
          delete docs[code];
          buildFromFirestore();
          return true;
        });
      }
      var edits = readEdits();
      delete edits[code];
      writeEdits(edits);
      writeAdded(readAdded().filter(function (d) { return d.asset_code !== code; }));
      if (base) base = base.filter(function (d) { return d.asset_code !== code; });
      buildFromLocal();
      return Promise.resolve(true);
    },

    signIn: function (email, password) {
      return sdk().then(function (api) {
        return api.authMod.signInWithEmailAndPassword(api.auth, email, password);
      }).then(function (cred) {
        user = cred.user;
        Store.currentUser = user;
        return user;
      });
    },

    signOut: function () {
      return sdk().then(function (api) {
        return api.authMod.signOut(api.auth);
      }).then(function () {
        if (unsub) { try { unsub(); } catch (e) {} unsub = null; }
        user = null; Store.currentUser = null; docs = {}; cache = [];
        role = null; Store.role = null; Store.roleSource = null;
        listenerError = null; Store.listenerError = null; Store.lastSnapshot = null; SNAP_LOG.length = 0;
      });
    },

    resetPassword: function (email) {
      return sdk().then(function (api) {
        return api.authMod.sendPasswordResetEmail(api.auth, email);
      });
    },

    editsCount: function () {
      return MODE === 'firebase' ? Object.keys(docs).length : Object.keys(readEdits()).length;
    },
    localEdits: function () { return Store.editsCount(); },

    exportEdits: function () {
      return MODE === 'firebase' ? JSON.stringify(docs, null, 2) : JSON.stringify(readEdits(), null, 2);
    },

    importEdits: function (text) {
      if (MODE === 'firebase') throw new Error('الاستيراد في وضع فايربيز مش مدعوم من هنا.');
      var data;
      try { data = JSON.parse(text); } catch (e) { throw new Error('الملف مش JSON صالح.'); }
      if (!data || typeof data !== 'object') throw new Error('صيغة الملف غير متوقعة.');
      writeEdits(data);
      buildFromLocal();
      return Object.keys(data).length;
    },

    clearAll: function () {
      writeEdits({});
      buildFromLocal();
      return 0;
    },

    /* رفع البيانات المرفقة (816 جهاز) على Firestore — مرة واحدة، والمستخدم مسجل دخول */
    seed: function (onProgress) {
      if (MODE !== 'firebase') return Promise.reject(new Error('الرفع متاح في وضع فايربيز بس.'));
      if (!user) return Promise.reject(new Error('لازم تسجل دخول الأول.'));
      return loadBundledData().then(function (rows) {
        return sdk().then(function (api) {
          var fsMod = api.fsMod;
          var colName = global.RETAK_FIRESTORE_COLLECTION || 'devices';
          var chunks = [], cur = [];
          rows.forEach(function (d) {
            cur.push(d);
            if (cur.length === 400) { chunks.push(cur); cur = []; }
          });
          if (cur.length) chunks.push(cur);
          var done = 0;
          return chunks.reduce(function (p, chunk) {
            return p.then(function () {
              var b = fsMod.writeBatch(api.db);
              chunk.forEach(function (d) {
                b.set(fsMod.doc(api.db, colName, d.asset_code), d);
              });
              return b.commit().then(function () {
                done += chunk.length;
                if (onProgress) onProgress(done, rows.length);
              });
            });
          }, Promise.resolve()).then(function () {
            // المستمع هو اللي هيجيب الداتا بعد الرفع، مفيش قراءة كاملة زيادة
            return startListener();
          }).then(function () {
            buildFromFirestore();
            return done;
          });
        });
      });
    },

    stats: function () {
      return {
        mode: MODE,
        base: (base || []).length,
        docs: Object.keys(docs).length,
        email: user ? user.email : null,
        error: Store.lastError,
        persistent: fb ? !!fb.persistent : null,
        listening: !!unsub,
        role: role,
        roleSource: Store.roleSource,
        lastSnapshot: Store.lastSnapshot
      };
    }
  };

  global.Store = Store;
})(window);
