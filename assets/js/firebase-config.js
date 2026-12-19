/* ============================================================================
   إعدادات فايربيز — مشروع retac-inventory
   ----------------------------------------------------------------------------
   المشروع ده بتاع فندق ريتاك العريش. البيانات كلها محفوظة في Firestore وقراءتها
   وكتابتها مسموحة للمستخدمين المسجلين دخول بس (شوف firestore.rules).

   ملاحظة أمنية: الـ apiKey اللي تحت مش سر. المفتاح ده بيقول لفايربيز "أنا بكلّم
   المشروع الفلاني"، ومش بيدّي أي صلاحية لوحده. الحماية الحقيقية من قواعد
   Firestore (firestore.rules) ومن تسجيل الدخول.
   ========================================================================== */

window.RETAK_MODE = 'firebase';

window.RETAK_FIREBASE_CONFIG = {
  apiKey: "AIzaSyAtQsAg1PZLJI5ucC1onEWAZsdcrDrn1qI",
  authDomain: "retac-inventory.firebaseapp.com",
  projectId: "retac-inventory",
  storageBucket: "retac-inventory.firebasestorage.app",
  messagingSenderId: "1050307157413",
  appId: "1:1050307157413:web:d30e0bfe334b831c04dc4c"
};

/* اسم الـ collection في Firestore. مستند واحد لكل جهاز، والـ id هو كود الأصل. */
window.RETAK_FIRESTORE_COLLECTION = 'devices';

/* إصدار الـ SDK اللي بيتحمّل من Google وقت التشغيل (وضع فايربيز بس). */
window.RETAK_FIREBASE_SDK = 'https://www.gstatic.com/firebasejs/10.12.2';

/* هل نسمح بإنشاء حساب جديد من داخل التطبيق؟
   مقفول عن قصد: الحساب بيتعمل من Firebase Console بمعرفة الإدارة بس. */
window.RETAK_ALLOW_SIGNUP = false;
