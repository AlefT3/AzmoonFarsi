/**
 * منطق کامل صفحه آزمون دانش‌آموز:
 * کنترل بازه زمانی، تایمر کلی و تک‌سوالی، تصادفی‌سازی پایدار، ضدتقلب (خروج از صفحه، قفل کپی و بازگشت، ضد رفرش)
 * و ارسال ایمن با مکانیزم تلاش مجدد خودکار
 */
(function () {
  const U = AzmoonUtils;

  let apiUrl = '';
  let serverOffsetMs = 0;
  let exam = null;
  let session = null;
  let examActive = false;

  let gateIntervalId = null;
  let examTimerIntervalId = null;
  let confirmCallback = null;

  const awayTracker = {
    isAway: false,
    leftAtMs: 0,
    initialInnerWidth: window.innerWidth,
    initialInnerHeight: window.innerHeight
  };

  function nowMs() {
    return Date.now() + serverOffsetMs;
  }

  function getSessionKey(examId) {
    return 'azmoon_active_session_' + examId;
  }

  function getCompletedKey(examId) {
    return 'azmoon_completed_receipt_' + examId;
  }

  function getPendingSubmitKey(examId) {
    return 'azmoon_pending_submit_' + examId;
  }

  function showView(viewId) {
    ['view-loading', 'view-error', 'view-entry', 'view-exam', 'view-submitting', 'view-completed'].forEach(function (id) {
      const el = document.getElementById(id);
      if (el) el.classList.toggle('hidden', id !== viewId);
    });
  }

  /* ================== بارگذاری اولیه آزمون ================== */
  async function init() {
    if (window.AZMOON_CONFIG && window.AZMOON_CONFIG.schoolName) {
      document.getElementById('header-school-name').textContent = window.AZMOON_CONFIG.schoolName;
    }

    apiUrl = U.resolveApiUrl();
    const params = new URLSearchParams(window.location.search);
    const requestedExamId = params.get('exam') || (window.AZMOON_CONFIG && window.AZMOON_CONFIG.defaultExamId) || '';

    try {
      if (apiUrl) {
        const res = await U.apiRequest(apiUrl, 'GET', {
          action: 'getPublicExam',
          examId: requestedExamId
        }, { maxRetries: 3 });

        if (!res || !res.ok || !res.exam) {
          throw new Error((res && res.error) ? res.error : 'آزمون مورد نظر یافت نشد.');
        }
        if (res.serverTime) {
          serverOffsetMs = Number(res.serverTime) - Date.now();
        }
        exam = res.exam;
      } else {
        // حالت آزمایشی محلی (بدون لو دادن گزینه صحیح در شیء دانش‌آموز)
        const localExams = U.getLocalExams();
        const found = requestedExamId
          ? localExams.find(function (x) { return x.id === requestedExamId; })
          : (localExams.find(function (x) { return x.isActive; }) || localExams[0]);

        if (!found) {
          throw new Error('هیچ آزمون فعالی یافت نشد.');
        }
        exam = sanitizeLocalExam(found);
      }

      document.title = exam.title + ' — آزمون آنلاین';
      document.getElementById('header-exam-subtitle').textContent = exam.title;

      // ۱. بررسی شرکت قبلی در همین مرورگر
      const savedReceipt = readJsonStorage(getCompletedKey(exam.id));
      if (savedReceipt) {
        renderCompletedReceipt(savedReceipt);
        return;
      }

      // ۲. بررسی وجود پاسخ‌نامه در صف ارسال (اگر اینترنت در لحظه ثبت قطع شده بود)
      const pendingPayload = readJsonStorage(getPendingSubmitKey(exam.id));
      if (pendingPayload) {
        await triggerFinalSubmission(pendingPayload);
        return;
      }

      // ۳. بازیابی جلسه فعال در صورت رفرش شدن صفحه
      const savedSession = readJsonStorage(getSessionKey(exam.id));
      if (savedSession && savedSession.examId === exam.id && !savedSession.submitted) {
        session = savedSession;
        resumeExamSession();
        return;
      }

      // ۴. نمایش صفحه ورود دانش‌آموز
      setupEntryView();
    } catch (err) {
      document.getElementById('error-message-text').textContent = err.message || 'خطا در دریافت اطلاعات آزمون.';
      showView('view-error');
    }
  }

  function sanitizeLocalExam(rawExam) {
    return {
      id: rawExam.id,
      title: rawExam.title,
      description: rawExam.description,
      settings: rawExam.settings || {},
      questions: (rawExam.questions || []).map(function (q, idx) {
        return {
          id: q.id,
          originalNumber: idx + 1,
          type: q.type,
          text: q.text,
          points: Number(q.points) || 0,
          timeLimitSec: Number(q.timeLimitSec) || 0,
          options: q.type === 'mc' ? (q.options || []).slice() : undefined
        };
      })
    };
  }

  /* ================== صفحه ورود و کنترل بازه زمانی آزمون ================== */
  function setupEntryView() {
    const s = exam.settings || {};
    document.getElementById('entry-exam-title').textContent = exam.title;
    document.getElementById('entry-exam-desc').textContent = exam.description || '';
    document.getElementById('meta-q-count').textContent = U.toFa((exam.questions || []).length) + ' سوال';
    document.getElementById('meta-duration').textContent = U.toFa(s.durationMinutes || 20) + ' دقیقه';
    document.getElementById('meta-nav-rule').textContent = s.lockPreviousQuestion !== false
      ? 'تک‌سوالی (قفل بازگشت)'
      : 'تک‌سوالی (با امکان بازگشت)';

    const winLines = [];
    if (s.startTimeMs) {
      winLines.push('زمان باز شدن آزمون: <strong>' + U.formatShamsiDateTime(s.startTimeMs, false) + '</strong>');
    }
    if (s.endTimeMs) {
      winLines.push('زمان بسته شدن خودکار آزمون: <strong>' + U.formatShamsiDateTime(s.endTimeMs, false) + '</strong>');
    }
    const winBox = document.getElementById('entry-window-info');
    if (winLines.length > 0) {
      winBox.innerHTML = winLines.join(' &nbsp;|&nbsp; ');
      winBox.classList.remove('hidden');
    } else {
      winBox.classList.add('hidden');
    }

    showView('view-entry');
    updateEntryTimeGate();
    if (gateIntervalId) clearInterval(gateIntervalId);
    gateIntervalId = setInterval(updateEntryTimeGate, 1000);
  }

  function updateEntryTimeGate() {
    const s = exam.settings || {};
    const current = nowMs();
    const gateBox = document.getElementById('entry-Gate-locked');
    const gateTitle = document.getElementById('gate-locked-title');
    const gateCountdown = document.getElementById('gate-locked-countdown');
    const form = document.getElementById('student-entry-form');
    const badge = document.getElementById('entry-status-badge');

    if (s.startTimeMs && current < Number(s.startTimeMs)) {
      const diffSec = Math.ceil((Number(s.startTimeMs) - current) / 1000);
      gateBox.className = 'alert alert-warning';
      gateBox.classList.remove('hidden');
      gateTitle.textContent = '⏳ زمان شروع این آزمون هنوز فرا نرسیده است.';
      gateCountdown.textContent = 'زمان باقی‌مانده تا باز شدن آزمون: ' + U.formatCountdown(diffSec);
      form.classList.add('hidden');
      badge.className = 'badge badge-warning';
      badge.textContent = 'در انتظار شروع';
      return;
    }

    if (s.endTimeMs && current > Number(s.endTimeMs)) {
      gateBox.className = 'alert alert-danger';
      gateBox.classList.remove('hidden');
      gateTitle.textContent = '⛔ مهلت شرکت در این آزمون به پایان رسیده است.';
      gateCountdown.textContent = 'آزمون در ' + U.formatShamsiDateTime(s.endTimeMs, false) + ' بسته شد.';
      form.classList.add('hidden');
      badge.className = 'badge badge-danger';
      badge.textContent = 'پایان‌یافته';
      return;
    }

    gateBox.classList.add('hidden');
    form.classList.remove('hidden');
    badge.className = 'badge badge-success';
    badge.textContent = 'در حال برگزاری';
  }

  /* ================== شروع آزمون جدید برای دانش‌آموز ================== */
  async function handleStartExam(e) {
    e.preventDefault();
    const nameInput = document.getElementById('student-name').value.trim();
    const rawCode = document.getElementById('student-code').value.trim();
    const normalizedCode = U.toEn(rawCode);
    const pledgeChecked = document.getElementById('honesty-pledge').checked;
    const errBox = document.getElementById('entry-form-error');
    const btn = document.getElementById('btn-start-exam');

    errBox.classList.add('hidden');

    if (nameInput.length < 3) {
      showEntryError('لطفاً نام و نام خانوادگی کامل خود را به فارسی وارد کنید.');
      return;
    }
    if (!normalizedCode) {
      showEntryError('لطفاً شماره کلاسی یا کد دانش‌آموزی خود را وارد کنید.');
      return;
    }
    if (!pledgeChecked) {
      showEntryError('تایید تیک «تعهدنامه صداقت در آزمون» پیش از شروع الزامی است.');
      return;
    }

    // بررسی مجدد بازه زمانی
    const s = exam.settings || {};
    const current = nowMs();
    if (s.startTimeMs && current < Number(s.startTimeMs)) {
      showEntryError('زمان شروع آزمون هنوز فرا نرسیده است.');
      return;
    }
    if (s.endTimeMs && current > Number(s.endTimeMs)) {
      showEntryError('مهلت شرکت در آزمون به پایان رسیده است.');
      return;
    }

    btn.disabled = true;
    btn.textContent = 'در حال بررسی کد دانش‌آموزی و آماده‌سازی سوالات...';

    try {
      // بررسی عدم شرکت قبلی با همین کد دانش‌آموزی
      if (apiUrl) {
        const check = await U.apiRequest(apiUrl, 'POST', {
          action: 'checkStudentEntry',
          examId: exam.id,
          studentCode: normalizedCode
        }, { maxRetries: 2 });

        if (check && check.serverTime) {
          serverOffsetMs = Number(check.serverTime) - Date.now();
        }
        if (!check || !check.ok) {
          throw new Error((check && check.error) ? check.error : 'امکان ورود با این کد دانش‌آموزی وجود ندارد.');
        }
      } else {
        if (U.hasLocalStudentSubmitted(exam.id, normalizedCode)) {
          throw new Error('با این کد دانش‌آموزی قبلاً در آزمون شرکت شده و پاسخ‌نامه ثبت گردیده است.');
        }
      }

      if (gateIntervalId) {
        clearInterval(gateIntervalId);
        gateIntervalId = null;
      }

      session = buildNewSession(nameInput, normalizedCode);
      persistSession();
      resumeExamSession();
    } catch (err) {
      showEntryError(err.message || 'خطا در شروع آزمون.');
    } finally {
      btn.disabled = false;
      btn.textContent = 'شروع آزمون و آغاز زمان‌سنج';
    }
  }

  function showEntryError(msg) {
    const errBox = document.getElementById('entry-form-error');
    errBox.textContent = msg;
    errBox.classList.remove('hidden');
  }

  /** ساخت جلسه آزمون همراه با تصادفی‌سازی پایدار سوالات و گزینه‌ها */
  function buildNewSession(studentName, studentCode) {
    const s = exam.settings || {};
    const startTs = nowMs();
    const durationMs = (Number(s.durationMinutes) || 20) * 60 * 1000;
    let deadlineMs = startTs + durationMs;
    if (s.endTimeMs && Number(s.endTimeMs) > 0) {
      deadlineMs = Math.min(deadlineMs, Number(s.endTimeMs));
    }

    // ترتیب سوالات
    const qIds = (exam.questions || []).map(function (q) { return q.id; });
    if (s.shuffleQuestions !== false) {
      shuffleArrayInPlace(qIds);
    }

    // ترتیب گزینه‌های سوالات تستی
    const optionOrders = {};
    (exam.questions || []).forEach(function (q) {
      if (q.type === 'mc') {
        const indices = [0, 1, 2, 3];
        if (s.shuffleOptions !== false) {
          shuffleArrayInPlace(indices);
        }
        optionOrders[q.id] = indices;
      }
    });

    const firstQId = qIds[0];
    const qStartedAtMap = {};
    if (firstQId) qStartedAtMap[firstQId] = startTs;

    return {
      submissionId: 'sub_' + Date.now() + '_' + Math.random().toString(36).substring(2, 8),
      examId: exam.id,
      studentName: studentName,
      studentCode: studentCode,
      startedAt: startTs,
      deadlineMs: deadlineMs,
      questionOrder: qIds,
      optionOrders: optionOrders,
      currentIndex: 0,
      answers: {},
      qStartedAtMap: qStartedAtMap,
      expiredQuestions: {},
      exitCount: 0,
      totalAwaySeconds: 0,
      submitted: false
    };
  }

  function shuffleArrayInPlace(arr) {
    for (let i = arr.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      const temp = arr[i];
      arr[i] = arr[j];
      arr[j] = temp;
    }
    return arr;
  }

  /* ================== اجرای محیط آزمون، نوار پیشرفت و تایمرها ================== */
  function resumeExamSession() {
    // بررسی اتمام وقت در زمانی که صفحه بسته بوده یا رفرش شده است
    if (nowMs() >= session.deadlineMs) {
      autoSubmitOnTimeUp('مهلت زمانی آزمون شما به پایان رسید و پاسخ‌های ثبت‌شده به صورت خودکار ارسال می‌شوند.');
      return;
    }

    examActive = true;
    awayTracker.initialInnerWidth = window.innerWidth;
    awayTracker.initialInnerHeight = window.innerHeight;
    enableAntiCheatProtection();

    const s = exam.settings || {};
    document.getElementById('student-badge-info').textContent =
      session.studentName + ' (' + U.toFa(session.studentCode) + ')';
    document.getElementById('lock-rule-hint').textContent = s.lockPreviousQuestion !== false
      ? '🔒 بازگشت به سوال قبلی غیرفعال است'
      : '↔️ امکان مرور سوال قبلی فعال است';
    updateExitBadge();

    showView('view-exam');
    renderCurrentQuestion();

    if (examTimerIntervalId) clearInterval(examTimerIntervalId);
    updateTimersTick();
    examTimerIntervalId = setInterval(updateTimersTick, 500);
  }

  function getQuestionById(qId) {
    return (exam.questions || []).find(function (q) { return q.id === qId; });
  }

  function getQuestionTimeLimitSec(q) {
    if (!q) return 0;
    if (Number(q.timeLimitSec) > 0) return Number(q.timeLimitSec);
    const globalPerQ = Number(exam.settings && exam.settings.perQuestionSeconds) || 0;
    return globalPerQ > 0 ? globalPerQ : 0;
  }

  function renderCurrentQuestion() {
    const total = session.questionOrder.length;
    if (session.currentIndex < 0) session.currentIndex = 0;
    if (session.currentIndex >= total) session.currentIndex = total - 1;

    const qId = session.questionOrder[session.currentIndex];
    const q = getQuestionById(qId);
    if (!q) return;

    if (!session.qStartedAtMap[qId]) {
      session.qStartedAtMap[qId] = nowMs();
      persistSession();
    }

    // به‌روزرسانی نوار پیشرفت
    const currentNum = session.currentIndex + 1;
    document.getElementById('progress-label').textContent =
      'سوال ' + U.toFa(currentNum) + ' از ' + U.toFa(total);
    const pct = Math.round((currentNum / total) * 100);
    document.getElementById('progress-bar-fill').style.width = pct + '%';

    // نوع و بارم سوال
    const typeBadge = document.getElementById('current-q-type-badge');
    if (q.type === 'mc') {
      typeBadge.className = 'badge badge-primary';
      typeBadge.textContent = 'سوال تستی چهارگزینه‌ای';
    } else if (q.type === 'short') {
      typeBadge.className = 'badge badge-info';
      typeBadge.textContent = 'سوال کوتاه‌پاسخ';
    } else {
      typeBadge.className = 'badge badge-warning';
      typeBadge.textContent = 'سوال تشریحی';
    }
    document.getElementById('current-q-points-badge').textContent =
      'بارم: ' + U.toFa(q.points) + ' نمره';

    // صورت سوال
    document.getElementById('current-q-stem').textContent = q.text;

    // ناحیه پاسخ
    const area = document.getElementById('current-q-answer-area');
    area.innerHTML = '';
    const savedAns = session.answers[q.id];

    if (q.type === 'mc') {
      const list = document.createElement('div');
      list.className = 'options-list';
      const optOrder = (session.optionOrders && session.optionOrders[q.id]) ? session.optionOrders[q.id] : [0, 1, 2, 3];

      optOrder.forEach(function (origOptIdx, displayIdx) {
        const optText = (q.options && q.options[origOptIdx] !== undefined) ? q.options[origOptIdx] : '';
        const isSelected = savedAns !== undefined && savedAns !== '' && Number(savedAns) === Number(origOptIdx);

        const item = document.createElement('div');
        item.className = 'option-item' + (isSelected ? ' selected' : '');
        item.setAttribute('role', 'button');
        item.setAttribute('tabindex', '0');
        item.innerHTML =
          '<div class="option-radio"></div>' +
          '<span class="option-number">' + U.toFa(displayIdx + 1) + ')</span>' +
          '<span class="option-text"></span>';
        item.querySelector('.option-text').textContent = optText;

        const selectHandler = function () {
          session.answers[q.id] = origOptIdx;
          persistSession();
          list.querySelectorAll('.option-item').forEach(function (el) {
            el.classList.remove('selected');
          });
          item.classList.add('selected');
        };

        item.addEventListener('click', selectHandler);
        item.addEventListener('keydown', function (ev) {
          if (ev.key === 'Enter' || ev.key === ' ') {
            ev.preventDefault();
            selectHandler();
          }
        });

        list.appendChild(item);
      });
      area.appendChild(list);
    } else if (q.type === 'short') {
      const wrap = document.createElement('div');
      wrap.className = 'form-group';
      wrap.innerHTML = '<label class="form-label">پاسخ کوتاه خود را در کادر زیر بنویسید:</label>';
      const inp = document.createElement('input');
      inp.type = 'text';
      inp.className = 'form-control';
      inp.placeholder = 'پاسخ خود را اینجا تایپ کنید...';
      inp.value = savedAns !== undefined ? String(savedAns) : '';
      inp.addEventListener('input', function () {
        session.answers[q.id] = inp.value;
        persistSession();
      });
      // جلوگیری از Paste متن آماده از بیرون در کادر تشریحی
      inp.addEventListener('paste', blockPasteHandler);
      wrap.appendChild(inp);
      area.appendChild(wrap);
    } else {
      const wrap = document.createElement('div');
      wrap.className = 'form-group';
      wrap.innerHTML = '<label class="form-label">پاسخ تشریحی کامل خود را در کادر زیر بنویسید:</label>';
      const ta = document.createElement('textarea');
      ta.className = 'form-control';
      ta.rows = 5;
      ta.placeholder = 'شرح کامل پاسخ خود را اینجا بنویسید...';
      ta.value = savedAns !== undefined ? String(savedAns) : '';
      ta.addEventListener('input', function () {
        session.answers[q.id] = ta.value;
        persistSession();
      });
      ta.addEventListener('paste', blockPasteHandler);
      wrap.appendChild(ta);
      area.appendChild(wrap);
    }

    // تنظیم دکمه‌های قبلی / بعدی / ثبت نهایی
    const lockPrev = !(exam.settings && exam.settings.lockPreviousQuestion === false);
    const prevBtn = document.getElementById('btn-prev-q');
    const nextBtn = document.getElementById('btn-next-q');
    const finishBtn = document.getElementById('btn-finish-exam');

    const canGoBack = !lockPrev && session.currentIndex > 0 && !hasPreviousExpiredQuestion();
    prevBtn.classList.toggle('hidden', !canGoBack);

    const isLast = session.currentIndex === total - 1;
    nextBtn.classList.toggle('hidden', isLast);
    finishBtn.classList.toggle('hidden', !isLast);

    updateTimersTick();
  }

  function hasPreviousExpiredQuestion() {
    if (session.currentIndex <= 0) return true;
    const prevId = session.questionOrder[session.currentIndex - 1];
    return Boolean(session.expiredQuestions && session.expiredQuestions[prevId]);
  }

  function updateTimersTick() {
    if (!examActive || !session) return;
    const current = nowMs();

    // ۱. تایمر کلی آزمون (با در نظر گرفتن هم مهلت پاسخ‌گویی و هم ساعت بسته شدن آزمون)
    const overallRemSec = Math.max(0, Math.ceil((session.deadlineMs - current) / 1000));
    const overallText = document.getElementById('overall-timer-text');
    const overallPill = document.getElementById('overall-timer-pill');
    overallText.textContent = U.formatCountdown(overallRemSec);
    overallPill.classList.toggle('urgent', overallRemSec <= 60);

    if (overallRemSec <= 0) {
      autoSubmitOnTimeUp('زمان آزمون به پایان رسید! پاسخ‌های شما به صورت خودکار در حال ثبت است.');
      return;
    }

    // ۲. تایمر اختصاصی هر سوال (در صورت فعال بودن)
    const qId = session.questionOrder[session.currentIndex];
    const q = getQuestionById(qId);
    const qLimit = getQuestionTimeLimitSec(q);
    const qPill = document.getElementById('question-timer-pill');
    const qText = document.getElementById('question-timer-text');

    if (qLimit > 0) {
      qPill.classList.remove('hidden');
      const qStart = session.qStartedAtMap[qId] || current;
      const qRemSec = Math.max(0, Math.ceil((qStart + qLimit * 1000 - current) / 1000));
      qText.textContent = U.formatCountdown(qRemSec);
      qPill.classList.toggle('urgent', qRemSec <= 10);

      if (qRemSec <= 0) {
        session.expiredQuestions[qId] = true;
        persistSession();
        if (session.currentIndex < session.questionOrder.length - 1) {
          U.showToast('مهلت پاسخ به سوال قبلی تمام شد؛ انتقال خودکار به سوال بعدی.');
          session.currentIndex += 1;
          persistSession();
          renderCurrentQuestion();
        } else {
          autoSubmitOnTimeUp('مهلت سوال پایانی به اتمام رسید؛ در حال ثبت خودکار پاسخ‌نامه.');
        }
      }
    } else {
      qPill.classList.add('hidden');
    }
  }

  /* ================== حرکت بین سوالات ================== */
  function isCurrentQuestionAnswered() {
    const qId = session.questionOrder[session.currentIndex];
    const val = session.answers[qId];
    return val !== undefined && val !== null && String(val).trim() !== '';
  }

  function handleNextQuestion() {
    const lockPrev = !(exam.settings && exam.settings.lockPreviousQuestion === false);
    if (lockPrev && !isCurrentQuestionAnswered()) {
      openConfirmModal(
        'رد کردن سوال بدون پاسخ؟',
        'شما هنوز به این سوال پاسخی نداده‌اید و پس از رفتن به سوال بعدی امکان بازگشت به این سوال وجود ندارد. آیا مطمئن هستید؟',
        function () {
          advanceToNextQuestion();
        }
      );
      return;
    }
    advanceToNextQuestion();
  }

  function advanceToNextQuestion() {
    if (session.currentIndex < session.questionOrder.length - 1) {
      session.currentIndex += 1;
      persistSession();
      renderCurrentQuestion();
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  }

  function handlePrevQuestion() {
    const lockPrev = !(exam.settings && exam.settings.lockPreviousQuestion === false);
    if (lockPrev) return;
    if (session.currentIndex > 0 && !hasPreviousExpiredQuestion()) {
      session.currentIndex -= 1;
      persistSession();
      renderCurrentQuestion();
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  }

  function handleManualFinishClick() {
    const unansweredCount = session.questionOrder.filter(function (qId) {
      const v = session.answers[qId];
      return v === undefined || v === null || String(v).trim() === '';
    }).length;

    const msg = unansweredCount > 0
      ? ('شما به ' + U.toFa(unansweredCount) + ' سوال پاسخ نداده‌اید. آیا از ثبت نهایی و پایان آزمون اطمینان دارید؟ پس از ثبت امکان ویرایش یا ورود مجدد وجود ندارد.')
      : 'آیا از ثبت نهایی پاسخ‌نامه و پایان آزمون اطمینان دارید؟';

    openConfirmModal('ثبت نهایی پاسخ‌نامه', msg, function () {
      finalizeAndSubmitExam();
    });
  }

  /* ================== سیستم ضدتقلب (رصد خروج از صفحه و قفل کپی/راست‌کلیک) ================== */
  function enableAntiCheatProtection() {
    document.body.classList.add('exam-protected');
  }

  function disableAntiCheatProtection() {
    document.body.classList.remove('exam-protected');
  }

  function recordPageLeave() {
    if (!examActive || !session || awayTracker.isAway) return;
    awayTracker.isAway = true;
    awayTracker.leftAtMs = Date.now();
    session.exitCount = (Number(session.exitCount) || 0) + 1;
    persistSession();
    updateExitBadge();
  }

  function recordPageReturn() {
    if (!examActive || !session || !awayTracker.isAway) return;
    const elapsedSec = Math.max(1, Math.round((Date.now() - awayTracker.leftAtMs) / 1000));
    awayTracker.isAway = false;
    session.totalAwaySeconds = (Number(session.totalAwaySeconds) || 0) + elapsedSec;
    persistSession();
    updateExitBadge();

    // نمایش مودال هشدار خروج از صفحه
    document.getElementById('modal-exit-count').textContent = U.toFa(session.exitCount) + ' بار';
    document.getElementById('modal-away-time').textContent = U.formatDuration(session.totalAwaySeconds);
    document.getElementById('focus-warning-modal').classList.remove('hidden');
  }

  function updateExitBadge() {
    if (!session) return;
    const el = document.getElementById('exit-counter-badge');
    const c = Number(session.exitCount) || 0;
    el.textContent = 'خروج از صفحه: ' + U.toFa(c) + ' بار';
    if (c > 0) {
      el.style.color = 'var(--danger)';
      el.style.fontWeight = '700';
    }
  }

  function blockPasteHandler(e) {
    if (!examActive) return;
    e.preventDefault();
    U.showToast('چسباندن متن کپی‌شده (Paste) در محیط آزمون مجاز نیست.');
  }

  function setupGlobalSecurityListeners() {
    // ۱. تغییر تب یا کوچک کردن مرورگر
    document.addEventListener('visibilitychange', function () {
      if (!examActive) return;
      if (document.hidden) {
        recordPageLeave();
      } else {
        recordPageReturn();
      }
    });

    // ۲. رفتن به برنامه دیگر یا کلیک بیرون از پنجره مرورگر
    window.addEventListener('blur', function () {
      if (!examActive) return;
      recordPageLeave();
    });

    window.addEventListener('focus', function () {
      if (!examActive) return;
      if (!document.hidden) {
        recordPageReturn();
      }
    });

    // ۳. تشخیص کوچک کردن غیرعادی صفحه (Split-Screen در موبایل یا کامپیوتر)
    window.addEventListener('resize', function () {
      if (!examActive) return;
      // نادیده گرفتن باز شدن کیبورد مجازی موبایل که فقط ارتفاع را کم می‌کند
      const widthShrunk = window.innerWidth < awayTracker.initialInnerWidth * 0.72;
      if (widthShrunk && !awayTracker.isAway) {
        recordPageLeave();
        setTimeout(function () {
          if (document.hasFocus() && !document.hidden) {
            recordPageReturn();
          }
        }, 600);
      }
    });

    // ۴. قفل راست‌کلیک، کپی، برش و میانبرهای صفحه‌کلید در حین آزمون
    document.addEventListener('contextmenu', function (e) {
      if (!examActive) return;
      e.preventDefault();
      U.showToast('راست‌کلیک در صفحه آزمون غیرفعال است.');
    });

    ['copy', 'cut', 'dragstart'].forEach(function (evName) {
      document.addEventListener(evName, function (e) {
        if (!examActive) return;
        e.preventDefault();
        U.showToast('کپی کردن متن سوالات در محیط آزمون غیرفعال است.');
      });
    });

    document.addEventListener('keydown', function (e) {
      if (!examActive) return;
      const key = (e.key || '').toLowerCase();
      const ctrlOrCmd = e.ctrlKey || e.metaKey;
      if (
        e.key === 'F12' ||
        (ctrlOrCmd && (key === 'c' || key === 'x' || key === 'u' || key === 's' || key === 'p')) ||
        (ctrlOrCmd && e.shiftKey && (key === 'i' || key === 'j'))
      ) {
        e.preventDefault();
        U.showToast('این کلید میانبر در محیط آزمون غیرفعال است.');
      }
    });
  }

  /* ================== ثبت خودکار و ارسال با تلاش مجدد خودکار ================== */
  function autoSubmitOnTimeUp(reasonMessage) {
    closeAllModals();
    U.showToast(reasonMessage);
    finalizeAndSubmitExam();
  }

  async function finalizeAndSubmitExam() {
    if (!session) return;
    examActive = false;
    if (examTimerIntervalId) {
      clearInterval(examTimerIntervalId);
      examTimerIntervalId = null;
    }
    if (awayTracker.isAway) {
      const extra = Math.max(1, Math.round((Date.now() - awayTracker.leftAtMs) / 1000));
      session.totalAwaySeconds = (Number(session.totalAwaySeconds) || 0) + extra;
      awayTracker.isAway = false;
    }
    disableAntiCheatProtection();
    closeAllModals();

    const payload = {
      action: 'submitExam',
      submissionId: session.submissionId,
      examId: session.examId,
      studentName: session.studentName,
      studentCode: session.studentCode,
      startedAt: session.startedAt,
      exitCount: session.exitCount || 0,
      totalAwaySeconds: session.totalAwaySeconds || 0,
      answers: session.answers || {}
    };

    // ذخیره فوری در صف ارسال پایدار تا با قطع اینترنت یا رفرش هرگز پاسخ‌نامه از دست نرود
    localStorage.setItem(getPendingSubmitKey(exam.id), JSON.stringify(payload));
    session.submitted = true;
    persistSession();

    await triggerFinalSubmission(payload);
  }

  async function triggerFinalSubmission(payload) {
    showView('view-submitting');
    const titleEl = document.getElementById('submitting-title');
    const detailEl = document.getElementById('submitting-detail');
    const retryBox = document.getElementById('submit-manual-retry-box');

    titleEl.textContent = 'در حال ارسال و ثبت امن پاسخ‌نامه...';
    detailEl.textContent = 'لطفاً چند لحظه صبر کنید و صفحه را نبندید.';
    retryBox.classList.add('hidden');

    try {
      let res;
      if (apiUrl) {
        res = await U.apiRequest(apiUrl, 'POST', payload, {
          maxRetries: 5,
          onRetry: function (attempt, maxRetries) {
            titleEl.textContent = 'در حال تلاش مجدد خودکار برای ثبت پاسخ‌نامه...';
            detailEl.textContent =
              'ترافیک لحظه‌ای سرور بالاست یا اینترنت ضعیف است (تلاش خودکار ' +
              U.toFa(attempt) + ' از ' + U.toFa(maxRetries) + '). پاسخ‌های شما کاملاً محفوظ است.';
          }
        });
        if (!res || !res.ok) {
          throw new Error((res && res.error) ? res.error : 'خطا در ثبت پاسخ‌نامه در سرور.');
        }
      } else {
        res = U.submitLocalExam(payload);
      }

      const receipt = {
        studentName: payload.studentName,
        studentCode: payload.studentCode,
        submittedAtShamsi: res.submittedAtShamsi || U.formatShamsiDateTime(Date.now(), true),
        trackingCode: res.trackingCode || ('AZ-' + payload.studentCode),
        mcScoreText: res.mcScoreText || '',
        hasDescriptive: Boolean(res.hasDescriptive),
        showScore: Boolean(exam.settings && exam.settings.showScoreToStudent && res.mcScoreText)
      };

      // پاکسازی صف موقت و قفل دائمی آزمون در این مرورگر
      localStorage.removeItem(getPendingSubmitKey(exam.id));
      localStorage.removeItem(getSessionKey(exam.id));
      localStorage.setItem(getCompletedKey(exam.id), JSON.stringify(receipt));

      renderCompletedReceipt(receipt);
    } catch (err) {
      titleEl.textContent = 'اختلال در اینترنت هنگام ارسال پاسخ‌نامه';
      detailEl.textContent =
        'پاسخ‌های شما در حافظه مرورگر کاملاً ذخیره شده است. اینترنت خود را بررسی کرده و روی «تلاش مجدد ارسال» کلیک کنید.';
      retryBox.classList.remove('hidden');

      document.getElementById('btn-manual-retry-submit').onclick = function () {
        triggerFinalSubmission(payload);
      };
      document.getElementById('btn-download-backup-receipt').onclick = function () {
        const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json;charset=utf-8' });
        U.triggerDownload(blob, 'pasokhnameh_' + payload.studentCode + '.json');
      };
    }
  }

  function renderCompletedReceipt(receipt) {
    showView('view-completed');
    document.getElementById('receipt-name').textContent = receipt.studentName;
    document.getElementById('receipt-code').textContent = U.toFa(receipt.studentCode);
    document.getElementById('receipt-time').textContent = receipt.submittedAtShamsi;
    document.getElementById('receipt-tracking').textContent = U.toFa(receipt.trackingCode);

    const scoreBox = document.getElementById('receipt-score-box');
    if (receipt.showScore && receipt.mcScoreText) {
      document.getElementById('receipt-score-value').textContent = receipt.mcScoreText;
      document.getElementById('receipt-desc-note').textContent = receipt.hasDescriptive
        ? 'نمره سوالات تشریحی پس از بررسی توسط معلم به نمره نهایی اضافه خواهد شد.'
        : '';
      scoreBox.classList.remove('hidden');
    } else {
      scoreBox.classList.add('hidden');
    }
  }

  /* ================== توابع کمکی مودال و ذخیره‌سازی ================== */
  function openConfirmModal(title, text, onYes) {
    document.getElementById('confirm-modal-title').textContent = title;
    document.getElementById('confirm-modal-text').textContent = text;
    confirmCallback = onYes;
    document.getElementById('confirm-modal').classList.remove('hidden');
  }

  function closeAllModals() {
    document.getElementById('confirm-modal').classList.add('hidden');
    document.getElementById('focus-warning-modal').classList.add('hidden');
  }

  function persistSession() {
    if (session && exam) {
      localStorage.setItem(getSessionKey(exam.id), JSON.stringify(session));
    }
  }

  function readJsonStorage(key) {
    try {
      const raw = localStorage.getItem(key);
      return raw ? JSON.parse(raw) : null;
    } catch (e) {
      return null;
    }
  }

  function bindDOMEvents() {
    document.getElementById('student-entry-form').addEventListener('submit', handleStartExam);
    document.getElementById('btn-next-q').addEventListener('click', handleNextQuestion);
    document.getElementById('btn-prev-q').addEventListener('click', handlePrevQuestion);
    document.getElementById('btn-finish-exam').addEventListener('click', handleManualFinishClick);

    document.getElementById('btn-ack-warning').addEventListener('click', function () {
      document.getElementById('focus-warning-modal').classList.add('hidden');
    });

    document.getElementById('btn-confirm-yes').addEventListener('click', function () {
      document.getElementById('confirm-modal').classList.add('hidden');
      if (typeof confirmCallback === 'function') {
        const fn = confirmCallback;
        confirmCallback = null;
        fn();
      }
    });

    document.getElementById('btn-confirm-no').addEventListener('click', function () {
      document.getElementById('confirm-modal').classList.add('hidden');
      confirmCallback = null;
    });
  }

  setupGlobalSecurityListeners();
  bindDOMEvents();
  init();
})();
