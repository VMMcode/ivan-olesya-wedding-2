'use strict';

/* --- Конверт: видео и переход на совпадающей с референсом фазе --- */
(() => {
  const envelope = document.querySelector('[data-envelope]');
  const page = document.querySelector('.page');
  const video = envelope?.querySelector('[data-envelope-video]');
  const openButton = envelope?.querySelector('[data-envelope-open]');
  const skipButton = envelope?.querySelector('[data-envelope-skip]');
  if (!envelope || !page || !video || !openButton || !skipButton) return;
  const root = document.documentElement;
  const motion = window.matchMedia('(prefers-reduced-motion: reduce)');
  const theme = document.querySelector('meta[name="theme-color"]');
  const scrollY = window.scrollY;
  let opening = false;
  let leaving = false;
  let keyboardOpening = false;
  let watchdog;
  let finishTimer;
  let mp4Fallback = false;
  let playVersion = 0;
  let lastTime = 0;
  let audioSession;
  let previousAudioType;
  // Референс: кадр 144 (6 с); наш обрезанный ролик: кадр 61 (2.542 с).
  const revealAt = 61 / 24;
  let progressFrame;
  const hasVideoFrames = typeof video.requestVideoFrameCallback === 'function';

  function cancelProgress() {
    if (progressFrame === undefined) return;
    if (hasVideoFrames) video.cancelVideoFrameCallback(progressFrame);
    else window.cancelAnimationFrame(progressFrame);
    progressFrame = undefined;
  }

  function watchProgress() {
    if (!opening || leaving) return;
    if (hasVideoFrames) {
      progressFrame = video.requestVideoFrameCallback((now, frame) => {
        progressFrame = undefined;
        if (leaving) return;
        if (frame.mediaTime >= revealAt) reveal();
        else watchProgress();
      });
    } else {
      progressFrame = window.requestAnimationFrame(() => {
        progressFrame = undefined;
        if (leaving) return;
        if (video.currentTime >= revealAt) reveal();
        else watchProgress();
      });
    }
  }


  function muteVideo() {
    video.defaultMuted = true;
    video.muted = true;
    video.setAttribute('muted', '');
    try { video.volume = 0; } catch { /* iOS управляет громкостью системно. */ }
  }

  function mixWithBackgroundAudio() {
    // Best effort: поддержка AudioSession зависит от версии Safari.
    try {
      const session = navigator.audioSession;
      if (!session) return;
      const previous = session.type;
      session.type = 'ambient';
      audioSession = session;
      previousAudioType = previous;
    } catch { /* Видео остаётся muted, даже если API недоступен. */ }
  }

  function finish() {
    if (envelope.hidden) return;
    window.clearTimeout(finishTimer);
    video.pause();
    try {
      if (audioSession?.type === 'ambient') audioSession.type = previousAudioType;
    } catch { /* Не блокируем открытие приглашения из-за AudioSession. */ }
    envelope.hidden = true;
    page.inert = false;
    page.removeAttribute('aria-hidden');
    root.classList.remove('is-envelope-open', 'is-invitation-revealing');
    root.style.removeProperty('--envelope-scrollbar-width');
    root.style.setProperty('scroll-behavior', 'auto');
    window.scrollTo(0, scrollY);
    root.style.removeProperty('scroll-behavior');
    if (theme) theme.setAttribute('content', '#fef6ea');
    if (keyboardOpening) document.getElementById('hero-title')?.focus({ preventScroll: true });
  }

  function reveal() {
    if (leaving) return;
    leaving = true;
    cancelProgress();
    window.clearTimeout(watchdog);
    root.classList.add('is-invitation-revealing');
    envelope.classList.add('is-leaving');
    document.dispatchEvent(new Event('invitation:reveal'));
    if (motion.matches) finish();
    else finishTimer = window.setTimeout(finish, 1300);
  }

  function armWatchdog(delay = 8000) {
    window.clearTimeout(watchdog);
    watchdog = window.setTimeout(reveal, delay);
  }

  function fallbackToMp4() {
    if (leaving) return;
    // При ошибке поддерживаемого WebM явно пробуем MP4 один раз.
    if (mp4Fallback || /\.mp4(?:[?#]|$)/i.test(video.currentSrc)) {
      if (opening) reveal();
      return;
    }
    mp4Fallback = true;
    cancelProgress();
    ++playVersion;
    lastTime = 0;
    muteVideo();
    video.src = video.dataset.envelopeMp4;
    video.load();
    if (opening) {
      armWatchdog(12000);
      playVideo();
    }
  }

  function playVideo() {
    cancelProgress();
    watchProgress();
    const version = ++playVersion;
    const failed = error => {
      if (leaving || version !== playVersion) return;
      if (error?.name === 'NotSupportedError') fallbackToMp4();
      else reveal();
    };
    muteVideo();
    try {
      const playback = video.play();
      if (playback) playback.catch(failed);
    } catch (error) { failed(error); }
  }

  openButton.addEventListener('click', event => {
    if (opening || leaving) return;
    opening = true;
    keyboardOpening = event.detail === 0;
    openButton.disabled = true;
    skipButton.hidden = false;
    if (keyboardOpening) skipButton.focus({ preventScroll: true });
    if (motion.matches) return reveal();
    mixWithBackgroundAudio();
    armWatchdog(12000);
    if (video.error) fallbackToMp4();
    else playVideo();
  });
  video.addEventListener('playing', () => { if (opening && !leaving) armWatchdog(); });
  video.addEventListener('timeupdate', () => {
    if (!opening || leaving || video.currentTime <= lastTime) return;
    lastTime = video.currentTime;
    armWatchdog();
  });
  // ended — запасной путь; основной переход привязан к показанному кадру.
  video.addEventListener('ended', () => { if (opening) reveal(); });
  video.addEventListener('error', fallbackToMp4);
  skipButton.addEventListener('click', reveal);
  envelope.addEventListener('transitionend', event => {
    if (leaving && event.target === envelope && event.propertyName === 'opacity') finish();
  });
  envelope.addEventListener('touchmove', event => event.preventDefault(), { passive: false });
  envelope.addEventListener('wheel', event => event.preventDefault(), { passive: false });
  envelope.addEventListener('keydown', event => {
    if (event.key === 'Escape') { event.preventDefault(); keyboardOpening = true; reveal(); }
    if (event.key === 'Tab') {
      event.preventDefault();
      (opening ? skipButton : openButton).focus({ preventScroll: true });
    }
  });
  motion.addEventListener('change', () => { if (motion.matches && opening) reveal(); });
  muteVideo();
  if (!window.CSS?.supports('scrollbar-gutter: stable')) {
    root.style.setProperty('--envelope-scrollbar-width', `${Math.max(0, window.innerWidth - root.clientWidth)}px`);
  }
  page.inert = true;
  page.setAttribute('aria-hidden', 'true');
  if (theme) theme.setAttribute('content', '#631318');
  root.classList.add('is-envelope-open');
  envelope.hidden = false;
})();


/* --- Подъём карточки: исходные задержка, длительность и смещение --- */
(() => {
  const card = document.querySelector('[data-card-rise]');
  const image = card?.querySelector('img');
  const motion = window.matchMedia('(prefers-reduced-motion: reduce)');
  if (!card || !image) return;
  const run = () => {
    if (document.documentElement.classList.contains('is-envelope-open') &&
        !document.documentElement.classList.contains('is-invitation-revealing')) return;
    if (!image.naturalWidth) return;
    if (motion.matches) card.style.transform = 'translateY(calc(-290 * var(--u)))';
    else card.classList.add('is-rising');
  };
  document.addEventListener('invitation:reveal', run, { once: true });
  if (image.complete) run();
  else image.addEventListener('load', run, { once: true });
})();

/* --- Кружки палитры: координаты и очередность из оригинала --- */
(() => {
  const scene = document.querySelector('[data-dresscode-scene]');
  const image = scene?.querySelector('.dresscode__girl');
  const motion = window.matchMedia('(prefers-reduced-motion: reduce)');
  if (!scene || !image || motion.matches || !('IntersectionObserver' in window)) return;
  let observer;
  function prepare() {
    if (!image.naturalWidth || motion.matches) return;
    observer = new IntersectionObserver(entries => {
      if (!entries.some(entry => entry.isIntersecting)) return;
      scene.classList.add('is-visible');
      observer.disconnect();
    }, { threshold: .2 });
    scene.classList.add('is-palette-ready');
    observer.observe(scene);
  }
  if (image.complete) prepare();
  else image.addEventListener('load', prepare, { once: true });
  motion.addEventListener('change', () => {
    if (!motion.matches) return;
    observer?.disconnect();
    scene.classList.remove('is-palette-ready');
  });
})();

/* --- Подвешенные розы: исходное опускание на 200 единиц --- */
(() => {
  const roses = document.querySelector('[data-roses-drop]');
  const motion = window.matchMedia('(prefers-reduced-motion: reduce)');
  if (!roses || motion.matches || !('IntersectionObserver' in window)) return;
  const observer = new IntersectionObserver(entries => {
    if (!entries.some(entry => entry.isIntersecting)) return;
    roses.classList.add('is-dropping');
    observer.disconnect();
  }, { threshold: .2 });
  observer.observe(roses);
})();


/* ===== Отсчёт до сбора гостей: 27 февраля 2027, 11:30 МСК ===== */
(() => {
  const section = document.querySelector('[data-countdown]');
  if (!section) return;
  const target = Date.parse(section.dataset.weddingDatetime);
  if (!Number.isFinite(target)) return;
  const keys = ['days', 'hours', 'minutes', 'seconds'];
  const fields = keys.map(key => ({
    value: section.querySelector(`[data-countdown-value="${key}"]`),
    label: section.querySelector(`[data-countdown-label="${key}"]`),
  }));
  if (fields.some(field => !field.value || !field.label)) return;
  const forms = [
    ['день', 'дня', 'дней'],
    ['час', 'часа', 'часов'],
    ['минута', 'минуты', 'минут'],
    ['секунда', 'секунды', 'секунд'],
  ];
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  let interval;

  function plural(value, words) {
    const lastTwo = value % 100;
    if (lastTwo >= 11 && lastTwo <= 14) return words[2];
    const last = value % 10;
    return words[last === 1 ? 0 : last >= 2 && last <= 4 ? 1 : 2];
  }

  function render(animate = true) {
    // Всегда считаем от реального времени, включая возврат из фоновой вкладки.
    const remaining = Math.max(0, Math.ceil((target - Date.now()) / 1000));
    const values = [
      Math.floor(remaining / 86400),
      Math.floor(remaining / 3600) % 24,
      Math.floor(remaining / 60) % 60,
      remaining % 60,
    ];
    fields.forEach((field, index) => {
      const text = String(values[index]).padStart(2, '0');
      if (!field.digits || field.digits.length !== text.length) {
        field.digits = [...text].map(character => {
          const digit = document.createElement('span');
          digit.className = 'countdown__digit';
          digit.textContent = character;
          return digit;
        });
        field.value.replaceChildren(...field.digits);
      }
      field.digits.forEach((digit, position) => {
        if (digit.textContent === text[position]) return;
        digit.textContent = text[position];
        digit.classList.remove('is-tick');
        if (animate && !reducedMotion.matches) {
          void digit.offsetWidth; // Перезапуск только изменившегося разряда.
          digit.classList.add('is-tick');
        }
      });
      const label = plural(values[index], forms[index]);
      if (field.label.textContent !== label) field.label.textContent = label;
    });
    if (remaining === 0) clearInterval(interval);
  }

  render(false);
  if (target > Date.now()) interval = setInterval(render, 1000);
  window.addEventListener('pageshow', () => render(false));
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) render(false);
  });
})();

/* --- Тайминг: появления и центральная активная полоса из Артём/Анастасия --- */
(() => {
  const section = document.querySelector('.timeline');
  const stages = [...(section?.querySelectorAll('[data-timeline-item]') || [])];
  const motion = window.matchMedia('(prefers-reduced-motion: reduce)');
  if (!stages.length || motion.matches || !('IntersectionObserver' in window)) return;
  const reveal = new IntersectionObserver(entries => {
    let order = 0;
    entries.forEach(entry => {
      if (!entry.isIntersecting) return;
      entry.target.style.setProperty('--reveal-delay', `${Math.min(order++, 5) * .09}s`);
      entry.target.classList.add('is-visible');
      reveal.unobserve(entry.target);
    });
  }, { threshold: .15, rootMargin: '0px 0px -8% 0px' });
  section.querySelectorAll('.timeline__icon, .timeline__time, .timeline__name').forEach(element => {
    element.classList.add('timeline__reveal');
    reveal.observe(element);
  });
  const inBand = new Set();
  let active = null;
  const updateActive = () => {
    if (!inBand.size) return;
    const center = window.innerHeight / 2;
    let best = null;
    let bestDistance = Infinity;
    inBand.forEach(element => {
      const rect = element.getBoundingClientRect();
      const distance = Math.abs(rect.top + rect.height / 2 - center);
      if (distance < bestDistance) { best = element; bestDistance = distance; }
    });
    if (best && best !== active) {
      active?.classList.remove('is-active');
      best.classList.add('is-active');
      active = best;
    }
  };
  const observer = new IntersectionObserver(entries => {
    entries.forEach(entry => entry.isIntersecting ? inBand.add(entry.target) : inBand.delete(entry.target));
    updateActive();
  }, { rootMargin: '-35% 0px -35% 0px' });
  stages.forEach(stage => observer.observe(stage));
  section.classList.add('is-scroll-ready');
  motion.addEventListener('change', () => {
    if (!motion.matches) return;
    observer.disconnect(); reveal.disconnect();
    section.classList.remove('is-scroll-ready');
    section.querySelectorAll('.timeline__reveal').forEach(element => element.classList.add('is-visible'));
  });
})();

/* --- Люстра выдвигается из-под ткани к заданной позиции --- */
(() => {
  const image = document.querySelector('[data-chandelier]');
  const motion = window.matchMedia('(prefers-reduced-motion: reduce)');
  if (!image || motion.matches || !('IntersectionObserver' in window)) return;
  const observer = new IntersectionObserver(entries => {
    if (!entries.some(entry => entry.isIntersecting)) return;
    image.classList.add('is-emerging');
    observer.disconnect();
  }, { threshold: .1 });
  observer.observe(image);
})();

/* --- Анкета: зависимые вопросы, реальные запросы и явно обозначенное демо --- */
(() => {
  const form = document.querySelector('[data-rsvp-form]');
  if (!form) return;
  const status = document.querySelector('#rsvp-status');
  const button = form.querySelector('[type="submit"]');
  const dependent = form.querySelector('[data-attendance-dependent]');
  const select = form.querySelector('#rsvp-drink');
  const demoNote = document.querySelector('[data-demo-note]');
  const demoControls = document.querySelector('[data-demo-controls]');
  const endpoint = form.dataset.endpoint?.trim();
  const demo = !endpoint && form.dataset.demo === 'true';
  let instance;
  let sending = false;
  let savedPayload = '';

  function setStatus(state, message) {
    status.dataset.state = state;
    status.textContent = message;
  }
  function syncAttendance() {
    const declined = form.querySelector('[name="attendance"]:checked')?.value === 'no';
    dependent.disabled = declined;
    dependent.classList.toggle('is-muted', declined);
    dependent.setAttribute('aria-disabled', String(declined));
    select.disabled = declined;
    select.required = !declined;
    if (instance) {
      instance.update();
      instance.dropdown.classList.toggle('disabled', declined);
      instance.dropdown.setAttribute('aria-disabled', String(declined));
      instance.dropdown.setAttribute('aria-labelledby', 'rsvp-drink-label');
      instance.dropdown.tabIndex = declined ? -1 : 0;
    }
  }
  function busy(value) {
    sending = value;
    button.textContent = value ? 'Отправляем…' : 'Отправить ответ';
    if (value) form.setAttribute('aria-busy', 'true');
    else form.removeAttribute('aria-busy');
  }
  async function showDemo(result) {
    if (sending) return;
    busy(true);
    setStatus('sending', 'Демонстрация: отправляем ответ…');
    await new Promise(resolve => setTimeout(resolve, 900));
    setStatus(result, result === 'success'
      ? 'Демонстрация успеха: спасибо за ваш ответ! Данные не отправлялись.'
      : 'Демонстрация ошибки: не удалось отправить ответ. Попробуйте ещё раз.');
    busy(false);
  }
  if (select && window.NiceSelect) {
    instance = window.NiceSelect.bind(select, { searchable: false, placeholder: 'Выберите напиток' });
    select.parentElement.classList.add('is-enhanced');
  }
  if (demoNote) demoNote.hidden = !demo;
  if (demoControls) {
    demoControls.hidden = !demo;
    demoControls.querySelectorAll('[data-demo-result]').forEach(control => {
      control.addEventListener('click', () => showDemo(control.dataset.demoResult));
    });
  }
  syncAttendance();
  form.addEventListener('change', () => {
    syncAttendance();
    if (!sending) {
      savedPayload = '';
      setStatus('idle', demo ? 'Демонстрация формы: ответы не сохраняются.' : '');
    }
  });
  select.addEventListener('invalid', event => {
    if (!instance) return;
    event.preventDefault();
    instance.dropdown.focus();
    if (!instance.dropdown.classList.contains('open')) instance.dropdown.click();
  });
  form.addEventListener('submit', async event => {
    event.preventDefault();
    if (sending || !form.reportValidity()) return;
    const data = Object.fromEntries(new FormData(form));
    data.name = String(data.name || '').trim();
    if (!data.name) {
      setStatus('error', 'Укажите ваши имя и фамилию.');
      form.querySelector('[name="name"]').focus();
      return;
    }
    if (data.attendance === 'no') delete data.drink;
    if (demo) { await showDemo('success'); return; }
    if (!endpoint) {
      setStatus('error', 'Отправка пока не подключена. Ваш ответ не отправлен.');
      return;
    }
    const payload = JSON.stringify(data);
    if (payload === savedPayload) {
      setStatus('success', 'Этот ответ уже сохранён. Спасибо!');
      return;
    }
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 15000);
    busy(true);
    setStatus('sending', 'Сохраняем ваш ответ…');
    try {
      const response = await fetch(endpoint, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: payload, signal: controller.signal,
      });
      if (!response.ok) throw new Error('http');
      const result = await response.json();
      if (result.success !== true && result.ok !== true) throw new Error('not-saved');
      savedPayload = payload;
      setStatus('success', 'Спасибо! Ваш ответ сохранён.');
    } catch (error) {
      setStatus('error', error.name === 'AbortError'
        ? 'Сервер не ответил вовремя. Ответ не подтверждён; попробуйте ещё раз.'
        : 'Не удалось сохранить ответ. Проверьте соединение и попробуйте ещё раз.');
    } finally {
      clearTimeout(timeout);
      busy(false);
    }
  });
})();

/* --- Кнопка чата доступна для просмотра, пока ссылка не получена --- */
(() => {
  const button = document.querySelector('button.contacts__button');
  const status = document.querySelector('.contacts__status');
  if (!button || !status) return;
  button.addEventListener('click', () => {
    status.textContent = 'Ссылка на чат гостей появится здесь позже.';
  });
})();
