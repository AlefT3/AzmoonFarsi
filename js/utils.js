/**
 * توابع مشترک فارسی، تقویم شمسی، ارتباط با سرور با تلاش مجدد خودکار و خروجی اکسل
 */
const AzmoonUtils = (function () {
  const PERSIAN_DIGITS = ['۰', '۱', '۲', '۳', '۴', '۵', '۶', '۷', '۸', '۹'];
  const SHAMSI_MONTHS = [
    'فروردین', 'اردیبهشت', 'خرداد', 'تیر', 'مرداد', 'شهریور',
    'مهر', 'آبان', 'آذر', 'دی', 'بهمن', 'اسفند'
  ];

  const LOCAL_EXAMS_KEY = 'azmoon_local_exams_v1';
  const LOCAL_RESULTS_KEY = 'azmoon_local_results_v1';
  const LOCAL_TEACHER_CFG_KEY = 'azmoon_teacher_conn_v1';

  /** تبدیل همه ارقام انگلیسی و عربی به فارسی */
  function toFa(val) {
    if (val === null || val === undefined) return '';
    return String(val)
      .replace(/\d/g, function (d) { return PERSIAN_DIGITS[Number(d)]; })
      .replace(/[٠-٩]/g, function (d) { return PERSIAN_DIGITS['٠١٢٣٤٥٦٧٨٩'.indexOf(d)]; });
  }

  /** نرمال‌سازی ارقام فارسی/عربی به انگلیسی برای محاسبات و کد دانش‌آموزی */
  function toEn(val) {
    if (val === null || val === undefined) return '';
    return String(val)
      .replace(/[۰-۹]/g, function (d) { return String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d)); })
      .replace(/[٠-٩]/g, function (d) { return String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)); });
  }

  function pad2(n) {
    return n < 10 ? '0' + n : String(n);
  }

  /* ================== تبدیل دقیق تاریخ میلادی و شمسی (جلالی) ================== */
  function div(a, b) {
    return ~~(a / b);
  }

  function mod(a, b) {
    return a - ~~(a / b) * b;
  }

  function jalCal(jy) {
    const breaks = [-61, 9, 38, 199, 426, 686, 756, 818, 1111, 1181, 1210, 1635, 2060, 2097, 2192, 2262, 2324, 2394, 2456, 3178];
    const bl = breaks.length;
    const gy = jy + 621;
    let leapJ = -14;
    let jp = breaks[0];
    let jm, jump, leap, leapG, march, n, i;

    for (i = 1; i < bl; i += 1) {
      jm = breaks[i];
      jump = jm - jp;
      if (jy < jm) break;
      leapJ = leapJ + div(jump, 33) * 8 + div(mod(jump, 33), 4);
      jp = jm;
    }
    n = jy - jp;
    leapJ = leapJ + div(n, 33) * 8 + div(mod(n, 33) + 3, 4);
    if (mod(jump, 33) === 4 && jump - n === 4) leapJ += 1;
    leapG = div(gy, 4) - div((div(gy, 100) + 1) * 3, 4) - 150;
    march = 20 + leapJ - leapG;
    if (jump - n < 6) n = n - jump + div(jump + 4, 33) * 33;
    leap = mod(mod(n + 1, 33) - 1, 4);
    if (leap === -1) leap = 4;
    return { leap: leap, gy: gy, march: march };
  }

  function g2d(gy, gm, gd) {
    let d = div((gy + div(gm - 8, 6) + 100100) * 1461, 4)
      + div(153 * mod(gm + 9, 12) + 2, 5)
      + gd - 34840408;
    d = d - div(div(gy + 100100 + div(gm - 8, 6), 100) * 3, 4) + 752;
    return d;
  }

  function d2g(jdn) {
    let j = 4 * jdn + 139361631;
    j = j + div(div(4 * jdn + 183187720, 146097) * 3, 4) * 4 - 3908;
    const i = div(mod(j, 1461), 4) * 5 + 308;
    const gd = div(mod(i, 153), 5) + 1;
    const gm = mod(div(i, 153), 12) + 1;
    const gy = div(j, 1461) - 100100 + div(8 - gm, 6);
    return { gy: gy, gm: gm, gd: gd };
  }

  function gregorianToJalali(gy, gm, gd) {
    const jdn = g2d(gy, gm, gd);
    const gy2 = d2g(jdn).gy;
    let jy = gy2 - 621;
    const r = jalCal(jy);
    const jdn1f = g2d(gy2, 3, r.march);
    let jd, jm, k;

    k = jdn - jdn1f;
    if (k >= 0) {
      if (k <= 185) {
        jm = 1 + div(k, 31);
        jd = mod(k, 31) + 1;
        return { jy: jy, jm: jm, jd: jd };
      } else {
        k -= 186;
      }
    } else {
      jy -= 1;
      k += 179;
      if (r.leap === 1) k += 1;
    }
    jm = 7 + div(k, 30);
    jd = mod(k, 30) + 1;
    return { jy: jy, jm: jm, jd: jd };
  }

  function jalaliToGregorian(jy, jm, jd) {
    const r = jalCal(jy);
    const jdn = g2d(r.gy, 3, r.march) + (jm - 1) * 31 - div(jm, 7) * (jm - 7) + jd - 1;
    return d2g(jdn);
  }

  /** تبدیل Timestamp به اجزای تاریخ و ساعت شمسی محلی */
  function timestampToJalaliParts(ts) {
    const d = new Date(Number(ts) || Date.now());
    const j = gregorianToJalali(d.getFullYear(), d.getMonth() + 1, d.getDate());
    return {
      jy: j.jy,
      jm: j.jm,
      jd: j.jd,
      hour: d.getHours(),
      minute: d.getMinutes(),
      second: d.getSeconds()
    };
  }

  /** تبدیل اجزای تاریخ شمسی به Timestamp */
  function jalaliPartsToTimestamp(jy, jm, jd, hour, minute) {
    const g = jalaliToGregorian(Number(jy), Number(jm), Number(jd));
    const d = new Date(g.gy, g.gm - 1, g.gd, Number(hour) || 0, Number(minute) || 0, 0, 0);
    return d.getTime();
  }

  /** نمایش خوانای تاریخ و ساعت شمسی به فارسی */
  function formatShamsiDateTime(ts, includeSeconds) {
    if (!ts) return 'تعیین نشده';
    const p = timestampToJalaliParts(ts);
    const datePart = toFa(p.jy) + '/' + toFa(pad2(p.jm)) + '/' + toFa(pad2(p.jd));
    const timePart = toFa(pad2(p.hour)) + ':' + toFa(pad2(p.minute)) + (includeSeconds ? ':' + toFa(pad2(p.second)) : '');
    return datePart + ' ساعت ' + timePart;
  }

  /** نمایش مدت زمان به دقیقه و ثانیه فارسی */
  function formatDuration(seconds) {
    const s = Math.max(0, Math.round(Number(seconds) || 0));
    const mins = Math.floor(s / 60);
    const rem = s % 60;
    if (mins === 0) return toFa(rem) + ' ثانیه';
    if (rem === 0) return toFa(mins) + ' دقیقه';
    return toFa(mins) + ' دقیقه و ' + toFa(rem) + ' ثانیه';
  }

  /** فرمت تایمر معکوس MM:SS یا HH:MM:SS به فارسی */
  function formatCountdown(seconds) {
    const s = Math.max(0, Math.ceil(Number(seconds) || 0));
    const hrs = Math.floor(s / 3600);
    const mins = Math.floor((s % 3600) / 60);
    const secs = s % 60;
    if (hrs > 0) {
      return toFa(pad2(hrs)) + ':' + toFa(pad2(mins)) + ':' + toFa(pad2(secs));
    }
    return toFa(pad2(mins)) + ':' + toFa(pad2(secs));
  }

  /* ================== رمزگشایی و ساخت لینک اشتراک‌گذاری سرور ================== */
  function encodeApiParam(url) {
    if (!url) return '';
    try {
      return btoa(encodeURIComponent(url.trim()));
    } catch (e) {
      return '';
    }
  }

  function decodeApiParam(encoded) {
    if (!encoded) return '';
    try {
      return decodeURIComponent(atob(encoded));
    } catch (e) {
      return '';
    }
  }

  function resolveApiUrl() {
    const params = new URLSearchParams(window.location.search);
    const fromParam = params.get('s');
    if (fromParam) {
      const decoded = decodeApiParam(fromParam);
      if (decoded && /^https?:\/\//i.test(decoded)) return decoded;
    }
    if (window.AZMOON_CONFIG && window.AZMOON_CONFIG.apiUrl) {
      return window.AZMOON_CONFIG.apiUrl.trim();
    }
    try {
      const saved = JSON.parse(localStorage.getItem(LOCAL_TEACHER_CFG_KEY) || '{}');
      if (saved.apiUrl) return saved.apiUrl.trim();
    } catch (e) {}
    return '';
  }

  /* ================== ارتباط شبکه با مکانیزم تلاش مجدد خودکار ================== */
  function sleep(ms) {
    return new Promise(function (resolve) { setTimeout(resolve, ms); });
  }

  async function apiRequest(apiUrl, method, payloadOrParams, options) {
    const opts = options || {};
    const maxRetries = opts.maxRetries !== undefined ? opts.maxRetries : 4;
    const onRetry = opts.onRetry || null;

    let lastError = null;
    for (let attempt = 0; attempt <= maxRetries; attempt++) {
      try {
        let response;
        if (method === 'GET') {
          const urlObj = new URL(apiUrl);
          Object.keys(payloadOrParams || {}).forEach(function (k) {
            if (payloadOrParams[k] !== undefined && payloadOrParams[k] !== null) {
              urlObj.searchParams.set(k, payloadOrParams[k]);
            }
          });
          urlObj.searchParams.set('_t', Date.now());
          response = await fetch(urlObj.toString(), {
            method: 'GET',
            redirect: 'follow'
          });
        } else {
          // استفاده از text/plain برای سازگاری کامل با Google Apps Script بدون خطای CORS
          response = await fetch(apiUrl, {
            method: 'POST',
            redirect: 'follow',
            headers: {
              'Content-Type': 'text/plain;charset=utf-8'
            },
            body: JSON.stringify(payloadOrParams || {})
          });
        }

        if (!response.ok) {
          throw new Error('خطای ارتباط با سرور (کد ' + toFa(response.status) + ')');
        }

        const data = await response.json();
        if (data && data.ok === false && data.retryable && attempt < maxRetries) {
          lastError = new Error(data.error || 'سرور مشغول است.');
          const waitMs = Math.min(12000, 1200 * Math.pow(1.8, attempt) + Math.random() * 700);
          if (onRetry) onRetry(attempt + 1, maxRetries, waitMs, lastError.message);
          await sleep(waitMs);
          continue;
        }

        return data;
      } catch (err) {
        lastError = err;
        if (attempt < maxRetries) {
          const waitMs = Math.min(12000, 1300 * Math.pow(1.8, attempt) + Math.random() * 700);
          if (onRetry) onRetry(attempt + 1, maxRetries, waitMs, err.message);
          await sleep(waitMs);
        }
      }
    }
    throw lastError || new Error('خطا در برقراری ارتباط با سرور آزمون.');
  }

  /* ================== پایگاه داده نمونه / محلی (برای تست فوری بدون سرور) ================== */
  function createSampleExam() {
    const now = Date.now();
    return {
      id: 'exam_sample_1',
      title: 'آزمون میان‌ترم علوم تجربی - پایه هشتم',
      description: 'دانش‌آموزان گرامی، به سوالات زیر با دقت پاسخ دهید. توجه داشته باشید که خروج از صفحه آزمون به صورت هوشمند ثبت می‌شود و پس از تایید هر سوال امکان بازگشت به سوال قبلی وجود ندارد.',
      isActive: true,
      updatedAt: now,
      settings: {
        startTimeMs: now - 3600 * 1000,           // شروع از ۱ ساعت قبل (آماده تست)
        endTimeMs: now + 7 * 24 * 3600 * 1000,    // پایان تا ۷ روز آینده
        durationMinutes: 15,                       // ۱۵ دقیقه مهلت پاسخ‌گویی
        perQuestionSeconds: 0,                     // تایمر کلی برای هر سوال (۰ = غیرفعال یا اختصاصی هر سوال)
        shuffleQuestions: true,                    // بُر زدن ترتیب سوالات
        shuffleOptions: true,                      // بُر زدن ترتیب گزینه‌ها
        lockPreviousQuestion: true,                // قفل بازگشت به سوال قبلی
        showScoreToStudent: false                  // عدم نمایش نمره تستی در پایان جهت جلوگیری از لو رفتن
      },
      questions: [
        {
          id: 'q_1',
          type: 'mc',
          text: 'کدام یک از موارد زیر یک تغییر شیمیایی محسوب می‌شود؟',
          points: 2,
          timeLimitSec: 0,
          options: [
            'ذوب شدن یخ در دمای اتاق',
            'زنگ زدن آهن در مجاورت رطوبت',
            'حل شدن نمک خوراکی در آب',
            'تبخیر الکل صنعتی'
          ],
          correctIndex: 1
        },
        {
          id: 'q_2',
          type: 'mc',
          text: 'واحد اندازه‌گیری شدت جریان الکتریکی در دستگاه بین‌المللی یکاها (SI) کدام است؟',
          points: 2,
          timeLimitSec: 0,
          options: [
            'ولت (Volt)',
            'اهم (Ohm)',
            'آمپر (Ampere)',
            'وات (Watt)'
          ],
          correctIndex: 2
        },
        {
          id: 'q_3',
          type: 'short',
          text: 'نام هورمونی که توسط غده پانکراس (لوزالمعده) برای کاهش قند خون ترشح می‌شود را بنویسید.',
          points: 2,
          timeLimitSec: 0
        },
        {
          id: 'q_4',
          type: 'mc',
          text: 'در کدام بخش از دستگاه عصبی، مرکز حفظ تعادل بدن قرار دارد؟',
          points: 2,
          timeLimitSec: 0,
          options: [
            'مخچه',
            'بصل‌النخاع',
            'نخاع',
            'قشر مخ'
          ],
          correctIndex: 0
        },
        {
          id: 'q_5',
          type: 'long',
          text: 'تفاوت بین مخلوط همگن (محلول) و مخلوط ناهمگن را با ذکر یک مثال برای هر کدام توضیح دهید.',
          points: 4,
          timeLimitSec: 0
        }
      ]
    };
  }

  function getLocalExams() {
    try {
      const raw = localStorage.getItem(LOCAL_EXAMS_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed) && parsed.length > 0) return parsed;
      }
    } catch (e) {}
    const initial = [createSampleExam()];
    localStorage.setItem(LOCAL_EXAMS_KEY, JSON.stringify(initial));
    return initial;
  }

  function saveLocalExam(exam) {
    const list = getLocalExams();
    if (!exam.id) exam.id = 'exam_' + Date.now();
    exam.updatedAt = Date.now();

    let found = false;
    for (let i = 0; i < list.length; i++) {
      if (exam.isActive && list[i].id !== exam.id) {
        list[i].isActive = false;
      }
      if (list[i].id === exam.id) {
        list[i] = exam;
        found = true;
      }
    }
    if (!found) list.push(exam);
    localStorage.setItem(LOCAL_EXAMS_KEY, JSON.stringify(list));
    return exam;
  }

  function deleteLocalExam(examId) {
    const list = getLocalExams().filter(function (x) { return x.id !== examId; });
    localStorage.setItem(LOCAL_EXAMS_KEY, JSON.stringify(list));
    return list;
  }

  function buildResultHeaders(exam) {
    const base = [
      'نام و نام خانوادگی',
      'کد دانش‌آموزی',
      'زمان دقیق شروع',
      'زمان دقیق پایان',
      'مدت زمان صرف‌شده',
      'تعداد دفعات خروج از صفحه',
      'نمره خودکار بخش تستی'
    ];
    const qHeaders = (exam.questions || []).map(function (q, idx) {
      const t = q.type === 'mc' ? 'تستی' : (q.type === 'short' ? 'کوتاه‌پاسخ' : 'تشریحی');
      const shortText = String(q.text || '').replace(/\s+/g, ' ').substring(0, 28);
      return 'سوال ' + toFa(idx + 1) + ' (' + t + ' - ' + toFa(q.points) + ' نمره): ' + shortText;
    });
    return base.concat(qHeaders);
  }

  /** ثبت و تصحیح پاسخ‌نامه در حالت محلی (مشابه منطق دقیق سرور گوگل شیت) */
  function submitLocalExam(payload) {
    const exams = getLocalExams();
    const exam = exams.find(function (x) { return x.id === payload.examId; }) || exams[0];
    if (!exam) throw new Error('آزمون مورد نظر یافت نشد.');

    const allResults = JSON.parse(localStorage.getItem(LOCAL_RESULTS_KEY) || '{}');
    const examResults = allResults[exam.id] || [];
    const cleanCode = toEn(String(payload.studentCode || '').trim());

    for (let i = 0; i < examResults.length; i++) {
      if (toEn(examResults[i].studentCode) === cleanCode) {
        return {
          ok: true,
          alreadyRecorded: true,
          trackingCode: examResults[i].trackingCode,
          submittedAtShamsi: examResults[i].finishedShamsi,
          mcScoreText: exam.settings.showScoreToStudent ? examResults[i].mcScoreCell : undefined
        };
      }
    }

    let earnedMc = 0;
    let totalMc = 0;
    let totalDesc = 0;
    const orderedCells = [];
    const answers = payload.answers || {};

    (exam.questions || []).forEach(function (q) {
      const pts = Number(q.points) || 0;
      const ans = answers[q.id];
      if (q.type === 'mc') {
        totalMc += pts;
        if (ans === undefined || ans === null || ans === '') {
          orderedCells.push('بدون پاسخ (۰ از ' + toFa(pts) + ')');
        } else {
          const chosenIdx = Number(ans);
          const optLabel = (q.options && q.options[chosenIdx]) ? q.options[chosenIdx] : ('گزینه ' + toFa(chosenIdx + 1));
          if (chosenIdx === Number(q.correctIndex)) {
            earnedMc += pts;
            orderedCells.push('گزینه ' + toFa(chosenIdx + 1) + ': ' + optLabel + ' [صحیح ✓ | +' + toFa(pts) + ']');
          } else {
            orderedCells.push('گزینه ' + toFa(chosenIdx + 1) + ': ' + optLabel + ' [غلط ✗ | ۰]');
          }
        }
      } else {
        totalDesc += pts;
        const txt = String(ans || '').trim();
        orderedCells.push(txt ? txt : 'بدون پاسخ');
      }
    });

    const startedAt = Number(payload.startedAt) || Date.now();
    const finishedAt = Date.now();
    const durSec = Math.max(1, Math.round((finishedAt - startedAt) / 1000));
    const exits = Number(payload.exitCount) || 0;
    const awaySec = Math.round(Number(payload.totalAwaySeconds) || 0);
    const exitCell = exits === 0
      ? '۰ بار'
      : (toFa(exits) + ' بار (' + formatDuration(awaySec) + ' بیرون از صفحه)');

    const earnedRound = Math.round(earnedMc * 100) / 100;
    const totalMcRound = Math.round(totalMc * 100) / 100;
    const mcScoreCell = totalMc > 0
      ? (toFa(earnedRound) + ' از ' + toFa(totalMcRound))
      : 'بدون سوال تستی';

    const startedShamsi = formatShamsiDateTime(startedAt, true);
    const finishedShamsi = formatShamsiDateTime(finishedAt, true);
    const trackingCode = 'AZ-' + cleanCode + '-' + (examResults.length + 1);

    const row = [
      String(payload.studentName || '').trim(),
      toFa(cleanCode),
      startedShamsi,
      finishedShamsi,
      formatDuration(durSec),
      exitCell,
      mcScoreCell
    ].concat(orderedCells);

    examResults.push({
      studentCode: cleanCode,
      trackingCode: trackingCode,
      finishedShamsi: finishedShamsi,
      mcScoreCell: mcScoreCell,
      row: row
    });

    allResults[exam.id] = examResults;
    localStorage.setItem(LOCAL_RESULTS_KEY, JSON.stringify(allResults));

    const res = {
      ok: true,
      trackingCode: trackingCode,
      submittedAtShamsi: finishedShamsi,
      hasDescriptive: totalDesc > 0
    };
    if (exam.settings && exam.settings.showScoreToStudent) {
      res.mcScore = earnedRound;
      res.mcTotal = totalMcRound;
      res.mcScoreText = mcScoreCell;
      res.descriptiveTotal = Math.round(totalDesc * 100) / 100;
    }
    return res;
  }

  function getLocalResultsTable(exam) {
    const allResults = JSON.parse(localStorage.getItem(LOCAL_RESULTS_KEY) || '{}');
    const examResults = allResults[exam.id] || [];
    return {
      headers: buildResultHeaders(exam),
      rows: examResults.map(function (item) { return item.row; })
    };
  }

  function hasLocalStudentSubmitted(examId, studentCode) {
    const clean = toEn(String(studentCode || '').trim());
    if (!clean) return false;
    const allResults = JSON.parse(localStorage.getItem(LOCAL_RESULTS_KEY) || '{}');
    const list = allResults[examId] || [];
    return list.some(function (item) { return toEn(item.studentCode) === clean; });
  }

  /* ================== خروجی استاندارد اکسل راست‌به‌چپ و CSV ================== */
  function escapeXml(str) {
    return String(str === null || str === undefined ? '' : str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function exportToExcelXml(filename, sheetTitle, headers, rows) {
    let xml = '<?xml version="1.0" encoding="UTF-8"?>\n' +
      '<?mso-application progid="Excel.Sheet"?>\n' +
      '<Workbook xmlns="urn:schemas-microsoft-com:office:spreadsheet"\n' +
      ' xmlns:o="urn:schemas-microsoft-com:office:office"\n' +
      ' xmlns:x="urn:schemas-microsoft-com:office:excel"\n' +
      ' xmlns:ss="urn:schemas-microsoft-com:office:spreadsheet">\n' +
      ' <Styles>\n' +
      '  <Style ss:ID="Header">\n' +
      '   <Alignment ss:Horizontal="Right" ss:Vertical="Center" ss:ReadingOrder="RightToLeft" ss:WrapText="1"/>\n' +
      '   <Font ss:FontName="Tahoma" ss:Size="11" ss:Bold="1" ss:Color="#FFFFFF"/>\n' +
      '   <Interior ss:Color="#0F766E" ss:Pattern="Solid"/>\n' +
      '  </Style>\n' +
      '  <Style ss:ID="Cell">\n' +
      '   <Alignment ss:Horizontal="Right" ss:Vertical="Top" ss:ReadingOrder="RightToLeft" ss:WrapText="1"/>\n' +
      '   <Font ss:FontName="Tahoma" ss:Size="10" ss:Color="#0F172A"/>\n' +
      '  </Style>\n' +
      '  <Style ss:ID="WarnCell">\n' +
      '   <Alignment ss:Horizontal="Right" ss:Vertical="Top" ss:ReadingOrder="RightToLeft" ss:WrapText="1"/>\n' +
      '   <Font ss:FontName="Tahoma" ss:Size="10" ss:Bold="1" ss:Color="#92400E"/>\n' +
      '   <Interior ss:Color="#FEF3C7" ss:Pattern="Solid"/>\n' +
      '  </Style>\n' +
      ' </Styles>\n' +
      ' <Worksheet ss:Name="' + escapeXml(String(sheetTitle || 'نتایج آزمون').substring(0, 28)) + '" ss:RightToLeft="1">\n' +
      '  <Table>\n';

    headers.forEach(function (_, idx) {
      const width = idx < 7 ? 135 : 210;
      xml += '   <Column ss:Width="' + width + '"/>\n';
    });

    xml += '   <Row ss:Height="30">\n';
    headers.forEach(function (h) {
      xml += '    <Cell ss:StyleID="Header"><Data ss:Type="String">' + escapeXml(h) + '</Data></Cell>\n';
    });
    xml += '   </Row>\n';

    rows.forEach(function (row) {
      xml += '   <Row>\n';
      row.forEach(function (cell, colIdx) {
        const isExitWarn = colIdx === 5 && String(cell).indexOf('۰ بار') !== 0 && String(cell).indexOf('0') !== 0;
        const styleId = isExitWarn ? 'WarnCell' : 'Cell';
        xml += '    <Cell ss:StyleID="' + styleId + '"><Data ss:Type="String">' + escapeXml(cell) + '</Data></Cell>\n';
      });
      xml += '   </Row>\n';
    });

    xml += '  </Table>\n' +
      '  <WorksheetOptions xmlns="urn:schemas-microsoft-com:office:excel">\n' +
      '   <DisplayRightToLeft/>\n' +
      '   <FreezePanes/>\n' +
      '   <FrozenNoSplit/>\n' +
      '   <SplitHorizontal>1</SplitHorizontal>\n' +
      '   <TopRowBottomPane>1</TopRowBottomPane>\n' +
      '  </WorksheetOptions>\n' +
      ' </Worksheet>\n' +
      '</Workbook>';

    const blob = new Blob([xml], { type: 'application/vnd.ms-excel;charset=utf-8' });
    triggerDownload(blob, filename + '.xls');
  }

  function exportToCsv(filename, headers, rows) {
    const escapeCsv = function (val) {
      const s = String(val === null || val === undefined ? '' : val);
      return '"' + s.replace(/"/g, '""') + '"';
    };
    const lines = [headers.map(escapeCsv).join(',')];
    rows.forEach(function (r) {
      lines.push(r.map(escapeCsv).join(','));
    });
    // افزودن BOM برای نمایش صحیح حروف فارسی در اکسل
    const blob = new Blob(['\uFEFF' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8;' });
    triggerDownload(blob, filename + '.csv');
  }

  function triggerDownload(blob, filename) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    setTimeout(function () {
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
    }, 300);
  }

  function showToast(message) {
    let container = document.getElementById('toast-container');
    if (!container) {
      container = document.createElement('div');
      container.id = 'toast-container';
      container.className = 'toast-container';
      document.body.appendChild(container);
    }
    const el = document.createElement('div');
    el.className = 'toast';
    el.textContent = message;
    container.appendChild(el);
    setTimeout(function () {
      if (el.parentNode) el.parentNode.removeChild(el);
    }, 3600);
  }

  return {
    SHAMSI_MONTHS: SHAMSI_MONTHS,
    LOCAL_TEACHER_CFG_KEY: LOCAL_TEACHER_CFG_KEY,
    toFa: toFa,
    toEn: toEn,
    pad2: pad2,
    gregorianToJalali: gregorianToJalali,
    jalaliToGregorian: jalaliToGregorian,
    timestampToJalaliParts: timestampToJalaliParts,
    jalaliPartsToTimestamp: jalaliPartsToTimestamp,
    formatShamsiDateTime: formatShamsiDateTime,
    formatDuration: formatDuration,
    formatCountdown: formatCountdown,
    encodeApiParam: encodeApiParam,
    decodeApiParam: decodeApiParam,
    resolveApiUrl: resolveApiUrl,
    apiRequest: apiRequest,
    getLocalExams: getLocalExams,
    saveLocalExam: saveLocalExam,
    deleteLocalExam: deleteLocalExam,
    submitLocalExam: submitLocalExam,
    getLocalResultsTable: getLocalResultsTable,
    hasLocalStudentSubmitted: hasLocalStudentSubmitted,
    exportToExcelXml: exportToExcelXml,
    exportToCsv: exportToCsv,
    triggerDownload: triggerDownload,
    showToast: showToast
  };
})();
