# Apex Token Shield

[English](./README.md) · [جرّب الأداة](#جرّب-الأداة) · [التثبيت](#التثبيت) · [القياس](#القياس) · [حل المشاكل](#حل-المشاكل)

**خلّي الـ agent يقرأ السطور اللي محتاجها.** اجمع دوال من ملفات مختلفة في طلب واحد بميزانية محددة، لاقي سبب فشل الاختبارات وسط الـ logs، وانقل اللي اتعمل لمحادثة جديدة.

[![npm](https://img.shields.io/npm/v/apex-token-shield.svg)](https://www.npmjs.com/package/apex-token-shield)
[![CI](https://github.com/Mahm0ud-Wageeh/apex-token-shield/actions/workflows/ci.yml/badge.svg)](https://github.com/Mahm0ud-Wageeh/apex-token-shield/actions/workflows/ci.yml)
[![Node.js 18+](https://img.shields.io/badge/Node.js-18%2B-317048)](./package.json)
[![MIT](https://img.shields.io/badge/license-MIT-blue)](./LICENSE)

CLI محلي · 9 أدوات MCP · [Skill للـ agents](./skills/using-token-shield/SKILL.md) · بدون أي dependencies وقت التشغيل

## جرّب الأداة

من مشروع Node.js جرّب الأمر ده من غير تعديل أي إعدادات للـagent.

```sh
npx --yes --package=apex-token-shield ats pack "package.json#1:3" "package.json#~scripts" --budget 300
```

علامة `~` بتدور على نص حرفي بنفس حالة الحروف وبتعرض لحد سطرين قبله وبعده. لو ظهر في أكتر من سطر، حدّد نص أطول أو أرقام السطور. لو النطاق موجود بالكامل في نتيجة سابقة، هتشوف إشارة ليها بدل تكراره.

من المجلد الرئيسي للريبو، شغّل الأمر ده باستخدام Node.js 18 أو أحدث. مش محتاج تثبيت أو API key.

```sh
node bin/ats.mjs pack "src/tokens.mjs#estimateTokens" "src/cost.mjs#compareStrategies" --budget 500
```

هتشوف الدالتين بأرقام السطور في طلب واحد. في [تجربتنا](#القياس) حجم النتيجة كان **444 توكن تقديري**. جرّب تقلّل الميزانية لـ `--budget 128` وهتشوف إيه اللي ما دخلش فيها.

```text
#1 over budget L62-91
#2 over budget L53-66
```

كل رقم بيرجع لترتيب الطلب. لو محتاج الجزء اللي بيحسب الفرق بس، حدّد `"src/cost.mjs#59:65"` أو زوّد الميزانية. الأداة بتوضح إن الجزء اتشال بدل ما تعرض دالة ناقصة كأنها كاملة.

![مقارنة قراءة ملفين كاملين بقراءة الدالتين المطلوبتين بس](./assets/demo.svg)

## التثبيت

**اختار نطاق واحد.** أول أمر بيعرض التغييرات المتوقعة قبل التنفيذ. أوامر `npx` بتستخدم النسخة المنشورة على npm. عشان تستخدم الكود الموجود في الريبو، استبدل `npx -y apex-token-shield` بـ `node install.mjs`. لو نسختك قديمة، اتأكد إن `pack` موجود في `ats help`.

```sh
npx -y apex-token-shield --agent codex --dry-run
npx -y apex-token-shield --agent codex
ats doctor
```

| هتستخدمها فين؟ | اختيار التثبيت | اللي بيتغيّر |
|---|---|---|
| مشروع واحد | `--project .` | نسخة محلية من الأداة والـ skill وقواعد المشروع وخريطة الملفات |
| أداة أو أكتر | `--agent codex,claude` | قواعد أو skills للأدوات المحددة وCLI مشترك |
| كل الأدوات المكتشفة | `--all` | التكاملات المتاحة والـ skill العامة |
| شات من غير أدوات | [انسخ التعليمات](./templates/desktop-custom-instructions.md) | النص اللي بتضيفه بنفسك بس |

الأسماء المتاحة هي `codex` و`claude` و`antigravity` و`opencode` و`universal` و`copilot`. اختيار Copilot بيضيف قواعد بس. لو ثبّت جوه مشروع، شغّل `node .agents/apex-token-shield/bin/ats.mjs help` من مجلد المشروع الرئيسي.

مع `--agent`، اختيارات `--with-mcp` و`--with-hooks` بتقتصر على الأدوات اللي حددتها. استخدم `--all` لو عايز كل التطبيقات المدعومة المكتشفة. تثبيت المشروع بيتخطى الخيارين. راجع المسارات اللي جنبها **Skipped**، خصوصًا لو ملف الإعدادات فيه مشكلة أو فيه سيرفر بنفس الاسم.

الـ hooks اختيارية. Claude Code يقدر يختصر أوامر بسيطة مع الاحتفاظ بفحص الصلاحيات، وCodex بيستقبل تذكيرات. لإزالة التكامل من مشروع استخدم `npx -y apex-token-shield --uninstall --project .`. للإزالة العامة استخدم `--uninstall` لوحده. النسخ الاحتياطية وبيانات التشغيل وملفات الـSkill المعدلة ممكن تفضل على الجهاز.

## استخدام الـ skill

بعد التثبيت، جرّب تطلب من الـ agent طلب زي ده.

> [eco] حدّد الـ assertion اللي فشل، ورّيني أصغر جزء من الكود يفسّر السبب، وقولّي إيه اللي اتأكدت منه.

وسم `[eco]` بيستهدف رد في أربع سطور. وسم `[max]` بيوسّع التحقق ويشمل الحالات الطرفية. لو مفيش CLI أو MCP، الـ skill تقدر تستخدم قراءة السطور المتاحة في المحرّر.

| المهمة | CLI | MCP |
|---|---|---|
| قراءة دالة أو سطور | `ats ctx src/tokens.mjs "estimateTokens,92:95" --pad 0` | `ats_ctx` |
| جمع أجزاء من ملفات | `ats pack "a.ts#fn" "b.ts#8:14" --budget 800` | `ats_pack` |
| البحث عن استخدام دالة | `ats search "recordSavings" src --max 8` | `ats_search` |
| مراجعة التعديلات المضافة للـ staging | `ats diff --staged` | `ats_diff` |
| عرض خريطة المشروع من غير حفظ | `ats map --stdout` | `ats_map` |
| تلخيص سجل موجود | `npm test 2>&1 \| ats filter` | `ats_filter` |
| مراجعة آخر سجل محفوظ | `ats vault info` | `ats_vault` |
| تجهيز ملخص لمحادثة جديدة | `ats handoff --note "Verify the parser fix"` | `ats_handoff` |
| تقدير تكلفة قراءة | `ats cost src/tokens.mjs estimateTokens` | `ats_cost` |

أمر `pack` بياخد من 1 لـ 12 جزء بالترتيب اللي تحدّده. اكتب اسم الدالة بدقة أو نطاق سطور شامل البداية والنهاية. الميزانية الافتراضية 1,200 توكن تقديري، والمسموح من 128 لـ 32,000. لو جزء كبير ما دخلش، الأداة بتجرّب الأجزاء الأصغر بعده. اكتشاف الدوال تقريبي، فاستخدم أرقام السطور لو الاسم متكرر.

البحث بيفحص لحد 250 ملف مؤهّل. أمر `diff` بيختصر التعديلات الكبيرة وبيخفي تفاصيل ملفات القفل والملفات المولّدة. راجع الأجزاء المهمة اللي اتشالت، واستخدم `git status --short` عشان تشوف الملفات الجديدة.

### تشخيص اختبار فشل

```sh
ats run "npm test" --max-lines 25
ats vault info
ats vault grep "AssertionError" 5
```

أمر `run` بيشغّل الاختبارات في وضع CI وبيرجّع نفس exit code. راجع رسالة الحفظ ووقت التنفيذ واسم الأمر قبل ما تعتمد على آخر سجل. تمرير الخرج لـ `ats filter` عن طريق pipe ممكن يخفي كود الخروج الأصلي.

للسجلات الطويلة جرّب `ats run "npm test" --private --budget 400`. مع MCP مرّر `{"text":"FAIL checkout","budget":400,"private":true}` لأداة `ats_filter`. الحد الافتراضي 1,600 توكن تقديري شامل التنبيهات، والمسموح من 128 إلى 32,000. لو السطر طويل جدًا، الأداة بتعرض الجزء القريب من الخطأ.

**الخصوصية.** وضع `--private` بيمنع تسجيل العملية في الـledger والـVault. متغير البيئة `APEX_TOKEN_SHIELD_PRIVATE=1` بيوقف تسجيل الاستخدام عبر الأوامر وبيمنع إدراج بيانات الـVault السابقة في ملخص التسليم. النص لسه بيظهر للـagent. الوضع ده ما بيخفيش أسرار من النص وما بيمنعش الأمر نفسه من كتابة ملفات.

**البيانات المحلية.** الـ ledger بيحفظ تقديرات الاستخدام. عند اختصار الخرج، `run` و`ats_filter` عبر MCP ممكن يحفظوا النص الأصلي في `~/.apex-token-shield/vault`، بحد أقصى خمس نسخ في السجل بجانب أحدث نسخة. أمر `ats filter` في الـ CLI مش بيحفظ النص في الـ Vault. تجنّب السجلات الحساسة وراجع ملخص التسليم قبل مشاركته. استخدم `APEX_TOKEN_SHIELD_HOME` لعزل بيانات التشغيل حتى لو التثبيت داخل مشروع.

## MCP

شغّل `ats mcp` من عميل بيدعم stdio. للإعداد اليدوي، اختار `node` واكتب المسار الكامل لملف `ats.mjs` وبعده `mcp`. [إعدادات العميل وأمثلة الأدوات](./skills/using-token-shield/references/desktop-prompt-pack.md).

دي مدخلات `ats_pack` لو العميل بيبدأ من مجلد الريبو الرئيسي. استخدم مسارات كاملة لو بيبدأ من مكان مختلف.

```json
{
  "refs": ["src/tokens.mjs#estimateTokens", "src/cost.mjs#compareStrategies"],
  "budget": 500
}
```

## القياس

نفس الدالتين في مثال البداية. الاختبار بيتأكد إن العمليتين الحسابيتين موجودتين في النتيجة.

| طريقة القراءة | عدد الطلبات | التوكنات التقديرية للنص |
|---|---:|---:|
| الملفين كاملين | 2 | 1,684 |
| طلبين `ctx` مع الفهارس و`--pad 0` | 2 | 540 |
| طلب `pack` واحد من غير فهارس | 1 | **444** |

التجربة اتعملت على Windows وNode.js 24. الأرقام ممكن تتغيّر مع تعديل الملفات أو اختلاف نهايات السطور. الحساب مش شامل تعليمات الـ agent أو تغليف الأدوات أو رد الموديل. الفاتورة بتعتمد على الاستخدام الفعلي والـ caching. [دليل القياس](./skills/using-token-shield/references/model-routing.md) · [مقارنة الأدوات](./benchmarks/field-notes.md)

```sh
npm test
npm run smoke:package
npm run benchmark
```

أمر `ats gain` بيحسب صافي الفرق التقديري حتى لما الناتج يكبر. `ats audit` بيعرض حجم القواعد، و`ats cost` بيحاكي إعادة إرسال السياق من غير caching. [اختبار الـ API الاختياري](./benchmarks/real-api-proof.md) بيبعت طلبات فعلية وممكن يكلّفك فلوس.

## حل المشاكل

- **الأمر `ats` مش موجود** — استخدم المسار اللي ظهر وقت التثبيت أو شغّل `node bin/ats.mjs help` من الريبو.
- **مفيش أرقام في الـ ledger** — جرّب `ctx` أو `pack` وبعدها `ats gain`. القراءة المباشرة من المحرّر مش بتتسجّل هنا.
- **أداة MCP ناقصة** — اتأكد من مسار النسخة، وأعد تشغيل العميل وراجع قائمة أدواته. [دليل أوامر CLI](./skills/using-token-shield/references/cli-playbook.md).

راجع التكاملات العامة بـ `npx -y apex-token-shield --status`. لإزالة نسخة مشروع استخدم `npx -y apex-token-shield --uninstall --project .`، ولإزالة التكاملات العامة استخدم `npx -y apex-token-shield --uninstall`. احتفظ بأي تخصيصات قبل الإزالة. إزالة نسخة المشروع بتمسح نسخها الاحتياطية، وإزالة التكاملات العامة بتسيب مجلد بيانات التشغيل.

[رخصة MIT](./LICENSE) · [محمود وجيه](https://github.com/Mahm0ud-Wageeh) · [بلّغ عن مشكلة](https://github.com/Mahm0ud-Wageeh/apex-token-shield/issues)
