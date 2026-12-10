/**
 * منطق کامل پنل معلم:
 * طراحی سوالات بدون کدنویسی، انتخابگر تاریخ شمسی، انتشار ابری یا محلی، مشاهده نتایج و خروجی اکسل
 */
(function () {
  const U = AzmoonUtils;

  const state = {
    apiUrl: '',
    pin: '123456',
    isCloud: false,
    exams: [],
    currentExam: null,
    resultsCache: { headers: [], rows: [] }
  };

  // عناصر صفحه
  const loginSection = document.getElementById('teacher-login-section');
  const dashboardSection = document.getElementById('teacher-dashboard');
  const headerActions = document.getElementById('header-actions');
  const connModeBadge = document.getElementById('conn-mode-badge');

  /* ================== مقداردهی اولیه انتخابگرهای تاریخ و ساعت شمسی ================== */
  function initShamsiPickers() {
    const nowParts = U.timestampToJalaliParts(Date.now());
    const baseYear = nowParts.jy;

    ['start', 'end'].forEach(function (prefix) {
      const selDay = document.getElementById(prefix + '-jd');
      const selMonth = document.getElementById(prefix + '-jm');
      const selYear = document.getElementById(prefix + '-jy');
      const selHour = document.getElementById(prefix + '-hour');
      const selMin = document.getElementById(prefix + '-min');

      selDay.innerHTML = '';
      for (let d = 1; d <= 31; d++) {
        const opt = document.createElement('option');
        opt.value = d;
        opt.textContent = U.toFa(d);
        selDay.appendChild(opt);
      }

      selMonth.innerHTML = '';
      U.SHAMSI_MONTHS.forEach(function (mName, idx) {
        const opt = document.createElement('option');
        opt.value = idx + 1;
        opt.textContent = U.toFa(idx + 1) + ' - ' + mName;
        selMonth.appendChild(opt);
      });

      selYear.innerHTML = '';
      for (let y = baseYear - 1; y <= baseYear + 5; y++) {
        const opt = document.createElement('option');
        opt.value = y;
        opt.textContent = U.toFa(y);
        selYear.appendChild(opt);
      }

      selHour.innerHTML = '';
      for (let h = 0; h < 24; h++) {
        const opt = document.createElement('option');
        opt.value = h;
        opt.textContent = U.toFa(U.pad2(h));
        selHour.appendChild(opt);
      }

      selMin.innerHTML = '';
      for (let m = 0; m < 60; m++) {
        const opt = document.createElement('option');
        opt.value = m;
        opt.textContent = U.toFa(U.pad2(m));
        selMin.appendChild(opt);
      }
    });

    document.getElementById('toggle-start-window').addEventListener('change', function (e) {
      document.getElementById('start-shamsi-box').classList.toggle('hidden', !e.target.checked);
    });
    document.getElementById('toggle-end-window').addEventListener('change', function (e) {
      document.getElementById('end-shamsi-box').classList.toggle('hidden', !e.target.checked);
    });
  }

  function setShamsiPickerFromTimestamp(prefix, ts) {
    const p = U.timestampToJalaliParts(ts || Date.now());
    const selYear = document.getElementById(prefix + '-jy');
    // اگر سال خارج از بازه بود اضافه کن
    if (!Array.from(selYear.options).some(function (o) { return Number(o.value) === p.jy; })) {
      const opt = document.createElement('option');
      opt.value = p.jy;
      opt.textContent = U.toFa(p.jy);
      selYear.appendChild(opt);
    }
    selYear.value = p.jy;
    document.getElementById(prefix + '-jm').value = p.jm;
    document.getElementById(prefix + '-jd').value = p.jd;
    document.getElementById(prefix + '-hour').value = p.hour;
    document.getElementById(prefix + '-min').value = p.minute;
  }

  function readShamsiPickerTimestamp(prefix) {
    const jy = Number(document.getElementById(prefix + '-jy').value);
    let jm = Number(document.getElementById(prefix + '-jm').value);
    let jd = Number(document.getElementById(prefix + '-jd').value);
    if (jm > 6 && jd === 31) jd = 30;
    const hr = Number(document.getElementById(prefix + '-hour').value);
    const mn = Number(document.getElementById(prefix + '-min').value);
    return U.jalaliPartsToTimestamp(jy, jm, jd, hr, mn);
  }

  /* ================== ورود به پنل معلم ================== */
  function loadSavedConnection() {
    try {
      const saved = JSON.parse(localStorage.getItem(U.LOCAL_TEACHER_CFG_KEY) || '{}');
      const cfgUrl = (window.AZMOON_CONFIG && window.AZMOON_CONFIG.apiUrl) ? window.AZMOON_CONFIG.apiUrl : '';
      document.getElementById('login-api-url').value = saved.apiUrl || cfgUrl || '';
    } catch (e) {}
  }

  async function handleLogin(e) {
    e.preventDefault();
    const apiUrl = document.getElementById('login-api-url').value.trim();
    const pin = U.toEn(document.getElementById('login-pin').value.trim());
    const errBox = document.getElementById('login-error');
    const btn = document.getElementById('btn-login-submit');

    errBox.classList.add('hidden');
    btn.disabled = true;
    btn.textContent = 'در حال بررسی و ورود...';

    try {
      if (apiUrl) {
        const res = await U.apiRequest(apiUrl, 'POST', {
          action: 'teacherGetExams',
          pin: pin
        }, { maxRetries: 2 });

        if (!res || !res.ok) {
          throw new Error((res && res.error) ? res.error : 'اتصال به وب‌اپ گوگل شیت ناموفق بود.');
        }

        state.apiUrl = apiUrl;
        state.pin = pin;
        state.isCloud = true;
        state.exams = (Array.isArray(res.exams) && res.exams.length > 0)
          ? res.exams
          : [createFreshExamTemplate()];

        localStorage.setItem(U.LOCAL_TEACHER_CFG_KEY, JSON.stringify({ apiUrl: apiUrl }));
      } else {
        // ورود در حالت آزمایشی محلی
        const savedLocalPin = localStorage.getItem('azmoon_local_pin') || '123456';
        if (pin !== savedLocalPin) {
          throw new Error('رمز عبور در حالت آزمایشی «۱۲۳۴۵۶» است.');
        }
        state.apiUrl = '';
        state.pin = pin;
        state.isCloud = false;
        state.exams = U.getLocalExams();
      }

      enterDashboard();
    } catch (err) {
      errBox.textContent = err.message || 'خطا در ورود به پنل معلم.';
      errBox.classList.remove('hidden');
    } finally {
      btn.disabled = false;
      btn.textContent = 'ورود به پنل مدیریت آزمون';
    }
  }

  function enterDashboard() {
    loginSection.classList.add('hidden');
    dashboardSection.classList.remove('hidden');
    headerActions.classList.remove('hidden');

    updateConnectionUI();
    populateExamSelector();
    selectExamById(state.exams[0].id);
  }

  function updateConnectionUI() {
    if (state.isCloud) {
      connModeBadge.className = 'badge badge-success';
      connModeBadge.textContent = '☁️ متصل به گوگل شیت';
    } else {
      connModeBadge.className = 'badge badge-warning';
      connModeBadge.textContent = '💻 حالت آزمایشی (ذخیره در مرورگر)';
    }
    document.getElementById('cloud-api-url').value = state.apiUrl;
    document.getElementById('cloud-pin').value = state.pin;
  }

  /* ================== مدیریت آزمون‌ها و فرم طراحی سوالات ================== */
  function createFreshExamTemplate() {
    const now = Date.now();
    return {
      id: 'exam_' + now,
      title: 'آزمون جدید کلاسی',
      description: 'لطفاً پیش از پایان وقت به تمام سوالات با دقت پاسخ دهید.',
      isActive: true,
      settings: {
        startTimeMs: now,
        endTimeMs: now + 3 * 3600 * 1000,
        durationMinutes: 20,
        perQuestionSeconds: 0,
        shuffleQuestions: true,
        shuffleOptions: true,
        lockPreviousQuestion: true,
        showScoreToStudent: false
      },
      questions: [
        {
          id: 'q_' + now + '_1',
          type: 'mc',
          text: '',
          points: 2,
          timeLimitSec: 0,
          options: ['', '', '', ''],
          correctIndex: 0
        }
      ]
    };
  }

  function populateExamSelector() {
    const sel = document.getElementById('exam-selector');
    sel.innerHTML = '';
    state.exams.forEach(function (ex, idx) {
      const opt = document.createElement('option');
      opt.value = ex.id;
      opt.textContent = U.toFa(idx + 1) + '. ' + (ex.title || 'بدون عنوان') + (ex.isActive ? ' (فعال)' : '');
      sel.appendChild(opt);
    });
  }

  function selectExamById(examId) {
    const found = state.exams.find(function (x) { return x.id === examId; }) || state.exams[0];
    // کلون عمیق برای ویرایش امن
    state.currentExam = JSON.parse(JSON.stringify(found));
    document.getElementById('exam-selector').value = state.currentExam.id;
    renderExamToForm();
    updateShareLinkDisplay();
  }

  function renderExamToForm() {
    const ex = state.currentExam;
    const s = ex.settings || {};

    document.getElementById('exam-title').value = ex.title || '';
    document.getElementById('exam-desc').value = ex.description || '';
    document.getElementById('setting-duration').value = s.durationMinutes || 20;
    document.getElementById('setting-per-q-sec').value = s.perQuestionSeconds || 0;

    const hasStart = Boolean(s.startTimeMs);
    document.getElementById('toggle-start-window').checked = hasStart;
    document.getElementById('start-shamsi-box').classList.toggle('hidden', !hasStart);
    setShamsiPickerFromTimestamp('start', s.startTimeMs || Date.now());

    const hasEnd = Boolean(s.endTimeMs);
    document.getElementById('toggle-end-window').checked = hasEnd;
    document.getElementById('end-shamsi-box').classList.toggle('hidden', !hasEnd);
    setShamsiPickerFromTimestamp('end', s.endTimeMs || (Date.now() + 2 * 3600 * 1000));

    document.getElementById('setting-shuffle-questions').checked = s.shuffleQuestions !== false;
    document.getElementById('setting-shuffle-options').checked = s.shuffleOptions !== false;
    document.getElementById('setting-lock-prev').checked = s.lockPreviousQuestion !== false;
    document.getElementById('setting-show-score').checked = Boolean(s.showScoreToStudent);

    renderQuestionsList();
  }

  function renderQuestionsList() {
    const container = document.getElementById('questions-container');
    container.innerHTML = '';
    const questions = state.currentExam.questions || [];

    if (questions.length === 0) {
      container.innerHTML = '<div class="alert alert-warning">هنوز سوالی اضافه نشده است. از دکمه‌های بالا یا پایین برای افزودن سوال تستی یا تشریحی استفاده کنید.</div>';
      updateExamSummaryBadges();
      return;
    }

    questions.forEach(function (q, index) {
      const card = document.createElement('div');
      card.className = 'builder-q-card';

      const typeLabel = q.type === 'mc'
        ? '<span class="badge badge-primary">تستی چهارگزینه‌ای</span>'
        : (q.type === 'short'
          ? '<span class="badge badge-info">تشریحی کوتاه‌پاسخ</span>'
          : '<span class="badge badge-warning">تشریحی بلندپاسخ</span>');

      let optionsHtml = '';
      if (q.type === 'mc') {
        const opts = q.options && q.options.length === 4 ? q.options : ['', '', '', ''];
        optionsHtml = '<div style="margin-top: 0.85rem;">' +
          '<label class="form-label" style="font-size: 0.86rem; color: var(--success);">گزینه‌ها را بنویسید و دایره کنار <strong>گزینه صحیح</strong> را انتخاب کنید:</label>';
        opts.forEach(function (optVal, optIdx) {
          const checkedAttr = Number(q.correctIndex) === optIdx ? 'checked' : '';
          optionsHtml +=
            '<div class="builder-option-row">' +
              '<input type="radio" name="correct_' + q.id + '" data-qidx="' + index + '" data-optidx="' + optIdx + '" class="q-correct-radio" ' + checkedAttr + ' title="انتخاب به عنوان گزینه صحیح" />' +
              '<span style="font-weight: 700; min-width: 58px; font-size: 0.88rem;">گزینه ' + U.toFa(optIdx + 1) + ':</span>' +
              '<input type="text" class="form-control q-option-input" data-qidx="' + index + '" data-optidx="' + optIdx + '" value="' + escapeAttr(optVal) + '" placeholder="متن گزینه ' + U.toFa(optIdx + 1) + '" />' +
            '</div>';
        });
        optionsHtml += '</div>';
      } else {
        const hint = q.type === 'short'
          ? 'دانش‌آموز یک کادر تک‌خطی برای نوشتن پاسخ کوتاه (عدد، کلمه یا عبارت) خواهد داشت.'
          : 'دانش‌آموز یک کادر بزرگ چندخطی برای تایپ پاسخ تشریحی کامل خواهد داشت.';
        optionsHtml = '<div class="form-hint" style="margin-top: 0.4rem;">💡 ' + hint + ' (پاسخ دانش‌آموز عیناً در ستون سوال ' + U.toFa(index + 1) + ' جدول نتایج ثبت می‌شود).</div>';
      }

      card.innerHTML =
        '<div style="display: flex; align-items: center; justify-content: space-between; gap: 0.5rem; flex-wrap: wrap; margin-bottom: 0.85rem;">' +
          '<div style="display: flex; align-items: center; gap: 0.5rem;">' +
            '<strong style="font-size: 1.02rem; color: var(--primary);">سوال شماره ' + U.toFa(index + 1) + '</strong>' +
            typeLabel +
          '</div>' +
          '<div style="display: flex; gap: 0.35rem;">' +
            '<button type="button" class="btn btn-sm btn-outline q-move-up" data-qidx="' + index + '" ' + (index === 0 ? 'disabled' : '') + ' title="انتقال به بالا">↑</button>' +
            '<button type="button" class="btn btn-sm btn-outline q-move-down" data-qidx="' + index + '" ' + (index === questions.length - 1 ? 'disabled' : '') + ' title="انتقال به پایین">↓</button>' +
            '<button type="button" class="btn btn-sm btn-danger q-delete" data-qidx="' + index + '" title="حذف این سوال">حذف سوال</button>' +
          '</div>' +
        '</div>' +
        '<div class="form-group">' +
          '<label class="form-label">صورت سوال ' + U.toFa(index + 1) + ' *</label>' +
          '<textarea class="form-control q-text-input" data-qidx="' + index + '" rows="2" placeholder="متن کامل سوال را اینجا بنویسید...">' + escapeHtml(q.text || '') + '</textarea>' +
        '</div>' +
        '<div class="form-grid">' +
          '<div class="form-group" style="margin-bottom: 0;">' +
            '<label class="form-label">بارم (نمره سوال) *</label>' +
            '<input type="number" step="0.25" min="0" class="form-control q-points-input" data-qidx="' + index + '" value="' + (q.points !== undefined ? q.points : 1) + '" />' +
          '</div>' +
          '<div class="form-group" style="margin-bottom: 0;">' +
            '<label class="form-label">تایمر اختصاصی این سوال (ثانیه — ۰ یعنی پیش‌فرض)</label>' +
            '<input type="number" min="0" max="1800" class="form-control q-timer-input" data-qidx="' + index + '" value="' + (q.timeLimitSec || 0) + '" />' +
          '</div>' +
        '</div>' +
        optionsHtml;

      container.appendChild(card);
    });

    bindQuestionCardEvents();
    updateExamSummaryBadges();
  }

  function bindQuestionCardEvents() {
    const qs = state.currentExam.questions;

    document.querySelectorAll('.q-text-input').forEach(function (el) {
      el.addEventListener('input', function (e) {
        qs[Number(e.target.dataset.qidx)].text = e.target.value;
      });
    });

    document.querySelectorAll('.q-points-input').forEach(function (el) {
      el.addEventListener('input', function (e) {
        qs[Number(e.target.dataset.qidx)].points = Math.max(0, Number(e.target.value) || 0);
        updateExamSummaryBadges();
      });
    });

    document.querySelectorAll('.q-timer-input').forEach(function (el) {
      el.addEventListener('input', function (e) {
        qs[Number(e.target.dataset.qidx)].timeLimitSec = Math.max(0, Number(e.target.value) || 0);
      });
    });

    document.querySelectorAll('.q-option-input').forEach(function (el) {
      el.addEventListener('input', function (e) {
        const qi = Number(e.target.dataset.qidx);
        const oi = Number(e.target.dataset.optidx);
        qs[qi].options[oi] = e.target.value;
      });
    });

    document.querySelectorAll('.q-correct-radio').forEach(function (el) {
      el.addEventListener('change', function (e) {
        if (e.target.checked) {
          const qi = Number(e.target.dataset.qidx);
          const oi = Number(e.target.dataset.optidx);
          qs[qi].correctIndex = oi;
        }
      });
    });

    document.querySelectorAll('.q-move-up').forEach(function (el) {
      el.addEventListener('click', function () {
        const idx = Number(el.dataset.qidx);
        if (idx > 0) {
          const tmp = qs[idx - 1];
          qs[idx - 1] = qs[idx];
          qs[idx] = tmp;
          renderQuestionsList();
        }
      });
    });

    document.querySelectorAll('.q-move-down').forEach(function (el) {
      el.addEventListener('click', function () {
        const idx = Number(el.dataset.qidx);
        if (idx < qs.length - 1) {
          const tmp = qs[idx + 1];
          qs[idx + 1] = qs[idx];
          qs[idx] = tmp;
          renderQuestionsList();
        }
      });
    });

    document.querySelectorAll('.q-delete').forEach(function (el) {
      el.addEventListener('click', function () {
        const idx = Number(el.dataset.qidx);
        if (qs.length <= 1) {
          U.showToast('آزمون باید حداقل یک سوال داشته باشد.');
          return;
        }
        qs.splice(idx, 1);
        renderQuestionsList();
      });
    });
  }

  function addQuestion(type) {
    const newQ = {
      id: 'q_' + Date.now() + '_' + Math.floor(Math.random() * 1000),
      type: type,
      text: '',
      points: type === 'long' ? 3 : 2,
      timeLimitSec: 0
    };
    if (type === 'mc') {
      newQ.options = ['', '', '', ''];
      newQ.correctIndex = 0;
    }
    state.currentExam.questions.push(newQ);
    renderQuestionsList();
    U.showToast('سوال جدید به انتهای فهرست اضافه شد.');
  }

  function updateExamSummaryBadges() {
    const qs = (state.currentExam && state.currentExam.questions) ? state.currentExam.questions : [];
    let mcPts = 0;
    let descPts = 0;
    qs.forEach(function (q) {
      const p = Number(q.points) || 0;
      if (q.type === 'mc') mcPts += p;
      else descPts += p;
    });
    const total = Math.round((mcPts + descPts) * 100) / 100;
    document.getElementById('summary-q-count').textContent = U.toFa(qs.length) + ' سوال';
    document.getElementById('summary-total-points').textContent =
      'بارم کل: ' + U.toFa(total) + ' نمره (تستی: ' + U.toFa(Math.round(mcPts * 100) / 100) + ' | تشریحی: ' + U.toFa(Math.round(descPts * 100) / 100) + ')';
  }

  /* ================== جمع‌آوری، اعتبارسنجی و ذخیره آزمون ================== */
  function collectAndValidateExam() {
    const ex = state.currentExam;
    ex.title = document.getElementById('exam-title').value.trim();
    ex.description = document.getElementById('exam-desc').value.trim();
    ex.isActive = true;

    if (!ex.title) {
      throw new Error('لطفاً عنوان آزمون را وارد کنید.');
    }

    const durationMinutes = Math.max(1, Number(document.getElementById('setting-duration').value) || 20);
    const perQuestionSeconds = Math.max(0, Number(document.getElementById('setting-per-q-sec').value) || 0);

    const startEnabled = document.getElementById('toggle-start-window').checked;
    const endEnabled = document.getElementById('toggle-end-window').checked;
    const startTimeMs = startEnabled ? readShamsiPickerTimestamp('start') : 0;
    const endTimeMs = endEnabled ? readShamsiPickerTimestamp('end') : 0;

    if (startEnabled && endEnabled && endTimeMs <= startTimeMs) {
      throw new Error('تاریخ و ساعت پایان آزمون باید بعد از تاریخ و ساعت شروع آزمون باشد.');
    }

    if (!ex.questions || ex.questions.length === 0) {
      throw new Error('حداقل یک سوال برای آزمون تعریف کنید.');
    }

    for (let i = 0; i < ex.questions.length; i++) {
      const q = ex.questions[i];
      if (!String(q.text || '').trim()) {
        throw new Error('متن صورت سوال شماره ' + U.toFa(i + 1) + ' خالی است.');
      }
      if (q.type === 'mc') {
        for (let o = 0; o < 4; o++) {
          if (!String(q.options[o] || '').trim()) {
            throw new Error('در سوال شماره ' + U.toFa(i + 1) + '، متن گزینه ' + U.toFa(o + 1) + ' خالی است.');
          }
        }
      }
    }

    ex.settings = {
      startTimeMs: startTimeMs,
      endTimeMs: endTimeMs,
      durationMinutes: durationMinutes,
      perQuestionSeconds: perQuestionSeconds,
      shuffleQuestions: document.getElementById('setting-shuffle-questions').checked,
      shuffleOptions: document.getElementById('setting-shuffle-options').checked,
      lockPreviousQuestion: document.getElementById('setting-lock-prev').checked,
      showScoreToStudent: document.getElementById('setting-show-score').checked
    };

    return ex;
  }

  async function saveAndPublishExam() {
    const btn = document.getElementById('btn-save-publish');
    try {
      const validatedExam = collectAndValidateExam();
      btn.disabled = true;
      btn.textContent = 'در حال ذخیره و آماده‌سازی لینک انتشار...';

      if (state.isCloud && state.apiUrl) {
        const res = await U.apiRequest(state.apiUrl, 'POST', {
          action: 'teacherSaveExam',
          pin: state.pin,
          exam: validatedExam
        }, { maxRetries: 3 });

        if (!res || !res.ok) {
          throw new Error((res && res.error) ? res.error : 'خطا در ذخیره آزمون روی گوگل شیت.');
        }
        state.currentExam = res.exam;
      }

      // ذخیره هم‌زمان در مرورگر معلم به عنوان نسخه پشتیبان
      U.saveLocalExam(state.currentExam);

      // به‌روزرسانی لیست آزمون‌ها در حافظه پنل
      const idx = state.exams.findIndex(function (x) { return x.id === state.currentExam.id; });
      state.exams.forEach(function (x) { x.isActive = false; });
      state.currentExam.isActive = true;
      if (idx >= 0) state.exams[idx] = JSON.parse(JSON.stringify(state.currentExam));
      else state.exams.push(JSON.parse(JSON.stringify(state.currentExam)));

      populateExamSelector();
      document.getElementById('exam-selector').value = state.currentExam.id;
      updateShareLinkDisplay();

      U.showToast('آزمون با موفقیت ذخیره شد و آماده انتشار است.');
      switchTab('tab-publish');
    } catch (err) {
      alert(err.message);
    } finally {
      btn.disabled = false;
      btn.textContent = '💾 ذخیره و دریافت خروجی قابل انتشار';
    }
  }

  function updateShareLinkDisplay() {
    if (!state.currentExam) return;
    const baseUrl = window.location.href.replace(/teacher\.html.*$/i, 'index.html');
    const urlObj = new URL(baseUrl);
    urlObj.searchParams.set('exam', state.currentExam.id);
    if (state.isCloud && state.apiUrl) {
      urlObj.searchParams.set('s', U.encodeApiParam(state.apiUrl));
    }

    const fullLink = urlObj.toString();
    document.getElementById('share-student-link').value = fullLink;
    document.getElementById('btn-open-student-link').href = fullLink;
    document.getElementById('header-student-preview').href = fullLink;

    const notice = document.getElementById('publish-mode-notice');
    if (state.isCloud && state.apiUrl) {
      notice.className = 'alert alert-success';
      notice.innerHTML = '<strong>✅ آماده برگزاری آنلاین برای تمام دانش‌آموزان:</strong> این آزمون به گوگل شیت شما متصل است. گزینه‌های صحیح به صورت امن فقط در سرور گوگل شیت نگهداری می‌شوند و در مرورگر دانش‌آموز قابل مشاهده نیستند.';
    } else {
      notice.className = 'alert alert-warning';
      notice.innerHTML = '<strong>⚠️ حالت پیش‌نمایش و تست محلی:</strong> اکنون می‌توانید با کلیک روی «مشاهده و تست آزمون» دقیقاً محیط دانش‌آموز، تایمرها، هشدار خروج از صفحه و ثبت نتایج را روی همین سیستم امتحان کنید. برای ارسال لینک به ۶۰+ دانش‌آموز در اینترنت، از تب چهارم گوگل شیت رایگان خود را متصل نمایید.';
    }
  }

  function downloadReadyConfigJs() {
    const content =
      '/** فایل تنظیمات خودکار تولیدشده توسط پنل معلم */\n' +
      'window.AZMOON_CONFIG = {\n' +
      '  apiUrl: ' + JSON.stringify(state.apiUrl || '') + ',\n' +
      '  defaultExamId: ' + JSON.stringify(state.currentExam ? state.currentExam.id : '') + ',\n' +
      '  schoolName: ' + JSON.stringify(state.currentExam ? state.currentExam.title : 'سامانه هوشمند آزمون آنلاین') + '\n' +
      '};\n';
    const blob = new Blob([content], { type: 'application/javascript;charset=utf-8' });
    U.triggerDownload(blob, 'config.js');
    U.showToast('فایل config.js دانلود شد. آن را در پوشه js سایت قرار دهید.');
  }

  /* ================== جدول نتایج و خروجی اکسل ================== */
  async function loadResultsTable() {
    if (!state.currentExam) return;
    const btn = document.getElementById('btn-refresh-results');
    btn.disabled = true;
    btn.textContent = 'در حال دریافت نتایج...';

    try {
      let tableData;
      if (state.isCloud && state.apiUrl) {
        const res = await U.apiRequest(state.apiUrl, 'POST', {
          action: 'teacherGetResults',
          pin: state.pin,
          examId: state.currentExam.id
        }, { maxRetries: 2 });
        if (!res || !res.ok) {
          throw new Error((res && res.error) ? res.error : 'خطا در خواندن جدول نتایج از گوگل شیت.');
        }
        tableData = { headers: res.headers || [], rows: res.rows || [] };
      } else {
        tableData = U.getLocalResultsTable(state.currentExam);
      }

      state.resultsCache = tableData;
      renderResultsDOM(tableData.headers, tableData.rows);
    } catch (err) {
      U.showToast(err.message);
    } finally {
      btn.disabled = false;
      btn.textContent = '🔄 بروزرسانی جدول نتایج';
    }
  }

  function renderResultsDOM(headers, rows) {
    const emptyBox = document.getElementById('results-empty');
    const wrap = document.getElementById('results-table-wrap');
    const thead = document.getElementById('results-thead');
    const tbody = document.getElementById('results-tbody');
    const stats = document.getElementById('results-stats');

    let alertExitsCount = 0;
    rows.forEach(function (r) {
      if (r[5] && String(r[5]).indexOf('۰ بار') !== 0) alertExitsCount++;
    });

    stats.innerHTML =
      '<span class="badge badge-primary">تعداد شرکت‌کنندگان: ' + U.toFa(rows.length) + ' نفر</span>' +
      '<span class="badge ' + (alertExitsCount > 0 ? 'badge-warning' : 'badge-success') + '">دارای خروج از صفحه آزمون: ' + U.toFa(alertExitsCount) + ' نفر</span>';

    if (!rows || rows.length === 0) {
      emptyBox.classList.remove('hidden');
      wrap.classList.add('hidden');
      return;
    }

    emptyBox.classList.add('hidden');
    wrap.classList.remove('hidden');

    thead.innerHTML = '<tr><th>ردیف</th>' + headers.map(function (h) {
      return '<th>' + escapeHtml(h) + '</th>';
    }).join('') + '</tr>';

    tbody.innerHTML = rows.map(function (r, idx) {
      const cells = r.map(function (cell, colIdx) {
        const txt = String(cell === undefined || cell === null ? '' : cell);
        if (colIdx === 5 && txt.indexOf('۰ بار') !== 0) {
          return '<td style="background: #fef3c7; color: #92400e; font-weight: 700;">⚠️ ' + escapeHtml(txt) + '</td>';
        }
        return '<td>' + escapeHtml(txt) + '</td>';
      }).join('');
      return '<tr><td><strong>' + U.toFa(idx + 1) + '</strong></td>' + cells + '</tr>';
    }).join('');
  }

  /* ================== مدیریت تب‌ها و رویدادها ================== */
  function switchTab(tabId) {
    document.querySelectorAll('.tab-btn').forEach(function (b) {
      b.classList.toggle('active', b.dataset.tab === tabId);
    });
    document.querySelectorAll('.tab-panel').forEach(function (p) {
      p.classList.toggle('hidden', p.id !== tabId);
    });
    if (tabId === 'tab-results') {
      loadResultsTable();
    } else if (tabId === 'tab-publish') {
      updateShareLinkDisplay();
    }
  }

  function escapeHtml(str) {
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;');
  }

  function escapeAttr(str) {
    return escapeHtml(str).replace(/"/g, '&quot;');
  }

  function bindGlobalEvents() {
    document.getElementById('teacher-login-form').addEventListener('submit', handleLogin);

    document.getElementById('btn-logout-teacher').addEventListener('click', function () {
      dashboardSection.classList.add('hidden');
      headerActions.classList.add('hidden');
      loginSection.classList.remove('hidden');
    });

    document.querySelectorAll('.tab-btn').forEach(function (btn) {
      btn.addEventListener('click', function () {
        switchTab(btn.dataset.tab);
      });
    });

    document.getElementById('exam-selector').addEventListener('change', function (e) {
      selectExamById(e.target.value);
    });

    document.getElementById('btn-new-exam').addEventListener('click', function () {
      const fresh = createFreshExamTemplate();
      state.exams.push(fresh);
      populateExamSelector();
      selectExamById(fresh.id);
      U.showToast('فرم آزمون جدید آماده شد.');
    });

    document.getElementById('btn-add-mc').addEventListener('click', function () { addQuestion('mc'); });
    document.getElementById('btn-add-short').addEventListener('click', function () { addQuestion('short'); });
    document.getElementById('btn-add-long').addEventListener('click', function () { addQuestion('long'); });
    document.getElementById('btn-add-mc-bottom').addEventListener('click', function () { addQuestion('mc'); });
    document.getElementById('btn-add-short-bottom').addEventListener('click', function () { addQuestion('short'); });
    document.getElementById('btn-add-long-bottom').addEventListener('click', function () { addQuestion('long'); });

    document.getElementById('btn-save-publish').addEventListener('click', saveAndPublishExam);

    document.getElementById('btn-copy-link').addEventListener('click', function () {
      const input = document.getElementById('share-student-link');
      input.select();
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(input.value).then(function () {
          U.showToast('لینک ورود دانش‌آموزان کپی شد.');
        });
      } else {
        document.execCommand('copy');
        U.showToast('لینک ورود دانش‌آموزان کپی شد.');
      }
    });

    document.getElementById('btn-download-config').addEventListener('click', downloadReadyConfigJs);

    // پشتیبان‌گیری و بازیابی JSON
    document.getElementById('btn-export-json').addEventListener('click', function () {
      try {
        const ex = collectAndValidateExam();
        const blob = new Blob([JSON.stringify(ex, null, 2)], { type: 'application/json;charset=utf-8' });
        U.triggerDownload(blob, (ex.title || 'azmoon') + '.json');
      } catch (err) {
        alert(err.message);
      }
    });

    document.getElementById('input-import-json').addEventListener('change', function (e) {
      const file = e.target.files && e.target.files[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = function (ev) {
        try {
          const imported = JSON.parse(ev.target.result);
          if (!imported.questions || !Array.isArray(imported.questions)) {
            throw new Error('ساختار فایل آزمون معتبر نیست.');
          }
          imported.id = 'exam_' + Date.now();
          state.exams.push(imported);
          populateExamSelector();
          selectExamById(imported.id);
          U.showToast('سوالات و تنظیمات آزمون با موفقیت بارگذاری شد.');
        } catch (err) {
          alert('خطا در خواندن فایل: ' + err.message);
        }
      };
      reader.readAsText(file);
      e.target.value = '';
    });

    // نتایج و خروجی اکسل
    document.getElementById('btn-refresh-results').addEventListener('click', loadResultsTable);

    document.getElementById('btn-export-excel').addEventListener('click', function () {
      const c = state.resultsCache;
      if (!c.rows || c.rows.length === 0) {
        U.showToast('هنوز داده‌ای برای خروجی اکسل ثبت نشده است.');
        return;
      }
      const title = (state.currentExam && state.currentExam.title) ? state.currentExam.title : 'نتایج_آزمون';
      U.exportToExcelXml('نتایج_' + title, title, c.headers, c.rows);
    });

    document.getElementById('btn-export-csv').addEventListener('click', function () {
      const c = state.resultsCache;
      if (!c.rows || c.rows.length === 0) {
        U.showToast('هنوز داده‌ای برای خروجی CSV ثبت نشده است.');
        return;
      }
      const title = (state.currentExam && state.currentExam.title) ? state.currentExam.title : 'نتایج_آزمون';
      U.exportToCsv('نتایج_' + title, c.headers, c.rows);
    });

    // تنظیمات اتصال ابری در تب چهارم
    document.getElementById('btn-test-cloud').addEventListener('click', async function () {
      const url = document.getElementById('cloud-api-url').value.trim();
      const pin = U.toEn(document.getElementById('cloud-pin').value.trim());
      const box = document.getElementById('cloud-test-result');
      if (!url) {
        box.className = 'alert alert-danger';
        box.textContent = 'لطفاً آدرس Web App گوگل شیت را وارد کنید.';
        box.classList.remove('hidden');
        return;
      }
      box.className = 'alert alert-info';
      box.textContent = 'در حال تست اتصال با گوگل شیت...';
      box.classList.remove('hidden');

      try {
        const res = await U.apiRequest(url, 'POST', { action: 'teacherGetExams', pin: pin }, { maxRetries: 2 });
        if (!res || !res.ok) throw new Error((res && res.error) ? res.error : 'عدم پاسخ صحیح از وب‌اپ');

        state.apiUrl = url;
        state.pin = pin;
        state.isCloud = true;
        if (Array.isArray(res.exams) && res.exams.length > 0) {
          state.exams = res.exams;
          populateExamSelector();
          selectExamById(state.exams[0].id);
        }
        localStorage.setItem(U.LOCAL_TEACHER_CFG_KEY, JSON.stringify({ apiUrl: url }));
        updateConnectionUI();
        updateShareLinkDisplay();

        box.className = 'alert alert-success';
        box.textContent = '✅ اتصال با گوگل شیت با موفقیت برقرار شد! اکنون می‌توانید آزمون خود را در تب اول ذخیره و منتشر کنید.';
      } catch (err) {
        box.className = 'alert alert-danger';
        box.textContent = '❌ خطا در اتصال: ' + err.message;
      }
    });

    document.getElementById('btn-switch-local').addEventListener('click', function () {
      state.isCloud = false;
      state.apiUrl = '';
      state.exams = U.getLocalExams();
      updateConnectionUI();
      populateExamSelector();
      selectExamById(state.exams[0].id);
      U.showToast('به حالت آزمایشی محلی تغییر وضعیت داده شد.');
    });
  }

  initShamsiPickers();
  loadSavedConnection();
  bindGlobalEvents();
})();
