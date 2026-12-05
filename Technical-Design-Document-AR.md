# وثيقة التصميم التقني — منصة AutGRC

<div dir="rtl">

| البند | القيمة |
| --- | --- |
| اسم الوثيقة | وثيقة التصميم التقني (Technical Design Document) |
| النظام | AutGRC — منصة توليد وثائق حوكمة الأمن السيبراني وإدارتها |
| إصدار الوثيقة | 1.2 |
| تاريخ الإصدار | 2026-12-05 |
| أساس الوثيقة | الكود في المستودع `helah20/AutGRC`، الفرع `claude/grc-documentation-platform-qovrtf`، آخر دمج `7823969` (طلب الدمج #30) |
| التصنيف المقترح | داخلي |

## سجل إصدارات الوثيقة

| الإصدار | التاريخ | الوصف | المُعِدّ |
| --- | --- | --- | --- |
| 1.2 | 2026-12-05 | منع تكرار الوثائق عند التوليد (رفض 409 مع رابط للوثيقة الأولى، إلا بتأكيد صريح)، وعدم إدراج نصوص إنجليزية داخل بنود السياسة العربية للضوابط التي لم يُستورد نصها العربي الرسمي | Claude Code — يتطلب مراجعة مالك المشروع |
| 1.1 | 2026-12-05 | معالجة الفجوات الأمنية: تشفير سر TOTP، سلسلة تجزئة لسجل التدقيق، نسخ احتياطي مجدول، فرض تغيير كلمة المرور الافتراضية في الإنتاج، HTTPS اختياري، إصلاح ثغرة في تنقية HTML، تحديث المكتبات وفحص الاعتماديات في CI | Claude Code — يتطلب مراجعة مالك المشروع |
| 1.0 | 2026-12-05 | الإصدار الأول، مبني على تحليل الكود الفعلي حتى طلب الدمج #30 | Claude Code (تحليل آلي للكود) — يتطلب مراجعة ومصادقة مالك المشروع |

## منهجية إعداد الوثيقة وقواعد القراءة

- كل معلومة تقنية مأخوذة من الكود الموجود، ومربوطة بالملف الذي استندت إليه بين قوسين أو برابط.
- جداول نقاط الاتصال وجداول قاعدة البيانات والاعتماديات **مستخرجة آلياً** من الكود ومن قاعدة بيانات أُنشئت بالمخطط الحالي (`server/src/db/schema.sql` مع ترحيلات `server/src/db/index.js`)، لا مكتوبة يدوياً.
- عبارة **«غير محدد – يتطلب التحقق»** تعني أن المعلومة غير موجودة في الكود أو لا يمكن الجزم بها منه.
- الوسم **[منفّذ]** يعني موجوداً في الكود ويعمل، و**[مقترح]** يعني غير موجود ومذكوراً كتطوير مستقبلي فقط (المصدر: `docs/PLATFORM-ROADMAP.md`).

---

## الملخص التنفيذي

AutGRC تطبيق ويب يولّد وثائق حوكمة الأمن السيبراني (سياسة، معيار، إجراء، دليل إرشادي، وثيقة إطار، أدوار ومسؤوليات، مصفوفة RACI، مصفوفة ضوابط) لـ29 مجالاً، بالعربية والإنجليزية، من قاعدة معرفة مبنية في الكود تضم 27 إطاراً تنظيمياً ومرجعياً، ويدير دورة حياتها حتى الاعتماد والنشر، مع سجلات الضوابط والأدلة والمخاطر والتقييمات والتدقيق.

| البند | الوصف المختصر | المصدر |
| --- | --- | --- |
| نمط المعمارية | تطبيق أحادي (Monolith): خادم Node.js/Express واحد يقدّم واجهة REST والواجهة الأمامية المبنية | `server/src/index.js` |
| الواجهة الأمامية | تطبيق صفحة واحدة React 18 مبني بـVite | `client/` |
| قاعدة البيانات | SQLite في ملف واحد عبر better-sqlite3، مع فهرس بحث FTS5 | `server/src/db/` |
| حجم الواجهة البرمجية | 198 نقطة اتصال في 23 وحدة مسارات + نقطة الصحة | `server/src/routes/` |
| حجم قاعدة البيانات | 37 جدولاً (منها جدول بحث افتراضي FTS5) و68 مفتاحاً خارجياً | المخطط المستخرج |
| الأمان | JWT + رمز تجديد في Cookie محمي، TOTP، صلاحيات دقيقة لسبعة أدوار، سجل تدقيق، Helmet، تحديد معدل | `server/src/middleware/auth.js` |
| الذكاء الاصطناعي | محرك مدمج حتمي افتراضياً؛ Anthropic Claude اختياري بمفتاح API | `server/src/services/ai.js` |
| الاختبارات | 285 اختباراً آلياً، تعمل في GitHub Actions عند كل دفع وطلب دمج | `server/test/`، `.github/workflows/ci.yml` |
| الاستضافة | تشغيل محلي موثَّق؛ بيئة إنتاج **غير محدد – يتطلب التحقق** | `docs/LOCAL-SETUP.md` |

أبرز الملاحظات بعد الإصدار 1.1: عولجت في الكود تسع من الفجوات الإحدى عشرة التي وجدها الإصدار 1.0 (القسم السابع/9). يبقى تشفير القرص مسؤولية بيئة الاستضافة، ويبقى فحص الاختراق المستقل والدخول الموحّد خطوات مقترحة.

---

## أولاً: نظرة عامة على المشروع

### 1. اسم المشروع ووصفه

- الاسم: **AutGRC** — الوصف في `package.json`: «AutGRC — Cybersecurity Governance Documentation Generator & Management Platform».
- مستودع أحادي (monorepo) بمساحتي عمل npm: `server` و`client` (`package.json` → `workspaces`).

### 2. الهدف من النظام

توليد وثائق حوكمة متسقة وقابلة للتتبع من نموذج متطلبات واحد لكل مجال، وربط كل بند بمرجعه التنظيمي، وإدارة الوثائق في دورة حياة بفصل مهام (`server/src/services/generator.js`، `server/src/services/doc-builders.js`، `server/src/routes/documents.js`).

### 3. الوظائف والخدمات الرئيسية [منفّذ]

| الوظيفة | الوصف | الملفات |
| --- | --- | --- |
| توليد الحزم | 8 أنواع وثائق لكل مجال، بالعربية والإنجليزية معاً ومرتبطتين | `services/generator.js`، `services/doc-builders.js`، `routes/generator.js` |
| مكتبة الوثائق ودورة الحياة | مسودة ← مراجعة ← اعتماد ← نشر ← تعديل ← إلغاء؛ فصل المهام | `routes/documents.js` (`TRANSITIONS`) |
| الإصدارات والمقارنة | لقطة لكل إصدار، مقارنة، استعادة | `routes/documents.js` |
| اللغتان | ربط الوثيقة بنسختها في اللغة الأخرى ومزامنة التعديل والانتقالات | `services/bilingual.js` |
| التحديث التلقائي | إعادة بناء المسودات عند تغيّر قاعدة المعرفة أو المسميات | `services/refresh.js`، `services/content-revision.js` |
| المسميات الوظيفية | مسميات الجهة تحل محل مسميات المنصة في كل الوثائق | `knowledge/titles.js`، `services/titles.js` |
| محرك المراجعة | فحوص الاكتمال والغموض والمساءلة والتدقيق والاتساق | `services/review.js`، `services/scorecard.js` |
| الأطر والربط | مكتبة أطر، ربط ضوابط، تكافؤات، استيراد نص رسمي | `routes/frameworks.js`، `services/import-framework.js` |
| الضوابط والأدلة | سجل ضوابط، أدلة بملفات وتحقق | `routes/controls.js`، `routes/evidence.js` |
| المخاطر | سجل مخاطر بمنهجية قابلة للضبط وقبول رسمي | `routes/risks.js`، `services/risk.js`، `services/risk-methodology.js` |
| التقييم والتدقيق | تقييم الفجوات، بيان التطبيق SoA، الملاحظات، الإجراءات التصحيحية، مراجعات الإدارة | `routes/gaps.js`، `routes/soa.js`، `routes/findings.js`، `routes/actions.js`، `routes/management-reviews.js` |
| خطوط الأساس MBSS | معايير تقوية لكل تقنية مع قائمة تحقق | `services/mbss.js`، `knowledge/mbss/` |
| الاستيراد | رفع Word/PDF/Excel وتحليلها وتحويلها إلى وثيقة | `routes/imports.js`، `services/import.js` |
| التصدير | Word وPDF وExcel وPowerPoint | `routes/exports.js`، `services/export-*.js` |
| الإشعارات والأتمتة | فحص دوري كل 6 ساعات للمراجعات والأدلة والمواعيد | `services/notify.js` (`SWEEP_INTERVAL_MS`) |
| البحث | فهرس FTS5 شامل | `services/search.js` |
| البيانات التجريبية | تحميل بيانات جهة وهمية وحذفها | `db/seed.js`، `services/demo-data.js` |

### 4. أنواع المستخدمين والأدوار

أدوار حسابات المنصة السبعة معرّفة في `server/src/middleware/auth.js` (`ROLES`)، وصلاحياتها في مصفوفة `PERMISSIONS` في الملف نفسه:

| الدور (الرمز) | الاسم | أبرز الصلاحيات |
| --- | --- | --- |
| `admin` | Administrator | كل الصلاحيات، ومنها `user:manage` (الوحيد) |
| `grc_manager` | GRC Manager | إنشاء وتعديل ونشر وإلغاء الوثائق، الإعدادات، سجل التدقيق |
| `cyber_user` | Cybersecurity User | إنشاء وتعديل الوثائق وإرسالها للمراجعة، التوليد، الضوابط والمخاطر |
| `reviewer` | Reviewer | مراجعة الوثائق، التحقق من الأدلة والإجراءات |
| `approver` | Approver | اعتماد الوثائق (`document:approve`)، قبول المخاطر (`risk:accept`) |
| `auditor` | Auditor | قراءة، سجل التدقيق، الملاحظات، تقييم الفجوات، التحقق من الأدلة |
| `read_only` | Read Only | القراءة والتصدير فقط |

ملاحظة: «الأدوار الوظيفية» الستة عشر داخل الوثائق المولّدة (مثل رئيس الأمن السيبراني) شيء مختلف عن أدوار الحسابات، وهي في `server/src/knowledge/roles.js`.

### 5. التقنيات وأطر العمل

| الطبقة | التقنية | المصدر |
| --- | --- | --- |
| بيئة التشغيل | Node.js ≥ 20 (CI يستخدم 22) | `package.json` → `engines`، `.github/workflows/ci.yml` |
| الخادم | Express 4، وحدات ES | `server/package.json` |
| قاعدة البيانات | SQLite عبر better-sqlite3، FTS5 | `server/src/db/index.js`، `schema.sql` |
| الواجهة | React 18، React Router 6، Recharts، Vite 6 | `client/package.json`، `client/vite.config.js` |
| التحقق من المدخلات | Zod | `server/src/middleware/errors.js` (`validate`) |
| المصادقة | jsonwebtoken، bcryptjs، TOTP مكتوب داخلياً (RFC 6238) | `middleware/auth.js`، `services/totp.js` |
| التصدير | docx، pdfkit، exceljs، pptxgenjs | `services/export-*.js` |
| الاستيراد | mammoth، pdfjs-dist، multer | `services/import.js`، `routes/imports.js` |
| الاختبارات | مشغّل الاختبارات المدمج في Node (`node --test`) | `server/package.json` |
| التكامل المستمر | GitHub Actions | `.github/workflows/ci.yml` |

---

## ثانياً: المعمارية التقنية للنظام

### 1. وصف المعمارية العامة

تطبيق أحادي بثلاث طبقات في عملية Node واحدة (`server/src/index.js`):

1. **طبقة العرض**: تطبيق React مبني إلى `client/dist` ويقدّمه Express كملفات ثابتة مع إعادة توجيه SPA (`app.get('*')`).
2. **طبقة التطبيق**: موجّهات Express تحت `/api/*` ← وسائط (Helmet، الضغط، Cookies، تحليل JSON بحد 4MB، تحديد المعدل، الترجمة عند القراءة) ← خدمات المجال.
3. **طبقة البيانات**: SQLite متزامن (better-sqlite3) + ملفات على القرص (`data/uploads`، `data/evidence`) + **قاعدة المعرفة كوحدات JavaScript** محمّلة في الذاكرة (`server/src/knowledge/`).

لا توجد خدمات منفصلة أو طوابير رسائل؛ المهام الدورية تعمل بـ`setInterval` داخل العملية (`services/notify.js`).

### 2. مكونات النظام الرئيسية وجدول مواقع الملفات

| المكوّن | المسؤولية | الموقع |
| --- | --- | --- |
| نقطة الدخول | تهيئة Express والوسائط والمسارات والفحوص عند البدء والإغلاق الآمن | `server/src/index.js` |
| الإعدادات | قراءة متغيرات البيئة والمسارات وسر JWT | `server/src/config.js` |
| طبقة البيانات | الاتصال، المخطط، الترحيلات، الأدوات المساعدة | `server/src/db/index.js`، `server/src/db/schema.sql` |
| البذر | الأطر، المستخدمون التجريبيون، البيانات التجريبية | `server/src/db/seed.js` |
| الوسائط | المصادقة والصلاحيات والتدقيق والأخطاء والتحقق | `server/src/middleware/auth.js`، `server/src/middleware/errors.js` |
| المسارات | 23 وحدة REST | `server/src/routes/*.js` |
| الخدمات | 42 خدمة (التوليد، المراجعة، التصدير، الترجمة…) | `server/src/services/*.js` |
| قاعدة المعرفة | نماذج 29 مجالاً، 27 إطاراً، الأدوار، المسميات، النماذج العربية | `server/src/knowledge/` |
| فهارس الأطر | نصوص الضوابط الرسمية لكل إطار | `server/src/knowledge/catalogue/*.js` |
| خطوط الأساس | تقنيات MBSS | `server/src/knowledge/mbss/` |
| فحص قاعدة المعرفة | سكربت التحقق | `server/scripts/verify-knowledge.js` |
| الواجهة | الصفحات والمكونات والترجمة | `client/src/pages`، `client/src/components`، `client/src/i18n` |
| عميل الواجهة البرمجية | رمز الوصول في الذاكرة وتجديد تلقائي | `client/src/lib/api.js`، `client/src/lib/auth.jsx` |
| سكربتات التشغيل | الإعداد، فحص الواجهة | `scripts/setup.mjs`، `scripts/check-client.mjs` |
| الاختبارات | 28 ملف اختبار | `server/test/` |
| مشروع جانبي مستقل | قاعدة معرفة محلية (n8n + Qdrant + Ollama) غير مدمجة مع التطبيق؛ لا يستدعيها الكود | `knowledge-base/` |

### 3. العلاقة بين الواجهة الأمامية والخلفية

- في الإنتاج المحلي: الخادم نفسه يقدّم `client/dist` على المنفذ نفسه (4000)، فلا حاجة لـCORS (`server/src/index.js`).
- في التطوير: Vite على 5173 يوجّه `/api` إلى 4000 (`client/vite.config.js`)، ويُفعَّل CORS لأصلي 5173 فقط خارج الإنتاج (`server/src/index.js`).
- الواجهة تستدعي REST بـ`fetch` مع ترويسة `Authorization: Bearer` وترويسة اللغة `x-language` (`client/src/lib/api.js`، `server/src/services/localise.js` → `requestLanguage`).

### 4. آلية التواصل بين المكونات

- العميل ↔ الخادم: HTTP/JSON؛ الملفات المصدَّرة تُعاد كتدفق ثنائي مع `Content-Disposition` (`routes/exports.js` → `send`).
- داخل الخادم: استدعاءات دوال متزامنة بين المسارات والخدمات؛ قاعدة البيانات متزامنة.
- الخادم ↔ الخارج: اتصال وحيد اختياري إلى `ANTHROPIC_BASE_URL/v1/messages` (`services/ai.js` → `callClaude`).
- طبقة الترجمة: وسيط `localiseResponses` يترجم نصوص الاستجابة لقارئ العربية ويعيد النص العربي المرسَل كما هو إلى أصله الإنجليزي عند الحفظ (`services/localise.js`).

### 5. رسم المعمارية

```mermaid
flowchart TB
  subgraph Client["المتصفح — React SPA (client/)"]
    UI["الصفحات والمكونات<br/>client/src/pages, components"]
    API["عميل REST<br/>client/src/lib/api.js<br/>رمز الوصول في الذاكرة"]
  end

  subgraph Server["عملية Node.js واحدة — server/src/index.js :4000"]
    MW["الوسائط<br/>Helmet · compression · cookie-parser<br/>JSON 4MB · rate-limit 600/min · localise"]
    AUTH["المصادقة والصلاحيات<br/>middleware/auth.js"]
    ROUTES["23 وحدة مسارات REST<br/>routes/*.js"]
    SVC["الخدمات<br/>generator · doc-builders · review · bilingual<br/>refresh · titles · export-* · import · notify"]
    KB["قاعدة المعرفة في الذاكرة<br/>knowledge/ (29 مجالاً · 27 إطاراً)"]
    SWEEP["فحص دوري كل 6 ساعات<br/>services/notify.js"]
  end

  subgraph Storage["التخزين المحلي — server/data/"]
    DB[("SQLite<br/>autgrc.db + FTS5")]
    FILES[("uploads/ · evidence/")]
    SECRET[(".jwt-secret<br/>(خارج الإنتاج)")]
  end

  EXT["Anthropic API<br/>(اختياري — ANTHROPIC_API_KEY)"]

  UI --> API -->|"HTTP/JSON · Bearer"| MW --> AUTH --> ROUTES --> SVC
  SVC --> KB
  SVC --> DB
  SVC --> FILES
  SWEEP --> DB
  SVC -.->|"صياغة/ترجمة/مراجعة فقط"| EXT
  Server -->|"يقدّم client/dist"| Client
```

---

## ثالثاً: تصميم التطبيق

### 1. تصميم الواجهة الأمامية

- تطبيق React بمكوّن غلاف `Shell` (قائمة جانبية، شريط علوي، لوحة أوامر بحث) (`client/src/components/Shell.jsx`).
- مكتبة مكونات داخلية (بطاقات، جداول، نوافذ، شارات، إشعارات) في `client/src/components/ui.jsx`؛ لا توجد مكتبة واجهة خارجية.
- محرر نصوص منسّقة داخلي (`client/src/components/RichTextEditor.jsx`).
- الترجمة: قاموسان `client/src/i18n/en.js` و`ar.js` مع دعم الاتجاه من اليمين لليسار (`client/src/i18n/index.jsx`)، ويفحص `scripts/check-client.mjs` تطابق المفاتيح.
- واجهة مبسّطة افتراضياً تُظهر خمسة أقسام، مع زر لإظهار الكل يُحفظ في المتصفح (`client/src/lib/simpleMode.js`).
- الرسوم البيانية: Recharts (`client/src/pages/Dashboard.jsx`).

### 2. تصميم الواجهة الخلفية

- نمط: مسار ← تحقق Zod (`validate`) ← فحص صلاحية (`requirePermission`) ← منطق في المسار أو الخدمة ← SQL مباشر عبر `q.get/q.all/q.run` (`server/src/db/index.js`) ← تدقيق (`audit`) ← استجابة JSON.
- لا يوجد ORM؛ الاستعلامات SQL مُعلَّمة (parameterised) عبر better-sqlite3.
- معالجة أخطاء مركزية تُخفي تفاصيل أخطاء 500 غير المقصودة (`server/src/middleware/errors.js` → `errorHandler`).
- فحوص عند البدء: سلامة قاعدة المعرفة، مزامنة الفهرس، ربط الضوابط، تحديث الوثائق المولّدة (`server/src/index.js`).

### 3. الوحدات والوظائف البرمجية الأساسية

| الوحدة | الوظائف الرئيسية | الملف |
| --- | --- | --- |
| التوليد | `generatePackage`، `previewPackage`، `controlText`، `orgTitles` | `services/generator.js` |
| بناء الوثائق | `buildPolicy`، `buildStandard`، `buildProcedureDoc`، `buildGuideline`، `buildRolesDoc`، `buildRaciDoc`، `buildControlMatrix`، `buildFrameworkDoc` | `services/doc-builders.js` |
| قاعدة المعرفة | `DOMAIN_MODELS`، `localisedModel`، `validateKnowledgeBase` | `knowledge/index.js` |
| المراجعة | `reviewDocument`، `reviewDomain`، `checkTierDesign`، `checkConsistency` | `services/review.js` |
| اللغتان | `counterpartOf`، `propagateSectionEdit`، `mirrorTransition` | `services/bilingual.js` |
| التحديث | `refreshGeneratedDocuments`، `refreshDocument` | `services/refresh.js` |
| المسميات | `applyTitlesToHtml`، `saveTitles`، `titleCatalogue` | `knowledge/titles.js`، `services/titles.js` |
| البيانات التجريبية | `demoWindow`، `demoSummary`، `removeDemoData` | `services/demo-data.js` |
| المصادقة | `signAccessToken`، `createSession`، `rotateSession`، `authenticate`، `requirePermission`، `audit` | `middleware/auth.js` |
| TOTP | `verifyCode`، `generateRecoveryCodes`، `consumeRecoveryCode` | `services/totp.js` |
| الذكاء الاصطناعي | `providerInfo`، `rewriteText`، `aiReview`، `draftSection`، `translateHtml` | `services/ai.js` |
| الإشعارات | `runSweeps`، `startSweepSchedule`، `notifyTransition` | `services/notify.js` |

### 4. الصفحات ومسارات التنقل

مستخرجة من `client/src/App.jsx`:

| المسار | الصفحة | الملف |
| --- | --- | --- |
| `/login` | تسجيل الدخول | `pages/Login.jsx` |
| `/dashboard` | لوحة المعلومات | `pages/Dashboard.jsx` |
| `/my-work` | مهامي | `pages/MyWork.jsx` |
| `/generator` | التوليد (مشروط بصلاحية) | `pages/Generator.jsx` |
| `/documents`، `/policies`، `/standards`، `/procedures` | مكتبة الوثائق (بمرشّحات) | `pages/Documents.jsx` |
| `/documents/:id` | صفحة الوثيقة | `pages/DocumentDetail.jsx` |
| `/mbss` | خطوط الأساس | `pages/Mbss.jsx` |
| `/roles`، `/roles/:id` | الأدوار | `pages/Roles.jsx`، `pages/RoleDetail.jsx` |
| `/raci`، `/raci/:id` | مصفوفات RACI | `pages/RaciList.jsx`، `pages/RaciBuilder.jsx` |
| `/controls`، `/controls/:id` | الضوابط | `pages/Controls.jsx` |
| `/frameworks` | الأطر | `pages/Frameworks.jsx` |
| `/mappings` | الربط | `pages/Mappings.jsx` |
| `/evidence` | الأدلة | `pages/Evidence.jsx` |
| `/gap-assessment`، `/gap-assessment/:id` | تقييم الفجوات | `pages/GapAssessments.jsx`، `pages/GapAssessmentDetail.jsx` |
| `/hierarchy` | التسلسل الهرمي | `pages/Hierarchy.jsx` |
| `/findings` | الملاحظات | `pages/Findings.jsx` |
| `/risks` | سجل المخاطر | `pages/Risks.jsx` |
| `/actions` | الإجراءات التصحيحية | `pages/Actions.jsx` |
| `/soa` | بيان التطبيق | `pages/Soa.jsx` |
| `/imports` | الاستيراد (مشروط بصلاحية) | `pages/Imports.jsx` |
| `/reports` | التقارير | `pages/Reports.jsx` |
| `/management-reviews` | مراجعات الإدارة | `pages/ManagementReviews.jsx` |
| `/search` | البحث | `pages/SearchPage.jsx` |
| `/settings` | الإعدادات (تبويبات منها المسميات والنظام) | `pages/Settings.jsx` |
| `/docs`، `/docs/:slug` | دليل المستخدم | `pages/Docs.jsx` |

### 5. إدارة الجلسات وحالة المستخدم

- رمز الوصول JWT (صلاحية افتراضية ساعتان، `JWT_ACCESS_TTL`) يُحفظ **في الذاكرة فقط** في الواجهة (`client/src/lib/api.js`).
- رمز التجديد عشوائي يُرسل في Cookie باسم `autgrc_refresh` بخصائص `httpOnly`، `sameSite: strict`، `path: /api/auth`، و`secure` في الإنتاج فقط، وصلاحية 7 أيام (`server/src/routes/auth.js` → `cookieOptions`).
- يُخزَّن في جدول `sessions` **تجزئة SHA-256** لرمز التجديد لا الرمز نفسه، ويُدوَّر الرمز عند كل تجديد (`middleware/auth.js` → `createSession`، `rotateSession`، `hashToken`).
- مهلة خمول الجلسة 120 دقيقة افتراضياً (`SESSION_IDLE_MINUTES`، `middleware/auth.js`).
- عند خطأ 401 يجرّب العميل تجديداً واحداً ثم يعيد الطلب، مع مشاركة طلب التجديد بين الطلبات المتزامنة (`client/src/lib/api.js`).
- عند تحميل الصفحة تُستعاد الجلسة من Cookie التجديد (`client/src/lib/auth.jsx`).
- يمكن للمستخدم عرض جلساته وإلغاؤها (`GET/DELETE /api/auth/sessions`).

---

## رابعاً: تصميم قاعدة البيانات

### 1. نوع قاعدة البيانات

- SQLite في ملف واحد، المسار الافتراضي `server/data/autgrc.db` أو `AUTGRC_DB_FILE` (`server/src/config.js`).
- الوصول متزامن عبر better-sqlite3، والمفاتيح الخارجية مفعّلة (`db.pragma('foreign_keys = ON')` في `server/src/db/index.js`).
- المخطط في `server/src/db/schema.sql`، والأعمدة المضافة لاحقاً بترحيلات تلقائية عند البدء (`applyColumnMigrations` في `server/src/db/index.js`).
- فهرس بحث نصي كامل بجدول افتراضي `search_index` بتقنية FTS5 (`schema.sql`).
- 80 فهرساً (indexes) معرّفة في المخطط.

### 2. الجداول والحقول

مستخرجة من قاعدة بيانات أُنشئت بالمخطط الحالي:

| الجدول | المفتاح الأساسي | عدد الحقول | الحقول (`!` = إلزامي NOT NULL) |
| --- | --- | --- | --- |
| `ai_runs` | `id` | 13 | `id`, `kind!`, `provider!`, `model`, `scope_type`, `scope_id`, `input`, `output`, `assumptions`, `duration_ms`, `status!`, `user_id`, `created_at!` |
| `assessments` | `id` | 10 | `id`, `name!`, `framework_id`, `scope`, `status!`, `owner_id`, `started_at`, `due_at`, `created_at!`, `updated_at!` |
| `audit_log` | `id` | 11 | `id`, `at!`, `user_id`, `user_email`, `action!`, `entity_type`, `entity_id`, `summary`, `detail`, `ip`, `outcome!` |
| `comments` | `id` | 10 | `id`, `document_id!`, `section_id`, `author_id`, `author_name`, `body!`, `quote`, `resolved!`, `resolved_by`, `created_at!` |
| `control_mappings` | `id` | 10 | `id`, `control_id`, `requirement_id`, `coverage!`, `rationale`, `confidence`, `mapped_by`, `provenance!`, `created_at!`, `updated_at!` |
| `controls` | `id` | 34 | `id`, `control_id!`, `name!`, `domain_key!`, `description`, `requirement`, `control_type`, `control_nature`, `implementation`, `responsible_role`, `accountable_role`, `frequency`, `kpi`, `risk`, `risk_rating`, `maturity`, `testing_method`, `policy_ref`, `standard_ref`, `procedure_ref`, `policy_id`, `standard_id`, `procedure_id`, `requirement_key`, `status!`, `provenance!`, `created_at!`, `updated_at!`, `owner_id`, `design_effectiveness`, `operating_effectiveness`, `last_assessed_at`, `next_assessment_date`, `assessment_note` |
| `corrective_actions` | `id` | 20 | `id`, `action_id!`, `title!`, `description`, `source_type!`, `source_id`, `domain_key`, `owner_id`, `priority!`, `due_date`, `status!`, `progress!`, `blocked_reason`, `root_cause`, `completed_at`, `verified_by`, `verified_at`, `created_by`, `created_at!`, `updated_at!` |
| `crosswalks` | `id` | 6 | `id`, `source_id!`, `target_id!`, `relation!`, `note`, `created_at!` |
| `document_approvals` | `id` | 10 | `id`, `document_id!`, `action!`, `from_status`, `to_status`, `actor_id`, `actor_name`, `actor_role`, `comment`, `created_at!` |
| `document_links` | `id` | 6 | `id`, `from_id!`, `to_id!`, `link_type!`, `note`, `created_at!` |
| `document_reviews` | `id` | 14 | `id`, `document_id!`, `reviewer_id`, `reviewer_name!`, `reviewer_role`, `document_version!`, `policy_alignment!`, `role_clarity!`, `applicability!`, `governance_compliance!`, `control_completeness!`, `comment`, `created_at!`, `updated_at!` |
| `document_sections` | `id` | 13 | `id`, `document_id!`, `section_key!`, `heading!`, `body!`, `position!`, `provenance!`, `source_refs`, `locked!`, `exported!`, `sync_status`, `created_at!`, `updated_at!` |
| `document_versions` | `id` | 9 | `id`, `document_id!`, `version!`, `snapshot!`, `change_note`, `change_type!`, `author_id`, `author_name`, `created_at!` |
| `documents` | `id` | 24 | `id`, `reference!`, `title!`, `doc_type!`, `domain_key!`, `status!`, `classification!`, `version!`, `owner_id`, `approver_id`, `reviewer_id`, `effective_date`, `review_date`, `language!`, `translation_of`, `retired_date`, `summary`, `parent_id`, `package_id`, `generation_meta`, `provenance!`, `created_by`, `created_at!`, `updated_at!` |
| `evidence` | `id` | 17 | `id`, `evidence_id!`, `name!`, `description`, `evidence_type`, `domain_key`, `control_id`, `frequency`, `owner_role`, `source_system`, `retention`, `status!`, `last_collected`, `file_id`, `provenance!`, `created_at!`, `updated_at!` |
| `evidence_files` | `id` | 14 | `id`, `evidence_id!`, `filename!`, `stored_name!`, `mime`, `size_bytes`, `sha256`, `note`, `period`, `collected_at!`, `uploaded_by`, `verified_by`, `verified_at`, `created_at!` |
| `findings` | `id` | 14 | `id`, `scope_type!`, `scope_id`, `category!`, `severity!`, `title!`, `detail`, `location`, `recommendation`, `evidence`, `status!`, `source!`, `created_at!`, `updated_at!` |
| `framework_requirements` | `id` | 14 | `id`, `framework_id!`, `ref!`, `parent_ref`, `title!`, `statement`, `statement_ar`, `domain_key`, `level!`, `provenance!`, `source_status!`, `applicability`, `created_at!`, `auto_mapped_at` |
| `frameworks` | `id` | 15 | `id`, `code!`, `name!`, `publisher`, `version`, `kind!`, `jurisdiction`, `description`, `source_note`, `is_mandatory!`, `edition_status!`, `supersedes_id`, `published_on`, `retires_on`, `created_at!` |
| `gap_items` | `id` | 19 | `id`, `assessment_id!`, `requirement_id`, `requirement_ref`, `requirement_txt`, `current_state`, `target_state`, `gap`, `risk`, `risk_rating`, `recommendation`, `owner`, `due_date`, `status!`, `evidence_ref`, `document_id`, `control_id`, `created_at!`, `updated_at!` |
| `management_review_decisions` | `id` | 9 | `id`, `review_id!`, `position!`, `category!`, `decision!`, `owner_id`, `due_date`, `action_id`, `created_at!` |
| `management_reviews` | `id` | 14 | `id`, `review_id!`, `held_on!`, `forum`, `chair`, `attendees`, `summary`, `inputs_snapshot!`, `status!`, `closed_by`, `closed_at`, `created_by`, `created_at!`, `updated_at!` |
| `notifications` | `id` | 14 | `id`, `user_id!`, `kind!`, `title!`, `body`, `entity_type`, `entity_id`, `url`, `severity!`, `actor_id`, `actor_name`, `dedupe_key`, `read_at`, `created_at!` |
| `org_profile` | `id` | 27 | `id`, `org_name!`, `org_type`, `industry`, `size`, `country`, `regulators`, `applicable_frameworks`, `operating_model`, `technology_env`, `risk_appetite`, `mfa_required_roles`, `business_requirements`, `data_classifications`, `ot_facility_level`, `cloud_roles`, `ncnicc_category`, `logo_data_url`, `brand_palette`, `brand_primary`, `brand_accent`, `brand_font`, `export_layout`, `updated_at!`, `titles`, `risk_methodology`, `automation` |
| `raci_activities` | `id` | 6 | `id`, `matrix_id!`, `activity!`, `phase`, `control_id`, `position!` |
| `raci_assignments` | `id` | 5 | `id`, `matrix_id!`, `activity_id!`, `role_col_id!`, `value!` |
| `raci_matrices` | `id` | 8 | `id`, `name!`, `domain_key`, `mode!`, `description`, `document_id`, `created_at!`, `updated_at!` |
| `raci_roles` | `id` | 5 | `id`, `matrix_id!`, `role_id`, `label!`, `position!` |
| `risk_controls` | `id` | 7 | `id`, `risk_id!`, `control_id!`, `effect!`, `note`, `provenance!`, `created_at!` |
| `risks` | `id` | 34 | `id`, `risk_id!`, `title!`, `description`, `domain_key!`, `requirement_key`, `category!`, `threat`, `vulnerability`, `affected_asset`, `inherent_likelihood!`, `inherent_impact!`, `residual_likelihood!`, `residual_impact!`, `residual_assessed!`, `treatment!`, `treatment_summary`, `owner_id`, `owner_role`, `status!`, `review_date`, `accepted_by`, `accepted_by_name`, `accepted_at`, `acceptance_rationale`, `acceptance_expires`, `provenance!`, `created_at!`, `updated_at!`, `risk_source`, `control_effectiveness`, `action_owner_id`, `target_date`, `last_reviewed_at` |
| `role_items` | `id` | 8 | `id`, `role_id!`, `kind!`, `text!`, `position!`, `domain_key`, `provenance!`, `created_at!` |
| `roles` | `id` | 16 | `id`, `code!`, `name!`, `short_name`, `category`, `purpose`, `reporting_line`, `authority`, `domain_key`, `competencies`, `interfaces`, `document_id`, `provenance!`, `is_demo!`, `created_at!`, `updated_at!` |
| `search_index` | `—` | 7 | `entity_type`, `entity_id`, `title`, `body`, `domain_key`, `badge`, `url` |
| `sessions` | `id` | 9 | `id`, `user_id!`, `refresh_hash!`, `user_agent`, `ip`, `created_at!`, `last_seen_at!`, `expires_at!`, `revoked_at` |
| `soa_decisions` | `id` | 9 | `id`, `requirement_id!`, `framework_id!`, `applicable!`, `justification`, `decided_by`, `decided_by_name`, `decided_at!`, `created_at!` |
| `uploads` | `id` | 14 | `id`, `filename!`, `stored_name!`, `mime`, `size_bytes`, `sha256`, `kind`, `domain_key`, `status!`, `extracted_text`, `analysis`, `uploaded_by`, `created_at!`, `extracted_html` |
| `users` | `id` | 17 | `id`, `email!`, `name!`, `password_hash!`, `role!`, `job_title`, `status!`, `failed_logins!`, `locked_until`, `last_login_at`, `mfa_secret`, `mfa_enabled!`, `mfa_enrolled_at`, `mfa_recovery_codes`, `must_change_password!`, `created_at!`, `updated_at!` |

### 3 و4. العلاقات والمفاتيح الأساسية والخارجية

المفتاح الأساسي لكل جدول عمود `id` نصي يولّده `nanoid` (`customAlphabet`) مع بادئة (مثل `doc_`، `sec_`) عبر الدالة `id(prefix)` (`server/src/utils/ids.js`)، عدا `org_profile` (سجل واحد `id = 1`) وجدول البحث الافتراضي.

| الجدول | الحقل | يشير إلى | عند حذف السجل الأب |
| --- | --- | --- | --- |
| `ai_runs` | `user_id` | `users(id) SET` | تعيين NULL (SET NULL) |
| `assessments` | `owner_id` | `users(id) SET` | تعيين NULL (SET NULL) |
| `assessments` | `framework_id` | `frameworks(id) SET` | تعيين NULL (SET NULL) |
| `comments` | `author_id` | `users(id) SET` | تعيين NULL (SET NULL) |
| `comments` | `section_id` | `document_sections(id)` | حذف تتابعي (CASCADE) |
| `comments` | `document_id` | `documents(id)` | حذف تتابعي (CASCADE) |
| `control_mappings` | `requirement_id` | `framework_requirements(id)` | حذف تتابعي (CASCADE) |
| `control_mappings` | `control_id` | `controls(id)` | حذف تتابعي (CASCADE) |
| `controls` | `owner_id` | `users(id) SET` | تعيين NULL (SET NULL) |
| `controls` | `procedure_id` | `documents(id) SET` | تعيين NULL (SET NULL) |
| `controls` | `standard_id` | `documents(id) SET` | تعيين NULL (SET NULL) |
| `controls` | `policy_id` | `documents(id) SET` | تعيين NULL (SET NULL) |
| `corrective_actions` | `created_by` | `users(id) SET` | تعيين NULL (SET NULL) |
| `corrective_actions` | `verified_by` | `users(id) SET` | تعيين NULL (SET NULL) |
| `corrective_actions` | `owner_id` | `users(id) SET` | تعيين NULL (SET NULL) |
| `crosswalks` | `target_id` | `framework_requirements(id)` | حذف تتابعي (CASCADE) |
| `crosswalks` | `source_id` | `framework_requirements(id)` | حذف تتابعي (CASCADE) |
| `document_approvals` | `actor_id` | `users(id) SET` | تعيين NULL (SET NULL) |
| `document_approvals` | `document_id` | `documents(id)` | حذف تتابعي (CASCADE) |
| `document_links` | `to_id` | `documents(id)` | حذف تتابعي (CASCADE) |
| `document_links` | `from_id` | `documents(id)` | حذف تتابعي (CASCADE) |
| `document_reviews` | `reviewer_id` | `users(id) SET` | تعيين NULL (SET NULL) |
| `document_reviews` | `document_id` | `documents(id)` | حذف تتابعي (CASCADE) |
| `document_sections` | `document_id` | `documents(id)` | حذف تتابعي (CASCADE) |
| `document_versions` | `author_id` | `users(id) SET` | تعيين NULL (SET NULL) |
| `document_versions` | `document_id` | `documents(id)` | حذف تتابعي (CASCADE) |
| `documents` | `created_by` | `users(id) SET` | تعيين NULL (SET NULL) |
| `documents` | `parent_id` | `documents(id) SET` | تعيين NULL (SET NULL) |
| `documents` | `translation_of` | `documents(id) SET` | تعيين NULL (SET NULL) |
| `documents` | `reviewer_id` | `users(id) SET` | تعيين NULL (SET NULL) |
| `documents` | `approver_id` | `users(id) SET` | تعيين NULL (SET NULL) |
| `documents` | `owner_id` | `users(id) SET` | تعيين NULL (SET NULL) |
| `evidence` | `control_id` | `controls(id)` | حذف تتابعي (CASCADE) |
| `evidence_files` | `verified_by` | `users(id) SET` | تعيين NULL (SET NULL) |
| `evidence_files` | `uploaded_by` | `users(id) SET` | تعيين NULL (SET NULL) |
| `evidence_files` | `evidence_id` | `evidence(id)` | حذف تتابعي (CASCADE) |
| `framework_requirements` | `framework_id` | `frameworks(id)` | حذف تتابعي (CASCADE) |
| `frameworks` | `supersedes_id` | `frameworks(id) SET` | تعيين NULL (SET NULL) |
| `gap_items` | `control_id` | `controls(id) SET` | تعيين NULL (SET NULL) |
| `gap_items` | `document_id` | `documents(id) SET` | تعيين NULL (SET NULL) |
| `gap_items` | `requirement_id` | `framework_requirements(id) SET` | تعيين NULL (SET NULL) |
| `gap_items` | `assessment_id` | `assessments(id)` | حذف تتابعي (CASCADE) |
| `management_review_decisions` | `action_id` | `corrective_actions(id) SET` | تعيين NULL (SET NULL) |
| `management_review_decisions` | `owner_id` | `users(id) SET` | تعيين NULL (SET NULL) |
| `management_review_decisions` | `review_id` | `management_reviews(id)` | حذف تتابعي (CASCADE) |
| `management_reviews` | `created_by` | `users(id) SET` | تعيين NULL (SET NULL) |
| `management_reviews` | `closed_by` | `users(id) SET` | تعيين NULL (SET NULL) |
| `notifications` | `actor_id` | `users(id) SET` | تعيين NULL (SET NULL) |
| `notifications` | `user_id` | `users(id)` | حذف تتابعي (CASCADE) |
| `raci_activities` | `matrix_id` | `raci_matrices(id)` | حذف تتابعي (CASCADE) |
| `raci_assignments` | `role_col_id` | `raci_roles(id)` | حذف تتابعي (CASCADE) |
| `raci_assignments` | `activity_id` | `raci_activities(id)` | حذف تتابعي (CASCADE) |
| `raci_assignments` | `matrix_id` | `raci_matrices(id)` | حذف تتابعي (CASCADE) |
| `raci_matrices` | `document_id` | `documents(id) SET` | تعيين NULL (SET NULL) |
| `raci_roles` | `role_id` | `roles(id) SET` | تعيين NULL (SET NULL) |
| `raci_roles` | `matrix_id` | `raci_matrices(id)` | حذف تتابعي (CASCADE) |
| `risk_controls` | `control_id` | `controls(id)` | حذف تتابعي (CASCADE) |
| `risk_controls` | `risk_id` | `risks(id)` | حذف تتابعي (CASCADE) |
| `risks` | `action_owner_id` | `users(id) SET` | تعيين NULL (SET NULL) |
| `risks` | `accepted_by` | `users(id) SET` | تعيين NULL (SET NULL) |
| `risks` | `owner_id` | `users(id) SET` | تعيين NULL (SET NULL) |
| `role_items` | `role_id` | `roles(id)` | حذف تتابعي (CASCADE) |
| `roles` | `document_id` | `documents(id) SET` | تعيين NULL (SET NULL) |
| `sessions` | `user_id` | `users(id)` | حذف تتابعي (CASCADE) |
| `soa_decisions` | `decided_by` | `users(id) SET` | تعيين NULL (SET NULL) |
| `soa_decisions` | `framework_id` | `frameworks(id)` | حذف تتابعي (CASCADE) |
| `soa_decisions` | `requirement_id` | `framework_requirements(id)` | حذف تتابعي (CASCADE) |
| `uploads` | `uploaded_by` | `users(id) SET` | تعيين NULL (SET NULL) |

قواعد سلامة جديرة بالذكر:

- حذف وثيقة يحذف أقسامها وإصداراتها واعتماداتها وتعليقاتها وروابطها تتابعياً، بينما تبقى الضوابط ومصفوفات RACI مع تعيين المرجع NULL.
- حذف مستخدم لا يحذف سجلاته؛ تُعيَّن مراجعه NULL، وتبقى أسماء الفاعلين نصاً في `document_approvals` و`audit_log`.
- `audit_log` بلا مفاتيح خارجية، فيبقى سجل التدقيق بعد حذف المستخدم أو الكيان.

### 5. مخطط العلاقات (ERD) للكيانات الأساسية

يعرض المخطط الكيانات الأساسية وعلاقاتها؛ القائمة الكاملة للمفاتيح الخارجية في الجدول أعلاه.

```mermaid
erDiagram
  users ||--o{ sessions : "يملك"
  users ||--o{ documents : "مالك/معتمِد"
  documents ||--o{ document_sections : "تحتوي"
  documents ||--o{ document_versions : "إصدارات"
  documents ||--o{ document_approvals : "سجل اعتماد"
  documents ||--o{ comments : "تعليقات"
  documents ||--o{ document_links : "روابط"
  documents |o--o{ documents : "translation_of"
  documents |o--o{ controls : "policy/standard/procedure"
  controls ||--o{ evidence : "أدلة"
  evidence ||--o{ evidence_files : "ملفات"
  controls ||--o{ control_mappings : "ربط"
  framework_requirements ||--o{ control_mappings : "ربط"
  frameworks ||--o{ framework_requirements : "متطلبات"
  framework_requirements ||--o{ crosswalks : "تكافؤ"
  frameworks ||--o{ soa_decisions : "بيان التطبيق"
  risks ||--o{ risk_controls : "معالجة"
  controls ||--o{ risk_controls : "معالجة"
  assessments ||--o{ gap_items : "بنود"
  raci_matrices ||--o{ raci_activities : "أنشطة"
  raci_matrices ||--o{ raci_roles : "أعمدة"
  raci_activities ||--o{ raci_assignments : "تعيين"
  roles ||--o{ role_items : "بنود"
  management_reviews ||--o{ management_review_decisions : "قرارات"
  corrective_actions |o--o{ management_review_decisions : "action_id"

  documents {
    text id PK
    text reference
    text doc_type
    text domain_key
    text status
    text version
    text language
    text translation_of FK
    text generation_meta
  }
  document_sections {
    text id PK
    text document_id FK
    text section_key
    text body
    text provenance
    int locked
    text sync_status
  }
  controls {
    text id PK
    text control_id
    text domain_key
    text status
    text owner_id FK
    text policy_id FK
  }
  users {
    text id PK
    text email
    text role
    text password_hash
    int mfa_enabled
  }
  frameworks {
    text id PK
    text code
    text kind
    text edition_status
  }
  framework_requirements {
    text id PK
    text framework_id FK
    text ref
    text statement
    text statement_ar
  }
  risks {
    text id PK
    text risk_id
    int inherent_likelihood
    int inherent_impact
    text treatment
    text status
  }
```

---

## خامساً: واجهات البرمجة

### 1–3. نقاط الاتصال وطرقها ومدخلاتها

- كل المسارات تحت `/api` وتعيد JSON، عدا مسارات التصدير التي تعيد ملفاً.
- نقطة الصحة `GET /api/health` بلا مصادقة، وتعيد الحالة والإصدار والبيئة وعدد مشكلات قاعدة المعرفة ومدة التشغيل (`server/src/index.js`).
- أي مسار غير معرّف تحت `/api` يعيد 404 بصيغة JSON.
- المخرجات: JSON للكيان أو القائمة؛ تفصيل حقول كل استجابة **غير محدد – يتطلب التحقق** على مستوى كل مسار (يوجد وصف جزئي في `docs/API.md`).
- القائمة التالية مستخرجة آلياً من تعريفات `router.get/post/put/patch/delete` (195 نقطة)، مع الصلاحية من `requirePermission`. «المدخلات» تدل على وجود تحقق Zod أو رفع ملف، لا على تفاصيل الحقول.


#### الوحدة `actions` — [`server/src/routes/actions.js`](server/src/routes/actions.js)

| الطريقة | المسار | المصادقة | الصلاحية المطلوبة | المدخلات |
| --- | --- | --- | --- | --- |
| GET | `/api/actions` | مطلوبة (Bearer) | أي مستخدم مصادَق عليه | معاملات المسار/الاستعلام |
| GET | `/api/actions/:id` | مطلوبة (Bearer) | أي مستخدم مصادَق عليه | معاملات المسار/الاستعلام |
| POST | `/api/actions` | مطلوبة (Bearer) | `action:write` | JSON مُتحقَّق منه بمخطط Zod |
| PATCH | `/api/actions/:id` | مطلوبة (Bearer) | `action:write` | JSON مُتحقَّق منه بمخطط Zod |
| POST | `/api/actions/:id/verify` | مطلوبة (Bearer) | `action:verify` | JSON مُتحقَّق منه بمخطط Zod |
| DELETE | `/api/actions/:id` | مطلوبة (Bearer) | `action:write` | معاملات المسار/الاستعلام |

#### الوحدة `admin` — [`server/src/routes/admin.js`](server/src/routes/admin.js)

| الطريقة | المسار | المصادقة | الصلاحية المطلوبة | المدخلات |
| --- | --- | --- | --- | --- |
| GET | `/api/admin/users` | مطلوبة (Bearer) | `user:manage` | معاملات المسار/الاستعلام |
| POST | `/api/admin/users` | مطلوبة (Bearer) | `user:manage` | JSON مُتحقَّق منه بمخطط Zod |
| PATCH | `/api/admin/users/:id` | مطلوبة (Bearer) | `user:manage` | JSON مُتحقَّق منه بمخطط Zod |
| POST | `/api/admin/users/:id/unlock` | مطلوبة (Bearer) | `user:manage` | — |
| POST | `/api/admin/users/:id/reset-password` | مطلوبة (Bearer) | `user:manage` | — |
| POST | `/api/admin/users/:id/reset-mfa` | مطلوبة (Bearer) | `user:manage` | — |
| GET | `/api/admin/directory` | مطلوبة (Bearer) | أي مستخدم مصادَق عليه | معاملات المسار/الاستعلام |
| GET | `/api/admin/org` | مطلوبة (Bearer) | أي مستخدم مصادَق عليه | معاملات المسار/الاستعلام |
| PUT | `/api/admin/org` | مطلوبة (Bearer) | `settings:write` | JSON مُتحقَّق منه بمخطط Zod |
| GET | `/api/admin/org/brand` | مطلوبة (Bearer) | أي مستخدم مصادَق عليه | معاملات المسار/الاستعلام |
| PUT | `/api/admin/org/brand` | مطلوبة (Bearer) | `settings:write` | JSON مُتحقَّق منه بمخطط Zod |
| GET | `/api/admin/risk-methodology` | مطلوبة (Bearer) | `risk:read` | معاملات المسار/الاستعلام |
| PUT | `/api/admin/risk-methodology` | مطلوبة (Bearer) | `settings:write` | — |
| GET | `/api/admin/automation` | مطلوبة (Bearer) | أي مستخدم مصادَق عليه | معاملات المسار/الاستعلام |
| PUT | `/api/admin/automation` | مطلوبة (Bearer) | `settings:write` | JSON مُتحقَّق منه بمخطط Zod |
| PUT | `/api/admin/org/export-layout` | مطلوبة (Bearer) | `settings:write` | JSON مُتحقَّق منه بمخطط Zod |
| PUT | `/api/admin/org/frameworks` | مطلوبة (Bearer) | `settings:write` | JSON مُتحقَّق منه بمخطط Zod |
| GET | `/api/admin/demo-data` | مطلوبة (Bearer) | `settings:write` | معاملات المسار/الاستعلام |
| DELETE | `/api/admin/demo-data` | مطلوبة (Bearer) | `settings:write` | معاملات المسار/الاستعلام |
| GET | `/api/admin/titles` | مطلوبة (Bearer) | أي مستخدم مصادَق عليه | معاملات المسار/الاستعلام |
| PUT | `/api/admin/titles` | مطلوبة (Bearer) | `settings:write` | JSON مُتحقَّق منه بمخطط Zod |
| GET | `/api/admin/audit` | مطلوبة (Bearer) | `audit:read` | معاملات المسار/الاستعلام |
| GET | `/api/admin/audit/verify` | مطلوبة (Bearer) | `audit:read` | — (أُضيفت في 1.1) |
| GET | `/api/admin/backups` | مطلوبة (Bearer) | `user:manage` | — (أُضيفت في 1.1) |
| POST | `/api/admin/backups` | مطلوبة (Bearer) | `user:manage` | — (أُضيفت في 1.1) |
| GET | `/api/admin/system` | مطلوبة (Bearer) | أي مستخدم مصادَق عليه | معاملات المسار/الاستعلام |

#### الوحدة `ai` — [`server/src/routes/ai.js`](server/src/routes/ai.js)

| الطريقة | المسار | المصادقة | الصلاحية المطلوبة | المدخلات |
| --- | --- | --- | --- | --- |
| GET | `/api/ai/provider` | مطلوبة (Bearer) | أي مستخدم مصادَق عليه | معاملات المسار/الاستعلام |
| GET | `/api/ai/quality/document/:id` | مطلوبة (Bearer) | `document:read` | معاملات المسار/الاستعلام |
| GET | `/api/ai/quality/domain/:key` | مطلوبة (Bearer) | `document:read` | معاملات المسار/الاستعلام |
| POST | `/api/ai/review/document/:id` | مطلوبة (Bearer) | `ai:use` | — |
| POST | `/api/ai/review/domain/:key` | مطلوبة (Bearer) | `ai:use` | — |
| POST | `/api/ai/rewrite` | مطلوبة (Bearer) | `ai:use` | JSON مُتحقَّق منه بمخطط Zod |
| POST | `/api/ai/draft` | مطلوبة (Bearer) | `ai:use` | JSON مُتحقَّق منه بمخطط Zod |
| GET | `/api/ai/runs` | مطلوبة (Bearer) | أي مستخدم مصادَق عليه | معاملات المسار/الاستعلام |

#### الوحدة `auth` — [`server/src/routes/auth.js`](server/src/routes/auth.js)

| الطريقة | المسار | المصادقة | الصلاحية المطلوبة | المدخلات |
| --- | --- | --- | --- | --- |
| POST | `/api/auth/login` | لا يُطلب رمز وصول؛ يتحقق المسار من كلمة المرور أو رمز التجديد (Cookie) أو رمز مؤقت | — | JSON مُتحقَّق منه بمخطط Zod |
| POST | `/api/auth/refresh` | لا يُطلب رمز وصول؛ يتحقق المسار من كلمة المرور أو رمز التجديد (Cookie) أو رمز مؤقت | — | — |
| POST | `/api/auth/logout` | لا يُطلب رمز وصول؛ يتحقق المسار من كلمة المرور أو رمز التجديد (Cookie) أو رمز مؤقت | — | — |
| GET | `/api/auth/me` | مطلوبة (Bearer) | أي مستخدم مصادَق عليه | معاملات المسار/الاستعلام |
| POST | `/api/auth/change-password` | لا يُطلب رمز وصول؛ يتحقق المسار من كلمة المرور أو رمز التجديد (Cookie) أو رمز مؤقت | — | JSON مُتحقَّق منه بمخطط Zod |
| POST | `/api/auth/mfa/verify` | لا يُطلب رمز وصول؛ يتحقق المسار من كلمة المرور أو رمز التجديد (Cookie) أو رمز مؤقت | — | JSON مُتحقَّق منه بمخطط Zod |
| POST | `/api/auth/mfa/setup` | مطلوبة (Bearer) | أي مستخدم مصادَق عليه | — |
| POST | `/api/auth/mfa/enable` | لا يُطلب رمز وصول؛ يتحقق المسار من كلمة المرور أو رمز التجديد (Cookie) أو رمز مؤقت | — | JSON مُتحقَّق منه بمخطط Zod |
| POST | `/api/auth/mfa/disable` | لا يُطلب رمز وصول؛ يتحقق المسار من كلمة المرور أو رمز التجديد (Cookie) أو رمز مؤقت | — | JSON مُتحقَّق منه بمخطط Zod |
| POST | `/api/auth/mfa/recovery-codes` | لا يُطلب رمز وصول؛ يتحقق المسار من كلمة المرور أو رمز التجديد (Cookie) أو رمز مؤقت | — | JSON مُتحقَّق منه بمخطط Zod |
| GET | `/api/auth/mfa/status` | مطلوبة (Bearer) | أي مستخدم مصادَق عليه | معاملات المسار/الاستعلام |
| GET | `/api/auth/sessions` | مطلوبة (Bearer) | أي مستخدم مصادَق عليه | معاملات المسار/الاستعلام |
| DELETE | `/api/auth/sessions` | مطلوبة (Bearer) | أي مستخدم مصادَق عليه | معاملات المسار/الاستعلام |

#### الوحدة `controls` — [`server/src/routes/controls.js`](server/src/routes/controls.js)

| الطريقة | المسار | المصادقة | الصلاحية المطلوبة | المدخلات |
| --- | --- | --- | --- | --- |
| GET | `/api/controls` | مطلوبة (Bearer) | أي مستخدم مصادَق عليه | معاملات المسار/الاستعلام |
| GET | `/api/controls/:id` | مطلوبة (Bearer) | أي مستخدم مصادَق عليه | معاملات المسار/الاستعلام |
| POST | `/api/controls` | مطلوبة (Bearer) | `control:write` | JSON مُتحقَّق منه بمخطط Zod |
| PATCH | `/api/controls/:id` | مطلوبة (Bearer) | `control:write` | JSON مُتحقَّق منه بمخطط Zod |
| DELETE | `/api/controls/:id` | مطلوبة (Bearer) | `control:write` | معاملات المسار/الاستعلام |
| POST | `/api/controls/:id/assessment` | مطلوبة (Bearer) | `control:write` | JSON مُتحقَّق منه بمخطط Zod |
| POST | `/api/controls/:id/evidence` | مطلوبة (Bearer) | `evidence:write` | JSON مُتحقَّق منه بمخطط Zod |

#### الوحدة `dashboard` — [`server/src/routes/dashboard.js`](server/src/routes/dashboard.js)

| الطريقة | المسار | المصادقة | الصلاحية المطلوبة | المدخلات |
| --- | --- | --- | --- | --- |
| GET | `/api/dashboard` | مطلوبة (Bearer) | أي مستخدم مصادَق عليه | معاملات المسار/الاستعلام |

#### الوحدة `documents` — [`server/src/routes/documents.js`](server/src/routes/documents.js)

| الطريقة | المسار | المصادقة | الصلاحية المطلوبة | المدخلات |
| --- | --- | --- | --- | --- |
| GET | `/api/documents/updates` | مطلوبة (Bearer) | أي مستخدم مصادَق عليه | معاملات المسار/الاستعلام |
| POST | `/api/documents/updates/apply` | مطلوبة (Bearer) | `document:update` | — |
| GET | `/api/documents` | مطلوبة (Bearer) | أي مستخدم مصادَق عليه | معاملات المسار/الاستعلام |
| GET | `/api/documents/meta/options` | مطلوبة (Bearer) | أي مستخدم مصادَق عليه | معاملات المسار/الاستعلام |
| GET | `/api/documents/:id` | مطلوبة (Bearer) | أي مستخدم مصادَق عليه | معاملات المسار/الاستعلام |
| POST | `/api/documents` | مطلوبة (Bearer) | `document:create` | JSON مُتحقَّق منه بمخطط Zod |
| PATCH | `/api/documents/:id` | مطلوبة (Bearer) | `document:update` | JSON مُتحقَّق منه بمخطط Zod |
| DELETE | `/api/documents/:id` | مطلوبة (Bearer) | `document:delete` | معاملات المسار/الاستعلام |
| PUT | `/api/documents/:id/sections/:sectionId` | مطلوبة (Bearer) | `document:update` | JSON مُتحقَّق منه بمخطط Zod |
| POST | `/api/documents/:id/sections/:sectionId/translate` | مطلوبة (Bearer) | `document:update` | JSON مُتحقَّق منه بمخطط Zod |
| POST | `/api/documents/:id/sections` | مطلوبة (Bearer) | `document:update` | JSON مُتحقَّق منه بمخطط Zod |
| DELETE | `/api/documents/:id/sections/:sectionId` | مطلوبة (Bearer) | `document:update` | معاملات المسار/الاستعلام |
| POST | `/api/documents/:id/sections/reorder` | مطلوبة (Bearer) | `document:update` | JSON مُتحقَّق منه بمخطط Zod |
| POST | `/api/documents/:id/transition` | مطلوبة (Bearer) | `document:read` | JSON مُتحقَّق منه بمخطط Zod |
| POST | `/api/documents/:id/refresh` | مطلوبة (Bearer) | `document:update` | — |
| GET | `/api/documents/:id/transitions` | مطلوبة (Bearer) | أي مستخدم مصادَق عليه | معاملات المسار/الاستعلام |
| POST | `/api/documents/:id/versions` | مطلوبة (Bearer) | `document:update` | JSON مُتحقَّق منه بمخطط Zod |
| GET | `/api/documents/:id/versions/:versionId` | مطلوبة (Bearer) | أي مستخدم مصادَق عليه | معاملات المسار/الاستعلام |
| GET | `/api/documents/:id/compare` | مطلوبة (Bearer) | أي مستخدم مصادَق عليه | معاملات المسار/الاستعلام |
| POST | `/api/documents/:id/comments` | مطلوبة (Bearer) | `comment:write` | JSON مُتحقَّق منه بمخطط Zod |
| PATCH | `/api/documents/:id/comments/:commentId` | مطلوبة (Bearer) | `comment:write` | — |
| DELETE | `/api/documents/:id/comments/:commentId` | مطلوبة (Bearer) | `comment:write` | معاملات المسار/الاستعلام |
| GET | `/api/documents/:id/assessment` | مطلوبة (Bearer) | أي مستخدم مصادَق عليه | معاملات المسار/الاستعلام |
| PUT | `/api/documents/:id/assessment` | مطلوبة (Bearer) | `assessment:write` | JSON مُتحقَّق منه بمخطط Zod |
| POST | `/api/documents/:id/links` | مطلوبة (Bearer) | `document:update` | JSON مُتحقَّق منه بمخطط Zod |
| DELETE | `/api/documents/:id/links/:linkId` | مطلوبة (Bearer) | `document:update` | معاملات المسار/الاستعلام |

#### الوحدة `evidence` — [`server/src/routes/evidence.js`](server/src/routes/evidence.js)

| الطريقة | المسار | المصادقة | الصلاحية المطلوبة | المدخلات |
| --- | --- | --- | --- | --- |
| GET | `/api/evidence` | مطلوبة (Bearer) | أي مستخدم مصادَق عليه | معاملات المسار/الاستعلام |
| GET | `/api/evidence/:id` | مطلوبة (Bearer) | أي مستخدم مصادَق عليه | معاملات المسار/الاستعلام |
| PATCH | `/api/evidence/:id` | مطلوبة (Bearer) | `evidence:write` | JSON مُتحقَّق منه بمخطط Zod |
| DELETE | `/api/evidence/:id` | مطلوبة (Bearer) | `evidence:write` | معاملات المسار/الاستعلام |
| POST | `/api/evidence/:id/files` | مطلوبة (Bearer) | `evidence:write` | ملف multipart/form-data |
| GET | `/api/evidence/:id/files/:fileId` | مطلوبة (Bearer) | أي مستخدم مصادَق عليه | معاملات المسار/الاستعلام |
| POST | `/api/evidence/:id/files/:fileId/verify` | مطلوبة (Bearer) | `evidence:verify` | — |
| DELETE | `/api/evidence/:id/files/:fileId` | مطلوبة (Bearer) | `evidence:write` | معاملات المسار/الاستعلام |

#### الوحدة `exports` — [`server/src/routes/exports.js`](server/src/routes/exports.js)

| الطريقة | المسار | المصادقة | الصلاحية المطلوبة | المدخلات |
| --- | --- | --- | --- | --- |
| GET | `/api/export/documents/:id.docx` | مطلوبة (Bearer) | `export:run` | معاملات المسار/الاستعلام |
| GET | `/api/export/documents/:id.pptx` | مطلوبة (Bearer) | `export:run` | معاملات المسار/الاستعلام |
| GET | `/api/export/documents/:id.pdf` | مطلوبة (Bearer) | `export:run` | معاملات المسار/الاستعلام |
| GET | `/api/export/mbss/:id.xlsx` | مطلوبة (Bearer) | `export:run` | معاملات المسار/الاستعلام |
| GET | `/api/export/controls.xlsx` | مطلوبة (Bearer) | `export:run` | معاملات المسار/الاستعلام |
| GET | `/api/export/raci/:id.xlsx` | مطلوبة (Bearer) | `export:run` | معاملات المسار/الاستعلام |
| GET | `/api/export/mappings.xlsx` | مطلوبة (Bearer) | `export:run` | معاملات المسار/الاستعلام |
| GET | `/api/export/gap/:id.xlsx` | مطلوبة (Bearer) | `export:run` | معاملات المسار/الاستعلام |
| GET | `/api/export/audit-report/:id.:format(docx\|pdf)` | مطلوبة (Bearer) | `export:run` | معاملات المسار/الاستعلام |
| GET | `/api/export/register.xlsx` | مطلوبة (Bearer) | `export:run` | معاملات المسار/الاستعلام |
| GET | `/api/export/soa.xlsx` | مطلوبة (Bearer) | `export:run` | معاملات المسار/الاستعلام |
| GET | `/api/export/risk-treatment.xlsx` | مطلوبة (Bearer) | `export:run` | معاملات المسار/الاستعلام |

#### الوحدة `findings` — [`server/src/routes/findings.js`](server/src/routes/findings.js)

| الطريقة | المسار | المصادقة | الصلاحية المطلوبة | المدخلات |
| --- | --- | --- | --- | --- |
| GET | `/api/findings` | مطلوبة (Bearer) | أي مستخدم مصادَق عليه | معاملات المسار/الاستعلام |
| POST | `/api/findings` | مطلوبة (Bearer) | `finding:write` | JSON مُتحقَّق منه بمخطط Zod |
| PATCH | `/api/findings/:id` | مطلوبة (Bearer) | `finding:write` | JSON مُتحقَّق منه بمخطط Zod |

#### الوحدة `frameworks` — [`server/src/routes/frameworks.js`](server/src/routes/frameworks.js)

| الطريقة | المسار | المصادقة | الصلاحية المطلوبة | المدخلات |
| --- | --- | --- | --- | --- |
| GET | `/api/frameworks` | مطلوبة (Bearer) | أي مستخدم مصادَق عليه | معاملات المسار/الاستعلام |
| POST | `/api/frameworks/editions` | مطلوبة (Bearer) | `settings:write` | JSON مُتحقَّق منه بمخطط Zod |
| PATCH | `/api/frameworks/:code/edition` | مطلوبة (Bearer) | `settings:write` | JSON مُتحقَّق منه بمخطط Zod |
| GET | `/api/frameworks/:code/requirements` | مطلوبة (Bearer) | أي مستخدم مصادَق عليه | معاملات المسار/الاستعلام |
| GET | `/api/frameworks/requirements/:id/trace` | مطلوبة (Bearer) | أي مستخدم مصادَق عليه | معاملات المسار/الاستعلام |
| GET | `/api/frameworks/crosswalks` | مطلوبة (Bearer) | أي مستخدم مصادَق عليه | معاملات المسار/الاستعلام |
| POST | `/api/frameworks/:code/catalogue` | مطلوبة (Bearer) | `settings:write` | — |
| POST | `/api/frameworks/crosswalks` | مطلوبة (Bearer) | `mapping:write` | JSON مُتحقَّق منه بمخطط Zod |
| DELETE | `/api/frameworks/crosswalks/:id` | مطلوبة (Bearer) | `mapping:write` | معاملات المسار/الاستعلام |
| POST | `/api/frameworks/mappings` | مطلوبة (Bearer) | `mapping:write` | JSON مُتحقَّق منه بمخطط Zod |
| DELETE | `/api/frameworks/mappings/:id` | مطلوبة (Bearer) | `mapping:write` | معاملات المسار/الاستعلام |
| POST | `/api/frameworks/requirements/:id/suggest` | مطلوبة (Bearer) | `ai:use` | — |
| GET | `/api/frameworks/coverage` | مطلوبة (Bearer) | أي مستخدم مصادَق عليه | معاملات المسار/الاستعلام |

#### الوحدة `gaps` — [`server/src/routes/gaps.js`](server/src/routes/gaps.js)

| الطريقة | المسار | المصادقة | الصلاحية المطلوبة | المدخلات |
| --- | --- | --- | --- | --- |
| GET | `/api/assessments` | مطلوبة (Bearer) | أي مستخدم مصادَق عليه | معاملات المسار/الاستعلام |
| GET | `/api/assessments/:id` | مطلوبة (Bearer) | أي مستخدم مصادَق عليه | معاملات المسار/الاستعلام |
| POST | `/api/assessments` | مطلوبة (Bearer) | `gap:write` | JSON مُتحقَّق منه بمخطط Zod |
| PATCH | `/api/assessments/:id` | مطلوبة (Bearer) | `gap:write` | JSON مُتحقَّق منه بمخطط Zod |
| DELETE | `/api/assessments/:id` | مطلوبة (Bearer) | `gap:write` | معاملات المسار/الاستعلام |
| POST | `/api/assessments/:id/items` | مطلوبة (Bearer) | `gap:write` | JSON مُتحقَّق منه بمخطط Zod |
| PATCH | `/api/assessments/:id/items/:itemId` | مطلوبة (Bearer) | `gap:write` | JSON مُتحقَّق منه بمخطط Zod |
| DELETE | `/api/assessments/:id/items/:itemId` | مطلوبة (Bearer) | `gap:write` | معاملات المسار/الاستعلام |

#### الوحدة `generator` — [`server/src/routes/generator.js`](server/src/routes/generator.js)

| الطريقة | المسار | المصادقة | الصلاحية المطلوبة | المدخلات |
| --- | --- | --- | --- | --- |
| GET | `/api/generator/options` | مطلوبة (Bearer) | أي مستخدم مصادَق عليه | معاملات المسار/الاستعلام |
| GET | `/api/generator/domains/:key` | مطلوبة (Bearer) | أي مستخدم مصادَق عليه | معاملات المسار/الاستعلام |
| POST | `/api/generator/preview` | مطلوبة (Bearer) | `generate:run` | JSON مُتحقَّق منه بمخطط Zod |
| POST | `/api/generator/generate` | مطلوبة (Bearer) | `generate:run` | JSON مُتحقَّق منه بمخطط Zod |
| GET | `/api/generator/packages` | مطلوبة (Bearer) | أي مستخدم مصادَق عليه | معاملات المسار/الاستعلام |

#### الوحدة `imports` — [`server/src/routes/imports.js`](server/src/routes/imports.js)

| الطريقة | المسار | المصادقة | الصلاحية المطلوبة | المدخلات |
| --- | --- | --- | --- | --- |
| GET | `/api/imports` | مطلوبة (Bearer) | أي مستخدم مصادَق عليه | معاملات المسار/الاستعلام |
| GET | `/api/imports/:id` | مطلوبة (Bearer) | أي مستخدم مصادَق عليه | معاملات المسار/الاستعلام |
| POST | `/api/imports` | مطلوبة (Bearer) | `import:write` | ملف multipart/form-data |
| POST | `/api/imports/:id/reanalyse` | مطلوبة (Bearer) | `import:write` | JSON مُتحقَّق منه بمخطط Zod |
| POST | `/api/imports/:id/promote` | مطلوبة (Bearer) | `document:create` | JSON مُتحقَّق منه بمخطط Zod |
| DELETE | `/api/imports/:id` | مطلوبة (Bearer) | `import:write` | معاملات المسار/الاستعلام |

#### الوحدة `management-reviews` — [`server/src/routes/management-reviews.js`](server/src/routes/management-reviews.js)

| الطريقة | المسار | المصادقة | الصلاحية المطلوبة | المدخلات |
| --- | --- | --- | --- | --- |
| GET | `/api/management-reviews` | مطلوبة (Bearer) | أي مستخدم مصادَق عليه | معاملات المسار/الاستعلام |
| GET | `/api/management-reviews/:id` | مطلوبة (Bearer) | أي مستخدم مصادَق عليه | معاملات المسار/الاستعلام |
| POST | `/api/management-reviews` | مطلوبة (Bearer) | `review:write` | JSON مُتحقَّق منه بمخطط Zod |
| PATCH | `/api/management-reviews/:id` | مطلوبة (Bearer) | `review:write` | JSON مُتحقَّق منه بمخطط Zod |
| POST | `/api/management-reviews/:id/decisions` | مطلوبة (Bearer) | `review:write` | JSON مُتحقَّق منه بمخطط Zod |
| POST | `/api/management-reviews/:id/close` | مطلوبة (Bearer) | `review:write` | — |
| GET | `/api/management-reviews/:id/minutes.:format(docx\|pdf)` | مطلوبة (Bearer) | `export:run` | معاملات المسار/الاستعلام |

#### الوحدة `mbss` — [`server/src/routes/mbss.js`](server/src/routes/mbss.js)

| الطريقة | المسار | المصادقة | الصلاحية المطلوبة | المدخلات |
| --- | --- | --- | --- | --- |
| GET | `/api/mbss` | مطلوبة (Bearer) | أي مستخدم مصادَق عليه | معاملات المسار/الاستعلام |
| POST | `/api/mbss/generate` | مطلوبة (Bearer) | `generate:run` | JSON مُتحقَّق منه بمخطط Zod |

#### الوحدة `notifications` — [`server/src/routes/notifications.js`](server/src/routes/notifications.js)

| الطريقة | المسار | المصادقة | الصلاحية المطلوبة | المدخلات |
| --- | --- | --- | --- | --- |
| GET | `/api/notifications` | مطلوبة (Bearer) | أي مستخدم مصادَق عليه | معاملات المسار/الاستعلام |
| GET | `/api/notifications/unread-count` | مطلوبة (Bearer) | أي مستخدم مصادَق عليه | معاملات المسار/الاستعلام |
| POST | `/api/notifications/:id/read` | مطلوبة (Bearer) | أي مستخدم مصادَق عليه | — |
| POST | `/api/notifications/read-all` | مطلوبة (Bearer) | أي مستخدم مصادَق عليه | — |
| DELETE | `/api/notifications/:id` | مطلوبة (Bearer) | أي مستخدم مصادَق عليه | معاملات المسار/الاستعلام |
| POST | `/api/notifications/sweep` | مطلوبة (Bearer) | `settings:write` | JSON مُتحقَّق منه بمخطط Zod |
| GET | `/api/notifications/my-work` | مطلوبة (Bearer) | أي مستخدم مصادَق عليه | معاملات المسار/الاستعلام |

#### الوحدة `raci` — [`server/src/routes/raci.js`](server/src/routes/raci.js)

| الطريقة | المسار | المصادقة | الصلاحية المطلوبة | المدخلات |
| --- | --- | --- | --- | --- |
| GET | `/api/raci` | مطلوبة (Bearer) | أي مستخدم مصادَق عليه | معاملات المسار/الاستعلام |
| GET | `/api/raci/:id` | مطلوبة (Bearer) | أي مستخدم مصادَق عليه | معاملات المسار/الاستعلام |
| POST | `/api/raci` | مطلوبة (Bearer) | `raci:write` | JSON مُتحقَّق منه بمخطط Zod |
| PATCH | `/api/raci/:id` | مطلوبة (Bearer) | `raci:write` | JSON مُتحقَّق منه بمخطط Zod |
| DELETE | `/api/raci/:id` | مطلوبة (Bearer) | `raci:write` | معاملات المسار/الاستعلام |
| POST | `/api/raci/:id/roles` | مطلوبة (Bearer) | `raci:write` | JSON مُتحقَّق منه بمخطط Zod |
| DELETE | `/api/raci/:id/roles/:colId` | مطلوبة (Bearer) | `raci:write` | معاملات المسار/الاستعلام |
| POST | `/api/raci/:id/activities` | مطلوبة (Bearer) | `raci:write` | JSON مُتحقَّق منه بمخطط Zod |
| PATCH | `/api/raci/:id/activities/:activityId` | مطلوبة (Bearer) | `raci:write` | JSON مُتحقَّق منه بمخطط Zod |
| DELETE | `/api/raci/:id/activities/:activityId` | مطلوبة (Bearer) | `raci:write` | معاملات المسار/الاستعلام |
| PUT | `/api/raci/:id/assign` | مطلوبة (Bearer) | `raci:write` | JSON مُتحقَّق منه بمخطط Zod |
| GET | `/api/raci/:id/validate` | مطلوبة (Bearer) | أي مستخدم مصادَق عليه | معاملات المسار/الاستعلام |

#### الوحدة `reports` — [`server/src/routes/reports.js`](server/src/routes/reports.js)

| الطريقة | المسار | المصادقة | الصلاحية المطلوبة | المدخلات |
| --- | --- | --- | --- | --- |
| GET | `/api/reports` | مطلوبة (Bearer) | أي مستخدم مصادَق عليه | معاملات المسار/الاستعلام |
| GET | `/api/reports/:key` | مطلوبة (Bearer) | أي مستخدم مصادَق عليه | معاملات المسار/الاستعلام |
| GET | `/api/reports/:key/export.xlsx` | مطلوبة (Bearer) | `export:run` | معاملات المسار/الاستعلام |
| GET | `/api/reports/:key/export.pdf` | مطلوبة (Bearer) | `export:run` | معاملات المسار/الاستعلام |

#### الوحدة `risks` — [`server/src/routes/risks.js`](server/src/routes/risks.js)

| الطريقة | المسار | المصادقة | الصلاحية المطلوبة | المدخلات |
| --- | --- | --- | --- | --- |
| GET | `/api/risks` | مطلوبة (Bearer) | `risk:read` | معاملات المسار/الاستعلام |
| GET | `/api/risks/:id` | مطلوبة (Bearer) | `risk:read` | معاملات المسار/الاستعلام |
| POST | `/api/risks` | مطلوبة (Bearer) | `risk:write` | JSON مُتحقَّق منه بمخطط Zod |
| PATCH | `/api/risks/:id` | مطلوبة (Bearer) | `risk:write` | JSON مُتحقَّق منه بمخطط Zod |
| DELETE | `/api/risks/:id` | مطلوبة (Bearer) | `risk:write` | معاملات المسار/الاستعلام |
| POST | `/api/risks/:id/review` | مطلوبة (Bearer) | `risk:write` | JSON مُتحقَّق منه بمخطط Zod |
| POST | `/api/risks/:id/accept` | مطلوبة (Bearer) | `risk:accept` | JSON مُتحقَّق منه بمخطط Zod |
| POST | `/api/risks/:id/withdraw-acceptance` | مطلوبة (Bearer) | `risk:accept` | — |
| POST | `/api/risks/:id/controls` | مطلوبة (Bearer) | `risk:write` | JSON مُتحقَّق منه بمخطط Zod |
| DELETE | `/api/risks/:id/controls/:linkId` | مطلوبة (Bearer) | `risk:write` | معاملات المسار/الاستعلام |

#### الوحدة `roles` — [`server/src/routes/roles.js`](server/src/routes/roles.js)

| الطريقة | المسار | المصادقة | الصلاحية المطلوبة | المدخلات |
| --- | --- | --- | --- | --- |
| GET | `/api/roles` | مطلوبة (Bearer) | أي مستخدم مصادَق عليه | معاملات المسار/الاستعلام |
| GET | `/api/roles/:id` | مطلوبة (Bearer) | أي مستخدم مصادَق عليه | معاملات المسار/الاستعلام |
| POST | `/api/roles/from-library` | مطلوبة (Bearer) | `role:write` | JSON مُتحقَّق منه بمخطط Zod |
| POST | `/api/roles` | مطلوبة (Bearer) | `role:write` | JSON مُتحقَّق منه بمخطط Zod |
| PATCH | `/api/roles/:id` | مطلوبة (Bearer) | `role:write` | JSON مُتحقَّق منه بمخطط Zod |
| DELETE | `/api/roles/:id` | مطلوبة (Bearer) | `role:write` | معاملات المسار/الاستعلام |
| POST | `/api/roles/:id/items` | مطلوبة (Bearer) | `role:write` | JSON مُتحقَّق منه بمخطط Zod |
| PUT | `/api/roles/:id/items/:itemId` | مطلوبة (Bearer) | `role:write` | JSON مُتحقَّق منه بمخطط Zod |
| DELETE | `/api/roles/:id/items/:itemId` | مطلوبة (Bearer) | `role:write` | معاملات المسار/الاستعلام |
| GET | `/api/roles/:id/coverage` | مطلوبة (Bearer) | أي مستخدم مصادَق عليه | معاملات المسار/الاستعلام |

#### الوحدة `search` — [`server/src/routes/search.js`](server/src/routes/search.js)

| الطريقة | المسار | المصادقة | الصلاحية المطلوبة | المدخلات |
| --- | --- | --- | --- | --- |
| GET | `/api/search` | مطلوبة (Bearer) | أي مستخدم مصادَق عليه | معاملات المسار/الاستعلام |

#### الوحدة `soa` — [`server/src/routes/soa.js`](server/src/routes/soa.js)

| الطريقة | المسار | المصادقة | الصلاحية المطلوبة | المدخلات |
| --- | --- | --- | --- | --- |
| GET | `/api/soa/:code` | مطلوبة (Bearer) | أي مستخدم مصادَق عليه | معاملات المسار/الاستعلام |
| PUT | `/api/soa/:code/decisions/:requirementId` | مطلوبة (Bearer) | `soa:write` | JSON مُتحقَّق منه بمخطط Zod |
| DELETE | `/api/soa/:code/decisions/:requirementId` | مطلوبة (Bearer) | `soa:write` | معاملات المسار/الاستعلام |

### 4. المصادقة والصلاحيات على مستوى الواجهة

- كل الوحدات عدا `auth` تستخدم `router.use(authenticate)` فتتطلب رمز Bearer صالحاً.
- الصلاحية الدقيقة تُفحص بـ`requirePermission('<permission>')` ضد مصفوفة `PERMISSIONS` (`middleware/auth.js`)، وتُسجَّل محاولات الرفض في سجل التدقيق.
- قيود إضافية داخل المسارات:
  - لا يعتمد المالك وثيقته (`routes/documents.js`، الانتقال إلى `approved`).
  - لا تُحذف وثيقة منشورة.
  - من رفع ملف دليل لا يتحقق منه؛ يُرفض الطلب بخطأ 403 ويُسجَّل (`routes/evidence.js`، مسار `/:id/files/:fileId/verify`).
- تحديد المعدل: 600 طلب في الدقيقة لكل عنوان على `/api` (`index.js`)، وحدّ منفصل لمحاولات الدخول ولرمز TOTP (`routes/auth.js` → `loginLimiter`، `mfaLimiter`).

### 5. التكاملات الخارجية

| التكامل | الحالة | الاتجاه | المصدر |
| --- | --- | --- | --- |
| Anthropic Messages API | [منفّذ] اختياري، معطّل ما لم يُضبط `ANTHROPIC_API_KEY` | صادر HTTPS إلى `ANTHROPIC_BASE_URL/v1/messages` | `services/ai.js` → `callClaude` |
| خدمات بريد/إشعارات خارجية | غير موجودة؛ الإشعارات داخلية في جدول `notifications` | — | `services/notify.js` |
| الدخول الموحّد (SSO/LDAP) | غير موجود [مقترح ضمن الخطوات القادمة] | — | — |
| قاعدة المعرفة n8n | مشروع منفصل غير مدمج | — | `knowledge-base/` |

---

## سادساً: البنية التحتية والنشر

### 1. بيئة الاستضافة

- الموثَّق: تشغيل محلي على جهاز واحد (`docs/LOCAL-SETUP.md`، `scripts/setup.mjs`).
- بيئة الإنتاج (خادم، نظام تشغيل، شبكة، موازن أحمال، TLS): **غير محدد – يتطلب التحقق**؛ لا يوجد في المستودع Dockerfile أو ملفات نشر للتطبيق.

### 2. خوادم التطبيق وقاعدة البيانات

- عملية Node واحدة على المنفذ `PORT` (افتراضي 4000) تخدم الواجهة البرمجية والواجهة معاً (`server/src/index.js`).
- قاعدة البيانات ملف SQLite على القرص نفسه، والملفات المرفوعة في `server/data/uploads` والأدلة في `server/data/evidence` (`server/src/config.js`).
- لا يوجد توسّع أفقي؛ SQLite والمهام الدورية داخل العملية يفترضان نسخة واحدة.

### 3. النشر والتحديث

| الخطوة | الأمر | المصدر |
| --- | --- | --- |
| الإعداد الأول (تثبيت، بناء، بذر عند الحاجة) | `npm run setup` | `scripts/setup.mjs` |
| التشغيل | `npm start` | `package.json` |
| التطوير | `npm run dev` (الخادم + Vite) | `package.json` |
| إعادة البناء من الصفر | `npm run reset` أو `npm run reset -- --empty` بلا بيانات تجريبية | `scripts/setup.mjs` |
| التحديث | `git pull` ثم `npm install` ثم `npm run build` ثم `npm start` | الممارسة الموثّقة في المشروع |

- الترحيل: أعمدة جديدة تُضاف تلقائياً عند البدء (`applyColumnMigrations`)، والوثائق المولّدة تُحدَّث تلقائياً (`refreshGeneratedDocuments`).
- التكامل المستمر (`.github/workflows/ci.yml`) عند كل دفع وطلب دمج يشغّل بالترتيب:
  1. `npm ci`
  2. فحص قاعدة المعرفة
  3. فحص الواجهة
  4. البذر
  5. تشغيل الخادم وانتظار `/api/health`
  6. `npm test`
  7. `npm run build`
- النشر المستمر (CD): غير موجود.

### 4. متغيرات البيئة (دون قيم سرية)

المرجع: `.env.example` و`server/src/config.js`.

| المتغير | الغرض | القيمة الافتراضية في الكود |
| --- | --- | --- |
| `NODE_ENV` | بيئة التشغيل؛ `production` يفرض `JWT_SECRET` ويفعّل `secure` للـCookie | `development` |
| `PORT` | منفذ الخادم | `4000` |
| `JWT_SECRET` | سر توقيع JWT (سري) | خارج الإنتاج: يولَّد ويُحفظ في `data/.jwt-secret` بصلاحية 0600 |
| `JWT_ACCESS_TTL` / `JWT_REFRESH_TTL` | صلاحية رمزي الوصول والتجديد | `2h` / `7d` |
| `SESSION_IDLE_MINUTES` | مهلة الخمول | `120` |
| `BCRYPT_ROUNDS` | جولات تجزئة كلمات المرور | `12` |
| `MAX_UPLOAD_BYTES` | أقصى حجم للرفع | 15MB |
| `TRUST_PROXY` | عدد الوسطاء الموثوقين (اختياري) | معطّل |
| `AUTGRC_DATA_DIR` / `AUTGRC_DB_FILE` | مسار البيانات وملف القاعدة | `server/data` / `autgrc.db` |
| `AI_PROVIDER` | `anthropic` أو `builtin` | حسب وجود المفتاح |
| `ANTHROPIC_API_KEY` | مفتاح Anthropic (سري) | فارغ |
| `ANTHROPIC_BASE_URL` | عنوان واجهة Anthropic | `https://api.anthropic.com` |
| `AI_MODEL` / `AI_MAX_TOKENS` / `AI_TIMEOUT_MS` / `AI_TEMPERATURE` | إعدادات النموذج | `claude-sonnet-5` / `8000` / `120000` / `0.2` |
| `SEED_PASSWORD` | كلمة مرور الحسابات التجريبية عند البذر (سري) | قيمة افتراضية ثابتة خارج الإنتاج؛ إلزامية في الإنتاج |
| `MFA_ENCRYPTION_KEY` | مفتاح تشفير أسرار التحقق الثنائي (سري، 64 حرفاً سداسياً) | خارج الإنتاج: يولَّد في `data/.mfa-key`؛ إلزامي في الإنتاج |
| `TLS_CERT_FILE` / `TLS_KEY_FILE` | شهادة HTTPS ومفتاحها (PEM) | فارغ (HTTP) |
| `BACKUP_INTERVAL_HOURS` / `BACKUP_RETENTION` | فترة النسخ الاحتياطي وعدد النسخ المحفوظة | `24` / `14` |

### 5. الخدمات الخارجية

- Anthropic API (اختياري) فقط. خلاف ذلك لا اعتماد على خدمات سحابية وقت التشغيل.
- وقت البناء: سجل npm لتنزيل الحزم، وGitHub Actions للتكامل المستمر.

---

## سابعاً: البنية الأمنية

### 1. المصادقة

- اسم مستخدم (بريد) وكلمة مرور.
- كلمات المرور تُجزَّأ بـbcrypt بـ12 جولة (`middleware/auth.js` → `hashPassword`).
- سياسة كلمة المرور: 12 حرفاً على الأقل، ورفض قائمة كلمات شائعة (`middleware/auth.js`، السطر الذي يتحقق من `plain.length < 12`).
- قفل الحساب 15 دقيقة بعد 5 محاولات فاشلة متتالية (`LOCK_THRESHOLD`، `LOCK_MINUTES` في `middleware/auth.js`).
- مقارنة bcrypt وهمية عند عدم وجود المستخدم للحد من كشف وجود الحسابات بالتوقيت (`routes/auth.js`).
- التحقق الثنائي TOTP (RFC 6238) مع رموز استرداد مجزّأة تُستهلك عند الاستخدام (`services/totp.js`)، ويمكن فرضه على أدوار محددة (`mfa_required_roles` في `org_profile`، `mfaRequiredRoles`).

### 2. إدارة الصلاحيات

مصفوفة صلاحيات مركزية تربط 33 صلاحية بالأدوار السبعة (`PERMISSIONS` في `middleware/auth.js`)، ويُرسل إلى الواجهة ما يملكه الدور لإخفاء ما لا يُسمح به، والتحقق الفعلي في الخادم دائماً.

### 3. إدارة المستخدمين والأدوار

مسارات `/api/admin/users` بصلاحية `user:manage` (للمسؤول فقط): إنشاء، تعديل، فك القفل، إعادة تعيين كلمة المرور (مع فرض تغييرها `must_change_password = 1`)، إعادة تعيين التحقق الثنائي (`routes/admin.js`).

### 4. التشفير أثناء النقل والتخزين

| الجانب | الحالة | المصدر |
| --- | --- | --- |
| النقل (TLS) | HTTPS مباشرة عند ضبط `TLS_CERT_FILE` و`TLS_KEY_FILE`، وإلا HTTP خلف وسيط عكسي (`TRUST_PROXY`)؛ تحذير عند البدء إن كان الإنتاج على HTTP دون وسيط. بيئة الإنتاج الفعلية **غير محدد – يتطلب التحقق** | `server/src/index.js`، `services/hardening.js` |
| Cookie التجديد | `secure` في الإنتاج وعند أي طلب عبر HTTPS | `routes/auth.js` (`cookieOptions(req)`) |
| كلمات المرور | bcrypt | `middleware/auth.js` |
| رموز التجديد ورموز الاسترداد | تجزئة SHA-256 | `middleware/auth.js`، `services/totp.js` |
| سر TOTP | مشفّر بـAES-256-GCM بمفتاح خارج قاعدة البيانات (`MFA_ENCRYPTION_KEY` أو ملف `data/.mfa-key` خارج الإنتاج)؛ تُشفَّر القيم القديمة تلقائياً عند البدء | `services/secret-box.js`، `routes/auth.js` |
| قاعدة البيانات والملفات | غير مشفّرة على مستوى التطبيق؛ تشفيرها مسؤولية القرص أو الحجم في بيئة الاستضافة (مثل FileVault أو BitLocker أو LUKS) | `config.js`، `db/index.js` |
| سلامة الملفات | بصمة SHA-256 لكل ملف مرفوع ودليل | `routes/imports.js`، `routes/evidence.js` |

### 5. حماية واجهات API

- Helmet مع سياسة CSP: `default-src 'self'`، `script-src 'self'`، `frame-ancestors 'none'`، `object-src 'none'`، وتسمح `style-src` بـ`'unsafe-inline'` (`index.js`).
- `x-powered-by` معطّل، و`referrerPolicy: same-origin`.
- تحديد المعدل العام وحدود الدخول وTOTP.
- `trust proxy` معطّل افتراضياً حتى لا يُتلاعب بعنوان IP في تحديد المعدل (`index.js`، `TRUST_PROXY`).
- CORS مفعّل خارج الإنتاج فقط ولأصل التطوير فقط.
- تحييد الصيغ في خلايا Excel المصدَّرة لمنع حقن الصيغ (`services/export-xlsx.js`، واختبار `server/test/security.test.js`).

### 6. التحقق من المدخلات

- مخططات Zod على مسارات الكتابة (`validate` في `middleware/errors.js`)، وحد حجم JSON 4MB.
- تنقية كل HTML يُحفظ في الأقسام بدالة داخلية تحذف العناصر الخطرة وتقيّد الوسوم والخصائص (`services/html.js` → `sanitiseHtml`).
- الرفع:
  - قائمة امتدادات وأنواع MIME مسموحة.
  - حد الحجم من `MAX_UPLOAD_BYTES`.
  - ملف واحد لكل طلب.
  - المصدر: `routes/imports.js` (`ALLOWED_EXT`، `ALLOWED_MIME`)، و`routes/evidence.js`.
- SQL مُعلَّم بالكامل عبر better-sqlite3.

### 7. إدارة الجلسات

راجع ثالثاً/5: رمز وصول قصير في الذاكرة، ورمز تجديد مدوَّر في Cookie `httpOnly` و`sameSite=strict`، ومهلة خمول، وإمكانية إلغاء الجلسات، وإلغاء كل الجلسات عند تغيير كلمة المرور (`revokeAllSessions`).

### 8. تسجيل الأحداث والمراقبة

- جدول `audit_log`: الوقت، المستخدم، الإجراء، الكيان، الملخص، التفاصيل، عنوان IP، النتيجة (ومنها المرفوضة) (`middleware/auth.js` → `audit`).
- سجل طلبات HTTP عبر morgan (`dev` أو `combined`) إلى المخرج القياسي.
- تشغيلات الذكاء الاصطناعي في جدول `ai_runs`.
- نقطة `/api/health` للمراقبة.
- مراقبة خارجية أو تنبيهات أو SIEM: **غير محدد – يتطلب التحقق**؛ لا يوجد تكامل في الكود.

### 9. الثغرات والفجوات الأمنية المحتملة

| # | الفجوة (الإصدار 1.0) | الحالة في الإصدار 1.1 | ما نُفّذ | الدليل |
| --- | --- | --- | --- | --- |
| 1 | سر TOTP مخزَّن دون تشفير | **عولجت** | تشفير AES-256-GCM بمفتاح خارج القاعدة، وتحويل القيم القديمة عند البدء، ورفض التحقق برسالة واضحة إن تعذّر فك التشفير | `services/secret-box.js`، `routes/auth.js`، `test/security-hardening.test.js` |
| 2 | كلمة مرور افتراضية للحسابات التجريبية دون إلزام بتغييرها | **عولجت للإنتاج** | في الإنتاج: البذر يرفض العمل دون `SEED_PASSWORD`، والحسابات تُنشأ ملزمة بتغيير كلمة المرور، وعند البدء يُلزَم أي حساب ما زال على كلمة المرور الافتراضية بتغييرها. خارج الإنتاج تبقى الحسابات التجريبية كما هي للتجربة | `db/seed.js`، `services/hardening.js` |
| 3 | لا TLS مدمج، وCookie التجديد غير `secure` خارج الإنتاج | **عولجت جزئياً** | HTTPS مباشر عبر `TLS_CERT_FILE`/`TLS_KEY_FILE`، وCookie `secure` عند أي طلب HTTPS، وتحذير عند تشغيل الإنتاج على HTTP دون وسيط. توفير الشهادة نفسها مسؤولية بيئة الاستضافة | `index.js`، `routes/auth.js`، `services/hardening.js` |
| 4 | القاعدة والملفات غير مشفّرة عند التخزين | **باقية — مسؤولية البنية التحتية** | لا يدعم better-sqlite3 تشفير الملف دون بناء خاص (SQLCipher). أخطر قيمة في القاعدة (سر TOTP) صارت مشفّرة، ويُوصى بتشفير القرص | — |
| 5 | لا نسخ احتياطي مجدول | **عولجت** | نسخة كل 24 ساعة افتراضياً (قاعدة بيانات متسقة بالنسخ الحي، والأدلة، والملفات المستوردة، وملف بيان)، مع الاحتفاظ بآخر 14، ونسخ يدوي للمسؤول | `services/backup.js`، `GET/POST /api/admin/backups` |
| 6 | سجل التدقيق بلا حماية من التعديل | **عولجت** | سلسلة تجزئة SHA-256 على كل قيد، وربط القيود القديمة عند البدء، ونقطة تحقق تكشف أول قيد معدَّل أو محذوف، ورأس السلسلة يُحفظ في بيان كل نسخة احتياطية | `services/audit-chain.js`، `GET /api/admin/audit/verify` |
| 7 | تنقية HTML بدالة داخلية | **عولجت** | وُجدت ثغرة فعلية: وسم بعلامة اقتباس غير متوازنة كان يمر دون تهريب. صار كل نص بين الوسوم المعروفة يُهرَّب، وأُضيفت اختبارات لحمولات XSS معروفة | `services/html.js`، `test/security-hardening.test.js` |
| 8 | CSP يسمح بـ`'unsafe-inline'` للأنماط | **مقبولة** | خصائص `style` في React تتطلبه، والسكربتات مقيدة بـ`'self'` | `index.js` |
| 9 | لا فحص اعتماديات في CI | **عولجت** | خطوة `npm audit --omit=dev --audit-level=high` تُفشل البناء عند أي ثغرة عالية. وعولجت الثغرات العالية القائمة: تحديث react-router-dom إلى 7 وzod إلى 4، وتحديث body-parser وqs وimage-size وuuid. تبقى ثغرة متوسطة واحدة في glob عبر exceljs في مسار لا يستدعيه النظام | `.github/workflows/ci.yml`، `package.json` (`overrides`) |
| 10 | لا فحص اختراق مستقل | **باقية — [مقترح]** | يتطلب جهة مستقلة | — |
| 11 | لا دخول موحّد | **باقية — [مقترح]** | تطوير وظيفي | — |

---

## ثامناً: تدفق البيانات

### 1. استقبال البيانات

- طلبات JSON من الواجهة إلى `/api/*` بعد المصادقة والتحقق.
- ملفات مرفوعة (استيراد وثائق، ملفات أدلة) عبر multer إلى `data/uploads` و`data/evidence`.
- قاعدة المعرفة من ملفات الكود عند البدء، وتُزامَن فهارس الأطر إلى جداول `frameworks` و`framework_requirements` (`syncCatalogue` في `db/seed.js`).
- استيراد نص إطار مرخّص يرفعه المسؤول (`POST /api/frameworks/:code/catalogue`).

### 2. المعالجة

مثال التوليد (`POST /api/generator/generate`):

1. تحقق Zod وصلاحية `generate:run`.
2. منع التكرار: إن وُجدت وثيقة غير متقاعدة من النوع نفسه للمجال نفسه يُرفض الطلب برمز 409 (`detail.code = 'duplicate'`) مع الوثيقة الأولى لكل نوع، ما لم يُرسل `allowDuplicate: true` بعد تأكيد المستخدم في الواجهة. وتُعيد المعاينة (`POST /api/generator/preview`) الحقل `existing` لتنبيه المستخدم قبل التوليد (`server/src/services/duplicates.js`).
3. حفظ المسميات إن أُرسلت وكان للمستخدم `settings:write`.
4. `generatePackage`: نموذج المجال المترجم، ومجموعة القيم، وتطبيق المسميات، وبناء الوثائق، وتطبيق نطاق الانطباق والنصوص الرسمية. في النسخة العربية لا يُقتبس النص الإنجليزي لضابط لم يُستورد نصه العربي الرسمي؛ يُذكر رقمه مع إحالة إلى النسخة الإنجليزية ومصدر الجهة المُصدِرة، دون ترجمة النص الرسمي (`server/src/services/doc-builders.js`، `server/src/services/regulatory-text.js`).
5. توليد النسخة باللغة الأخرى وربطها (`translation_of`).
6. حفظ في معاملة واحدة.
7. الفهرسة.
8. التدقيق.

### 3. التخزين

- الوثائق وأقسامها وإصداراتها في SQLite.
- `generation_meta` (JSON) يحفظ مدخلات التوليد وبصمة المحتوى لإعادة البناء.
- الملفات على القرص مع مسارها وبصمتها في الجداول.

### 4. الانتقال بين المكونات

- الواجهة ← المسارات ← الخدمات ← قاعدة البيانات، والعكس في القراءة مع الترجمة عند القراءة لقارئ العربية (`services/localise.js`).
- التصدير: قراءة الوثيقة وأقسامها، ثم بناء ملف Word/PDF في الذاكرة وإرساله، دون تخزين الملف المصدَّر.
- عند تفعيل الذكاء الاصطناعي: نص القسم فقط يُرسل إلى Anthropic، والنتيجة تعود اقتراحاً أو ترجمة وتُسجَّل في `ai_runs`.

### 5. رسم تدفق البيانات

```mermaid
flowchart LR
  U["المستخدم"] -->|"نموذج التوليد"| FE["React"]
  FE -->|"POST /api/generator/generate"| AUTHZ{"authenticate +<br/>requirePermission"}
  AUTHZ -->|"مرفوض"| AUD["audit_log<br/>(outcome=denied)"]
  AUTHZ -->|"مسموح"| GEN["generatePackage<br/>services/generator.js"]
  KB["قاعدة المعرفة<br/>knowledge/"] --> GEN
  ORG["org_profile<br/>(الأطر، التصنيف، المسميات)"] --> GEN
  GEN --> BLD["doc-builders.js<br/>+ titles + applicability"]
  BLD --> TX[("معاملة SQLite:<br/>documents · sections<br/>versions · controls<br/>evidence · raci")]
  TX --> IDX[("search_index FTS5")]
  TX --> AUD2["audit_log"]
  TX -->|"قراءة"| REV["review.js<br/>ملاحظات"]
  TX -->|"قراءة"| EXP["export-docx/pdf<br/>ملف للمستخدم"]
  BLD -.->|"اختياري"| AI["Anthropic API"]
```

---

## تاسعاً: المكتبات والاعتماديات

الإصدار المطلوب من `package.json`، والمثبَّت من `node_modules` وقت إعداد الوثيقة، والترخيص من حقل `license` لكل حزمة.

| الحزمة | المطلوب | المثبَّت | الترخيص | الغرض | خدمة خارجية |
| --- | --- | --- | --- | --- | --- |
| express | ^4.21.2 | 4.22.3 | MIT | إطار الخادم | لا |
| better-sqlite3 | ^11.7.0 | 11.10.0 | MIT | قاعدة SQLite متزامنة | لا |
| jsonwebtoken | ^9.0.2 | 9.0.3 | MIT | رموز JWT | لا |
| bcryptjs | ^2.4.3 | 2.4.3 | MIT | تجزئة كلمات المرور | لا |
| helmet | ^8.0.0 | 8.3.0 | MIT | ترويسات أمان HTTP | لا |
| express-rate-limit | ^7.5.0 | 7.5.1 | MIT | تحديد المعدل | لا |
| cookie-parser | ^1.4.7 | 1.4.7 | MIT | قراءة Cookie التجديد | لا |
| cors | ^2.8.5 | 2.8.6 | MIT | CORS للتطوير | لا |
| compression | ^1.7.5 | 1.8.2 | MIT | ضغط الاستجابات | لا |
| morgan | ^1.10.0 | 1.12.1 | MIT | سجل الطلبات | لا |
| zod | ^4.6.7 | 4.6.7 | MIT | التحقق من المدخلات | لا |
| multer | ^1.4.5-lts.1 | 1.4.5-lts.2 | MIT | رفع الملفات | لا |
| nanoid | ^5.0.9 | 5.1.16 | MIT | المعرّفات | لا |
| dotenv | ^16.4.7 | 16.6.1 | BSD-2-Clause | تحميل `.env` | لا |
| docx | ^9.0.3 | 9.7.1 | MIT | تصدير Word | لا |
| pdfkit | ^0.15.1 | 0.15.2 | MIT | تصدير PDF | لا |
| exceljs | ^4.4.0 | 4.4.0 | MIT | تصدير Excel | لا |
| pptxgenjs | ^3.12.0 | 3.12.0 | MIT | تصدير PowerPoint (مخطط العملية) | لا |
| mammoth | ^1.8.0 | 1.12.3 | BSD-2-Clause | قراءة Word المستورد | لا |
| pdfjs-dist | ^4.10.38 | 4.10.38 | Apache-2.0 | قراءة PDF المستورد | لا |
| qrcode | ^1.5.4 | 1.5.4 | MIT | رمز QR لتسجيل TOTP | لا |
| react / react-dom | ^18.3.1 | 18.3.1 | MIT | الواجهة | لا |
| react-router-dom | ^7.18.7 | 7.18.7 | MIT | التنقل | لا |
| recharts | ^2.15.0 | 2.15.4 | MIT | الرسوم البيانية | لا |
| vite (تطوير) | ^6.0.5 | 6.4.5 | MIT | البناء وخادم التطوير | لا |
| @vitejs/plugin-react (تطوير) | ^4.3.4 | 4.7.0 | MIT | دعم React في Vite | لا |
| jszip (تطوير، اختبارات) | ^3.10.2 | 3.10.2 | MIT OR GPL-3.0-or-later | فحص ملفات Office في الاختبارات | لا |
| concurrently (تطوير) | ^9.1.0 | 9.2.5 | MIT | تشغيل الخادم والواجهة معاً | لا |

- إصدارات مفروضة بـ`overrides` في `package.json` لمعالجة ثغرات في اعتماديات غير مباشرة: `image-size` ^2.0.4 (تذكره pptxgenjs ولا تستدعيه) و`uuid` ^11.1.1 (عبر exceljs).
- الخدمة الخارجية الوحيدة وقت التشغيل: Anthropic API عبر `fetch` المدمج في Node، دون حزمة SDK (`services/ai.js`).
- jszip مستخدمة في الاختبارات فقط، وترخيصها مزدوج يسمح باختيار MIT.

---

## عاشراً: الملاحظات والتوصيات

### القيود التقنية الحالية

- عملية واحدة وSQLite: لا توسّع أفقي ولا توافر عالٍ، والمهام الدورية داخل العملية (`services/notify.js`).
- النسخ الاحتياطي مجدول داخل العملية على القرص نفسه؛ لا توجد استعادة آلية من الواجهة، وتتم الاستعادة بإيقاف المنصة واستبدال مجلد البيانات بنسخة.
- لا نشر مستمر ولا ملفات حاويات للتطبيق.
- الذكاء الاصطناعي الاختياري يعتمد على اتصال خارجي، وبدونه لا ترجمة آلية للنصوص التي يكتبها المستخدم (`services/bilingual.js`، `services/ai.js` → `translateHtml`).
- النص العربي لضوابط ECC وDCC منسوخ يدوياً من صور النشرة، ويحتاج مطابقة بشرية (رأس `knowledge/catalogue/ecc-2024.js`).

### نقاط الضعف في التصميم

- **ملفات كبيرة متعددة المسؤوليات**: `services/review.js` (1,291 سطراً)، و`services/doc-builders.js` (1,118 سطراً)، و`routes/documents.js` (820 سطراً)، و`services/generator.js` (635 سطراً). يُقترح تقسيمها.
- **المنطق في المسارات**: منطق الأعمال موزّع بين المسارات والخدمات دون طبقة مستودع بيانات، وهذا يصعّب الاختبار المعزول.
- **قاعدة المعرفة ككود**: أي تعديل على المحتوى التنظيمي يتطلب تعديل الكود ونشراً جديداً، ولا توجد واجهة لتحرير قاعدة المعرفة.
- **الترجمة عند القراءة بخريطة عبارات**: (`services/localise.js`) تعتمد على تطابق النص حرفياً، وأي نص إنجليزي معدَّل لا يُترجم.

### المكونات غير الموثقة أو الموثقة جزئياً

- مخططات استجابات الواجهة البرمجية لكل مسار؛ `docs/API.md` جزئي.
- المشروع الجانبي `knowledge-base/` (n8n) غير مرتبط بالتطبيق، وعلاقته بالمشروع غير موثقة: **غير محدد – يتطلب التحقق**.
- مجلد `review/` مستثنى في `.gitignore`، والتعليق فيه يصفه بأنه وثائق مُصدَّرة للمراجعة يُعاد توليدها من المنصة عند الطلب.
- إجراءات التشغيل في الإنتاج والمراقبة والاستجابة للحوادث للمنصة نفسها: غير موجودة.

### التوصيات

| الأولوية | التوصية | النوع |
| --- | --- | --- |
| 1 | تشفير `mfa_secret` وفرض تغيير كلمة مرور الحسابات التجريبية في الإنتاج | أمان — **[منفّذ في 1.1]** |
| 2 | التشغيل عبر HTTPS (مدعوم مباشرة أو خلف وسيط) مع `NODE_ENV=production` و`JWT_SECRET` و`MFA_ENCRYPTION_KEY` قويين | بنية تحتية — الدعم **[منفّذ في 1.1]**، والنشر [مقترح] |
| 3 | نسخ احتياطي يومي، ونقل النسخ إلى وسيط آخر، واختبار استعادة دوري | توافر — النسخ **[منفّذ في 1.1]**، والنقل والاختبار [مقترح] |
| 4 | فحص الاعتماديات في CI، وفحص اختراق قبل الإنتاج | أمان — الفحص **[منفّذ في 1.1]**، والاختراق [مقترح] |
| 5 | حماية سجل التدقيق من التعديل | تدقيق — **[منفّذ في 1.1]** بسلسلة تجزئة |
| 6 | توثيق مخططات الاستجابات (OpenAPI) وتوليدها من مخططات Zod | توثيق — [مقترح] |
| 7 | تقسيم الملفات الكبيرة وفصل طبقة الوصول للبيانات | جودة كود — [مقترح] |
| 8 | دخول موحّد (OIDC/SAML) وأدوار إضافية (مالك خطر، مالك ضابط، تنفيذي) | وظيفي — [مقترح] (`docs/PLATFORM-ROADMAP.md`) |
| 9 | سجلات الأصول والمورّدين واستمرارية الأعمال وخطة التدقيق | وظيفي — [مقترح] (`docs/PLATFORM-ROADMAP.md`) |

</div>
