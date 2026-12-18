# درع التوكنات Apex (`ats`)

> تحكّم ذكي في التوكنات والسياق لتطبيقات الديسكتوب، وكلاء الـ IDE، وأدوات سطر الأوامر — بدون أي مكتبات خارجية: خادم MCP مدمج، قراءة دقيقة بنداء واحد، ضغط مخرجات الأوامر، استراتيجية متعددة النماذج، ونموذج تكلفة صادق.

[![npm version](https://img.shields.io/npm/v/apex-token-shield.svg)](https://www.npmjs.com/package/apex-token-shield)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](./LICENSE)
[![Dependencies: 0](https://img.shields.io/badge/dependencies-0-brightgreen.svg)](./package.json)
[![Node.js: >=18](https://img.shields.io/badge/node-%3E%3D18.0.0-success.svg)](./package.json)

**اللغات:** [English](./README.md) | **العربية**

![Apex Token Shield Demo](./assets/demo.svg)

---

## لماذا Apex Token Shield؟

مخرجات الأدوات الطويلة ممكن تتبعت للنموذج في رسائل لاحقة. الأداة بتقدّر حجم النص، والتكلفة الفعلية بتعتمد على تسعير المزوّد والتخزين المؤقت والسياق اللي التطبيق بيبعته.

جرّب من مجلد المشروع باستخدام Node.js 20 أو 22. أول أمر بيعرض مقتطف مرقّم، والاختبار الأخير بيقارن حجم المخرجات وبيقدّر تكلفة الجلسة بشكل منفصل.

```sh
node bin/ats.mjs ctx src/tokens.mjs 1:5
npm test
npm run benchmark
```

1. **تطبيقات الديسكتوب والدردشة (بدون Terminal):** خادم **MCP مدمج بدون اعتماديات (`ats mcp`)** لتطبيقات Claude Desktop و Cursor و Windsurf و Antigravity — بالإضافة إلى حزمة تعليمات مختصرة (<120 توكن) في `templates/desktop-custom-instructions.md` لتطبيقات ChatGPT و Claude Web/Projects و Gemini App/Gems.
2. **وكلاء الـ IDE والأدوات الأصلية:** نواة دائمة تحت 70 توكن + مهارة `SKILL.md` توجه الوكيل لاستخدام القراءة المحددة بنداء واحد (نطاق أسطر أصلي أو MCP `ats_ctx` أو CLI `ats ctx`)، ودمج النداءات المتوازية، والحفاظ على Prompt Cache.
3. **وكلاء سطر الأوامر (CLI):** أوامر محلية بلا إنترنت (`ats ctx`, `ats run`, `ats filter`, `ats diff`, `ats search`, `ats map`, `ats vault`) + Hook اختياري (`--with-hooks`) لـ Claude Code.
4. **استغلال قوة كل نموذج (Multi-Model Playbook):** قواعد مصممة لطريقة تسعير وقوة كل عائلة نماذج: **Claude** (المخرجات أغلى 5× + Prompt Caching بنسبة 90% + تفويض البحث لـ Haiku)، **Gemini** (تفويض المسح لـ Flash/Flash-Lite وتجنب تجاوز 200k بلا داعي)، و**OpenAI / Codex** (حماية Reasoning Tokens والوقف عند الفشل الثاني).
5. **أرقام صادقة بدون مبالغة:** يفصل بين تقليل مخرجات الأداة المقيس وبين التوفير المحسوب على مستوى الجلسة كاملة.

```bash
ats ctx src/billing.ts settleInvoice,refund   # نداء واحد: دالة أو أكثر + فهرس (كود، JSON، YAML، SQL، CSS، Vue)
ats run "npm test"                            # مخرجات مضغوطة، والسجل الكامل محفوظ في الخزنة
ats diff                                      # فروقات بدون ضجيج ملفات القفل والملفات المولّدة
npm test 2>&1 | ats filter                    # بدون hooks: يعمل في أي شل عبر الأنبوب
ats handoff --note "إنهاء إصلاح المصادقة"     # ملخص <=250 توكن لفتح شات جديد نظيف بدون فقدان السياق
ats mcp                                       # خادم MCP (8 أدوات أصلية) لتطبيقات الديسكتوب بدون Terminal
ats doctor                                    # فحص PATH وميزانية النواة ومزامنة المهارة والاستخدام
ats cost src/big.ts handler                   # مقارنة التكلفة الحقيقية لهذا الملف مع الدرع وبدونه
```

---

## يعمل في كل مكان (تطبيقات الديسكتوب، الـ IDE، و CLI)

| البيئة / الأداة | طريقة التكامل | يحتاج Terminal؟ |
|---|---|---|
| **Claude Desktop** | خادم MCP مدمج (`--with-mcp`) + تعليمات الديسكتوب | لا |
| **ChatGPT و Gemini App/Gems** | حزمة التعليمات المختصرة (`templates/desktop-custom-instructions.md`) | لا |
| **Antigravity / Gemini** | قاعدة عامة + مهارة `using-token-shield` + خيار MCP (`--with-mcp`) | اختياري |
| **Cursor / Windsurf / Cline** | قواعد المشروع + خيار MCP (`--with-mcp`) | اختياري |
| **Claude Code** | بلوك `CLAUDE.md` + المهارة + Hook اختياري (`--with-hooks`) | نعم |
| **Codex CLI / OpenCode / Copilot** | `AGENTS.md` / `copilot-instructions.md` + المهارة | نعم |

---

## الأرقام الحقيقية (مقيسة مقابل محسوبة)

أمر `npm run benchmark` يعرض مخرجات الأداة المقيسة وتكلفة الجلسة المحسوبة بشكل منفصل تمامًا.

### خمس مهام حقيقية على هذا المستودع — مخرجات مقيسة

| المهمة | بدون الدرع | مع `ats` | التوفير |
|---|---:|---:|---:|
| تعديل دالة واحدة في ملف 600 سطر | 5,500 | 1,100 | 79.1% |
| فهم ملف 500 سطر قبل تعديله | 6,600 | 236 | 96.4% |
| إيجاد دالة مساعدة في `src/` | 22,400 | 443 | 98.0% |
| مراجعة فروقات كوميت حقيقي | ~37,000 | ~17,000 | 54% |
| تشغيل ملف اختبار واحد وقراءة النتيجة | 235 | 155 | 34.0% |
| **الإجمالي** | **~72,000** | **~19,000** | **74%** |

المهام الخمس نفسها محسوبة كما تحاسب حلقة الوكيل (سياق 14,000 وستة أدوار متبقية): **~1.1M ← ~692K (توفير ~35% من الفاتورة الفعلية للجلسة)**.

### تكلفة الجلسة المحسوبة بنموذج (`src/cost.mjs`)

| السيناريو | بدون الدرع | نداءان (`outline`+`slice`) | نداء واحد (`ats ctx`) |
|---|---:|---:|---:|
| قراءة دالة في ملف 375 سطرًا | 140.7K | 131.7K (6.5%) | **113.3K (19.5%)** |
| مخرجات اختبار فاشل (306 سطرًا) | 142.9K | — | **112.6K (21.2%)** |
| فروقات مع `package-lock.json` | 264.0K | — | **112.8K (57.3%)** |
| بداية باردة (13 ملفًا) | 973.9K | — | **115.6K (88.1%)** |

معايرة مقدّر التوكنات أمام `o200k_base`: متوسط انحياز **+0.3%** فقط.

---

## التثبيت

```bash
npx -y apex-token-shield
```

*(أو مباشرة من GitHub: `npx -y github:Mahm0ud-Wageeh/apex-token-shield`)*

المُثبّت لا يثبّت أبدًا دون سؤالك، ويعرض عليك 3 نطاقات واضحة:
1. **كل الأدوات على الجهاز** — `--all`
2. **أداة واحدة فقط** — `--agent <antigravity|claude|codex|copilot|opencode|universal>`
3. **مجلد مشروع واحد فقط بدون أي تغيير عام** — `--project "./app"`

ويمكنك تفعيل خادم MCP لتطبيقات الديسكتوب والـ Hook الذكي في نفس الأمر:

```bash
# تثبيت عام + تسجيل خادم MCP في تطبيقات الديسكتوب المكتشفة (Claude Desktop, Cursor, Windsurf, Antigravity)
npx -y apex-token-shield --all --with-mcp

# بالإضافة إلى تفعيل PreToolUse Hook في Claude Code لاعتراض الأوامر المزعجة وملفات القفل
npx -y apex-token-shield --all --with-mcp --with-hooks
```

ثم افحص التثبيت:

```bash
ats doctor
```

التثبيت غير مدمّر بالكامل (علامات محددة + نسخ احتياطية بالتاريخ + يحفظ `@RTK.md` وكل خوادم MCP والـ hooks الأخرى)، و `--uninstall` يزيل ملفات الدرع فقط بأمان كامل.

---

## مرجع الأوامر وأدوات MCP

| أمر CLI | أداة MCP | الغرض |
|---|---|---|
| `ats ctx <file> [sym1,sym2\|s:e]` | `ats_ctx` | نداء واحد: بلوك أو أكثر + فهرس (كود، JSON، YAML، SQL، CSS، Vue/HTML) |
| `ats search <pattern> [dir]` | `ats_search` | بحث موسوم بالدوال مع تخطي ملفات القفل والبناء |
| `ats diff [git-args...]` | `ats_diff` | فروقات مضغوطة بدون ملفات القفل |
| `ats map [dir]` | `ats_map` | خريطة معمارية للمستودع في <=60 سطرًا |
| `ats run "<cmd>"` / `\| ats filter` | `ats_filter` | ضغط السجلات المزعجة وحفظ السجل الكامل في الخزنة |
| `ats vault <info\|grep\|tail\|head>` | `ats_vault` | البحث في سجل آخر أمر/فلتر دون إعادة تشغيله |
| `ats handoff [dir] [--note "..."]` | `ats_handoff` | ملخص تسليم جلسة مضغوط (~200 توكن) لفتح شات جديد نظيف |
| `ats cost <file> [symbol]` | `ats_cost` | حساب التكلفة الفعلية لملف مع الدرع وبدونه |
| `ats mcp` | — | تشغيل خادم MCP عبر stdio (8 أدوات) لتطبيقات الديسكتوب |
| `ats audit [dir]` | — | فحص ضريبة القواعد الدائمة و `@file` وخوادم MCP |
| `ats doctor` | — | فحص PATH والميزانية ومزامنة المهارات والاستخدام |
| `ats gain [--reset\|--json]` | — | تقرير التوفير المقيس والمحسوب |
| `ats compress-rule <file> [--write]` | — | ضغط ملفات قواعد Markdown مع نسخة احتياطية |

---

## التحقق

```bash
npm test
npm run benchmark
npm run benchmark:api   # اختياري: قياس حقيقي من Anthropic أو Gemini أو OpenAI
ats doctor
node install.mjs --status
```

## الترخيص

MIT © [محمود وجيه](https://github.com/Mahm0ud-Wageeh)
