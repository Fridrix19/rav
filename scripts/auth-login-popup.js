/**
 * Попап входа: AJAX /login, /confirm, повторная отправка SMS с интервалами (сервер).
 * Vanilla JS (fetch, FormData), без jQuery.
 */
(function () {
    'use strict';

    let resendIntervalId = null;
    let loginCooldownIntervalId = null;
    let lastShownConfirmError = '';

    /** Ссылка/подсказка последнего кулдауна повторной отправки (для полного сброса UI). */
    let lastResendLink = null;
    let lastResendHint = null;
    /** Секунды до конца кулдауна SMS на шаге с кодом (синхронно с «Запросить код ещё раз»). */
    let smsCooldownRemainSec = 0;

    const getCsrfToken = () =>
        document.querySelector('meta[name="csrf-token"]')?.getAttribute('content') ?? '';

    const getCookie = (name) => {
        const parts = document.cookie ? document.cookie.split('; ') : [];
        for (let i = 0; i < parts.length; i += 1) {
            const pair = parts[i].split('=');
            const key = pair.shift();
            if (key === name) {
                return pair.join('=');
            }
        }
        return '';
    };

    const getXsrfTokenFromCookie = () => {
        const raw = getCookie('XSRF-TOKEN');
        if (!raw) return '';
        try {
            return decodeURIComponent(raw);
        } catch (e) {
            return raw;
        }
    };

    const jsonFetchHeaders = () => ({
        Accept: 'application/json',
        'X-Requested-With': 'XMLHttpRequest',
        'X-CSRF-TOKEN': getCsrfToken(),
    });

    const formatMMSS = (totalSeconds) => {
        const m = Math.floor(totalSeconds / 60);
        const s = totalSeconds % 60;
        return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
    };

    /** Без секунд в тексте: таймер у «Запросить код ещё раз» / под кнопкой «Далее». */
    const MSG_WAIT_RESEND_BEFORE_CHANGE_PHONE = 'Дождитесь возможности повторной отправки кода.';

    const showBackPhoneBlockedHint = () => {
        const backErr = document.getElementById('backToPhoneCooldownError');
        if (backErr) {
            backErr.textContent = MSG_WAIT_RESEND_BEFORE_CHANGE_PHONE;
            backErr.classList.add('active');
        }
    };

    const clearBackPhoneBlockedHint = () => {
        const backErr = document.getElementById('backToPhoneCooldownError');
        if (backErr) {
            backErr.textContent = '';
            backErr.classList.remove('active');
        }
    };

    const resetResendCooldownUi = (linkEl, hintEl) => {
        if (linkEl) {
            linkEl.style.pointerEvents = '';
            linkEl.classList.remove('text-muted', 'is-disabled');
        }
        if (hintEl) {
            hintEl.textContent = '';
            hintEl.style.display = 'none';
        }
        smsCooldownRemainSec = 0;
        clearBackPhoneBlockedHint();
    };

    const stopResendCooldown = () => {
        if (resendIntervalId !== null) {
            clearInterval(resendIntervalId);
            resendIntervalId = null;
        }
        resetResendCooldownUi(lastResendLink, lastResendHint);
        lastResendLink = null;
        lastResendHint = null;
    };

    const stopLoginSubmitCooldown = () => {
        if (loginCooldownIntervalId !== null) {
            clearInterval(loginCooldownIntervalId);
            loginCooldownIntervalId = null;
        }
    };

    /**
     * Кулдаун на кнопке «Далее» при лимите отправки SMS (в т.ч. после смены номера).
     *
     * @param {number} seconds
     * @param {HTMLButtonElement | null} btn
     * @param {HTMLElement | null} hintEl
     */
    const startLoginSubmitCooldown = (seconds, btn, hintEl) => {
        stopLoginSubmitCooldown();
        if (!btn) return;

        const resetUi = () => {
            btn.disabled = false;
            if (hintEl) {
                hintEl.textContent = '';
                hintEl.style.display = 'none';
            }
        };

        if (!seconds || seconds <= 0) {
            resetUi();
            return;
        }

        let remain = Number.parseInt(String(seconds), 10);
        btn.disabled = true;
        if (hintEl) {
            hintEl.style.display = 'block';
            hintEl.textContent = `Отправка кода на номер через ${formatMMSS(remain)}`;
        }

        loginCooldownIntervalId = window.setInterval(() => {
            remain -= 1;
            if (remain <= 0) {
                stopLoginSubmitCooldown();
                resetUi();
                return;
            }
            if (hintEl) {
                hintEl.textContent = `Отправка кода на номер через ${formatMMSS(remain)}`;
            }
        }, 1000);
    };

    /**
     * @param {number} seconds
     * @param {HTMLElement} linkEl
     * @param {HTMLElement} hintEl
     */
    const startResendCooldown = (seconds, linkEl, hintEl) => {
        stopResendCooldown();

        lastResendLink = linkEl;
        lastResendHint = hintEl;

        if (!seconds || seconds <= 0) {
            resetResendCooldownUi(linkEl, hintEl);
            lastResendLink = null;
            lastResendHint = null;
            return;
        }

        let remain = Number.parseInt(String(seconds), 10);
        smsCooldownRemainSec = remain;

        linkEl.style.pointerEvents = 'none';
        linkEl.classList.add('text-muted', 'is-disabled');
        hintEl.style.display = 'block';
        hintEl.textContent = `Повторная отправка через ${formatMMSS(remain)}`;

        resendIntervalId = window.setInterval(() => {
            remain -= 1;
            smsCooldownRemainSec = Math.max(0, remain);
            if (remain <= 0) {
                stopResendCooldown();
                return;
            }
            hintEl.textContent = `Повторная отправка через ${formatMMSS(remain)}`;
        }, 1000);
    };

    /**
     * @param {HTMLButtonElement | null} btn
     * @param {boolean} loading
     */
    const setLoading = (btn, loading) => {
        if (!btn) return;
        const textEl = btn.querySelector('.btn-text');
        const loadEl = btn.querySelector('.btn-loading');
        btn.disabled = loading;
        if (textEl) textEl.style.display = loading ? 'none' : '';
        if (loadEl) loadEl.style.display = loading ? '' : 'none';
    };

    /**
     * @param {HTMLInputElement | null} input
     * @param {HTMLElement | null} errorEl
     * @param {string} message
     */
    const showFieldError = (input, errorEl, message) => {
        if (input) input.classList.add('is-invalid');
        if (errorEl) {
            const msg = String(message ?? '').trim();
            errorEl.textContent = msg;
            errorEl.classList.toggle('active', Boolean(msg));
        }
    };

    /**
     * @param {HTMLInputElement | null} input
     * @param {HTMLElement | null} errorEl
     */
    const clearFieldError = (input, errorEl) => {
        if (input) input.classList.remove('is-invalid');
        if (errorEl) {
            errorEl.textContent = '';
            errorEl.classList.remove('active');
        }
    };

    /**
     * @param {string} url
     * @param {HTMLFormElement} form
     */
    const postForm = async (url, form) => {
        const fd = new FormData(form);
        // На части браузеров/сценариев бэка из BFCache hidden _token бывает устаревшим.
        // В таком случае надёжнее передать XSRF из cookie (актуален для текущей сессии).
        fd.delete('_token');

        const xsrf = getXsrfTokenFromCookie();
        const res = await fetch(url, {
            method: 'POST',
            credentials: 'same-origin',
            headers: {
                ...jsonFetchHeaders(),
                ...(xsrf ? { 'X-XSRF-TOKEN': xsrf } : {}),
                ...(!xsrf && getCsrfToken() ? { 'X-CSRF-TOKEN': getCsrfToken() } : {}),
            },
            body: fd,
        });
        const data = await res.json().catch(() => ({}));
        return { res, data };
    };

    /**
     * @param {string} mobile
     */
    const fetchResend = async (mobile) => {
        const qs = new URLSearchParams({ mobile });
        const res = await fetch(`/resend?${qs.toString()}`, {
            method: 'GET',
            headers: jsonFetchHeaders(),
        });
        const data = await res.json().catch(() => ({}));
        return { res, data };
    };

    const phoneValidationConfig = window.phoneValidationConfig ?? {
        countryCode: '375',
        operatorCodes: ['25', '29', '33', '44'],
        message: '',
    };
    const PHONE_VALIDATION_MESSAGE = phoneValidationConfig.message || 'Неверный номер.';

    /** Мобильные коды РБ после +375 берутся из серверной конфигурации. */
    const BELARUS_MOBILE_FULL_RE = new RegExp(
        `^${phoneValidationConfig.countryCode}(${phoneValidationConfig.operatorCodes.join('|')})\\d{7}$`
    );

    /**
     * @param {string} raw
     * @returns {string | null}
     */
    const parseBelarusMobileToFull = (raw) => {
        const digits = String(raw ?? '').replace(/\D/g, '');
        if (digits.length === 12 && digits.startsWith(phoneValidationConfig.countryCode)) return digits;
        if (digits.length === 9) return `${phoneValidationConfig.countryCode}${digits}`;
        return null;
    };

    /**
     * @param {string} raw
     */
    const isValidBelarusMobileInput = (raw) => {
        const full = parseBelarusMobileToFull(raw);
        return full !== null && BELARUS_MOBILE_FULL_RE.test(full);
    };

    const ensureResendHint = (resendLink) => {
        let hint = document.getElementById('resendCooldown');
        if (!hint && resendLink?.parentElement) {
            hint = document.createElement('span');
            hint.id = 'resendCooldown';
            hint.className = 'text-muted small d-block mt-1';
            hint.style.display = 'none';
            resendLink.insertAdjacentElement('afterend', hint);
        }
        return hint;
    };

    const hasSmartCaptchaToken = (form) => {
        const tokenInput = form?.querySelector('input[name="smart-token"]');
        if (!tokenInput) return true;

        const hasToken = Boolean(String(tokenInput.value ?? '').trim());
        const errorNode = form.querySelector('.js-yandex-smart-captcha-error');
        if (errorNode) {
            const textNode = errorNode.querySelector('.auth-captcha-error-text') || errorNode;
            if (!hasToken) {
                if (textNode) textNode.textContent = 'Пройдите капчу';
                errorNode.classList.add('is-visible');
                errorNode.style.removeProperty('display');
            } else {
                errorNode.classList.remove('is-visible');
                errorNode.style.removeProperty('display');
                if (textNode) textNode.textContent = '';
            }
        }
        return hasToken;
    };

    document.addEventListener('DOMContentLoaded', () => {
        const loginForm = document.getElementById('loginForm');
        const confirmForm = document.getElementById('confirmForm');
        const resendLink = document.getElementById('resendCode');
        const resendHint = ensureResendHint(resendLink);
        const loginRedirectInput = document.getElementById('loginFormRedirectUrl');
        const confirmRedirectInput = document.getElementById('confirmFormRedirectUrl');
        const popupRoot = document.getElementById('popup');
        let loginSubmitInFlight = false;
        let confirmSubmitInFlight = false;

        const smsInput = /** @type {HTMLInputElement | null} */ (document.getElementById('sms'));
        let confirmCodeError = document.getElementById('confirmCodeError');
        if (smsInput && !confirmCodeError) {
            const wrapper = smsInput.closest('.form-field') || smsInput.parentElement;
            if (wrapper) {
                const el = document.createElement('div');
                el.id = 'confirmCodeError';
                el.className = 'field-error';
                el.setAttribute('role', 'alert');
                el.setAttribute('aria-live', 'polite');
                wrapper.appendChild(el);
                confirmCodeError = el;
            }
        }

        const loginSubmitCooldownHint = document.getElementById('loginSubmitCooldown');

        const phoneInput = /** @type {HTMLInputElement | null} */ (
            loginForm ? loginForm.querySelector('input[name="mobile"]') : null
        );
        let loginPhoneError = document.getElementById('loginPhoneError');
        if (phoneInput && !loginPhoneError) {
            const wrapper = phoneInput.closest('.form-field') || phoneInput.parentElement;
            if (wrapper) {
                const el = document.createElement('div');
                el.id = 'loginPhoneError';
                el.className = 'field-error';
                el.setAttribute('role', 'alert');
                el.setAttribute('aria-live', 'polite');
                wrapper.appendChild(el);
                loginPhoneError = el;
            }
        }
        if (phoneInput) {
            phoneInput.addEventListener('input', () => clearFieldError(phoneInput, loginPhoneError));
        }

        if (smsInput) {
            smsInput.addEventListener('input', () => {
                if (lastShownConfirmError) {
                    lastShownConfirmError = '';
                }
                clearFieldError(smsInput, confirmCodeError);
            });
        }

        const switchPopupToConfirmStep = () => {
            stopLoginSubmitCooldown();
            const root = popupRoot || document;
            const firstStep = root.querySelector('.popup-sign-in__step-first');
            const secondStep = root.querySelector('.popup-sign-in__step-second');
            if (firstStep) {
                firstStep.style.setProperty('display', 'none');
            }
            if (secondStep) {
                // Явно показываем шаг с кодом, чтобы избежать случаев,
                // когда removeProperty не перебивает внешние стили.
                secondStep.style.setProperty('display', 'block');
            }
        };

        const switchPopupToLoginStep = () => {
            stopResendCooldown();
            stopLoginSubmitCooldown();
            const loginCooldownHint = document.getElementById('loginSubmitCooldown');
            const loginBtn = loginForm?.querySelector('button[type="submit"]');
            if (loginBtn) loginBtn.disabled = false;
            if (loginCooldownHint) {
                loginCooldownHint.textContent = '';
                loginCooldownHint.style.display = 'none';
            }
            const root = popupRoot || document;
            const firstStep = root.querySelector('.popup-sign-in__step-first');
            const secondStep = root.querySelector('.popup-sign-in__step-second');
            if (secondStep) {
                secondStep.style.setProperty('display', 'none');
            }
            if (firstStep) {
                firstStep.style.setProperty('display', 'block');
            }
            if (smsInput) {
                smsInput.value = '';
                clearFieldError(smsInput, confirmCodeError);
            }

            // При возврате капча могла быть скрыта/не отрендерена.
            // Ререндерим и сбрасываем, чтобы «Далее» снова работало предсказуемо.
            const captchaContainer = loginForm?.querySelector('.js-yandex-smart-captcha') ?? null;
            if (typeof window.resetYandexSmartCaptcha === 'function' && captchaContainer) {
                window.resetYandexSmartCaptcha(captchaContainer);
            }
            if (typeof window.renderYandexSmartCaptcha === 'function') {
                window.renderYandexSmartCaptcha();
            }

            const captchaErrorNode = loginForm?.querySelector('.js-yandex-smart-captcha-error') ?? null;
            if (captchaErrorNode) {
                const textNode = captchaErrorNode.querySelector('.auth-captcha-error-text') || captchaErrorNode;
                if (textNode) textNode.textContent = '';
                captchaErrorNode.classList.remove('is-visible');
                captchaErrorNode.style.removeProperty('display');
            }
        };

        const backBtn = document.getElementById('backToPhoneStep');
        if (backBtn) {
            backBtn.addEventListener('click', (e) => {
                e.preventDefault();
                if (smsCooldownRemainSec > 0) {
                    showBackPhoneBlockedHint();
                    return;
                }
                switchPopupToLoginStep();
            });
        }

        if (loginForm) {
            loginForm.addEventListener('submit', async (e) => {
                e.preventDefault();
                e.stopImmediatePropagation();
                if (loginSubmitInFlight) return;

                const hasCaptcha = hasSmartCaptchaToken(loginForm);
                const hasPhone = isValidBelarusMobileInput(phoneInput?.value ?? '');

                // Если обе ошибки — показываем обе сразу, без раннего return после капчи.
                if (!hasPhone) {
                    showFieldError(phoneInput, loginPhoneError, PHONE_VALIDATION_MESSAGE);
                }
                if (!hasCaptcha || !hasPhone) {
                    return;
                }

                loginSubmitInFlight = true;
                const btn = loginForm.querySelector('button[type="submit"]');
                setLoading(btn, true);
                try {
                    const { res, data } = await postForm('/login', loginForm);
                    if (res.ok && data.success) {
                        const redirectUrl = String(data.redirect_url ?? '').trim();
                        if (redirectUrl) {
                            if (loginRedirectInput) loginRedirectInput.value = redirectUrl;
                            if (confirmRedirectInput) confirmRedirectInput.value = redirectUrl;
                        }
                        switchPopupToConfirmStep();

                        const confirmMobile = document.getElementById('confirmMobile');
                        const phoneDisplay = document.getElementById('phoneDisplay');
                        if (confirmMobile) confirmMobile.value = data.mobile ?? '';
                        if (phoneDisplay) phoneDisplay.textContent = `+${data.mobile ?? ''}`;
                        if (smsInput) {
                            smsInput.value = '';
                            clearFieldError(smsInput, confirmCodeError);
                        }
                        if (resendLink && resendHint) {
                            startResendCooldown(data.next_resend_in ?? 0, resendLink, resendHint);
                        }
                    } else if (res.status === 429 && data.retry_after_seconds != null) {
                        const btn = /** @type {HTMLButtonElement | null} */ (
                            loginForm.querySelector('button[type="submit"]')
                        );
                        startLoginSubmitCooldown(
                            data.retry_after_seconds,
                            btn,
                            loginSubmitCooldownHint
                        );
                        if (phoneInput && loginPhoneError) {
                            showFieldError(phoneInput, loginPhoneError, MSG_WAIT_RESEND_BEFORE_CHANGE_PHONE);
                        }
                    } else {
                        if (data.message === PHONE_VALIDATION_MESSAGE) {
                            return;
                        }
                    }
                } catch {
                    /* ошибки показывает попап (main.min.js) в форме */
                } finally {
                    loginSubmitInFlight = false;
                    const submitBtn = loginForm.querySelector('button[type="submit"]');
                    if (loginCooldownIntervalId !== null) {
                        if (submitBtn) {
                            submitBtn.disabled = true;
                            const textEl = submitBtn.querySelector('.btn-text');
                            const loadEl = submitBtn.querySelector('.btn-loading');
                            if (textEl) textEl.style.display = '';
                            if (loadEl) loadEl.style.display = 'none';
                        }
                    } else {
                        setLoading(submitBtn, false);
                    }
                }
            }, true);
        }

        if (confirmForm) {
            confirmForm.addEventListener('submit', async (e) => {
                e.preventDefault();
                e.stopImmediatePropagation();
                if (confirmSubmitInFlight) return;
                if (smsInput) clearFieldError(smsInput, confirmCodeError);
                // Страхуемся: если второй hidden внезапно пустой, копируем URL редиректа из первой формы.
                if (confirmRedirectInput && !confirmRedirectInput.value && loginRedirectInput?.value) {
                    confirmRedirectInput.value = loginRedirectInput.value;
                }
                confirmSubmitInFlight = true;
                const btn = confirmForm.querySelector('button[type="submit"]');
                setLoading(btn, true);
                try {
                    const { res, data } = await postForm('/confirm', confirmForm);
                    if (res.ok && data.success) {
                        stopResendCooldown();
                        window.setTimeout(() => {
                            window.location.href = data.redirect || '/user/home';
                        }, 800);
                    } else {
                        // Валидация / неверный код: возвращаем инлайн-ошибку у поля "confirm-code"
                        const serverErrors = data && typeof data === 'object' ? data.errors : null;
                        const msgFromErrors = serverErrors?.['confirm-code']?.[0] || serverErrors?.['confirm-code'] || '';
                        const msg = String(msgFromErrors || data.message || 'Неверный код').trim();
                        lastShownConfirmError = msg;
                        if (smsInput) {
                            showFieldError(smsInput, confirmCodeError, msg);
                            smsInput.focus();
                        }
                    }
                } catch {
                    /* сеть / ошибка — в форме попапа */
                } finally {
                    confirmSubmitInFlight = false;
                    setLoading(confirmForm.querySelector('button[type="submit"]'), false);
                }
            }, true);
        }

        if (resendLink && resendHint) {
            resendLink.addEventListener('click', async (e) => {
                e.preventDefault();
                const mobile = document.getElementById('confirmMobile')?.value;
                if (!mobile) return;

                if (
                    resendLink.classList.contains('is-disabled') ||
                    resendLink.style.pointerEvents === 'none'
                ) {
                    return;
                }

                try {
                    const { res, data } = await fetchResend(mobile);
                    if (res.ok && data.success) {
                        startResendCooldown(data.next_resend_in ?? 0, resendLink, resendHint);
                        return;
                    }
                    if (res.status === 429 && data.retry_after_seconds != null) {
                        startResendCooldown(data.retry_after_seconds, resendLink, resendHint);
                    }
                } catch {
                    /* ошибка повторной отправки — в форме попапа */
                }
            });
        }
    });
})();
