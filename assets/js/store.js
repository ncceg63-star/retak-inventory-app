/* ============================================================================
   طبقة البيانات (Store) — نسخة فايربيز
   ----------------------------------------------------------------------------
   كل الشاشات بتتعامل مع الـ Store بس. الـ Store بيدير:
     - تسجيل الدخول (Firebase Auth: بريد + كلمة سر)
     - قراءة وكتابة الأجهزة (Firestore، مستند لكل جهاز)
     - الوضع المحلي (localStorage) لما RETAK_MODE = 'local'

     Store.init()                 تجهيز الـ SDK
     Store.onAuth(cb)             متابعة حالة الدخول (بيتنادى أول مرة على طول)
     Store.loadAll()              تحميل الأجهزة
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
  var docs = {};              // مستندات Firestore
  var lastError = null;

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
      var db = fsMod.getFirestore(app);
      fb = { app: app, auth: auth, db: db, authMod: authMod, fsMod: fsMod };
      return fb;
    });
  }

  function notifyAuth() {
    authCbs.forEach(function (cb) {
      try { cb(user); } catch (e) { /* ما نوقفش باقي المستمعين */ }
    });
  }

  function loadDocs() {
    return sdk().then(function (api) {
      var fsMod = api.fsMod;
      var col = fsMod.collection(api.db, global.RETAK_FIRESTORE_COLLECTION || 'devices');
      // من السيرفر مباشرة: عشان الأعداد ما تعلقش على نسخة قديمة في الكاش بعد أرشفة أو استرجاع
      return fsMod.getDocs(col, { source: 'server' });
    }).then(function (snap) {
      docs = {};
      snap.forEach(function (d) { docs[d.id] = d.data(); });
      return docs;
    });
  }

  /* ---------- الواجهة ---------- */
  var Store = {
    mode: MODE,
    EDITABLE: EDITABLE,
    currentUser: null,
    lastError: null,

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
            if (first) { first = false; authReady = null; resolve({ authenticated: !!u }); }
            notifyAuth();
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
      return loadDocs().then(buildFromFirestore).catch(function (e) {
        Store.lastError = e.message;
        throw e;
      });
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
        user = null; Store.currentUser = null; docs = {}; cache = [];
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
            return loadDocs();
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
        error: Store.lastError
      };
    }
  };

  global.Store = Store;
})(window);
